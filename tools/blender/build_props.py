"""Procedural Gothic/Marine Prop Asset Builder for Vesper Tide.

Generates all 14 prop GLBs under games/vesper-tide/assets/props/ using
headless Blender 4.x (`blender --background --python tools/blender/build_props.py`).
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
OUT_DIR = os.path.join(REPO_ROOT, "games", "vesper-tide", "assets", "props")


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
            nf.material_index = f.material_index if mat_idx is None else mat_idx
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
    bevel=0.018,
    segs=1,
):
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
    bevel=0.015,
    segs=1,
    rot_euler=None,
):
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
                offset=min(bevel, h * 0.22, max(1e-4, min(r1, r2)) * 0.22),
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
    segs=8,
    mat_idx=0,
    cap_ends=True,
    closed=False,
    aspect_y=1.0,
):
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
            n_vec = prev_n - t * prev_n.dot(t)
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
        bm.faces.new(list(reversed(rings[0]))).material_index = mat_idx
        bm.faces.new(rings[-1]).material_index = mat_idx


def add_sculpted_flame(bm, radius, height, cx=0.0, cy=0.0, cz=0.0, mat_idx=0, tongues=4, seed=1):
    """Build a faceted ember core & curving flame tongues."""
    rng = random.Random(seed)
    common.add_fractured_rock(bm, radius * 0.85, radius * 0.85, radius * 0.45, seed=seed, subdivs=1, cx=cx, cy=cy, cz=cz + radius * 0.25, mat_idx=mat_idx, sharp=0.28)
    # Central main flame tongue
    pts_main = []
    rads_main = []
    for k in range(5):
        tk = k / 4.0
        pts_main.append((cx + 0.06 * radius * math.sin(tk * 3.5), cy + 0.05 * radius * math.cos(tk * 3.0), cz + tk * height))
        rads_main.append(max(0.008, radius * 0.42 * (1.0 - tk * 0.88)))
    add_loft_tube(bm, pts_main, rads_main, segs=6, mat_idx=mat_idx, cap_ends=True)

    # Outer licking flame tongues
    for i in range(tongues):
        a = 2.0 * math.pi * i / tongues + rng.uniform(-0.2, 0.2)
        h_i = height * rng.uniform(0.58, 0.82)
        pts = []
        rads = []
        for k in range(4):
            tk = k / 3.0
            r_off = radius * (0.45 - 0.30 * tk)
            pts.append((cx + r_off * math.cos(a + tk * 0.4), cy + r_off * math.sin(a + tk * 0.4), cz + 0.05 * height + tk * h_i))
            rads.append(max(0.006, radius * 0.26 * (1.0 - tk * 0.88)))
        add_loft_tube(bm, pts, rads, segs=5, mat_idx=mat_idx, cap_ends=True)


# ---------------------------------------------------------------------------
# 14 Prop Assets
# ---------------------------------------------------------------------------


def build_brazier_sanctuary():
    common.reset_scene()
    bm = bmesh.new()
    # 0 stone_wet, 1 stone_gothic, 2 stone_carved, 3 iron_forged, 4 bronze_gilt, 5 flame_blue
    mats = ["stone_wet", "stone_gothic", "stone_carved", "iron_forged", "bronze_gilt", "flame_blue"]

    # 1.9m tall octagonal stepped stone altar plinth + claw iron basin + flame_blue ember core
    # Stepped octagonal plinth (0.0 .. 1.05m)
    add_polygon_column(bm, 0.96, 0.90, 0.26, sides=8, cx=0.0, cy=0.0, cz=0.13, mat_idx=0, bevel=0.025, segs=2)
    add_polygon_column(bm, 0.82, 0.76, 0.24, sides=8, cx=0.0, cy=0.0, cz=0.38, mat_idx=1, bevel=0.02, segs=1)
    add_polygon_column(bm, 0.62, 0.56, 0.42, sides=8, cx=0.0, cy=0.0, cz=0.71, mat_idx=1, bevel=0.02, segs=1)
    # Recessed gothic altar ribs around plinth body
    for i in range(8):
        a = 2.0 * math.pi * i / 8.0 + math.pi / 8.0
        add_beveled_box(bm, 0.11, 0.11, 0.40, cx=math.cos(a) * 0.58, cy=math.sin(a) * 0.58, cz=0.71, mat_idx=2, rot_euler=(0, 0, a), bevel=0.015)
    # Molded altar cornice table (0.92 .. 1.08m)
    add_polygon_column(bm, 0.64, 0.74, 0.16, sides=8, cx=0.0, cy=0.0, cz=1.00, mat_idx=2, bevel=0.02, segs=2)

    # 4 carved wrought-iron claw legs gripping cornice and cradling the basin (1.06 .. 1.48m)
    for i in range(4):
        a = math.pi * 0.25 + i * math.pi * 0.5
        ca, sa = math.cos(a), math.sin(a)
        pts = [
            (0.56 * ca, 0.56 * sa, 1.08),
            (0.70 * ca, 0.70 * sa, 1.24),
            (0.66 * ca, 0.66 * sa, 1.44),
            (0.52 * ca, 0.52 * sa, 1.50),
        ]
        add_loft_tube(bm, pts, [0.06, 0.055, 0.048, 0.04], segs=6, mat_idx=3, cap_ends=True)

    # Fluted iron fire bowl (1.16 .. 1.52m) via lathe profile
    bowl_prof = [
        (0.18, 1.15),
        (0.38, 1.20),
        (0.56, 1.32),
        (0.64, 1.46),
        (0.68, 1.51),
        (0.58, 1.51),
        (0.50, 1.36),
        (0.24, 1.24),
    ]
    common.add_lathe(bm, bowl_prof, segs=16, cx=0.0, cy=0.0, cz=0.0, mat_idx=3, close_top=False, close_bottom=True)
    # Bronze gilt relief ring & rivets around basin rim
    ring_pts = [(0.66 * math.cos(2 * math.pi * k / 16), 0.66 * math.sin(2 * math.pi * k / 16), 1.46) for k in range(16)]
    add_loft_tube(bm, ring_pts, 0.036, segs=6, mat_idx=4, cap_ends=False, closed=True)

    # Glowing flame_blue ember core & tongues peaking at exact ~1.90m
    add_sculpted_flame(bm, 0.42, 0.54, cx=0.0, cy=0.0, cz=1.36, mat_idx=5, tongues=5, seed=11)

    obj = common.create_mesh_object("brazier_sanctuary", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "brazier_sanctuary.glb"), center_xy=True, ground=True, smooth_deg=44.0, uv_scale=0.8)


def build_brazier_wall():
    common.reset_scene()
    bm = bmesh.new()
    # 0 iron_forged, 1 bronze_gilt, 2 flame_gold
    mats = ["iron_forged", "bronze_gilt", "flame_gold"]

    # Wall backplate at Y=0, bracket extending forward toward -Y (+Z_gltf)
    # Gothic shield backplate
    add_beveled_box(bm, 0.28, 0.05, 0.62, cx=0.0, cy=-0.025, cz=0.0, mat_idx=0, bevel=0.015, segs=1)
    add_polygon_column(bm, 0.16, 0.04, 0.18, sides=4, cx=0.0, cy=-0.025, cz=0.36, mat_idx=0, bevel=0.01, rot_euler=(0, 0, math.pi * 0.25))
    add_polygon_column(bm, 0.04, 0.14, 0.20, sides=4, cx=0.0, cy=-0.025, cz=-0.36, mat_idx=0, bevel=0.01, rot_euler=(0, 0, math.pi * 0.25))
    for bz in (-0.20, 0.20):
        common.add_sphere(bm, 0.028, 0.028, 0.028, segs=8, rings=4, cx=0.0, cy=-0.05, cz=bz, mat_idx=1)

    # Curved scroll iron bracket arm jutting forward to y = -0.48
    arm_pts = [(0.0, -0.04, -0.22), (0.0, -0.20, -0.10), (0.0, -0.44, 0.06), (0.0, -0.48, 0.14)]
    add_loft_tube(bm, arm_pts, [0.036, 0.032, 0.030, 0.038], segs=6, mat_idx=0, cap_ends=True)
    # Upper diagonal tension rod
    add_loft_tube(bm, [(0.0, -0.04, 0.22), (0.0, -0.42, 0.12)], 0.022, segs=6, mat_idx=0, cap_ends=True)

    # Fluted scalloped sconce bowl centered at (0, -0.48, 0.14)
    bowl_prof = [
        (0.06, 0.06),
        (0.18, 0.14),
        (0.26, 0.24),
        (0.28, 0.28),
        (0.22, 0.28),
        (0.14, 0.18),
    ]
    common.add_lathe(bm, bowl_prof, segs=12, cx=0.0, cy=-0.48, cz=0.06, mat_idx=0, close_top=False, close_bottom=True)
    ring_pts = [(0.27 * math.cos(2 * math.pi * k / 12), -0.48 + 0.27 * math.sin(2 * math.pi * k / 12), 0.30) for k in range(12)]
    add_loft_tube(bm, ring_pts, 0.02, segs=5, mat_idx=1, cap_ends=False, closed=True)

    # Glowing ember mound + flame
    add_sculpted_flame(bm, 0.19, 0.30, cx=0.0, cy=-0.48, cz=0.22, mat_idx=2, tongues=3, seed=22)

    obj = common.create_mesh_object("brazier_wall", bm, mats)
    # Wall-mounted: keep centered around Y=0 backplate & Z=0 bracket height
    common.ground_and_export(obj, os.path.join(OUT_DIR, "brazier_wall.glb"), center_xy=False, ground=False, floor_boost=False, smooth_deg=44.0, uv_scale=1.2)


def build_sanctuary_bell():
    common.reset_scene()
    bm = bmesh.new()
    # 0 bronze_gilt, 1 wood_wet, 2 iron_forged
    mats = ["bronze_gilt", "wood_wet", "iron_forged"]

    # 3.2m tall hanging gothic bronze bell: timber yoke centered at z=0 (top ~+0.32, bottom clapper ~-2.88)
    # Heavy timber headstock yoke beam (2.7m wide)
    add_beveled_box(bm, 2.70, 0.50, 0.46, cx=0.0, cy=0.0, cz=0.05, mat_idx=1, bevel=0.03, segs=1)
    add_beveled_box(bm, 1.55, 0.58, 0.34, cx=0.0, cy=0.0, cz=-0.20, mat_idx=1, bevel=0.025, segs=1)
    # Iron gudgeon axle pins & strap bindings
    for side in (-1, 1):
        common.add_cylinder(bm, 0.11, 0.11, 0.32, segs=10, cx=side * 1.46, cy=0.0, cz=0.05, mat_idx=2, rot_euler=(0, math.pi * 0.5, 0))
    for bx in (-0.95, -0.45, 0.45, 0.95):
        add_beveled_box(bm, 0.12, 0.56, 0.52, cx=bx, cy=0.0, cz=0.05, mat_idx=2, bevel=0.015)

    # 6 sculpted arched bronze crown loops (canons) from bell head (-0.75) up to yoke (-0.22)
    for i in range(6):
        a = 2.0 * math.pi * i / 6.0
        pts = [
            (0.28 * math.cos(a), 0.28 * math.sin(a), -0.78),
            (0.42 * math.cos(a), 0.42 * math.sin(a), -0.48),
            (0.24 * math.cos(a), 0.24 * math.sin(a), -0.24),
        ]
        add_loft_tube(bm, pts, 0.065, segs=6, mat_idx=0, cap_ends=True)

    # Lathed Gothic bronze bell shell with outer waist, flared sound-bow, and hollow interior cavity
    bell_prof = [
        (0.05, -0.76),
        (0.46, -0.78),
        (0.56, -0.92),
        (0.60, -1.35),
        (0.68, -1.85),
        (0.84, -2.28),
        (1.06, -2.56),
        (1.12, -2.66),
        (0.96, -2.66),
        (0.88, -2.52),
        (0.70, -2.18),
        (0.56, -1.78),
        (0.48, -1.32),
        (0.40, -0.96),
        (0.05, -0.92),
    ]
    common.add_lathe(bm, bell_prof, segs=24, cx=0.0, cy=0.0, cz=0.0, mat_idx=0, close_top=True, close_bottom=True)

    # Raised relief rings & Gothic boss medallions around waist and sound-bow
    for rz, rad in [(-1.05, 0.58), (-1.45, 0.63), (-2.30, 0.87), (-2.52, 1.03)]:
        pts = [(rad * math.cos(2 * math.pi * k / 24), rad * math.sin(2 * math.pi * k / 24), rz) for k in range(24)]
        add_loft_tube(bm, pts, 0.032, segs=6, mat_idx=0, cap_ends=False, closed=True)
    for k in range(8):
        a = 2.0 * math.pi * k / 8.0
        common.add_sphere(bm, 0.06, 0.06, 0.06, segs=8, rings=5, cx=0.66 * math.cos(a), cy=0.66 * math.sin(a), cz=-1.75, mat_idx=2)

    # Heavy forged iron clapper rod & striker ball hanging visibly inside/below bell mouth (-2.88m)
    common.add_cylinder(bm, 0.045, 0.045, 1.85, segs=8, cx=0.0, cy=0.0, cz=-1.82, mat_idx=2)
    common.add_sphere(bm, 0.19, 0.19, 0.22, segs=12, rings=8, cx=0.0, cy=0.0, cz=-2.62, mat_idx=2)
    add_polygon_column(bm, 0.09, 0.03, 0.22, sides=6, cx=0.0, cy=0.0, cz=-2.82, mat_idx=2, bevel=0.01)

    obj = common.create_mesh_object("sanctuary_bell", bm, mats)
    # Total height 3.2m: yoke at z=0, bottom at z=-2.92, top at z=+0.28
    common.ground_and_export(obj, os.path.join(OUT_DIR, "sanctuary_bell.glb"), center_xy=True, ground=False, floor_boost=False, smooth_deg=48.0, uv_scale=0.6)


def build_chandelier_iron():
    common.reset_scene()
    bm = bmesh.new()
    # 0 iron_forged, 1 bronze_gilt, 2 marble_pale, 3 flame_gold
    mats = ["iron_forged", "bronze_gilt", "marble_pale", "flame_gold"]

    # Hanging ring chandelier: ceiling hook at z=0.0, main ring at z=-2.10m, radius 1.25m
    # Ceiling rose & interlocking iron suspension chain (z=0.0 .. -1.15m)
    add_polygon_column(bm, 0.22, 0.14, 0.10, sides=8, cx=0.0, cy=0.0, cz=-0.05, mat_idx=0, bevel=0.015)
    for k in range(7):
        lz = -0.16 - k * 0.145
        rot_z = (math.pi * 0.5) if (k % 2 == 1) else 0.0
        add_beveled_box(bm, 0.07, 0.03, 0.18, cx=0.0, cy=0.0, cz=lz, mat_idx=0, rot_euler=(0, 0, rot_z), bevel=0.008)

    # Central iron ring hub at z=-1.18m
    hub_pts = [(0.18 * math.cos(2 * math.pi * k / 12), 0.18 * math.sin(2 * math.pi * k / 12), -1.18) for k in range(12)]
    add_loft_tube(bm, hub_pts, 0.035, segs=5, mat_idx=1, cap_ends=False, closed=True)

    # 4 angled chain stays down to main ring + internal cross-spokes
    ring_r = 1.25
    ring_z = -2.10
    for i in range(4):
        a = math.pi * 0.25 + i * math.pi * 0.5
        ca, sa = math.cos(a), math.sin(a)
        add_loft_tube(bm, [(0.16 * ca, 0.16 * sa, -1.18), (ring_r * ca, ring_r * sa, ring_z)], 0.024, segs=5, mat_idx=0, cap_ends=True)
        add_loft_tube(bm, [(0.0, 0.0, ring_z), (ring_r * ca, ring_r * sa, ring_z)], 0.026, segs=5, mat_idx=0, cap_ends=True)

    # Heavy Gothic wrought-iron ring hoop + lower gilt trim ring
    main_pts = [(ring_r * math.cos(2 * math.pi * k / 24), ring_r * math.sin(2 * math.pi * k / 24), ring_z) for k in range(24)]
    add_loft_tube(bm, main_pts, 0.055, segs=6, mat_idx=0, cap_ends=False, closed=True, aspect_y=1.6)
    trim_pts = [((ring_r + 0.02) * math.cos(2 * math.pi * k / 24), (ring_r + 0.02) * math.sin(2 * math.pi * k / 24), ring_z - 0.05) for k in range(24)]
    add_loft_tube(bm, trim_pts, 0.020, segs=5, mat_idx=1, cap_ends=False, closed=True)

    # 8 fluted candle cups + pillar candles + glowing gold flames
    for i in range(8):
        a = 2.0 * math.pi * i / 8.0
        cx, cy = ring_r * math.cos(a), ring_r * math.sin(a)
        add_polygon_column(bm, 0.06, 0.12, 0.06, sides=8, cx=cx, cy=cy, cz=ring_z + 0.06, mat_idx=0, bevel=0.008)
        add_polygon_column(bm, 0.11, 0.11, 0.025, sides=8, cx=cx, cy=cy, cz=ring_z + 0.10, mat_idx=1, bevel=0.006)
        common.add_cylinder(bm, 0.042, 0.038, 0.20, segs=8, cx=cx, cy=cy, cz=ring_z + 0.21, mat_idx=2)
        add_sculpted_flame(bm, 0.045, 0.12, cx=cx, cy=cy, cz=ring_z + 0.30, mat_idx=3, tongues=2, seed=40 + i)

    obj = common.create_mesh_object("chandelier_iron", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "chandelier_iron.glb"), center_xy=True, ground=False, floor_boost=False, smooth_deg=44.0, uv_scale=0.9)


def build_reliquary_urn():
    common.reset_scene()
    bm = bmesh.new()
    # 0 stone_gothic, 1 stone_carved, 2 bronze_gilt
    mats = ["stone_gothic", "stone_carved", "bronze_gilt"]

    # 0.95m tall ornate bronze-banded stone funerary amphora
    # Stepped carved foot (0.0 .. 0.16m)
    add_polygon_column(bm, 0.22, 0.18, 0.08, sides=12, cx=0.0, cy=0.0, cz=0.04, mat_idx=1, bevel=0.015)
    add_polygon_column(bm, 0.16, 0.13, 0.08, sides=12, cx=0.0, cy=0.0, cz=0.12, mat_idx=1, bevel=0.012)

    # Lathed ovoid amphora vessel (0.14 .. 0.78m)
    urn_prof = [
        (0.13, 0.14),
        (0.20, 0.24),
        (0.28, 0.40),
        (0.29, 0.52),
        (0.24, 0.64),
        (0.14, 0.72),
        (0.16, 0.78),
        (0.12, 0.78),
        (0.11, 0.70),
    ]
    common.add_lathe(bm, urn_prof, segs=18, cx=0.0, cy=0.0, cz=0.0, mat_idx=0, close_top=True, close_bottom=True)

    # Conical lid & Gothic finial spirelet reaching exact 0.95m
    add_polygon_column(bm, 0.18, 0.05, 0.12, sides=12, cx=0.0, cy=0.0, cz=0.83, mat_idx=1, bevel=0.01)
    add_polygon_column(bm, 0.045, 0.01, 0.08, sides=8, cx=0.0, cy=0.0, cz=0.91, mat_idx=2, bevel=0.005)

    # 2 ornate bronze_gilt bands & twin S-scroll amphora handles
    for bz, br in [(0.38, 0.285), (0.58, 0.275)]:
        pts = [(br * math.cos(2 * math.pi * k / 18), br * math.sin(2 * math.pi * k / 18), bz) for k in range(18)]
        add_loft_tube(bm, pts, 0.022, segs=6, mat_idx=2, cap_ends=False, closed=True)
    for side in (-1, 1):
        h_pts = [
            (side * 0.15, 0.0, 0.72),
            (side * 0.30, 0.0, 0.75),
            (side * 0.36, 0.0, 0.62),
            (side * 0.28, 0.0, 0.44),
        ]
        add_loft_tube(bm, h_pts, 0.026, segs=6, mat_idx=2, cap_ends=True)

    obj = common.create_mesh_object("reliquary_urn", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "reliquary_urn.glb"), center_xy=True, ground=True, smooth_deg=48.0, uv_scale=1.6)


def build_urn_shard():
    common.reset_scene()
    bm = bmesh.new()
    # 0 stone_gothic, 1 stone_carved, 2 bronze_gilt
    mats = ["stone_gothic", "stone_carved", "bronze_gilt"]

    # Curved broken amphora wall shard ~0.25m across with solid inner/outer thickness & bronze strip
    rows, cols = 4, 5
    outer_v = []
    inner_v = []
    thickness = 0.028
    for r in range(rows):
        tr = r / (rows - 1)
        ang_span = 0.95 - 0.35 * abs(tr - 0.4)
        rad = 0.22 + 0.05 * math.sin(tr * math.pi)
        z = tr * 0.20
        o_row = []
        i_row = []
        for c in range(cols):
            tc = c / (cols - 1) - 0.5
            a = tc * ang_span + 0.08 * math.sin(tr * 5.0)
            jag_z = z + 0.02 * math.cos(tc * 7.0) * (1.0 if r in (0, rows - 1) else 0.0)
            o_row.append(bm.verts.new((rad * math.cos(a), rad * math.sin(a), jag_z)))
            i_row.append(bm.verts.new(((rad - thickness) * math.cos(a), (rad - thickness) * math.sin(a), jag_z)))
        outer_v.append(o_row)
        inner_v.append(i_row)

    for r in range(rows - 1):
        for c in range(cols - 1):
            f_out = bm.faces.new((outer_v[r][c], outer_v[r][c + 1], outer_v[r + 1][c + 1], outer_v[r + 1][c]))
            f_out.material_index = 0
            f_in = bm.faces.new((inner_v[r][c], inner_v[r + 1][c], inner_v[r + 1][c + 1], inner_v[r][c + 1]))
            f_in.material_index = 1
    # Stitch rim edges
    for c in range(cols - 1):
        bm.faces.new((outer_v[0][c], inner_v[0][c], inner_v[0][c + 1], outer_v[0][c + 1])).material_index = 1
        bm.faces.new((outer_v[-1][c], outer_v[-1][c + 1], inner_v[-1][c + 1], inner_v[-1][c])).material_index = 1
    for r in range(rows - 1):
        bm.faces.new((outer_v[r][0], outer_v[r + 1][0], inner_v[r + 1][0], inner_v[r][0])).material_index = 1
        bm.faces.new((outer_v[r][-1], inner_v[r][-1], inner_v[r + 1][-1], outer_v[r + 1][-1])).material_index = 1

    # Partial curved bronze band strip clinging to outer shard
    b_pts = [(0.265 * math.cos(t), 0.265 * math.sin(t), 0.11) for t in (-0.32, -0.10, 0.12, 0.30)]
    add_loft_tube(bm, b_pts, 0.015, segs=5, mat_idx=2, cap_ends=True)

    obj = common.create_mesh_object("urn_shard", bm, mats)
    # Tilt so shard lies naturally on ground
    obj.rotation_euler = Euler((1.15, 0.25, 0.4), "XYZ")
    bpy.context.view_layer.update()
    bmesh_tmp = bmesh.new()
    bmesh_tmp.from_mesh(obj.data)
    bmesh.ops.transform(bmesh_tmp, matrix=obj.matrix_world, verts=bmesh_tmp.verts)
    bmesh_tmp.to_mesh(obj.data)
    bmesh_tmp.free()
    obj.rotation_euler = Euler((0, 0, 0), "XYZ")
    common.ground_and_export(obj, os.path.join(OUT_DIR, "urn_shard.glb"), center_xy=True, ground=True, floor_boost=False, smooth_deg=28.0, uv_scale=2.0)


def build_shipwreck_skiff():
    common.reset_scene()
    bm = bmesh.new()
    # 0 wood_wet, 1 iron_forged, 2 cloth_crimson
    mats = ["wood_wet", "iron_forged", "cloth_crimson"]

    # 4.6m curved wooden hull (along X: [-2.30, +2.30]), internal keel & ribs, broken crooked mast & oar bench
    stations_x = [-2.30, -1.95, -1.35, -0.60, 0.25, 1.10, 1.80, 2.30]
    beams = [0.06, 0.36, 0.66, 0.82, 0.84, 0.72, 0.50, 0.34]
    keel_zs = [0.42, 0.16, 0.04, 0.00, 0.00, 0.04, 0.14, 0.28]
    sheer_zs = [0.98, 0.82, 0.72, 0.68, 0.68, 0.72, 0.80, 0.90]
    plank_t = 0.055

    outer_rings = []
    inner_rings = []
    for sx, half_b, kz, sz in zip(stations_x, beams, keel_zs, sheer_zs):
        # 5 cross-section points from port gunwale -> port bilge -> keel -> starboard bilge -> starboard gunwale
        prof = [
            (-half_b, sz),
            (-half_b * 0.74, kz + (sz - kz) * 0.34),
            (0.0, kz),
            (half_b * 0.74, kz + (sz - kz) * 0.34),
            (half_b, sz),
        ]
        o_ring = []
        i_ring = []
        for idx, (py, pz) in enumerate(prof):
            o_ring.append(bm.verts.new((sx, py, pz)))
            in_y = py * 0.86 if abs(py) > 0.05 else 0.0
            in_z = pz + plank_t if idx != 0 and idx != 4 else pz - 0.01
            i_ring.append(bm.verts.new((sx, in_y, in_z)))
        outer_rings.append(o_ring)
        inner_rings.append(i_ring)

    for st in range(len(stations_x) - 1):
        for p in range(4):
            # Leave one damaged stove-in hull gap near starboard bow (st==4, p==3) for wrecked character
            if st == 4 and p == 3:
                continue
            bm.faces.new((outer_rings[st][p], outer_rings[st + 1][p], outer_rings[st + 1][p + 1], outer_rings[st][p + 1])).material_index = 0
            bm.faces.new((inner_rings[st][p], inner_rings[st][p + 1], inner_rings[st + 1][p + 1], inner_rings[st + 1][p])).material_index = 0
            # Gunwale top rim cap along outer edges (p=0 and p=3)
            if p == 0:
                bm.faces.new((outer_rings[st][0], inner_rings[st][0], inner_rings[st + 1][0], outer_rings[st + 1][0])).material_index = 0
            if p == 3:
                bm.faces.new((outer_rings[st][4], outer_rings[st + 1][4], inner_rings[st + 1][4], inner_rings[st][4])).material_index = 0
    # Stern transom plank & bow stem closure
    for p in range(4):
        bm.faces.new((outer_rings[-1][p], inner_rings[-1][p], inner_rings[-1][p + 1], outer_rings[-1][p + 1])).material_index = 0
        bm.faces.new((outer_rings[0][p], outer_rings[0][p + 1], inner_rings[0][p + 1], inner_rings[0][p])).material_index = 0

    # Internal wooden keel spine & 6 curved hull ribs
    keel_pts = [(sx, 0.0, kz + 0.07) for sx, kz in zip(stations_x[1:-1], keel_zs[1:-1])]
    add_loft_tube(bm, keel_pts, 0.065, segs=6, mat_idx=0, cap_ends=True)
    for sx, half_b, kz, sz in zip(stations_x[1:-1], beams[1:-1], keel_zs[1:-1], sheer_zs[1:-1]):
        rib_pts = [
            (sx, -half_b * 0.85, sz - 0.04),
            (sx, -half_b * 0.62, kz + (sz - kz) * 0.36),
            (sx, 0.0, kz + 0.08),
            (sx, half_b * 0.62, kz + (sz - kz) * 0.36),
            (sx, half_b * 0.85, sz - 0.04),
        ]
        add_loft_tube(bm, rib_pts, 0.036, segs=5, mat_idx=0, cap_ends=True)

    # 2 wooden thwart oar benches + iron oarlocks
    for bx, bw in [(-0.75, 1.38), (0.85, 1.32)]:
        add_beveled_box(bm, 0.32, bw, 0.06, cx=bx, cy=0.0, cz=0.56, mat_idx=0, bevel=0.012)
        for side in (-1, 1):
            add_beveled_box(bm, 0.07, 0.07, 0.09, cx=bx + 0.15, cy=side * (bw * 0.52), cz=0.73, mat_idx=1, bevel=0.008)

    # Broken crooked mast + iron mast collar + tattered crimson pennant
    add_polygon_column(bm, 0.09, 0.06, 1.65, sides=8, cx=-0.35, cy=0.04, cz=0.92, mat_idx=0, bevel=0.01, rot_euler=(0.14, -0.22, 0.20))
    add_polygon_column(bm, 0.10, 0.10, 0.10, sides=8, cx=-0.42, cy=0.00, cz=0.60, mat_idx=1, bevel=0.01, rot_euler=(0.14, -0.22, 0.20))
    # Broken crooked spar / yardarm
    add_polygon_column(bm, 0.055, 0.04, 1.35, sides=6, cx=-0.12, cy=-0.16, cz=1.45, mat_idx=0, bevel=0.008, rot_euler=(1.15, 0.35, 0.45))
    # Tattered crimson banner strip hanging from broken mast
    add_beveled_box(bm, 0.55, 0.025, 0.42, cx=-0.02, cy=-0.18, cz=1.28, mat_idx=2, rot_euler=(0.18, 0.25, -0.35), bevel=0.006)

    obj = common.create_mesh_object("shipwreck_skiff", bm, mats)
    # Slight shipwreck list angle (~9 deg roll) before grounding
    obj.rotation_euler = Euler((0.15, 0.04, 0.0), "XYZ")
    bpy.context.view_layer.update()
    bmesh_tmp = bmesh.new()
    bmesh_tmp.from_mesh(obj.data)
    bmesh.ops.transform(bmesh_tmp, matrix=obj.matrix_world, verts=bmesh_tmp.verts)
    bmesh_tmp.to_mesh(obj.data)
    bmesh_tmp.free()
    obj.rotation_euler = Euler((0, 0, 0), "XYZ")
    common.ground_and_export(obj, os.path.join(OUT_DIR, "shipwreck_skiff.glb"), center_xy=True, ground=True, smooth_deg=38.0, uv_scale=0.65)


def build_gargoyle_perch():
    common.reset_scene()
    bm = bmesh.new()
    # 0 stone_gothic, 1 stone_carved, 2 stone_moss
    mats = ["stone_gothic", "stone_carved", "stone_moss"]

    # Molded Gothic stone corbel perch block (0.0 .. 0.62m)
    add_beveled_box(bm, 0.72, 0.88, 0.22, cx=0.0, cy=0.04, cz=0.11, mat_idx=2, bevel=0.025, segs=1)
    add_beveled_box(bm, 0.82, 0.96, 0.24, cx=0.0, cy=0.0, cz=0.34, mat_idx=1, bevel=0.025, segs=1)
    add_beveled_box(bm, 0.92, 1.04, 0.16, cx=0.0, cy=-0.04, cz=0.54, mat_idx=1, bevel=0.03, segs=2)

    # Crouched stone gargoyle creature facing -Y (+Z_gltf)
    # Muscular haunches & crouched torso
    common.add_sphere(bm, 0.28, 0.34, 0.26, segs=12, rings=8, cx=0.0, cy=0.10, cz=0.84, mat_idx=0, rot_euler=(-0.35, 0.0, 0.0))
    common.add_sphere(bm, 0.24, 0.26, 0.24, segs=12, rings=8, cx=0.0, cy=-0.16, cz=1.02, mat_idx=0, rot_euler=(0.30, 0.0, 0.0))

    # Hind thighs & clawed forelegs gripping front corbel edge
    for side in (-1, 1):
        add_loft_tube(
            bm,
            [(side * 0.22, 0.14, 0.84), (side * 0.28, -0.02, 0.74), (side * 0.24, 0.06, 0.62)],
            [0.12, 0.09, 0.07],
            segs=7,
            mat_idx=0,
            cap_ends=True,
        )
        add_loft_tube(
            bm,
            [(side * 0.20, -0.18, 1.00), (side * 0.25, -0.34, 0.82), (side * 0.22, -0.44, 0.63)],
            [0.09, 0.07, 0.06],
            segs=7,
            mat_idx=0,
            cap_ends=True,
        )

    # Snarling horned head & rain-spout jaw jutting over corbel ledge
    common.add_sphere(bm, 0.16, 0.22, 0.16, segs=10, rings=7, cx=0.0, cy=-0.40, cz=1.10, mat_idx=1, rot_euler=(0.25, 0.0, 0.0))
    add_beveled_box(bm, 0.14, 0.22, 0.11, cx=0.0, cy=-0.54, cz=1.06, mat_idx=1, bevel=0.015)
    # Swept-back curved horns
    for side in (-1, 1):
        add_loft_tube(
            bm,
            [(side * 0.10, -0.36, 1.20), (side * 0.20, -0.22, 1.35), (side * 0.24, -0.04, 1.44)],
            [0.048, 0.032, 0.012],
            segs=6,
            mat_idx=1,
            cap_ends=True,
        )

    # Folded bat-like Gothic stone wings rising behind shoulders
    for side in (-1, 1):
        add_loft_tube(
            bm,
            [(side * 0.16, -0.08, 1.08), (side * 0.42, 0.08, 1.38), (side * 0.36, 0.32, 1.18), (side * 0.26, 0.34, 0.82)],
            [0.06, 0.055, 0.045, 0.03],
            segs=6,
            mat_idx=0,
            cap_ends=True,
        )
        add_beveled_box(bm, 0.06, 0.34, 0.48, cx=side * 0.28, cy=0.16, cz=1.06, mat_idx=2, rot_euler=(-0.30, side * 0.22, 0.0), bevel=0.015)

    # Curved tail wrapping around rear corbel
    add_loft_tube(bm, [(0.0, 0.32, 0.74), (0.14, 0.44, 0.68), (0.28, 0.38, 0.62)], [0.05, 0.04, 0.02], segs=6, mat_idx=0, cap_ends=True)

    obj = common.create_mesh_object("gargoyle_perch", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "gargoyle_perch.glb"), center_xy=True, ground=True, smooth_deg=38.0, uv_scale=0.9)


def build_iron_fence():
    common.reset_scene()
    bm = bmesh.new()
    # 0 iron_forged, 1 bronze_gilt, 2 stone_gothic, 3 stone_carved, 4 stone_wet
    mats = ["iron_forged", "bronze_gilt", "stone_gothic", "stone_carved", "stone_wet"]

    # 3.2m wide wrought-iron spear railing section (x: [-1.60, +1.60]) with stone end-post at x = -1.38
    # Stone curb sill running full 3.2m
    add_beveled_box(bm, 3.20, 0.30, 0.16, cx=0.0, cy=0.0, cz=0.08, mat_idx=4, bevel=0.018)
    add_beveled_box(bm, 3.18, 0.24, 0.14, cx=0.0, cy=0.0, cz=0.23, mat_idx=2, bevel=0.015)

    # Left Gothic stone end-post pier (0.44 x 0.44 x 1.85m)
    px = -1.38
    add_beveled_box(bm, 0.48, 0.48, 0.32, cx=px, cy=0.0, cz=0.16, mat_idx=4, bevel=0.02)
    add_beveled_box(bm, 0.38, 0.38, 1.18, cx=px, cy=0.0, cz=0.91, mat_idx=2, bevel=0.02)
    add_beveled_box(bm, 0.46, 0.46, 0.14, cx=px, cy=0.0, cz=1.54, mat_idx=3, bevel=0.02)
    add_polygon_column(bm, 0.28, 0.03, 0.32, sides=4, cx=px, cy=0.0, cz=1.77, mat_idx=3, bevel=0.015, rot_euler=(0, 0, math.pi * 0.25))

    # 2 horizontal wrought-iron rails spanning from stone post (-1.18) to +1.60
    for rz in (0.46, 1.38):
        add_beveled_box(bm, 2.78, 0.07, 0.06, cx=0.21, cy=0.0, cz=rz, mat_idx=0, bevel=0.008)

    # 11 vertical wrought-iron spear pickets with faceted diamond spearheads
    num_p = 11
    for i in range(num_p):
        bx = -1.02 + i * (2.56 / (num_p - 1))
        add_beveled_box(bm, 0.045, 0.045, 1.32, cx=bx, cy=0.0, cz=0.94, mat_idx=0, bevel=0.006)
        add_polygon_column(bm, 0.06, 0.006, 0.22, sides=4, cx=bx, cy=0.0, cz=1.68, mat_idx=0, bevel=0.005, rot_euler=(0, 0, math.pi * 0.25))
        add_beveled_box(bm, 0.07, 0.07, 0.035, cx=bx, cy=0.0, cz=1.55, mat_idx=1, bevel=0.006)

    obj = common.create_mesh_object("iron_fence", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "iron_fence.glb"), center_xy=True, ground=True, smooth_deg=44.0, uv_scale=0.8)


def build_gravestone_cross():
    common.reset_scene()
    bm = bmesh.new()
    # 0 stone_gothic, 1 stone_carved, 2 stone_moss, 3 stone_wet
    mats = ["stone_gothic", "stone_carved", "stone_moss", "stone_wet"]

    # 1.7m weathered Celtic-Gothic carved stone cross on stepped plinth
    add_beveled_box(bm, 0.88, 0.68, 0.18, cx=0.0, cy=0.0, cz=0.09, mat_idx=3, bevel=0.025, segs=1)
    add_beveled_box(bm, 0.66, 0.50, 0.20, cx=0.0, cy=0.0, cz=0.28, mat_idx=2, bevel=0.02, segs=1)

    # Cross body tilted slightly for weathered cemetery look
    tmp = bmesh.new()
    # Tapered vertical shaft (0.36 .. 1.70m)
    add_beveled_box(tmp, 0.26, 0.17, 1.34, cx=0.0, cy=0.0, cz=1.03, mat_idx=0, bevel=0.02, segs=1)
    # Flared crossbar arms at z=1.24m
    add_beveled_box(tmp, 0.82, 0.15, 0.22, cx=0.0, cy=0.0, cz=1.24, mat_idx=0, bevel=0.02, segs=1)
    for side in (-1, 1):
        add_beveled_box(tmp, 0.14, 0.17, 0.28, cx=side * 0.36, cy=0.0, cz=1.24, mat_idx=1, bevel=0.018)
    add_beveled_box(tmp, 0.30, 0.18, 0.14, cx=0.0, cy=0.0, cz=1.64, mat_idx=1, bevel=0.018)

    # Pierced Celtic halo wheel ring intersecting the cross arms
    halo_pts = [(0.26 * math.cos(2 * math.pi * k / 16), 0.0, 1.24 + 0.26 * math.sin(2 * math.pi * k / 16)) for k in range(16)]
    add_loft_tube(tmp, halo_pts, 0.042, segs=6, mat_idx=1, cap_ends=False, closed=True, aspect_y=1.35)
    # Central carved relief diamond boss
    add_polygon_column(tmp, 0.11, 0.04, 0.08, sides=4, cx=0.0, cy=-0.10, cz=1.24, mat_idx=1, bevel=0.008, rot_euler=(math.pi * 0.5, 0.0, 0.0))

    # Slight 3.5-degree ancient tilt
    _merge_bmesh(bm, tmp, mat_idx=None, matrix=Euler((0.04, 0.055, 0.0), "XYZ").to_matrix().to_4x4())

    obj = common.create_mesh_object("gravestone_cross", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "gravestone_cross.glb"), center_xy=True, ground=True, smooth_deg=38.0, uv_scale=1.0)


def build_storm_lantern():
    common.reset_scene()
    bm = bmesh.new()
    # 0 iron_forged, 1 bronze_gilt, 2 crystal_tide, 3 flame_blue
    mats = ["iron_forged", "bronze_gilt", "crystal_tide", "flame_blue"]

    # Hanging iron hexagonal storm lantern: top ring at z=0, bottom finial at z=-0.74
    ring_pts = [(0.055 * math.cos(2 * math.pi * k / 10), 0.0, -0.055 + 0.055 * math.sin(2 * math.pi * k / 10)) for k in range(10)]
    add_loft_tube(bm, ring_pts, 0.014, segs=5, mat_idx=1, cap_ends=False, closed=True)

    # Tiered hexagonal iron roof cupola
    add_polygon_column(bm, 0.09, 0.03, 0.08, sides=6, cx=0.0, cy=0.0, cz=-0.15, mat_idx=0, bevel=0.006)
    add_polygon_column(bm, 0.21, 0.09, 0.12, sides=6, cx=0.0, cy=0.0, cz=-0.24, mat_idx=0, bevel=0.008)
    add_polygon_column(bm, 0.22, 0.22, 0.03, sides=6, cx=0.0, cy=0.0, cz=-0.30, mat_idx=1, bevel=0.005)

    # Glowing hexagonal crystal_tide lantern core & inner flame_blue
    add_polygon_column(bm, 0.14, 0.16, 0.28, sides=6, cx=0.0, cy=0.0, cz=-0.45, mat_idx=2, bevel=0.005)
    add_sculpted_flame(bm, 0.06, 0.14, cx=0.0, cy=0.0, cz=-0.52, mat_idx=3, tongues=2, seed=55)

    # 6 slender corner iron cage mullions around glowing glass
    for i in range(6):
        a = 2.0 * math.pi * i / 6.0
        add_beveled_box(bm, 0.022, 0.022, 0.30, cx=0.18 * math.cos(a), cy=0.18 * math.sin(a), cz=-0.45, mat_idx=0, rot_euler=(0, 0, a), bevel=0.004)

    # Hexagonal bottom base pan & pointed drop finial (-0.60 .. -0.74m)
    add_polygon_column(bm, 0.17, 0.20, 0.06, sides=6, cx=0.0, cy=0.0, cz=-0.61, mat_idx=0, bevel=0.006)
    add_polygon_column(bm, 0.01, 0.08, 0.11, sides=6, cx=0.0, cy=0.0, cz=-0.695, mat_idx=1, bevel=0.004)

    obj = common.create_mesh_object("storm_lantern", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "storm_lantern.glb"), center_xy=True, ground=False, floor_boost=False, smooth_deg=44.0, uv_scale=1.6)


def build_timber_barricade():
    common.reset_scene()
    bm = bmesh.new()
    # 0 wood_wet, 1 iron_forged
    mats = ["wood_wet", "iron_forged"]

    # 1.9m wide angled spiked timber cheveaux-de-frise defense barrier with iron bands
    # Heavy horizontal main axle beam (1.90m long along X)
    add_polygon_column(bm, 0.12, 0.12, 1.90, sides=8, cx=0.0, cy=0.0, cz=0.52, mat_idx=0, bevel=0.015, rot_euler=(0, math.pi * 0.5, 0))
    # Bolted iron bands wrapping axle beam
    for bx in (-0.72, 0.0, 0.72):
        add_polygon_column(bm, 0.132, 0.132, 0.08, sides=8, cx=bx, cy=0.0, cz=0.52, mat_idx=1, bevel=0.008, rot_euler=(0, math.pi * 0.5, 0))

    # 4 sets of angled X-crossed sharpened timber pikes with forged iron spear tips
    for px, ang_flip in [(-0.78, 1), (-0.26, -1), (0.26, 1), (0.78, -1)]:
        for tilt in (-0.68, 0.68):
            rot = (tilt * ang_flip, 0.0, 0.0)
            # Timber pike shaft
            add_polygon_column(bm, 0.065, 0.055, 1.35, sides=6, cx=px, cy=0.0, cz=0.58, mat_idx=0, bevel=0.008, rot_euler=rot)
            # Iron tip collar + pointed stake end sticking upward/forward
            dx_tip = 0.0
            dy_tip = -math.sin(tilt * ang_flip) * 0.68
            dz_tip = 0.58 + math.cos(tilt * ang_flip) * 0.68
            add_polygon_column(bm, 0.058, 0.008, 0.24, sides=6, cx=px + dx_tip, cy=dy_tip, cz=dz_tip, mat_idx=1, bevel=0.004, rot_euler=rot)

    # Lower horizontal stabilizing cross-brace log
    add_polygon_column(bm, 0.075, 0.075, 1.78, sides=8, cx=0.0, cy=0.30, cz=0.24, mat_idx=0, bevel=0.01, rot_euler=(0, math.pi * 0.5, 0))

    obj = common.create_mesh_object("timber_barricade", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "timber_barricade.glb"), center_xy=True, ground=True, smooth_deg=42.0, uv_scale=0.9)


def build_vesper_flask_pickup():
    common.reset_scene()
    bm = bmesh.new()
    # 0 crystal_tide, 1 flame_blue, 2 armor_silver, 3 bronze_gilt
    mats = ["crystal_tide", "flame_blue", "armor_silver", "bronze_gilt"]

    # Ornate silver-mounted luminous blue crystal flask (~0.52m tall)
    # Footed silver chalice base
    add_polygon_column(bm, 0.11, 0.07, 0.05, sides=8, cx=0.0, cy=0.0, cz=0.025, mat_idx=2, bevel=0.006)
    add_polygon_column(bm, 0.06, 0.09, 0.04, sides=8, cx=0.0, cy=0.0, cz=0.07, mat_idx=3, bevel=0.005)

    # Faceted octagonal luminous crystal flask body (0.08 .. 0.35m)
    flask_prof = [
        (0.08, 0.08),
        (0.145, 0.16),
        (0.155, 0.24),
        (0.125, 0.31),
        (0.055, 0.36),
    ]
    common.add_lathe(bm, flask_prof, segs=8, cx=0.0, cy=0.0, cz=0.0, mat_idx=0, close_top=True, close_bottom=True)
    # Glowing inner soul liquid core
    common.add_sphere(bm, 0.09, 0.09, 0.08, segs=8, rings=6, cx=0.0, cy=0.0, cz=0.20, mat_idx=1)

    # Silver filigree rib cage & waist belt
    for i in range(4):
        a = i * math.pi * 0.5
        pts = [
            (0.08 * math.cos(a), 0.08 * math.sin(a), 0.08),
            (0.16 * math.cos(a), 0.16 * math.sin(a), 0.20),
            (0.13 * math.cos(a), 0.13 * math.sin(a), 0.31),
            (0.06 * math.cos(a), 0.06 * math.sin(a), 0.36),
        ]
        add_loft_tube(bm, pts, 0.012, segs=5, mat_idx=2, cap_ends=True)
    belt_pts = [(0.158 * math.cos(2 * math.pi * k / 12), 0.158 * math.sin(2 * math.pi * k / 12), 0.22) for k in range(12)]
    add_loft_tube(bm, belt_pts, 0.012, segs=5, mat_idx=3, cap_ends=False, closed=True)

    # Silver collar neck, curved twin handles, and crystal crown stopper (0.36 .. 0.52m)
    add_polygon_column(bm, 0.065, 0.075, 0.06, sides=8, cx=0.0, cy=0.0, cz=0.39, mat_idx=2, bevel=0.005)
    for side in (-1, 1):
        add_loft_tube(
            bm,
            [(side * 0.06, 0.0, 0.38), (side * 0.17, 0.0, 0.36), (side * 0.19, 0.0, 0.26), (side * 0.15, 0.0, 0.20)],
            0.013,
            segs=5,
            mat_idx=2,
            cap_ends=True,
        )
    # Faceted crystal stopper
    add_polygon_column(bm, 0.045, 0.06, 0.05, sides=6, cx=0.0, cy=0.0, cz=0.445, mat_idx=0, bevel=0.004)
    add_polygon_column(bm, 0.06, 0.006, 0.06, sides=6, cx=0.0, cy=0.0, cz=0.50, mat_idx=0, bevel=0.004)

    obj = common.create_mesh_object("vesper_flask_pickup", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "vesper_flask_pickup.glb"), center_xy=True, ground=True, floor_boost=False, smooth_deg=34.0, uv_scale=2.2)


def build_tide_relic():
    common.reset_scene()
    bm = bmesh.new()
    # 0 bronze_gilt, 1 armor_silver, 2 crystal_tide, 3 flame_blue
    mats = ["bronze_gilt", "armor_silver", "crystal_tide", "flame_blue"]

    # Floating sculpted sigil medallion ring with glowing crystal_tide heart (~0.85m diameter, centered)
    # Outer sculpted bronze medallion ring
    outer_r = 0.36
    outer_pts = [(outer_r * math.cos(2 * math.pi * k / 24), 0.0, outer_r * math.sin(2 * math.pi * k / 24)) for k in range(24)]
    add_loft_tube(bm, outer_pts, 0.036, segs=6, mat_idx=0, cap_ends=False, closed=True, aspect_y=1.45)

    # Inner silver astrolabe ring
    inner_r = 0.25
    inner_pts = [(inner_r * math.cos(2 * math.pi * k / 20), 0.0, inner_r * math.sin(2 * math.pi * k / 20)) for k in range(20)]
    add_loft_tube(bm, inner_pts, 0.018, segs=5, mat_idx=1, cap_ends=False, closed=True)

    # 8 cardinal & intercardinal Gothic cusp spikes around medallion
    for i in range(8):
        a = 2.0 * math.pi * i / 8.0
        spike_h = 0.14 if i % 2 == 0 else 0.09
        r_mid = outer_r + spike_h * 0.52
        add_polygon_column(
            bm,
            0.042 if i % 2 == 0 else 0.030,
            0.005,
            spike_h,
            sides=4,
            cx=r_mid * math.cos(a),
            cy=0.0,
            cz=r_mid * math.sin(a),
            mat_idx=0 if i % 2 == 0 else 1,
            bevel=0.004,
            rot_euler=(0.0, math.pi * 0.5 - a, 0.0),
        )

    # Curved crescent cradle brackets holding the crystal heart
    for side in (-1, 1):
        add_loft_tube(
            bm,
            [(0.0, 0.0, -0.25), (side * 0.15, 0.0, -0.14), (side * 0.18, 0.0, 0.02), (side * 0.10, 0.0, 0.14)],
            0.016,
            segs=5,
            mat_idx=0,
            cap_ends=True,
        )

    # Glowing double-pyramid octahedral crystal_tide heart + flame_blue inner jewel
    add_polygon_column(bm, 0.11, 0.006, 0.17, sides=6, cx=0.0, cy=0.0, cz=0.085, mat_idx=2, bevel=0.004)
    add_polygon_column(bm, 0.006, 0.11, 0.17, sides=6, cx=0.0, cy=0.0, cz=-0.085, mat_idx=2, bevel=0.004)
    common.add_sphere(bm, 0.05, 0.05, 0.07, segs=8, rings=6, cx=0.0, cy=0.0, cz=0.0, mat_idx=3)

    obj = common.create_mesh_object("tide_relic", bm, mats)
    common.ground_and_export(obj, os.path.join(OUT_DIR, "tide_relic.glb"), center_xy=True, ground=False, floor_boost=False, smooth_deg=32.0, uv_scale=2.0)


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    builders = [
        ("brazier_sanctuary", build_brazier_sanctuary),
        ("brazier_wall", build_brazier_wall),
        ("sanctuary_bell", build_sanctuary_bell),
        ("chandelier_iron", build_chandelier_iron),
        ("reliquary_urn", build_reliquary_urn),
        ("urn_shard", build_urn_shard),
        ("shipwreck_skiff", build_shipwreck_skiff),
        ("gargoyle_perch", build_gargoyle_perch),
        ("iron_fence", build_iron_fence),
        ("gravestone_cross", build_gravestone_cross),
        ("storm_lantern", build_storm_lantern),
        ("timber_barricade", build_timber_barricade),
        ("vesper_flask_pickup", build_vesper_flask_pickup),
        ("tide_relic", build_tide_relic),
    ]
    for label, fn in builders:
        print(f"[build_props] Building {label}...")
        fn()
    print("[build_props] All 14 prop GLBs exported successfully.")


if __name__ == "__main__":
    main()
