"""Voronoi Pre-Fractured Destructible Asset Builder for Vesper Tide 2.0.

Generates 3 pre-fractured hierarchical GLBs using headless Blender 4.0.2
(`blender --background --python tools/blender/build_fractures.py`):
  - games/vesper-tide/assets/arch/pillar_fractured.glb
  - games/vesper-tide/assets/props/barricade_fractured.glb
  - games/vesper-tide/assets/props/urn_fractured.glb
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
ARCH_OUT_DIR = os.path.join(REPO_ROOT, "games", "vesper-tide", "assets", "arch")
PROPS_OUT_DIR = os.path.join(REPO_ROOT, "games", "vesper-tide", "assets", "props")


# ---------------------------------------------------------------------------
# Local Sculpting Helpers (pure bmesh, Blender 4.0.2 safe)
# ---------------------------------------------------------------------------


def _merge_bmesh(dst_bm, src_bm, mat_idx=None, matrix=None):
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
    bevel=0.025,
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
    bevel=0.02,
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
            e
            for e in tmp.edges
            if len(e.link_faces) == 2 and abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-4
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


# ---------------------------------------------------------------------------
# Watertight Voronoi Fracture Cutter
# ---------------------------------------------------------------------------


def _get_shell_components(bm):
    """Return list of vertex sets, one per connected topological shell in bm."""
    visited = set()
    comps = []
    for v in bm.verts:
        if not v.is_valid or v in visited:
            continue
        stack = [v]
        comp = set()
        while stack:
            cur = stack.pop()
            if cur in comp:
                continue
            comp.add(cur)
            for e in cur.link_edges:
                ov = e.other_vert(cur)
                if ov not in comp:
                    stack.append(ov)
        visited |= comp
        comps.append(comp)
    return comps


def _component_diag(vert_set):
    xs = [v.co.x for v in vert_set]
    ys = [v.co.y for v in vert_set]
    zs = [v.co.z for v in vert_set]
    return math.sqrt((max(xs) - min(xs)) ** 2 + (max(ys) - min(ys)) ** 2 + (max(zs) - min(zs)) ** 2)


def _select_only(objects):
    for o in bpy.data.objects:
        o.select_set(False)
    for o in objects:
        o.select_set(True)
    if objects:
        bpy.context.view_layer.objects.active = objects[0]


def _collect_hierarchy(root_objs):
    result = []
    stack = list(root_objs)
    while stack:
        o = stack.pop(0)
        if o not in result:
            result.append(o)
            stack.extend(list(o.children))
    return result


def fracture_bmesh_voronoi(
    src_bm,
    seeds,
    inner_mat_idx,
    min_diag=0.14,
    inner_mat_by_shell_mat=None,
    min_island_diag=0.04,
):
    """Slice a watertight bmesh into watertight Voronoi polyhedral chunks.

    Args:
        src_bm: Watertight source BMesh in world coordinates.
        seeds: List of mathutils.Vector 3D Voronoi seed points.
        inner_mat_idx: Default material index for newly created interior cut faces.
        min_diag: Minimum bounding box diagonal to keep a chunk.
        inner_mat_by_shell_mat: Optional dict mapping existing shell face material_index
            -> inner cap material_index (e.g. bronze_gilt -> bronze_inner).
        min_island_diag: Minimum diagonal for secondary disconnected sub-shells inside a chunk.

    Returns:
        List of (seed_idx, chunk_bm, centroid) where each chunk_bm has vertices shifted
        by -centroid (centered at local origin) and verified watertight manifold topology.
    """
    chunks = []
    for i, p_i in enumerate(seeds):
        bm = src_bm.copy()
        others = sorted(
            [p for j, p in enumerate(seeds) if j != i],
            key=lambda p: (p - p_i).length,
        )
        for p_j in others[:14]:
            if len(bm.faces) == 0:
                break
            diff = p_j - p_i
            if diff.length < 1e-6:
                continue
            mid = (p_i + p_j) * 0.5
            nrm = diff.normalized()
            geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
            bmesh.ops.bisect_plane(
                bm,
                geom=geom,
                dist=1e-4,
                plane_co=mid,
                plane_no=nrm,
                use_snap_center=False,
                clear_outer=True,
                clear_inner=False,
            )

            # Prune any loose vertices/edges left after outer half-space removal
            loose_v = [v for v in bm.verts if v.is_valid and not v.link_faces]
            if loose_v:
                bmesh.ops.delete(bm, geom=loose_v, context="VERTS")

            # Cap each shell's cut boundary independently so overlapping shells never collide in 2D fill
            bnd_edges = [e for e in bm.edges if e.is_valid and e.is_boundary]
            if bnd_edges:
                for comp_verts in _get_shell_components(bm):
                    grp = [e for e in bnd_edges if e.verts[0] in comp_verts]
                    if len(grp) < 3:
                        continue
                    cap_mat = inner_mat_idx
                    if inner_mat_by_shell_mat:
                        for f in bm.faces:
                            if f.is_valid and f.verts[0] in comp_verts:
                                cap_mat = inner_mat_by_shell_mat.get(f.material_index, inner_mat_idx)
                                break
                    faces_before = set(bm.faces)
                    bmesh.ops.triangle_fill(
                        bm,
                        use_beauty=True,
                        use_dissolve=False,
                        edges=grp,
                        normal=nrm,
                    )
                    rem = [e for e in grp if e.is_valid and e.is_boundary]
                    if rem:
                        bmesh.ops.holes_fill(bm, edges=rem, sides=0)
                    for f in bm.faces:
                        if f not in faces_before:
                            f.material_index = cap_mat
                            f.smooth = False

        # Prune disconnected minor sub-shells whose bbox does not touch the main chunk cluster
        if min_island_diag > 0.0 and len(bm.faces) >= 4:
            comps = _get_shell_components(bm)
            if len(comps) > 1:
                boxes = []
                diags = []
                for comp in comps:
                    cxs = [v.co.x for v in comp]
                    cys = [v.co.y for v in comp]
                    czs = [v.co.z for v in comp]
                    boxes.append((min(cxs), max(cxs), min(cys), max(cys), min(czs), max(czs)))
                    diags.append(_component_diag(comp))
                # BFS from largest shell over shells whose bboxes touch/overlap within 5mm
                root_idx = max(range(len(comps)), key=lambda k: diags[k])
                keep_idxs = {root_idx}
                queue = [root_idx]
                while queue:
                    ai = queue.pop()
                    ax0, ax1, ay0, ay1, az0, az1 = boxes[ai]
                    for bi in range(len(comps)):
                        if bi in keep_idxs:
                            continue
                        bx0, bx1, by0, by1, bz0, bz1 = boxes[bi]
                        dx = max(0.0, ax0 - bx1, bx0 - ax1)
                        dy = max(0.0, ay0 - by1, by0 - ay1)
                        dz = max(0.0, az0 - bz1, bz0 - az1)
                        if math.sqrt(dx * dx + dy * dy + dz * dz) <= 0.005:
                            keep_idxs.add(bi)
                            queue.append(bi)
                drop_verts = []
                for idx_c, comp in enumerate(comps):
                    if idx_c not in keep_idxs and (diags[idx_c] < min_diag or diags[idx_c] < min_island_diag):
                        drop_verts.extend(comp)
                if drop_verts:
                    bmesh.ops.delete(bm, geom=drop_verts, context="VERTS")

        if len(bm.faces) < 4 or len(bm.verts) < 4:
            bm.free()
            continue

        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

        xs = [v.co.x for v in bm.verts]
        ys = [v.co.y for v in bm.verts]
        zs = [v.co.z for v in bm.verts]
        min_v = Vector((min(xs), min(ys), min(zs)))
        max_v = Vector((max(xs), max(ys), max(zs)))
        diag = (max_v - min_v).length
        if diag < min_diag:
            bm.free()
            continue

        non_man = sum(1 for e in bm.edges if not e.is_manifold)
        bnd_rem = sum(1 for e in bm.edges if e.is_boundary)
        if non_man > 0 or bnd_rem > 0:
            raise RuntimeError(
                f"Voronoi chunk {i} is not watertight (non_manifold={non_man}, boundary={bnd_rem})"
            )

        centroid = (min_v + max_v) * 0.5
        bmesh.ops.transform(bm, matrix=Matrix.Translation(-centroid), verts=bm.verts)
        chunks.append((i, bm, centroid))

    return chunks


def _create_chunk_object(
    name,
    bm,
    mat_names,
    location,
    parent,
    extras,
    smooth_deg=42.0,
    uv_scale=0.55,
    floor_boost=False,
):
    obj = common.create_mesh_object(name, bm, mat_names, location=location, parent=parent)
    for k, v in extras.items():
        obj[k] = v
    common.apply_smooth_with_creases(obj, smooth_deg=smooth_deg)
    common.smart_box_uv(obj, scale=uv_scale)
    common.bake_vertex_ao(obj, floor_boost=floor_boost)
    return obj


def _export_hierarchy_glb(root, out_path):
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    all_objs = _collect_hierarchy([root])
    _select_only(all_objs)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=True,
        export_normals=True,
        export_texcoords=True,
        export_colors=True,
        export_materials="EXPORT",
        export_yup=True,
        export_apply=True,
        export_extras=True,
        export_hierarchy_flatten_bones=False,
    )


# ---------------------------------------------------------------------------
# 1. pillar_fractured.glb (~8.8m fluted Gothic pillar, 30 nodes incl. stump)
# ---------------------------------------------------------------------------


def _build_pillar_stump_bm():
    bm = bmesh.new()
    # Mats: 0 stone_gothic, 1 stone_carved, 2 stone_wet, 3 stone_moss, 4 stone_cracked
    r = 0.85
    # Stepped plinth 0.0 .. 0.95m matching _add_column_plinth in build_arch.py
    add_beveled_box(bm, r * 2.55, r * 2.55, 0.38, cx=0.0, cy=0.0, cz=0.19, mat_idx=2, bevel=0.03, segs=2)
    add_beveled_box(bm, r * 2.25, r * 2.25, 0.34, cx=0.0, cy=0.0, cz=0.55, mat_idx=3, bevel=0.028, segs=1)
    add_polygon_column(bm, r * 1.18, r * 1.06, 0.23, sides=12, cx=0.0, cy=0.0, cz=0.835, mat_idx=1, bevel=0.025, segs=2)

    # Jagged fluted stub rising from 0.94 up to ~1.25m
    segs = 28
    ring_bot = []
    ring_top = []
    for s in range(segs):
        a = 2.0 * math.pi * s / segs
        flute = 0.08 * abs(math.sin(a * 7.0))
        rad = r * (1.0 - flute)
        ring_bot.append(bm.verts.new((rad * math.cos(a), rad * math.sin(a), 0.94)))
        jag = 0.08 * math.sin(a * 2.0 + 0.5) + 0.045 * math.cos(a * 5.0)
        z_top = 1.18 + jag
        ring_top.append(bm.verts.new((rad * 0.96 * math.cos(a), rad * 0.96 * math.sin(a), z_top)))

    for s in range(segs):
        sn = (s + 1) % segs
        f = bm.faces.new((ring_bot[s], ring_bot[sn], ring_top[sn], ring_top[s]))
        f.material_index = 0
    bm.faces.new(list(reversed(ring_bot))).material_index = 0

    top_center = bm.verts.new((0.04, -0.03, 1.16))
    for s in range(segs):
        sn = (s + 1) % segs
        f = bm.faces.new((ring_top[s], ring_top[sn], top_center))
        f.material_index = 4

    for idx, (ang, sc) in enumerate([(0.4, 0.19), (2.2, 0.16), (4.5, 0.20)]):
        common.add_fractured_rock(
            bm,
            sc,
            sc * 0.8,
            sc * 0.52,
            seed=31 + idx,
            subdivs=1,
            cx=math.cos(ang) * 0.44,
            cy=math.sin(ang) * 0.44,
            cz=1.15,
            mat_idx=0,
            sharp=0.28,
        )

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def _build_pillar_upper_bm():
    bm = bmesh.new()
    # Mats: 0 stone_gothic, 1 stone_carved, 2 stone_wet, 3 stone_moss, 4 stone_cracked, 5 crystal_tide, 6 stone_fracture_inner
    r = 0.85

    # Lower fluted column shaft continuing cleanly above stump (z = 1.20 .. 3.22m)
    common.add_fluted_column(bm, radius=r * 0.985, height=2.02, flutes=14, segs=28, cx=0.0, cy=0.0, cz=1.20, mat_idx=0)
    add_polygon_column(bm, r * 1.04, r * 1.04, 0.16, sides=14, cx=0.0, cy=0.0, cz=2.55, mat_idx=1, bevel=0.02)

    # Mid-shaft jagged diagonal fracture core (z = 2.90 .. 4.48m)
    common.add_fractured_rock(bm, r * 0.78, r * 0.78, 0.82, seed=11, subdivs=2, cx=0.0, cy=0.0, cz=3.65, mat_idx=4, sharp=0.30)

    # Glowing crystal_tide shards firmly embedded in fracture seam
    for ang, dz, tilt in [(0.3, 3.42, 0.45), (1.9, 3.72, 0.52), (3.6, 3.35, 0.42), (5.1, 3.92, 0.48)]:
        add_polygon_column(
            bm,
            0.16,
            0.025,
            0.62,
            sides=5,
            cx=math.cos(ang) * r * 0.54,
            cy=math.sin(ang) * r * 0.54,
            cz=dz,
            mat_idx=5,
            bevel=0.008,
            rot_euler=(tilt * math.sin(ang), -tilt * math.cos(ang), ang),
        )

    # Chipped protruding masonry wedges anchored inside core
    for idx, (ang, dz) in enumerate([(0.8, 3.16), (2.7, 3.92), (4.4, 3.28), (5.7, 4.06)]):
        common.add_fractured_rock(
            bm,
            0.34,
            0.28,
            0.24,
            seed=20 + idx,
            subdivs=1,
            cx=math.cos(ang) * r * 0.56,
            cy=math.sin(ang) * r * 0.56,
            cz=dz,
            mat_idx=0,
            sharp=0.25,
        )

    # Upper slightly tilted fluted shaft (z = 4.20 .. 7.92m)
    tmp_up = bmesh.new()
    common.add_fluted_column(tmp_up, radius=r * 0.96, height=3.72, flutes=14, segs=28, cx=0.0, cy=0.0, cz=0.0, mat_idx=0)
    rot_up = Matrix.Translation((0.04, -0.02, 4.20)) @ Euler((0.035, -0.042, 0.12), "XYZ").to_matrix().to_4x4()
    _merge_bmesh(bm, tmp_up, mat_idx=0, matrix=rot_up)

    # Secondary upper glowing fracture seam
    add_beveled_box(bm, 0.24, r * 1.65, 1.35, cx=0.14, cy=0.0, cz=5.85, mat_idx=4, rot_euler=(0.0, 0.18, 0.4), bevel=0.02)

    # Carved foliate Gothic capital + square abacus reaching ~8.84m
    add_polygon_column(bm, r * 0.92, r * 1.18, 0.54, sides=12, cx=0.08, cy=-0.05, cz=8.15, mat_idx=1, bevel=0.025)
    for i in range(8):
        a = 2.0 * math.pi * i / 8.0
        add_beveled_box(
            bm,
            0.20,
            0.20,
            0.44,
            cx=0.08 + math.cos(a) * r * 0.90,
            cy=-0.05 + math.sin(a) * r * 0.90,
            cz=8.22,
            mat_idx=1,
            rot_euler=(0.0, -0.24 * math.cos(a), a),
            bevel=0.018,
        )
    add_beveled_box(
        bm,
        r * 2.15,
        r * 2.30,
        0.36,
        cx=0.05,
        cy=-0.06,
        cz=8.62,
        mat_idx=1,
        rot_euler=(0.02, -0.03, 0.08),
        bevel=0.03,
        segs=2,
    )

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def build_pillar_fractured():
    common.reset_scene()
    mats = [
        "stone_gothic",
        "stone_carved",
        "stone_wet",
        "stone_moss",
        "stone_cracked",
        "crystal_tide",
        "stone_fracture_inner",
    ]
    root = common.create_empty("pillar_fractured", (0.0, 0.0, 0.0))

    # 1. Static grounded stump node (0.0 .. ~1.26m)
    stump_bm = _build_pillar_stump_bm()
    _create_chunk_object(
        "stump",
        stump_bm,
        mats,
        location=(0.0, 0.0, 0.0),
        parent=root,
        extras={"chunk_role": "stump", "chunk_band": "stump", "is_stump": True, "chunk_index": 0},
        smooth_deg=26.0,
        uv_scale=0.55,
        floor_boost=True,
    )

    # 2. Upper column Voronoi seeds across Band 1 (13), Band 2 (9), Band 3 (7) => 29 dynamic chunks + 1 stump = 30
    rng = random.Random(2026)
    seeds = []
    seed_bands = []

    # Band 1: z = 1.25..3.5m -> 13 jagged fluted shards around mid-shaft fracture
    for z_tier, count, phase in [(1.62, 4, 0.15), (2.38, 5, 0.62), (3.12, 4, 1.05)]:
        for k in range(count):
            a = 2.0 * math.pi * k / count + phase + rng.uniform(-0.14, 0.14)
            rad = rng.uniform(0.38, 0.54)
            z = z_tier + rng.uniform(-0.12, 0.12)
            seeds.append(Vector((rad * math.cos(a), rad * math.sin(a), z)))
            seed_bands.append("band")

    # Band 2: z = 3.5..6.8m -> 9 massive fluted upper column drum blocks
    for z_tier, count, phase in [(4.02, 3, 0.25), (5.12, 3, 1.30), (6.22, 3, 0.78)]:
        for k in range(count):
            a = 2.0 * math.pi * k / count + phase + rng.uniform(-0.14, 0.14)
            rad = rng.uniform(0.28, 0.42)
            z = z_tier + rng.uniform(-0.14, 0.14)
            seeds.append(Vector((rad * math.cos(a), rad * math.sin(a), z)))
            seed_bands.append("drum")

    # Band 3: z = 6.8..8.8m -> 7 carved Gothic capital & cornice blocks
    for k in range(3):
        a = 2.0 * math.pi * k / 3.0 + 0.42 + rng.uniform(-0.12, 0.12)
        rad = rng.uniform(0.32, 0.44)
        seeds.append(Vector((rad * math.cos(a), rad * math.sin(a), 7.36 + rng.uniform(-0.10, 0.10))))
        seed_bands.append("cap")
    for sx in (-0.52, 0.52):
        for sy in (-0.52, 0.52):
            seeds.append(
                Vector((
                    0.05 + sx + rng.uniform(-0.08, 0.08),
                    -0.06 + sy + rng.uniform(-0.08, 0.08),
                    8.38 + rng.uniform(-0.08, 0.08),
                ))
            )
            seed_bands.append("cap")

    upper_bm = _build_pillar_upper_bm()
    chunks = fracture_bmesh_voronoi(
        upper_bm,
        seeds,
        inner_mat_idx=6,
        min_diag=0.14,
        inner_mat_by_shell_mat={5: 5},
        min_island_diag=0.05,
    )
    upper_bm.free()

    band_counts = {"band": 0, "drum": 0, "cap": 0}
    for seed_idx, bm_chunk, centroid in chunks:
        band = seed_bands[seed_idx]
        idx_in_band = band_counts[band]
        band_counts[band] += 1
        name = f"chunk_{band}_{idx_in_band:02d}"
        _create_chunk_object(
            name,
            bm_chunk,
            mats,
            location=centroid,
            parent=root,
            extras={
                "chunk_role": band,
                "chunk_band": band,
                "is_stump": False,
                "chunk_index": idx_in_band,
            },
            smooth_deg=42.0,
            uv_scale=0.55,
            floor_boost=False,
        )

    out_path = os.path.join(ARCH_OUT_DIR, "pillar_fractured.glb")
    _export_hierarchy_glb(root, out_path)
    print(
        f"[build_fractures] pillar_fractured.glb -> stump + {len(chunks)} chunks "
        f"(band={band_counts['band']}, drum={band_counts['drum']}, cap={band_counts['cap']})"
    )


# ---------------------------------------------------------------------------
# 2. barricade_fractured.glb (16 timber beam/pike/collar chunks)
# ---------------------------------------------------------------------------


def build_barricade_fractured():
    common.reset_scene()
    # Mats: 0 wood_wet, 1 iron_forged, 2 wood_splinter_inner
    mats = ["wood_wet", "iron_forged", "wood_splinter_inner"]
    bm = bmesh.new()

    # Exact timber_barricade geometry (~1.90m x 1.19m x 1.02m)
    add_polygon_column(bm, 0.12, 0.12, 1.90, sides=8, cx=0.0, cy=0.0, cz=0.52, mat_idx=0, bevel=0.015, rot_euler=(0.0, math.pi * 0.5, 0.0))
    for bx in (-0.72, 0.0, 0.72):
        add_polygon_column(bm, 0.132, 0.132, 0.08, sides=8, cx=bx, cy=0.0, cz=0.52, mat_idx=1, bevel=0.008, rot_euler=(0.0, math.pi * 0.5, 0.0))

    for px, ang_flip in [(-0.78, 1), (-0.26, -1), (0.26, 1), (0.78, -1)]:
        for tilt in (-0.68, 0.68):
            rot = (tilt * ang_flip, 0.0, 0.0)
            add_polygon_column(bm, 0.065, 0.055, 1.35, sides=6, cx=px, cy=0.0, cz=0.58, mat_idx=0, bevel=0.008, rot_euler=rot)
            dy_tip = -math.sin(tilt * ang_flip) * 0.68
            dz_tip = 0.58 + math.cos(tilt * ang_flip) * 0.68
            add_polygon_column(bm, 0.058, 0.008, 0.24, sides=6, cx=px, cy=dy_tip, cz=dz_tip, mat_idx=1, bevel=0.004, rot_euler=rot)

    add_polygon_column(bm, 0.075, 0.075, 1.78, sides=8, cx=0.0, cy=0.30, cz=0.24, mat_idx=0, bevel=0.01, rot_euler=(0.0, math.pi * 0.5, 0.0))

    # Ground min-Z to 0 and center XY identically to build_props.py
    xs = [v.co.x for v in bm.verts]
    ys = [v.co.y for v in bm.verts]
    zs = [v.co.z for v in bm.verts]
    shift = Vector((-(min(xs) + max(xs)) * 0.5, -(min(ys) + max(ys)) * 0.5, -min(zs)))
    bmesh.ops.transform(bm, matrix=Matrix.Translation(shift), verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    # 16 organically jittered Voronoi seeds across the 4 structural bays
    rng = random.Random(3037)
    seeds = []
    seed_roles = []
    for bx in (-0.70, -0.24, 0.24, 0.70):
        seeds.append(Vector((bx + rng.uniform(-0.02, 0.02), rng.uniform(-0.03, 0.03), 0.50 + rng.uniform(-0.03, 0.03))))
        seed_roles.append("beam")
        seeds.append(Vector((bx + rng.uniform(-0.02, 0.02), -0.32 + rng.uniform(-0.02, 0.02), 0.85 + rng.uniform(-0.03, 0.03))))
        seed_roles.append("pike")
        seeds.append(Vector((bx + rng.uniform(-0.02, 0.02), 0.32 + rng.uniform(-0.02, 0.02), 0.85 + rng.uniform(-0.03, 0.03))))
        seed_roles.append("pike")
        seeds.append(Vector((bx + rng.uniform(-0.02, 0.02), 0.25 + rng.uniform(-0.02, 0.02), 0.19 + rng.uniform(-0.02, 0.02))))
        seed_roles.append("brace")

    chunks = fracture_bmesh_voronoi(
        bm,
        seeds,
        inner_mat_idx=2,
        min_diag=0.14,
        inner_mat_by_shell_mat={1: 1},
        min_island_diag=0.04,
    )
    bm.free()

    root = common.create_empty("barricade_fractured", (0.0, 0.0, 0.0))
    role_counts = {"beam": 0, "pike": 0, "brace": 0}
    for seed_idx, bm_chunk, centroid in chunks:
        role = seed_roles[seed_idx]
        idx = role_counts[role]
        role_counts[role] += 1
        name = f"chunk_{role}_{idx:02d}"
        _create_chunk_object(
            name,
            bm_chunk,
            mats,
            location=centroid,
            parent=root,
            extras={"chunk_role": role, "chunk_band": role, "chunk_index": idx},
            smooth_deg=42.0,
            uv_scale=0.90,
            floor_boost=False,
        )

    out_path = os.path.join(PROPS_OUT_DIR, "barricade_fractured.glb")
    _export_hierarchy_glb(root, out_path)
    print(f"[build_fractures] barricade_fractured.glb -> {len(chunks)} chunks ({role_counts})")


# ---------------------------------------------------------------------------
# 3. urn_fractured.glb (12 curved stone/bronze amphora wall & lid chunks)
# ---------------------------------------------------------------------------


def build_urn_fractured():
    common.reset_scene()
    # Mats: 0 stone_gothic, 1 stone_carved, 2 bronze_gilt, 3 bronze_inner, 4 stone_fracture_inner
    mats = ["stone_gothic", "stone_carved", "bronze_gilt", "bronze_inner", "stone_fracture_inner"]
    bm = bmesh.new()

    # Stepped carved foot (0.0 .. 0.16m)
    add_polygon_column(bm, 0.22, 0.18, 0.08, sides=12, cx=0.0, cy=0.0, cz=0.04, mat_idx=1, bevel=0.015)
    add_polygon_column(bm, 0.16, 0.13, 0.08, sides=12, cx=0.0, cy=0.0, cz=0.12, mat_idx=1, bevel=0.012)

    # Hollow-walled watertight amphora vessel (0.14 .. 0.78m) so fragments are true curved shards
    urn_prof = [
        (0.13, 0.14),
        (0.20, 0.24),
        (0.28, 0.40),
        (0.29, 0.52),
        (0.24, 0.64),
        (0.14, 0.72),
        (0.16, 0.78),
        (0.12, 0.78),
        (0.10, 0.72),
        (0.19, 0.64),
        (0.24, 0.52),
        (0.23, 0.40),
        (0.15, 0.24),
        (0.08, 0.18),
    ]
    common.add_lathe(bm, urn_prof, segs=18, cx=0.0, cy=0.0, cz=0.0, mat_idx=0, close_top=True, close_bottom=True)

    # Conical lid & Gothic bronze finial spirelet reaching 0.95m
    add_polygon_column(bm, 0.18, 0.05, 0.12, sides=12, cx=0.0, cy=0.0, cz=0.83, mat_idx=1, bevel=0.01)
    add_polygon_column(bm, 0.045, 0.01, 0.08, sides=8, cx=0.0, cy=0.0, cz=0.91, mat_idx=2, bevel=0.005)

    # 2 ornate bronze_gilt bands & twin S-scroll amphora handles
    for bz, br in [(0.38, 0.285), (0.58, 0.275)]:
        pts = [(br * math.cos(2.0 * math.pi * k / 18), br * math.sin(2.0 * math.pi * k / 18), bz) for k in range(18)]
        add_loft_tube(bm, pts, 0.022, segs=6, mat_idx=2, cap_ends=False, closed=True)
    for side in (-1, 1):
        h_pts = [
            (side * 0.15, 0.0, 0.72),
            (side * 0.30, 0.0, 0.75),
            (side * 0.36, 0.0, 0.62),
            (side * 0.28, 0.0, 0.44),
        ]
        add_loft_tube(bm, h_pts, 0.026, segs=6, mat_idx=2, cap_ends=True)

    xs = [v.co.x for v in bm.verts]
    ys = [v.co.y for v in bm.verts]
    zs = [v.co.z for v in bm.verts]
    shift = Vector((-(min(xs) + max(xs)) * 0.5, -(min(ys) + max(ys)) * 0.5, -min(zs)))
    bmesh.ops.transform(bm, matrix=Matrix.Translation(shift), verts=bm.verts)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    # 12 Voronoi seeds: 2 foot, 8 curved amphora wall/band/handle, 2 lid/finial
    rng = random.Random(4049)
    seeds = []
    seed_roles = []

    seeds.append(Vector((0.02, 0.11, 0.06)))
    seed_roles.append("foot")
    seeds.append(Vector((-0.02, -0.11, 0.06)))
    seed_roles.append("foot")

    for k in range(4):
        a = 2.0 * math.pi * k / 4.0 + math.pi * 0.25 + rng.uniform(-0.10, 0.10)
        seeds.append(Vector((0.23 * math.cos(a), 0.23 * math.sin(a), 0.33 + rng.uniform(-0.02, 0.02))))
        seed_roles.append("wall")
    for k in range(4):
        a = 2.0 * math.pi * k / 4.0 + rng.uniform(-0.08, 0.08)
        seeds.append(Vector((0.24 * math.cos(a), 0.24 * math.sin(a), 0.59 + rng.uniform(-0.02, 0.02))))
        seed_roles.append("wall")

    seeds.append(Vector((0.08, 0.03, 0.85)))
    seed_roles.append("lid")
    seeds.append(Vector((-0.08, -0.03, 0.85)))
    seed_roles.append("lid")

    chunks = fracture_bmesh_voronoi(
        bm,
        seeds,
        inner_mat_idx=4,
        min_diag=0.14,
        inner_mat_by_shell_mat={2: 3},
        min_island_diag=0.04,
    )
    bm.free()

    root = common.create_empty("urn_fractured", (0.0, 0.0, 0.0))
    role_counts = {"foot": 0, "wall": 0, "lid": 0}
    for seed_idx, bm_chunk, centroid in chunks:
        role = seed_roles[seed_idx]
        idx = role_counts[role]
        role_counts[role] += 1
        name = f"chunk_{role}_{idx:02d}"
        _create_chunk_object(
            name,
            bm_chunk,
            mats,
            location=centroid,
            parent=root,
            extras={"chunk_role": role, "chunk_band": role, "chunk_index": idx},
            smooth_deg=42.0,
            uv_scale=1.60,
            floor_boost=False,
        )

    out_path = os.path.join(PROPS_OUT_DIR, "urn_fractured.glb")
    _export_hierarchy_glb(root, out_path)
    print(f"[build_fractures] urn_fractured.glb -> {len(chunks)} chunks ({role_counts})")


def main():
    os.makedirs(ARCH_OUT_DIR, exist_ok=True)
    os.makedirs(PROPS_OUT_DIR, exist_ok=True)
    build_pillar_fractured()
    build_barricade_fractured()
    build_urn_fractured()
    print("[build_fractures] All 3 Voronoi fractured GLBs exported successfully.")


if __name__ == "__main__":
    main()
