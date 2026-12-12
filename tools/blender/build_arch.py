"""Procedural Gothic/Marine Architectural Asset Builder for Vesper Tide.

Generates all 18 architectural GLBs under games/vesper-tide/assets/arch/ using
headless Blender 4.x (`blender --background --python tools/blender/build_arch.py`).
"""

import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
LIB_DIR = os.path.join(SCRIPT_DIR, "lib")
if LIB_DIR not in sys.path:
    sys.path.insert(0, LIB_DIR)

import common  # noqa: E402

REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_DIR = os.path.join(REPO_ROOT, "games", "vesper-tide", "assets", "arch")


# ---------------------------------------------------------------------------
# Local Sculpting Helpers (pure bmesh, Blender 4.0.2 safe)
# ---------------------------------------------------------------------------


def _merge_bmesh(dst_bm, src_bm, mat_idx=0, matrix=None):
    if matrix is not None:
        bmesh.ops.transform(src_bm, matrix=matrix, verts=src_bm.verts)
    vmap = {}
    for v in src_bm.verts:
        vmap[v.index] = dst_bm.verts.new(v.co)
    for f in src_bm.faces:
        try:
            nf = dst_bm.faces.new([vmap[v.index] for v in f.verts])
            nf.material_index = mat_idx
            nf.smooth = f.smooth
        except ValueError:
            pass
    src_bm.free()


def add_beveled_box(
    bm,
    sx,
    sy,
    sz,
    cx=0.0,
    cy=0.0,
    cz=0.0,
    mat_idx=0,
    rot_euler=None,
    bevel=0.025,
    segs=1,
):
    """Add a cleanly beveled rectangular masonry/metal block in world units."""
    tmp = bmesh.new()
    bmesh.ops.create_cube(tmp, size=1.0)
    bmesh.ops.scale(tmp, vec=(sx, sy, sz), verts=tmp.verts)
    eff_bevel = min(bevel, min(abs(sx), abs(sy), abs(sz)) * 0.24)
    if eff_bevel > 1e-4:
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=eff_bevel,
            segments=segs,
            affect="EDGES",
            clamp_overlap=True,
        )
    mat = Matrix.Translation((cx, cy, cz))
    if rot_euler is not None:
        mat = mat @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    _merge_bmesh(bm, tmp, mat_idx=mat_idx, matrix=mat)


def add_beveled_prism(
    bm,
    points_xz,
    depth_y,
    cy=0.0,
    mat_idx=0,
    bevel=0.018,
    segs=1,
    rot_euler=None,
    offset=(0.0, 0.0, 0.0),
):
    """Extrude a 2D XZ polygon along Y, bevel its outer edges, and merge."""
    tmp = bmesh.new()
    n = len(points_xz)
    front = [tmp.verts.new((x, -depth_y * 0.5, z)) for x, z in points_xz]
    back = [tmp.verts.new((x, depth_y * 0.5, z)) for x, z in points_xz]
    tmp.faces.new(front)
    tmp.faces.new(list(reversed(back)))
    for i in range(n):
        j = (i + 1) % n
        tmp.faces.new((front[i], back[i], back[j], front[j]))
    bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
    if bevel > 1e-4:
        bmesh.ops.bevel(
            tmp,
            geom=list(tmp.edges),
            offset=min(bevel, depth_y * 0.28),
            segments=segs,
            affect="EDGES",
            clamp_overlap=True,
        )
    mat = Matrix.Translation((offset[0], cy + offset[1], offset[2]))
    if rot_euler is not None:
        mat = mat @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    _merge_bmesh(bm, tmp, mat_idx=mat_idx, matrix=mat)


def add_polygon_column(
    bm,
    r1,
    r2,
    h,
    sides=8,
    cx=0.0,
    cy=0.0,
    cz=0.0,
    mat_idx=0,
    bevel=0.02,
    segs=1,
    rot_euler=None,
):
    """Add a faceted octagonal/polygonal prism with beveled cap rims."""
    tmp = bmesh.new()
    bmesh.ops.create_cone(
        tmp,
        cap_ends=True,
        cap_tris=False,
        segments=sides,
        radius1=r1,
        radius2=r2,
        depth=h,
    )
    if bevel > 1e-4:
        cap_edges = [
            e for e in tmp.edges if len(e.link_faces) == 2 and abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-4
        ]
        if cap_edges:
            bmesh.ops.bevel(
                tmp,
                geom=cap_edges,
                offset=min(bevel, h * 0.22, min(r1, r2) * 0.22),
                segments=segs,
                affect="EDGES",
                clamp_overlap=True,
            )
    mat = Matrix.Translation((cx, cy, cz))
    if rot_euler is not None:
        mat = mat @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    _merge_bmesh(bm, tmp, mat_idx=mat_idx, matrix=mat)


def add_loft_tube(
    bm,
    points_xyz,
    radii,
    segs=10,
    mat_idx=0,
    cap_ends=True,
    closed=False,
    aspect_y=1.0,
):
    """Sweep an elliptical/circular cross-section smoothly along a 3D polyline."""
    pts = [Vector(p) for p in points_xyz]
    n = len(pts)
    if n < 2:
        return
    if isinstance(radii, (int, float)):
        radii = [float(radii)] * n

    rings = []
    prev_n = None
    for i in range(n):
        if closed:
            t = (pts[(i + 1) % n] - pts[(i - 1) % n]).normalized()
        elif i == 0:
            t = (pts[1] - pts[0]).normalized()
        elif i == n - 1:
            t = (pts[-1] - pts[-2]).normalized()
        else:
            t = (pts[i + 1] - pts[i - 1]).normalized()

        if prev_n is None:
            ref = Vector((0.0, 1.0, 0.0)) if abs(t.y) < 0.9 else Vector((1.0, 0.0, 0.0))
            n_vec = t.cross(ref).normalized()
        else:
            n_vec = (prev_n - t * prev_n.dot(t))
            if n_vec.length < 1e-5:
                ref = Vector((0.0, 1.0, 0.0)) if abs(t.y) < 0.9 else Vector((1.0, 0.0, 0.0))
                n_vec = t.cross(ref).normalized()
            else:
                n_vec.normalize()
        prev_n = n_vec
        b_vec = t.cross(n_vec).normalized()

        r = radii[i]
        ring = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            offset = n_vec * (r * math.cos(a)) + b_vec * (r * aspect_y * math.sin(a))
            ring.append(bm.verts.new(pts[i] + offset))
        rings.append(ring)

    limit = n if closed else n - 1
    for i in range(limit):
        r0 = rings[i]
        r1 = rings[(i + 1) % n]
        for s in range(segs):
            sn = (s + 1) % segs
            f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            f.material_index = mat_idx

    if cap_ends and not closed:
        f0 = bm.faces.new(list(reversed(rings[0])))
        f0.material_index = mat_idx
        f1 = bm.faces.new(rings[-1])
        f1.material_index = mat_idx


def add_pointed_arch_rib(
    bm,
    half_span,
    spring_z,
    apex_z,
    rib_w,
    depth_y,
    segs=10,
    cx=0.0,
    cy=0.0,
    mat_idx=0,
    bevel=0.018,
):
    """Build a crisp Gothic pointed arch rib with clean beveled voussoir silhouette."""
    for side in (-1, 1):
        pts_in = []
        pts_out = []
        for i in range(segs + 1):
            t = i / segs
            x_in = side * half_span * (1.0 - t) ** 1.12
            z_in = spring_z + (apex_z - spring_z) * (math.sin(t * math.pi * 0.5) ** 0.90)
            nx = side * math.cos(t * math.pi * 0.42)
            nz = math.sin(t * math.pi * 0.42)
            if i == segs:
                x_in = 0.0
                x_out = 0.0
                z_out = z_in + rib_w * 1.18
            else:
                x_out = x_in + nx * rib_w
                z_out = z_in + nz * rib_w
            pts_in.append((cx + x_in, z_in))
            pts_out.append((cx + x_out, z_out))
        poly = pts_in + list(reversed(pts_out))
        add_beveled_prism(bm, poly, depth_y, cy=cy, mat_idx=mat_idx, bevel=bevel, segs=1)


def add_oct_pier(bm, cx, cy, z0, z1, radius, mat_gothic, mat_carved, mat_wet, mat_moss):
    """Build a stepped octagonal Gothic pier from z0 to z1 with damp base & capital."""
    # Waterline plinth
    add_polygon_column(bm, radius * 1.38, radius * 1.32, 0.45, sides=8, cx=cx, cy=cy, cz=z0 + 0.225, mat_idx=mat_wet, bevel=0.03)
    add_polygon_column(bm, radius * 1.24, radius * 1.15, 0.48, sides=8, cx=cx, cy=cy, cz=z0 + 0.69, mat_idx=mat_moss, bevel=0.025)
    add_polygon_column(bm, radius * 1.12, radius * 1.02, 0.28, sides=8, cx=cx, cy=cy, cz=z0 + 1.07, mat_idx=mat_carved, bevel=0.02)

    shaft_z0 = z0 + 1.21
    capital_h = 0.62
    shaft_z1 = z1 - capital_h
    shaft_h = shaft_z1 - shaft_z0

    # Main octagonal shaft
    add_polygon_column(bm, radius * 0.96, radius * 0.92, shaft_h, sides=8, cx=cx, cy=cy, cz=shaft_z0 + shaft_h * 0.5, mat_idx=mat_gothic, bevel=0.015)

    # 4 engaged Gothic colonnettes on cardinal faces
    for a in (0.0, math.pi * 0.5, math.pi, math.pi * 1.5):
        ox = cx + math.cos(a) * radius * 0.88
        oy = cy + math.sin(a) * radius * 0.88
        common.add_cylinder(bm, radius * 0.22, radius * 0.20, shaft_h, segs=10, cx=ox, cy=oy, cz=shaft_z0 + shaft_h * 0.5, mat_idx=mat_carved)

    # Mid-shaft stone collar ring
    mid_z = shaft_z0 + shaft_h * 0.52
    add_polygon_column(bm, radius * 1.09, radius * 1.09, 0.22, sides=8, cx=cx, cy=cy, cz=mid_z, mat_idx=mat_carved, bevel=0.02)

    # Foliate Gothic capital + abacus
    add_polygon_column(bm, radius * 0.98, radius * 1.26, 0.36, sides=8, cx=cx, cy=cy, cz=shaft_z1 + 0.18, mat_idx=mat_carved, bevel=0.02)
    add_beveled_box(bm, radius * 2.55, radius * 2.55, 0.26, cx=cx, cy=cy, cz=z1 - 0.13, mat_idx=mat_carved, bevel=0.025, segs=2)


# ---------------------------------------------------------------------------
# 18 Architectural Assets
# ---------------------------------------------------------------------------


def build_cathedral_arch():
    common.reset_scene()
    bm = bmesh.new()
    # Materials: 0 stone_gothic, 1 stone_carved, 2 stone_wet, 3 stone_moss
    mats = ["stone_gothic", "stone_carved", "stone_wet", "stone_moss"]

    # Twin octagonal piers at x = +-3.0 (6m span, piers spring to z=5.2, arch apex ~8.5m)
    for side in (-1, 1):
        add_oct_pier(bm, side * 3.0, 0.0, 0.0, 5.2, 0.62, mat_gothic=0, mat_carved=1, mat_wet=2, mat_moss=3)

    # Inner pointed soffit arch & outer stepped archivolt molding
    add_pointed_arch_rib(bm, half_span=2.65, spring_z=5.15, apex_z=8.05, rib_w=0.38, depth_y=0.92, segs=10, cx=0.0, cy=0.0, mat_idx=0, bevel=0.022)
    add_pointed_arch_rib(bm, half_span=3.02, spring_z=5.18, apex_z=8.42, rib_w=0.28, depth_y=1.18, segs=10, cx=0.0, cy=0.0, mat_idx=1, bevel=0.022)

    # Decorative carved stone keystone at arch apex + upper finial crosslet
    add_beveled_box(bm, 0.52, 1.32, 0.72, cx=0.0, cy=0.0, cz=8.12, mat_idx=1, bevel=0.03, segs=2)
    add_beveled_box(bm, 0.28, 1.40, 0.34, cx=0.0, cy=0.0, cz=8.45, mat_idx=1, bevel=0.02, segs=1)

    # Haunch buttress shoulders & stepped coping above springers
    for side in (-1, 1):
        add_beveled_box(bm, 1.05, 1.24, 1.15, cx=side * 3.05, cy=0.0, cz=5.75, mat_idx=0, bevel=0.025, segs=1)
        add_beveled_box(bm, 1.16, 1.32, 0.20, cx=side * 3.05, cy=0.0, cz=6.40, mat_idx=3, bevel=0.02, segs=1)
        # Small pinnacle spur over each pier
        add_polygon_column(bm, 0.34, 0.26, 0.85, sides=8, cx=side * 3.05, cy=0.0, cz=6.92, mat_idx=1, bevel=0.02)
        add_polygon_column(bm, 0.28, 0.04, 0.72, sides=8, cx=side * 3.05, cy=0.0, cz=7.70, mat_idx=1, bevel=0.01)

    obj = common.create_mesh_object("cathedral_arch", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "cathedral_arch.glb"), center_xy=True, ground=True, smooth_deg=44.0, uv_scale=0.40)


def build_flying_buttress():
    common.reset_scene()
    bm = bmesh.new()
    # 0 stone_gothic, 1 stone_carved, 2 stone_wet, 3 stone_moss
    mats = ["stone_gothic", "stone_carved", "stone_wet", "stone_moss"]

    # Outer heavy stepped pier at x = -2.6, inner wall responder at x = +2.6
    # Waterline base & moss plinth on outer pier
    add_beveled_box(bm, 2.20, 1.75, 0.75, cx=-2.6, cy=0.0, cz=0.375, mat_idx=2, bevel=0.035, segs=2)
    add_beveled_box(bm, 1.98, 1.56, 1.05, cx=-2.6, cy=0.0, cz=1.275, mat_idx=3, bevel=0.03, segs=1)
    # Main tiered pier shaft
    add_beveled_box(bm, 1.72, 1.38, 2.20, cx=-2.6, cy=0.0, cz=2.90, mat_idx=0, bevel=0.028, segs=1)
    add_beveled_box(bm, 1.84, 1.48, 0.20, cx=-2.6, cy=0.0, cz=4.05, mat_idx=1, bevel=0.02, segs=1)
    add_beveled_box(bm, 1.48, 1.24, 2.35, cx=-2.6, cy=0.0, cz=5.32, mat_idx=0, bevel=0.025, segs=1)
    add_beveled_box(bm, 1.62, 1.36, 0.24, cx=-2.6, cy=0.0, cz=6.62, mat_idx=1, bevel=0.025, segs=1)

    # Tall Gothic pinnacle spirelet crowning the outer pier (6.74 .. 9.65m)
    add_beveled_box(bm, 1.10, 1.10, 1.25, cx=-2.6, cy=0.0, cz=7.36, mat_idx=1, bevel=0.02, segs=1)
    # Recessed lancet niches on spire base
    for side_y in (-0.54, 0.54):
        add_beveled_box(bm, 0.42, 0.10, 0.85, cx=-2.6, cy=side_y, cz=7.38, mat_idx=0, bevel=0.015)
    add_polygon_column(bm, 0.58, 0.05, 1.65, sides=8, cx=-2.6, cy=0.0, cz=8.81, mat_idx=1, bevel=0.015)
    # Crockets along the spire edges
    for k in range(4):
        tk = k / 3.0
        cz = 8.15 + tk * 1.10
        r_out = 0.52 * (1.0 - tk * 0.72)
        for sx in (-1, 1):
            add_beveled_box(bm, 0.16, 0.14, 0.18, cx=-2.6 + sx * r_out, cy=0.0, cz=cz, mat_idx=1, rot_euler=(0.0, sx * 0.4, 0.0), bevel=0.015)

    # Inner wall responder pier / abutment at x = +2.6
    add_beveled_box(bm, 1.30, 1.50, 0.75, cx=2.6, cy=0.0, cz=0.375, mat_idx=2, bevel=0.03, segs=2)
    add_beveled_box(bm, 1.15, 1.35, 1.10, cx=2.6, cy=0.0, cz=1.30, mat_idx=3, bevel=0.025, segs=1)
    add_beveled_box(bm, 1.02, 1.24, 6.45, cx=2.6, cy=0.0, cz=5.07, mat_idx=0, bevel=0.025, segs=1)
    add_beveled_box(bm, 1.16, 1.36, 0.30, cx=2.6, cy=0.0, cz=8.45, mat_idx=1, bevel=0.02, segs=1)

    # Double-tier swept Gothic flyer arches leaping from x = -1.9 to x = +2.15
    for tier_idx, (z_start, z_end, arc_h) in enumerate([(4.15, 6.35, 0.85), (5.55, 7.95, 0.92)]):
        segs_arc = 10
        pts_in = []
        pts_out = []
        for i in range(segs_arc + 1):
            t = i / segs_arc
            x = -1.90 + t * 4.05
            z_bot = z_start + (z_end - z_start) * (t ** 0.85) + math.sin(t * math.pi) * arc_h
            z_top = z_bot + 0.56
            pts_in.append((x, z_bot))
            pts_out.append((x, z_top))
        poly = pts_in + list(reversed(pts_out))
        add_beveled_prism(bm, poly, 0.64, cy=0.0, mat_idx=0, bevel=0.02, segs=1)
        # Carved coping cap on top of flyer
        cap_poly = [(x, z + 0.02) for x, z in pts_out] + [(x, z + 0.18) for x, z in reversed(pts_out)]
        add_beveled_prism(bm, cap_poly, 0.76, cy=0.0, mat_idx=1, bevel=0.015, segs=1)

    # Pierced arcade mullions connecting lower and upper flyers
    for mx in (-1.0, -0.1, 0.8, 1.55):
        t = (mx + 1.90) / 4.05
        zb = 4.15 + (6.35 - 4.15) * (t ** 0.85) + math.sin(t * math.pi) * 0.85 + 0.50
        zt = 5.55 + (7.95 - 5.55) * (t ** 0.85) + math.sin(t * math.pi) * 0.92 + 0.08
        if zt > zb + 0.25:
            common.add_cylinder(bm, 0.11, 0.11, zt - zb, segs=8, cx=mx, cy=0.0, cz=(zb + zt) * 0.5, mat_idx=1)

    obj = common.create_mesh_object("flying_buttress", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "flying_buttress.glb"), center_xy=True, ground=True, smooth_deg=44.0, uv_scale=0.40)


def build_rose_window():
    common.reset_scene()
    bm = bmesh.new()
    # 0 stone_gothic, 1 stone_carved, 2 glass_rose
    mats = ["stone_gothic", "stone_carved", "glass_rose"]

    outer_r = 4.95
    frame_in_r = 4.32
    oculus_r = 1.12
    ring_segs = 28

    # Outer heavy circular stone frame (built from 28-segment closed loft ring)
    pts_outer = []
    for i in range(ring_segs):
        a = 2.0 * math.pi * i / ring_segs
        pts_outer.append((4.64 * math.cos(a), 0.0, 4.64 * math.sin(a)))
    add_loft_tube(bm, pts_outer, 0.42, segs=8, mat_idx=0, cap_ends=False, closed=True, aspect_y=1.15)

    # Inner and outer carved stone concentric bead moldings
    for mr, rad in [(4.28, 0.16), (3.15, 0.14), (1.16, 0.18), (0.62, 0.10)]:
        pts = [(mr * math.cos(2 * math.pi * i / 28), 0.0, mr * math.sin(2 * math.pi * i / 28)) for i in range(28)]
        add_loft_tube(bm, pts, rad, segs=6, mat_idx=1, cap_ends=False, closed=True, aspect_y=1.25)

    # 12 radial tracery mullions + forked lancet arches + outer cusp trefoil medallions
    num_spokes = 12
    for i in range(num_spokes):
        a = 2.0 * math.pi * i / num_spokes
        ca, sa = math.cos(a), math.sin(a)
        # Main spoke from oculus to middle ring & outer ring
        p0 = (oculus_r * ca, 0.0, oculus_r * sa)
        p1 = (frame_in_r * ca, 0.0, frame_in_r * sa)
        add_loft_tube(bm, [p0, p1], [0.11, 0.095], segs=6, mat_idx=1, cap_ends=True, closed=False, aspect_y=1.6)

        # Forked Y-tracery arches from r=3.15 out to adjacent outer segments
        a_mid = a + math.pi / num_spokes
        for d_ang in (-math.pi / num_spokes, math.pi / num_spokes):
            pts_fork = []
            for k in range(5):
                tk = k / 4.0
                r_cur = 3.15 + tk * 1.15
                ang_cur = a + d_ang * (tk ** 0.85)
                pts_fork.append((r_cur * math.cos(ang_cur), 0.0, r_cur * math.sin(ang_cur)))
            add_loft_tube(bm, pts_fork, 0.08, segs=5, mat_idx=1, cap_ends=True, closed=False, aspect_y=1.5)

        # Outer quatrefoil stone ringlet nestled in each of 12 petal heads
        rc = 3.78
        xc, zc = rc * math.cos(a_mid), rc * math.sin(a_mid)
        pet_pts = [(xc + 0.34 * math.cos(2 * math.pi * j / 10), 0.0, zc + 0.34 * math.sin(2 * math.pi * j / 10)) for j in range(10)]
        add_loft_tube(bm, pet_pts, 0.065, segs=5, mat_idx=1, cap_ends=False, closed=True, aspect_y=1.5)

    # Inner 6-lobed trefoil ring inside oculus (r = 0.62 .. 1.12)
    for i in range(6):
        a = 2.0 * math.pi * i / 6.0
        xc, zc = 0.84 * math.cos(a), 0.84 * math.sin(a)
        lobe = [(xc + 0.25 * math.cos(2 * math.pi * j / 8), 0.0, zc + 0.25 * math.sin(2 * math.pi * j / 8)) for j in range(8)]
        add_loft_tube(bm, lobe, 0.06, segs=5, mat_idx=1, cap_ends=False, closed=True, aspect_y=1.5)

    # Luminous glass_rose stained glass pane disk recessed cleanly inside stone tracery
    common.add_cylinder(
        bm,
        4.32,
        4.32,
        0.06,
        segs=28,
        cx=0.0,
        cy=0.0,
        cz=0.0,
        mat_idx=2,
        rot_euler=(math.pi * 0.5, 0.0, 0.0),
    )

    obj = common.create_mesh_object("rose_window", bm, mats)
    # Centered at (0,0,0) so world.js roseWindowPos=(0, 10.6, -125.6) centers cleanly
    common.ground_and_export(obj, os.path.join(OUT_DIR, "rose_window.glb"), center_xy=True, ground=False, floor_boost=False, smooth_deg=48.0, uv_scale=0.35)


def build_vault_rib_bay():
    common.reset_scene()
    bm = bmesh.new()
    # 0 stone_gothic, 1 stone_carved, 2 bronze_gilt
    mats = ["stone_gothic", "stone_carved", "bronze_gilt"]

    half = 6.0  # 12m span [-6, +6]
    apex_z = 4.65
    wall_apex_z = 3.85

    # 4 corner springer tas-de-charge corbel blocks
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_beveled_box(bm, 1.05, 1.05, 0.90, cx=sx * (half - 0.52), cy=sy * (half - 0.52), cz=0.45, mat_idx=1, bevel=0.03, segs=1)

    # 4 perimeter pointed Gothic arches (along X at y=+-5.8, and along Y at x=+-5.8)
    for sy in (-1, 1):
        add_pointed_arch_rib(bm, half_span=half - 0.15, spring_z=0.55, apex_z=wall_apex_z, rib_w=0.34, depth_y=0.48, segs=9, cx=0.0, cy=sy * (half - 0.24), mat_idx=1, bevel=0.02)
    for sx in (-1, 1):
        tmp = bmesh.new()
        add_pointed_arch_rib(tmp, half_span=half - 0.15, spring_z=0.55, apex_z=wall_apex_z, rib_w=0.34, depth_y=0.48, segs=9, cx=0.0, cy=0.0, mat_idx=1, bevel=0.02)
        rot = Matrix.Translation((sx * (half - 0.24), 0.0, 0.0)) @ Matrix.Rotation(math.pi * 0.5, 4, "Z")
        _merge_bmesh(bm, tmp, mat_idx=1, matrix=rot)

    # 2 diagonal crossing pointed Gothic ribs meeting at central boss (0, 0, apex_z)
    diag_half = math.sqrt(2.0) * (half - 0.25)
    for ang in (math.pi * 0.25, -math.pi * 0.25):
        tmp = bmesh.new()
        add_pointed_arch_rib(tmp, half_span=diag_half, spring_z=0.45, apex_z=apex_z, rib_w=0.32, depth_y=0.38, segs=11, cx=0.0, cy=0.0, mat_idx=1, bevel=0.02)
        rot = Matrix.Rotation(ang, 4, "Z")
        _merge_bmesh(bm, tmp, mat_idx=1, matrix=rot)

    # Ridge ribs from wall apexes to central boss
    for dir_ang in (0.0, math.pi * 0.5, math.pi, math.pi * 1.5):
        pts = []
        for k in range(6):
            tk = k / 5.0
            r = tk * (half - 0.2)
            z = apex_z - (apex_z - wall_apex_z) * (tk ** 1.4) + 0.08 * math.sin(tk * math.pi)
            pts.append((r * math.cos(dir_ang), r * math.sin(dir_ang), z))
        add_loft_tube(bm, pts, 0.18, segs=6, mat_idx=1, cap_ends=True, closed=False)

    # Quadripartite solid stone vault webbing shells (4 triangular curved severies)
    def vault_z(u, v):
        # Smooth height interpolation from corner springer (0.5) through wall arch (3.85) to boss (4.65)
        ax = abs(u) / half
        ay = abs(v) / half
        r = min(1.0, math.hypot(ax, ay) * 0.72)
        ridge = apex_z - 0.85 * max(ax, ay) ** 1.25
        diag_dip = 0.55 * (ax * ay) ** 0.75
        return max(0.55, ridge - diag_dip * 2.8 + 0.15 * (1.0 - r))

    res = 6
    shell_t = 0.24
    # Build 4 quadrant shells cleanly
    for sx in (-1, 1):
        for sy in (-1, 1):
            bot_grid = []
            top_grid = []
            for ix in range(res + 1):
                col_b = []
                col_t = []
                tx = ix / res
                x = sx * tx * (half - 0.18)
                for iy in range(res + 1):
                    ty = iy / res
                    y = sy * ty * (half - 0.18)
                    z = vault_z(x, y)
                    col_b.append(bm.verts.new((x, y, z)))
                    col_t.append(bm.verts.new((x, y, z + shell_t)))
                bot_grid.append(col_b)
                top_grid.append(col_t)
            for ix in range(res):
                for iy in range(res):
                    # Top face (up normal)
                    f1 = bm.faces.new((top_grid[ix][iy], top_grid[ix + 1][iy], top_grid[ix + 1][iy + 1], top_grid[ix][iy + 1]))
                    f1.material_index = 0
                    # Bottom face (down normal)
                    f2 = bm.faces.new((bot_grid[ix][iy], bot_grid[ix][iy + 1], bot_grid[ix + 1][iy + 1], bot_grid[ix + 1][iy]))
                    f2.material_index = 0

    # Central sculpted rosette vault boss + gilt bronze center stud
    add_polygon_column(bm, 0.72, 0.52, 0.42, sides=8, cx=0.0, cy=0.0, cz=apex_z - 0.05, mat_idx=1, bevel=0.03)
    common.add_sphere(bm, 0.30, 0.30, 0.18, segs=12, rings=6, cx=0.0, cy=0.0, cz=apex_z - 0.22, mat_idx=2)

    obj = common.create_mesh_object("vault_rib_bay", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "vault_rib_bay.glb"), center_xy=True, ground=True, floor_boost=False, smooth_deg=44.0, uv_scale=0.35)


def build_weeping_angel():
    common.reset_scene()
    bm = bmesh.new()
    # 0 marble_pale, 1 stone_gothic, 2 stone_carved, 3 stone_wet
    mats = ["marble_pale", "stone_gothic", "stone_carved", "stone_wet"]

    # Stepped monumental pedestal (0.0 .. 1.85m)
    add_beveled_box(bm, 2.50, 2.50, 0.40, cx=0.0, cy=0.0, cz=0.20, mat_idx=3, bevel=0.03, segs=2)
    add_beveled_box(bm, 2.12, 2.12, 0.34, cx=0.0, cy=0.0, cz=0.57, mat_idx=1, bevel=0.025, segs=1)
    add_beveled_box(bm, 1.66, 1.66, 0.86, cx=0.0, cy=0.0, cz=1.17, mat_idx=1, bevel=0.025, segs=1)
    # Recessed gothic panels & corner colonnettes on pedestal
    for sx in (-1, 1):
        for sy in (-1, 1):
            common.add_cylinder(bm, 0.11, 0.11, 0.84, segs=8, cx=sx * 0.78, cy=sy * 0.78, cz=1.17, mat_idx=2)
    add_beveled_box(bm, 1.88, 1.88, 0.25, cx=0.0, cy=0.0, cz=1.72, mat_idx=2, bevel=0.03, segs=2)

    # Draped marble_pale mourning figure facing +Y (so wings on -Y match add_curved_wing!)
    # Sculpted pleated robe skirt from z=1.85 to z=4.10
    rings = []
    z_steps = [
        (1.85, 0.84, 0.78, 0.08),
        (2.35, 0.68, 0.62, 0.07),
        (3.05, 0.56, 0.50, 0.06),
        (3.75, 0.48, 0.42, 0.04),
        (4.25, 0.52, 0.40, 0.03),
    ]
    segs = 24
    for z, rx, ry, fold_amp in z_steps:
        ring = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            pleat = fold_amp * math.sin(a * 7.0) + fold_amp * 0.5 * math.cos(a * 11.0)
            px = (rx + pleat) * math.cos(a)
            py = (ry + pleat) * math.sin(a)
            ring.append(bm.verts.new((px, py, z)))
        rings.append(ring)
    for zi in range(len(rings) - 1):
        r0, r1 = rings[zi], rings[zi + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            f.material_index = 0
    bm.faces.new(list(reversed(rings[0]))).material_index = 0
    bm.faces.new(rings[-1]).material_index = 0

    # Upper torso & draped shoulder mantle (z=4.15 .. 4.90)
    common.add_sphere(bm, 0.54, 0.40, 0.52, segs=16, rings=10, cx=0.0, cy=0.04, cz=4.42, mat_idx=0, rot_euler=(0.18, 0.0, 0.0))
    # Bowed veiled head & overhanging Gothic hood cowl (tilted forward toward +Y)
    common.add_sphere(bm, 0.30, 0.34, 0.36, segs=14, rings=10, cx=0.0, cy=0.22, cz=5.12, mat_idx=0, rot_euler=(0.45, 0.0, 0.0))
    # Sculpted hood veil draping from crown down back/shoulders
    add_loft_tube(
        bm,
        [(0.0, 0.36, 5.26), (0.0, 0.14, 5.42), (0.0, -0.18, 5.18), (0.0, -0.32, 4.55)],
        [0.24, 0.34, 0.38, 0.48],
        segs=12,
        mat_idx=0,
        cap_ends=True,
        aspect_y=1.15,
    )

    # Folded praying / weeping arms & hands raised to bowed face
    for side in (-1, 1):
        add_loft_tube(
            bm,
            [
                (side * 0.48, 0.02, 4.65),
                (side * 0.54, 0.28, 4.22),
                (side * 0.22, 0.48, 4.68),
                (side * 0.08, 0.44, 4.98),
            ],
            [0.16, 0.14, 0.12, 0.09],
            segs=10,
            mat_idx=0,
            cap_ends=True,
        )
        # Draped sleeve fold hanging from elbow
        add_polygon_column(bm, 0.18, 0.08, 0.65, sides=8, cx=side * 0.46, cy=0.24, cz=3.95, mat_idx=0, bevel=0.015)

    # Dramatic sweeping add_curved_wing left & right feathers in dedicated beveled bmesh!
    bm_wings = bmesh.new()
    for side in (-1, 1):
        common.add_curved_wing(bm_wings, span=2.35, height=3.45, side=side, cx=0.0, cy=-0.18, cz=4.95, mat_idx=0)
    bmesh.ops.bevel(bm_wings, geom=list(bm_wings.edges), offset=0.016, segments=1, affect="EDGES", clamp_overlap=True)
    _merge_bmesh(bm, bm_wings, mat_idx=0)

    # Secondary upper shoulder wing coverts (curving up to ~6.45m for grand silhouette)
    for side in (-1, 1):
        add_loft_tube(
            bm,
            [
                (side * 0.26, -0.22, 4.78),
                (side * 0.78, -0.45, 5.75),
                (side * 1.48, -0.62, 6.28),
                (side * 2.15, -0.78, 5.95),
            ],
            [0.18, 0.16, 0.12, 0.06],
            segs=8,
            mat_idx=0,
            cap_ends=True,
        )

    obj = common.create_mesh_object("weeping_angel", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "weeping_angel.glb"), center_xy=True, ground=True, smooth_deg=48.0, uv_scale=0.45)


def _add_column_plinth(bm, radius, mat_carved, mat_wet, mat_moss):
    # Stepped plinth 0.0 .. 0.95m shared identically by pillar_intact, pillar_cracked, pillar_stump
    add_beveled_box(bm, radius * 2.55, radius * 2.55, 0.38, cx=0.0, cy=0.0, cz=0.19, mat_idx=mat_wet, bevel=0.03, segs=2)
    add_beveled_box(bm, radius * 2.25, radius * 2.25, 0.34, cx=0.0, cy=0.0, cz=0.55, mat_idx=mat_moss, bevel=0.028, segs=1)
    add_polygon_column(bm, radius * 1.18, radius * 1.06, 0.23, sides=12, cx=0.0, cy=0.0, cz=0.835, mat_idx=mat_carved, bevel=0.025, segs=2)


def build_pillar_intact():
    common.reset_scene()
    bm = bmesh.new()
    # 0 stone_gothic, 1 stone_carved, 2 stone_wet, 3 stone_moss
    mats = ["stone_gothic", "stone_carved", "stone_wet", "stone_moss"]

    r = 0.85
    _add_column_plinth(bm, r, mat_carved=1, mat_wet=2, mat_moss=3)

    # Fluted Gothic column shaft (0.95 .. 8.05m)
    common.add_fluted_column(bm, radius=r, height=7.10, flutes=14, segs=28, cx=0.0, cy=0.0, cz=0.95, mat_idx=0)

    # Carved collar astragal bands at 3.2m and 5.8m
    for bz in (3.25, 5.85):
        add_polygon_column(bm, r * 1.06, r * 1.06, 0.18, sides=16, cx=0.0, cy=0.0, cz=bz, mat_idx=1, bevel=0.02)

    # Ornate foliate Gothic capital (8.05 .. 9.00m)
    add_polygon_column(bm, r * 0.95, r * 1.24, 0.56, sides=12, cx=0.0, cy=0.0, cz=8.33, mat_idx=1, bevel=0.025)
    # 8 carved acanthus crocket ribs hugging the capital bell
    for i in range(8):
        a = 2.0 * math.pi * i / 8.0
        add_beveled_box(
            bm,
            0.22,
            0.22,
            0.48,
            cx=math.cos(a) * r * 1.02,
            cy=math.sin(a) * r * 1.02,
            cz=8.34,
            mat_idx=1,
            rot_euler=(0.0, -0.26 * math.cos(a), a),
            bevel=0.02,
        )
    # Beveled square abacus block capping at exact 9.00m
    add_beveled_box(bm, r * 2.52, r * 2.52, 0.39, cx=0.0, cy=0.0, cz=8.805, mat_idx=1, bevel=0.03, segs=2)

    obj = common.create_mesh_object("pillar_intact", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "pillar_intact.glb"), center_xy=True, ground=True, smooth_deg=48.0, uv_scale=0.45)


def build_pillar_cracked():
    common.reset_scene()
    bm = bmesh.new()
    # 0 stone_gothic, 1 stone_carved, 2 stone_wet, 3 stone_moss, 4 stone_cracked, 5 crystal_tide
    mats = ["stone_gothic", "stone_carved", "stone_wet", "stone_moss", "stone_cracked", "crystal_tide"]

    r = 0.85
    _add_column_plinth(bm, r, mat_carved=1, mat_wet=2, mat_moss=3)

    # Lower fluted column drum (0.95 .. 3.10m)
    common.add_fluted_column(bm, radius=r, height=2.15, flutes=14, segs=24, cx=0.0, cy=0.0, cz=0.95, mat_idx=0)
    add_polygon_column(bm, r * 1.04, r * 1.04, 0.16, sides=14, cx=0.0, cy=0.0, cz=2.55, mat_idx=1, bevel=0.02)

    # Mid-shaft jagged diagonal fracture zone (z = 2.95 .. 4.55m)
    # Exposing glowing stone_cracked core & crystal_tide energy seam crystals
    common.add_fractured_rock(bm, r * 0.72, r * 0.72, 0.78, seed=11, subdivs=2, cx=0.0, cy=0.0, cz=3.65, mat_idx=4, sharp=0.32)
    # Glowing crystal_tide shards jutting out of the diagonal fracture
    for idx, (ang, dz, tilt) in enumerate([(0.3, 3.45, 0.45), (1.9, 3.72, 0.55), (3.6, 3.35, 0.42), (5.1, 3.92, 0.50)]):
        add_polygon_column(
            bm,
            0.16,
            0.02,
            0.62,
            sides=5,
            cx=math.cos(ang) * r * 0.62,
            cy=math.sin(ang) * r * 0.62,
            cz=dz,
            mat_idx=5,
            bevel=0.008,
            rot_euler=(tilt * math.sin(ang), -tilt * math.cos(ang), ang),
        )
    # Chipped protruding masonry wedges around split
    for idx, (ang, dz) in enumerate([(0.8, 3.12), (2.7, 3.95), (4.4, 3.25), (5.7, 4.10)]):
        common.add_fractured_rock(
            bm,
            0.34,
            0.28,
            0.24,
            seed=20 + idx,
            subdivs=1,
            cx=math.cos(ang) * r * 0.68,
            cy=math.sin(ang) * r * 0.68,
            cz=dz,
            mat_idx=0,
            sharp=0.25,
        )

    # Upper slightly tilted fluted shaft (z = 4.25 .. 7.90m)
    tmp_up = bmesh.new()
    common.add_fluted_column(tmp_up, radius=r * 0.96, height=3.65, flutes=14, segs=24, cx=0.0, cy=0.0, cz=0.0, mat_idx=0)
    rot_up = Matrix.Translation((0.04, -0.02, 4.25)) @ Euler((0.035, -0.042, 0.12), "XYZ").to_matrix().to_4x4()
    _merge_bmesh(bm, tmp_up, mat_idx=0, matrix=rot_up)

    # Secondary upper glowing fracture seam
    add_beveled_box(bm, 0.24, r * 1.65, 1.35, cx=0.14, cy=0.0, cz=5.85, mat_idx=4, rot_euler=(0.0, 0.18, 0.4), bevel=0.02)

    # Chipped foliate capital reaching ~8.80m
    add_polygon_column(bm, r * 0.92, r * 1.18, 0.54, sides=12, cx=0.08, cy=-0.05, cz=8.15, mat_idx=1, bevel=0.025)
    add_beveled_box(bm, r * 2.15, r * 2.30, 0.36, cx=0.05, cy=-0.06, cz=8.62, mat_idx=1, rot_euler=(0.02, -0.03, 0.08), bevel=0.03, segs=2)

    obj = common.create_mesh_object("pillar_cracked", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "pillar_cracked.glb"), center_xy=True, ground=True, smooth_deg=44.0, uv_scale=0.45)


def build_pillar_stump():
    common.reset_scene()
    bm = bmesh.new()
    # 0 stone_gothic, 1 stone_carved, 2 stone_wet, 3 stone_moss, 4 stone_cracked
    mats = ["stone_gothic", "stone_carved", "stone_wet", "stone_moss", "stone_cracked"]

    r = 0.85
    _add_column_plinth(bm, r, mat_carved=1, mat_wet=2, mat_moss=3)

    # Short shattered fluted drum stub rising from 0.95 up to ~1.35m with jagged top teeth
    segs = 24
    ring_bot = []
    ring_top = []
    for s in range(segs):
        a = 2.0 * math.pi * s / segs
        flute = 0.08 * abs(math.sin(a * 7.0))
        rad = r * (1.0 - flute)
        ring_bot.append(bm.verts.new((rad * math.cos(a), rad * math.sin(a), 0.94)))
        # Jagged diagonal breakage top around 1.12 .. 1.38m
        jag = 0.12 * math.sin(a * 2.0 + 0.5) + 0.07 * math.cos(a * 5.0)
        z_top = 1.24 + jag
        ring_top.append(bm.verts.new((rad * 0.96 * math.cos(a), rad * 0.96 * math.sin(a), z_top)))

    for s in range(segs):
        sn = (s + 1) % segs
        f = bm.faces.new((ring_bot[s], ring_bot[sn], ring_top[sn], ring_top[s]))
        f.material_index = 0
    bm.faces.new(list(reversed(ring_bot))).material_index = 0
    # Fractured top face in stone_cracked
    top_center = bm.verts.new((0.05, -0.04, 1.18))
    for s in range(segs):
        sn = (s + 1) % segs
        f = bm.faces.new((ring_top[s], ring_top[sn], top_center))
        f.material_index = 4

    # Chipped masonry stone chunks resting on rim
    for idx, (ang, scale) in enumerate([(0.4, 0.22), (2.2, 0.18), (4.5, 0.24)]):
        common.add_fractured_rock(bm, scale, scale * 0.8, scale * 0.6, seed=31 + idx, subdivs=1, cx=math.cos(ang) * 0.45, cy=math.sin(ang) * 0.45, cz=1.18, mat_idx=0, sharp=0.28)

    obj = common.create_mesh_object("pillar_stump", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "pillar_stump.glb"), center_xy=True, ground=True, smooth_deg=26.0, uv_scale=0.65)


def build_debris_chunks():
    # debris_stone_a: ~0.68m broken fluted column chunk
    common.reset_scene()
    bm = bmesh.new()
    mats = ["stone_gothic", "stone_carved", "stone_moss"]
    common.add_fractured_rock(bm, 0.30, 0.24, 0.21, seed=101, subdivs=2, cx=0.0, cy=0.0, cz=0.20, mat_idx=0, sharp=0.25)
    add_beveled_box(bm, 0.36, 0.24, 0.12, cx=0.04, cy=-0.03, cz=0.14, mat_idx=1, rot_euler=(0.25, -0.30, 0.55), bevel=0.02)
    common.add_fractured_rock(bm, 0.15, 0.13, 0.09, seed=102, subdivs=1, cx=-0.16, cy=0.10, cz=0.08, mat_idx=2, sharp=0.24)
    obj = common.create_mesh_object("debris_stone_a", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "debris_stone_a.glb"), center_xy=True, ground=True, floor_boost=False, smooth_deg=20.0, uv_scale=1.0)

    # debris_stone_b: ~0.56m fractured arch voussoir wedge with glowing crack seam
    common.reset_scene()
    bm = bmesh.new()
    mats = ["stone_gothic", "stone_cracked", "stone_carved"]
    common.add_fractured_rock(bm, 0.28, 0.23, 0.20, seed=203, subdivs=2, cx=0.0, cy=0.0, cz=0.18, mat_idx=0, sharp=0.30)
    add_beveled_box(bm, 0.32, 0.16, 0.12, cx=-0.04, cy=0.03, cz=0.22, mat_idx=2, rot_euler=(-0.22, 0.35, -0.4), bevel=0.02)
    common.add_fractured_rock(bm, 0.14, 0.10, 0.11, seed=204, subdivs=1, cx=0.10, cy=-0.06, cz=0.14, mat_idx=1, sharp=0.25)
    obj = common.create_mesh_object("debris_stone_b", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "debris_stone_b.glb"), center_xy=True, ground=True, floor_boost=False, smooth_deg=20.0, uv_scale=1.1)

    # debris_stone_c: ~0.46m jagged wet stone rubble cluster
    common.reset_scene()
    bm = bmesh.new()
    mats = ["stone_gothic", "stone_wet", "stone_moss"]
    common.add_fractured_rock(bm, 0.23, 0.19, 0.17, seed=305, subdivs=2, cx=0.0, cy=0.0, cz=0.15, mat_idx=0, sharp=0.32)
    common.add_fractured_rock(bm, 0.14, 0.12, 0.10, seed=306, subdivs=1, cx=0.14, cy=0.08, cz=0.09, mat_idx=1, sharp=0.28)
    common.add_fractured_rock(bm, 0.11, 0.10, 0.08, seed=307, subdivs=1, cx=-0.13, cy=-0.07, cz=0.07, mat_idx=2, sharp=0.26)
    obj = common.create_mesh_object("debris_stone_c", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "debris_stone_c.glb"), center_xy=True, ground=True, floor_boost=False, smooth_deg=20.0, uv_scale=1.2)


def build_portcullis_frame():
    common.reset_scene()
    bm = bmesh.new()
    # 0 stone_gothic, 1 stone_carved, 2 stone_wet, 3 stone_moss, 4 bronze_gilt, 5 iron_forged
    mats = ["stone_gothic", "stone_carved", "stone_wet", "stone_moss", "bronze_gilt", "iron_forged"]

    # Massive 8m+ wide (8.2m total, 5.6m clear gateway opening), ~7.5m tall fortified gateway with twin turrets
    # Twin flanking fortified turrets at x = +-3.45 (width ~1.35m each -> outer edges at +-4.12m, inner jambs at +-2.78m)
    for side in (-1, 1):
        tx = side * 3.45
        # Battered damp plinth base
        add_beveled_box(bm, 1.56, 1.95, 0.65, cx=tx, cy=0.0, cz=0.325, mat_idx=2, bevel=0.035, segs=2)
        add_beveled_box(bm, 1.44, 1.80, 0.85, cx=tx, cy=0.0, cz=1.075, mat_idx=3, bevel=0.03, segs=1)
        # Main octagonal-chamfered turret shaft (z = 1.50 .. 6.20m)
        add_polygon_column(bm, 0.92, 0.86, 4.70, sides=8, cx=tx, cy=0.0, cz=3.85, mat_idx=0, bevel=0.03)
        # Rusticated carved band rings & arrow-slit loophole trim
        add_polygon_column(bm, 0.98, 0.98, 0.22, sides=8, cx=tx, cy=0.0, cz=3.65, mat_idx=1, bevel=0.02)
        add_beveled_box(bm, 0.22, 1.78, 1.15, cx=tx, cy=0.0, cz=4.70, mat_idx=1, bevel=0.018)
        add_beveled_box(bm, 0.10, 1.82, 0.92, cx=tx, cy=0.0, cz=4.70, mat_idx=5, bevel=0.01)
        # Corbelled turret crown & crenellated parapet (6.20 .. 7.50m)
        add_polygon_column(bm, 0.88, 1.06, 0.42, sides=8, cx=tx, cy=0.0, cz=6.41, mat_idx=1, bevel=0.025)
        for k in range(6):
            a = 2.0 * math.pi * k / 6.0
            add_beveled_box(bm, 0.34, 0.34, 0.56, cx=tx + math.cos(a) * 0.82, cy=math.sin(a) * 0.82, cz=6.90, mat_idx=1, rot_euler=(0, 0, a), bevel=0.02)
        # Steep Gothic turret roof cap peaking at 7.50m
        add_polygon_column(bm, 0.72, 0.04, 0.92, sides=8, cx=tx, cy=0.0, cz=7.04, mat_idx=0, bevel=0.015)

    # Inner recessed masonry gate-guide piers (at x = +-2.86, leaving 5.6m clear gateway)
    for side in (-1, 1):
        add_beveled_box(bm, 0.28, 1.40, 5.30, cx=side * 2.94, cy=0.0, cz=2.65, mat_idx=1, bevel=0.02)

    # Spanning Gothic gateway arch (front & back outer archivolts framing the 5.6m wide portcullis recess)
    for cy in (-0.52, 0.52):
        add_pointed_arch_rib(bm, half_span=2.86, spring_z=3.75, apex_z=5.95, rib_w=0.42, depth_y=0.44, segs=10, cx=0.0, cy=cy, mat_idx=1, bevel=0.02)
    # Recessed top gate-housing lintel wall spanning between arches (z = 5.45 .. 6.65m)
    add_beveled_box(bm, 5.95, 1.38, 1.25, cx=0.0, cy=0.0, cz=6.12, mat_idx=0, bevel=0.025, segs=1)
    # Crenellated battlements across top bridge (z = 6.75 .. 7.35m)
    for mx in (-2.1, -1.25, -0.4, 0.4, 1.25, 2.1):
        add_beveled_box(bm, 0.56, 1.44, 0.54, cx=mx, cy=0.0, cz=7.02, mat_idx=1, bevel=0.022, segs=1)
        add_beveled_box(bm, 0.64, 1.52, 0.14, cx=mx, cy=0.0, cz=7.34, mat_idx=1, bevel=0.02, segs=1)

    # Central heraldic crest shield & gilt bronze boss above archway
    add_beveled_box(bm, 0.85, 1.56, 0.95, cx=0.0, cy=0.0, cz=6.05, mat_idx=1, bevel=0.03, segs=2)
    common.add_sphere(bm, 0.24, 0.84, 0.24, segs=12, rings=8, cx=0.0, cy=0.0, cz=6.05, mat_idx=4)

    obj = common.create_mesh_object("portcullis_frame", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "portcullis_frame.glb"), center_xy=True, ground=True, smooth_deg=44.0, uv_scale=0.38)


def build_portcullis_gate():
    common.reset_scene()
    bm = bmesh.new()
    # 0 iron_forged, 1 bronze_gilt
    mats = ["iron_forged", "bronze_gilt"]

    width = 5.6
    height = 5.2
    half_w = width * 0.5

    # Heavy outer vertical side stiles
    for side in (-1, 1):
        add_beveled_box(bm, 0.16, 0.18, height - 0.55, cx=side * (half_w - 0.08), cy=0.0, cz=(height + 0.15) * 0.5, mat_idx=0, bevel=0.015)

    # 9 heavy vertical wrought-iron bars with vicious faceted spear points at bottom (z=0..0.42m)
    num_bars = 9
    for i in range(num_bars):
        bx = -half_w + 0.12 + i * ((width - 0.24) / (num_bars - 1))
        # Taper height slightly near outer corners so it tucks cleanly inside Gothic arch haunches
        edge_t = abs(bx) / half_w
        bar_top = height - 0.72 * (edge_t ** 2.0)
        bar_h = bar_top - 0.40
        add_beveled_box(bm, 0.11, 0.11, bar_h, cx=bx, cy=0.0, cz=0.40 + bar_h * 0.5, mat_idx=0, bevel=0.012)
        # Bottom 4-sided pyramid spear point down to z=0.0
        add_polygon_column(bm, 0.01, 0.10, 0.42, sides=4, cx=bx, cy=0.0, cz=0.21, mat_idx=0, bevel=0.006, rot_euler=(0, 0, math.pi * 0.25))
        # Spear collar ring
        add_beveled_box(bm, 0.16, 0.16, 0.07, cx=bx, cy=0.0, cz=0.44, mat_idx=1, bevel=0.01)

    # 6 heavy horizontal forged iron crossbars with riveted collar bosses
    bar_zs = [0.68, 1.48, 2.28, 3.08, 3.88, 4.50]
    for bz in bar_zs:
        w_cur = width - 0.12 if bz < 4.35 else width * 0.82
        add_beveled_box(bm, w_cur, 0.16, 0.12, cx=0.0, cy=0.0, cz=bz, mat_idx=0, bevel=0.015)
        for i in range(num_bars):
            bx = -half_w + 0.12 + i * ((width - 0.24) / (num_bars - 1))
            if abs(bx) <= w_cur * 0.5:
                add_beveled_box(bm, 0.16, 0.20, 0.16, cx=bx, cy=0.0, cz=bz, mat_idx=1, bevel=0.01)

    # Pointed arch top frame bar (max x = +-2.80, max z = 5.20) + lifting rings
    add_pointed_arch_rib(bm, half_span=half_w - 0.16, spring_z=3.85, apex_z=height - 0.16, rib_w=0.16, depth_y=0.18, segs=7, cx=0.0, cy=0.0, mat_idx=0, bevel=0.015)
    for rx in (-1.30, 1.30):
        pts = [(rx + 0.15 * math.cos(2 * math.pi * k / 10), 0.0, 4.78 + 0.15 * math.sin(2 * math.pi * k / 10)) for k in range(10)]
        add_loft_tube(bm, pts, 0.038, segs=5, mat_idx=1, cap_ends=False, closed=True)

    obj = common.create_mesh_object("portcullis_gate", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "portcullis_gate.glb"), center_xy=True, ground=True, floor_boost=False, smooth_deg=44.0, uv_scale=0.8)


def build_viaduct_span():
    common.reset_scene()
    bm = bmesh.new()
    # 0 stone_gothic, 1 stone_carved, 2 stone_wet, 3 stone_moss
    mats = ["stone_gothic", "stone_carved", "stone_wet", "stone_moss"]

    # Exact 10m wide (x: [-5, 5]), 16m long (y: [-8, 8]), deck top at z=3.20m
    # Curbs occupy outer [+-4.65, +-5.0], leaving exact 9.3m walkable width matching world.js!
    deck_z = 3.20
    slab_bot_z = 2.55

    # Flagstone paved deck courses (4 x 6 segmented beveled paving slabs -> crisp joints + compact polycount)
    nx, ny = 4, 6
    dx = 10.0 / nx
    dy = 16.0 / ny
    for ix in range(nx):
        for iy in range(ny):
            cx = -5.0 + (ix + 0.5) * dx
            cy = -8.0 + (iy + 0.5) * dy
            h_jit = 0.012 * math.sin(ix * 2.1 + iy * 3.7)
            add_beveled_box(bm, dx - 0.02, dy - 0.02, 0.65 + h_jit, cx=cx, cy=cy, cz=slab_bot_z + 0.325, mat_idx=0, bevel=0.025, segs=1)

    # Outer stone curb stones along x = +-4.825 (leaving inner clear [-4.65, +4.65])
    for side in (-1, 1):
        for iy in range(4):
            cy = -8.0 + (iy + 0.5) * 4.0
            add_beveled_box(bm, 0.35, 3.94, 0.36, cx=side * 4.825, cy=cy, cz=deck_z + 0.16, mat_idx=1, bevel=0.025, segs=1)
        # Molded outer cornice rail along deck rim
        add_beveled_box(bm, 0.30, 15.96, 0.24, cx=side * 4.92, cy=0.0, cz=deck_z - 0.15, mat_idx=1, bevel=0.02, segs=1)

    # Underneath twin Gothic bridge arches strictly bounded within y: [-8.0, +8.0]
    for bay_y in (-4.0, 4.0):
        for side in (-1, 1):
            tmp = bmesh.new()
            add_pointed_arch_rib(tmp, half_span=3.48, spring_z=0.0, apex_z=2.45, rib_w=0.48, depth_y=1.10, segs=7, cx=0.0, cy=0.0, mat_idx=0, bevel=0.022)
            rot = Matrix.Translation((side * 4.25, bay_y, 0.0)) @ Matrix.Rotation(math.pi * 0.5, 4, "Z")
            _merge_bmesh(bm, tmp, mat_idx=0, matrix=rot)
    # Cross spandrel haunch beams at y = -7.45, 0.0, +7.45 (staying inside +-8.0m)
    for sp_y in (-7.45, 0.0, 7.45):
        add_beveled_box(bm, 9.5, 1.05, 1.45, cx=0.0, cy=sp_y, cz=1.82, mat_idx=2, bevel=0.03, segs=1)

    # Sculpted Gothic corbel brackets along both outer deck undersides
    for side in (-1, 1):
        for iy in range(6):
            cy = -6.6 + iy * 2.64
            add_beveled_box(bm, 0.50, 0.42, 0.62, cx=side * 4.70, cy=cy, cz=deck_z - 0.52, mat_idx=1, rot_euler=(0.0, side * -0.25, 0.0), bevel=0.02, segs=1)
            add_beveled_box(bm, 0.36, 0.34, 0.52, cx=side * 4.50, cy=cy, cz=deck_z - 0.95, mat_idx=3, bevel=0.02, segs=1)

    obj = common.create_mesh_object("viaduct_span", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "viaduct_span.glb"), center_xy=True, ground=True, smooth_deg=44.0, uv_scale=0.35)


def build_viaduct_pier():
    common.reset_scene()
    bm = bmesh.new()
    # 0 stone_wet, 1 stone_moss, 2 stone_gothic, 3 stone_carved, 4 basalt_dark
    mats = ["stone_wet", "stone_moss", "stone_gothic", "stone_carved", "basalt_dark"]

    # Descends ~7m into the sea (total height ~8.2m: submerged/wave zone 0..4.5m, upper bridge pier 4.5..8.2m)
    # Massive stepped seabed footing & barnacle basalt apron (0..1.4m)
    add_beveled_box(bm, 11.4, 4.6, 0.85, cx=0.0, cy=0.0, cz=0.425, mat_idx=4, bevel=0.05, segs=1)
    add_beveled_box(bm, 10.6, 4.0, 1.30, cx=0.0, cy=0.0, cz=1.50, mat_idx=0, bevel=0.04, segs=1)

    # Cutwater prows at +-X ends to cleave tidal waves (0.4 .. 5.8m)
    for side in (-1, 1):
        prow_pts = [(0.0, -1.75), (side * 2.15, 0.0), (0.0, 1.75)]
        tmp = bmesh.new()
        verts_bot = [tmp.verts.new((x + side * 4.4, y, 0.6)) for x, y in prow_pts]
        verts_top = [tmp.verts.new((x * 0.72 + side * 4.1, y * 0.78, 5.6)) for x, y in prow_pts]
        tmp.faces.new(list(reversed(verts_bot)))
        tmp.faces.new(verts_top)
        for i in range(3):
            j = (i + 1) % 3
            tmp.faces.new((verts_bot[i], verts_bot[j], verts_top[j], verts_top[i]))
        bmesh.ops.recalc_face_normals(tmp, faces=tmp.faces)
        bmesh.ops.bevel(tmp, geom=list(tmp.edges), offset=0.04, segments=1, affect="EDGES", clamp_overlap=True)
        _merge_bmesh(bm, tmp, mat_idx=0)
        # Sloped cutwater cap stone
        add_beveled_box(bm, 1.65, 2.35, 0.55, cx=side * 4.45, cy=0.0, cz=5.75, mat_idx=3, rot_euler=(0.0, side * 0.32, 0.0), bevel=0.03)

    # Lower wet pier shaft (2.15 .. 3.85m)
    add_beveled_box(bm, 9.4, 3.4, 1.70, cx=0.0, cy=0.0, cz=3.00, mat_idx=0, bevel=0.035, segs=1)
    # Waterline algae / moss belt (3.85 .. 5.35m)
    add_beveled_box(bm, 9.1, 3.2, 1.50, cx=0.0, cy=0.0, cz=4.60, mat_idx=1, bevel=0.03, segs=1)
    # Upper Gothic ashlar pier body (5.35 .. 7.60m) with twin buttress pilasters & relieving arches on +-Y sides
    add_beveled_box(bm, 8.8, 2.95, 2.25, cx=0.0, cy=0.0, cz=6.475, mat_idx=2, bevel=0.03, segs=1)
    for bx in (-3.2, -1.05, 1.05, 3.2):
        add_beveled_box(bm, 0.85, 3.42, 2.40, cx=bx, cy=0.0, cz=6.35, mat_idx=2, bevel=0.025, segs=1)
        add_beveled_box(bm, 0.96, 3.55, 0.24, cx=bx, cy=0.0, cz=5.12, mat_idx=3, bevel=0.02, segs=1)
    # Pointed Gothic relieving arch moldings across front/back faces
    for arch_x in (-2.12, 0.0, 2.12):
        add_pointed_arch_rib(bm, half_span=0.88, spring_z=5.65, apex_z=7.25, rib_w=0.22, depth_y=3.26, segs=6, cx=arch_x, cy=0.0, mat_idx=3, bevel=0.015)

    # Heavy beveled pier capital slab (7.60 .. 8.15m)
    add_beveled_box(bm, 9.8, 3.65, 0.55, cx=0.0, cy=0.0, cz=7.875, mat_idx=3, bevel=0.035, segs=2)

    obj = common.create_mesh_object("viaduct_pier", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "viaduct_pier.glb"), center_xy=True, ground=True, smooth_deg=44.0, uv_scale=0.35)


def build_grand_stairs():
    common.reset_scene()
    bm = bmesh.new()
    # 0 stone_gothic, 1 stone_carved, 2 stone_wet, 3 stone_moss
    mats = ["stone_gothic", "stone_carved", "stone_wet", "stone_moss"]

    # 10m wide (x: [-5, 5]), 6m long (y: [-3, +3]), 1.6m tall rising toward +Y_blender (-Z_gltf)
    # Clear stairs width 8.8m ([-4.4, 4.4]), flanked by stepped Gothic cheek walls ([+-4.4, +-5.0])
    num_steps = 10
    step_d = 6.0 / num_steps  # 0.60m
    step_h = 1.6 / num_steps  # 0.16m

    for i in range(num_steps):
        cy = -3.0 + (i + 0.5) * step_d
        top_z = (i + 1) * step_h
        mat_step = 2 if i < 2 else (3 if i == 2 else 0)
        # Solid step riser block from z=0 up to top_z - 0.06
        if top_z > 0.08:
            add_beveled_box(bm, 8.85, step_d + 0.02, top_z - 0.04, cx=0.0, cy=cy, cz=(top_z - 0.04) * 0.5, mat_idx=mat_step, bevel=0.015, segs=1)
        # Bullnose carved stone tread nosing on top of every step
        add_beveled_box(bm, 8.90, step_d + 0.04, 0.07, cx=0.0, cy=cy - 0.01, cz=top_z - 0.035, mat_idx=1, bevel=0.02, segs=2)

    # Flanking stepped Gothic cheek walls (x = +-4.70, width 0.60m each -> total width 10.0m)
    for side in (-1, 1):
        cx = side * 4.70
        # 3 stepped wall tiers ascending from courtyard toward viaduct
        tiers = [
            (-2.10, 1.80, 0.95, 2),
            (-0.15, 2.10, 1.45, 0),
            (1.95, 2.10, 2.05, 0),
        ]
        for cy, ly, tz, m_idx in tiers:
            add_beveled_box(bm, 0.60, ly, tz, cx=cx, cy=cy, cz=tz * 0.5, mat_idx=m_idx, bevel=0.025, segs=1)
            add_beveled_box(bm, 0.70, ly + 0.08, 0.14, cx=cx, cy=cy, cz=tz + 0.07, mat_idx=1, bevel=0.025, segs=2)
        # Bottom & top newel piers with beveled pyramidal finial caps
        for py, pz in [(-2.70, 1.35), (2.70, 2.45)]:
            add_beveled_box(bm, 0.78, 0.78, pz, cx=cx, cy=py, cz=pz * 0.5, mat_idx=0, bevel=0.025, segs=1)
            add_polygon_column(bm, 0.48, 0.05, 0.36, sides=4, cx=cx, cy=py, cz=pz + 0.18, mat_idx=1, bevel=0.02, rot_euler=(0, 0, math.pi * 0.25))

    obj = common.create_mesh_object("grand_stairs", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "grand_stairs.glb"), center_xy=True, ground=True, smooth_deg=44.0, uv_scale=0.42)


def build_seawall_parapet():
    common.reset_scene()
    bm = bmesh.new()
    # 0 stone_gothic, 1 stone_carved, 2 stone_wet, 3 stone_moss
    mats = ["stone_gothic", "stone_carved", "stone_wet", "stone_moss"]

    # 4m long (x: [-2, 2]), waist-high (~1.38m tall), bevelled coping & lancet cutouts
    # Damp stepped base plinth (0..0.30m)
    add_beveled_box(bm, 4.00, 0.68, 0.28, cx=0.0, cy=0.0, cz=0.14, mat_idx=2, bevel=0.025, segs=1)
    add_beveled_box(bm, 3.98, 0.58, 0.20, cx=0.0, cy=0.0, cz=0.38, mat_idx=3, bevel=0.02, segs=1)

    # Pierced arcade wall section (0.48..1.05m) formed by 5 masonry piers & 4 pointed lancet cutouts
    pier_xs = [-1.82, -0.91, 0.0, 0.91, 1.82]
    for px in pier_xs:
        w = 0.36 if abs(px) > 1.5 else 0.30
        add_beveled_box(bm, w, 0.50, 0.58, cx=px, cy=0.0, cz=0.77, mat_idx=0, bevel=0.02, segs=1)
    # Pointed lancet arches bridging between the 5 piers (leaving open lancet cutouts underneath!)
    for bay_x in (-1.365, -0.455, 0.455, 1.365):
        add_pointed_arch_rib(bm, half_span=0.34, spring_z=0.68, apex_z=1.04, rib_w=0.14, depth_y=0.46, segs=6, cx=bay_x, cy=0.0, mat_idx=1, bevel=0.015)

    # Continuous molded coping cornice beam (1.02 .. 1.16m)
    add_beveled_box(bm, 4.02, 0.60, 0.14, cx=0.0, cy=0.0, cz=1.09, mat_idx=1, bevel=0.025, segs=2)

    # 3 crenellated merlons with sloped beveled coping caps (1.16 .. 1.44m)
    for mx in (-1.40, 0.0, 1.40):
        add_beveled_box(bm, 0.84, 0.52, 0.22, cx=mx, cy=0.0, cz=1.27, mat_idx=0, bevel=0.02, segs=1)
        add_beveled_box(bm, 0.92, 0.60, 0.10, cx=mx, cy=0.0, cz=1.42, mat_idx=1, bevel=0.025, segs=2)

    obj = common.create_mesh_object("seawall_parapet", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "seawall_parapet.glb"), center_xy=True, ground=True, smooth_deg=44.0, uv_scale=0.55)


def build_sea_stack():
    common.reset_scene()
    bm = bmesh.new()
    # 0 basalt_dark, 1 stone_wet, 2 stone_moss
    mats = ["basalt_dark", "stone_wet", "stone_moss"]

    # Tall dramatic jagged coastal basalt spire ~12m tall
    # Wet wave-battered base shelf (0 .. 3.5m)
    common.add_fractured_rock(bm, 3.10, 2.75, 1.85, seed=701, subdivs=2, cx=0.0, cy=0.0, cz=1.65, mat_idx=1, sharp=0.32)
    common.add_fractured_rock(bm, 2.35, 2.10, 1.65, seed=702, subdivs=2, cx=-0.75, cy=0.60, cz=2.10, mat_idx=1, sharp=0.30)

    # Main central basalt spire tiers rising to ~12.2m
    spire_tiers = [
        (2.15, 1.85, 2.45, 0.05, -0.05, 4.2, 0, 703, (0.04, -0.06, 0.2)),
        (1.65, 1.40, 2.55, 0.18, 0.08, 6.8, 0, 704, (-0.06, 0.08, 0.6)),
        (1.15, 0.95, 2.45, 0.28, 0.14, 9.2, 0, 705, (0.08, -0.10, 1.1)),
        (0.65, 0.52, 1.95, 0.35, 0.18, 11.1, 0, 706, (-0.05, 0.12, 1.6)),
    ]
    for rx, ry, rz, cx, cy, cz, m_idx, sd, rot in spire_tiers:
        tmp = bmesh.new()
        common.add_fractured_rock(tmp, rx, ry, rz, seed=sd, subdivs=2, cx=0.0, cy=0.0, cz=0.0, mat_idx=m_idx, sharp=0.34)
        _merge_bmesh(bm, tmp, mat_idx=m_idx, matrix=Matrix.Translation((cx, cy, cz)) @ Euler(rot, "XYZ").to_matrix().to_4x4())

    # Flanking jagged basalt needles & mossy sea-ledge outcrops
    needles = [
        (0.95, 0.85, 3.10, -1.55, -0.85, 4.10, 0, 710, (0.14, -0.22, 0.4)),
        (0.82, 0.72, 2.65, 1.65, -0.65, 3.85, 0, 711, (-0.12, 0.24, 1.2)),
        (0.75, 0.68, 2.40, 0.45, 1.55, 3.65, 2, 712, (0.20, 0.10, 2.1)),
        (0.55, 0.50, 1.85, -1.15, 1.10, 5.45, 2, 713, (-0.18, -0.15, 0.9)),
    ]
    for rx, ry, rz, cx, cy, cz, m_idx, sd, rot in needles:
        tmp = bmesh.new()
        common.add_fractured_rock(tmp, rx, ry, rz, seed=sd, subdivs=2, cx=0.0, cy=0.0, cz=0.0, mat_idx=m_idx, sharp=0.35)
        _merge_bmesh(bm, tmp, mat_idx=m_idx, matrix=Matrix.Translation((cx, cy, cz)) @ Euler(rot, "XYZ").to_matrix().to_4x4())

    obj = common.create_mesh_object("sea_stack", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "sea_stack.glb"), center_xy=True, ground=True, smooth_deg=22.0, uv_scale=0.30)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    builders = [
        ("cathedral_arch", build_cathedral_arch),
        ("flying_buttress", build_flying_buttress),
        ("rose_window", build_rose_window),
        ("vault_rib_bay", build_vault_rib_bay),
        ("weeping_angel", build_weeping_angel),
        ("pillar_intact", build_pillar_intact),
        ("pillar_cracked", build_pillar_cracked),
        ("pillar_stump", build_pillar_stump),
        ("debris_stone_a/b/c", build_debris_chunks),
        ("portcullis_frame", build_portcullis_frame),
        ("portcullis_gate", build_portcullis_gate),
        ("viaduct_span", build_viaduct_span),
        ("viaduct_pier", build_viaduct_pier),
        ("grand_stairs", build_grand_stairs),
        ("seawall_parapet", build_seawall_parapet),
        ("sea_stack", build_sea_stack),
    ]
    for label, fn in builders:
        print(f"[build_arch] Building {label}...")
        fn()
    print("[build_arch] All 18 architectural GLBs exported successfully.")


if __name__ == "__main__":
    main()
