"""Procedural Rigged & Animated Gothic Character, Enemy, Boss, and Weapon Builder for Vesper Tide 2.0.

Generates 10 GLB assets into games/vesper-tide/assets/chars/:
  Rigged Skinned + Animated Characters (Armature + SkinnedMesh + glTF Animations):
    1. hero_knight.glb      (~1.89m, 11 clips: idle, walk, run, attack_1..3, cleave, parry, dash, hurt, death)
    2. boss_odran.glb       (~4.50m,  7 clips: idle, walk, flail_slam, bell_charge, ring_cast, kneel_stagger, death)
    3. enemy_sentinel.glb   (~2.05m,  6 clips: idle, walk, windup, attack, stagger, death)
    4. enemy_reaver.glb     (~2.45m,  6 clips: idle, walk, windup, attack, stagger, death)
    5. enemy_wraith.glb     (~2.15m,  5 clips: idle, float_move, cast, stagger, death)

  Detailed Beveled Weapons & Shields:
    6. hero_greatsword.glb  (1.68m greatsword with distinct `sword_rune` emissive fuller strip)
    7. odran_flail.glb      (4.00m Sanctuary Censer-Flail w/ hierarchical chain & brazier-bell)
    8. sentinel_halberd.glb (2.25m crescent axe-halberd)
    9. sentinel_shield.glb  (1.15m notched Gothic heater-tower shield)
   10. wraith_censer.glb    (hanging spiked bronze thurible)

Coordinate Convention (matching Vesper Tide & game.js):
  - Blender: +Y forward, +X Right, -X Left, +Z Up.
  - glTF (export_yup=True): -Z forward, +X Right, -X Left, +Y Up.

Run headless via:
  blender --background --python tools/blender/build_chars.py
  blender --background --python tools/blender/build_chars.py -- --only hero_knight hero_greatsword
"""

import math
import os
import sys
import bmesh
from mathutils import Euler, Matrix, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
LIB_DIR = os.path.join(SCRIPT_DIR, "lib")
if LIB_DIR not in sys.path:
    sys.path.insert(0, LIB_DIR)

import common  # noqa: E402
import rigging  # noqa: E402

REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_DIR = os.path.join(REPO_ROOT, "games", "vesper-tide", "assets", "chars")


# ---------------------------------------------------------------------------
# Sculpting Primitives (closed, beveled, outward normals)
# ---------------------------------------------------------------------------


class PartBuilder:
    """Accumulates bmesh geometry for one armor piece or underbody segment."""

    def __init__(self):
        self.bm = bmesh.new()
        self.mats = []
        self.mat_map = {}

    def mat(self, name):
        if name not in self.mat_map:
            self.mat_map[name] = len(self.mats)
            self.mats.append(name)
        return self.mat_map[name]

    def recalc(self, faces):
        if faces:
            bmesh.ops.recalc_face_normals(self.bm, faces=list(faces))

    def to_object(self, name, location=(0.0, 0.0, 0.0), parent=None):
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=1e-5)
        self.bm.normal_update()
        return common.create_mesh_object(
            name,
            self.bm,
            mat_names=self.mats if self.mats else ["armor_silver"],
            location=location,
            parent=parent,
        )


def _faces_of_verts(bm, vert_set):
    return [f for f in bm.faces if all(v in vert_set for v in f.verts)]


def _merge_tmp_bm(dst_bm, src_bm, mat_idx=0, matrix=None):
    if matrix is not None:
        bmesh.ops.transform(src_bm, matrix=matrix, verts=src_bm.verts)
    vmap = {}
    for v in src_bm.verts:
        vmap[v.index] = dst_bm.verts.new(v.co)
    faces = []
    for f in src_bm.faces:
        try:
            nf = dst_bm.faces.new([vmap[v.index] for v in f.verts])
            nf.material_index = mat_idx
            nf.smooth = f.smooth
            faces.append(nf)
        except ValueError:
            pass
    src_bm.free()
    return list(vmap.values()), faces


def add_xform_box(pb, sx, sy, sz, cx=0.0, cy=0.0, cz=0.0, mat_name="armor_silver", rot_euler=None, bevel=0.0):
    mi = pb.mat(mat_name)
    if bevel > 0.0:
        tmp = bmesh.new()
        bmesh.ops.create_cube(tmp, size=1.0)
        bmesh.ops.scale(tmp, vec=(sx, sy, sz), verts=tmp.verts)
        eff = min(bevel, min(abs(sx), abs(sy), abs(sz)) * 0.24)
        if eff > 1e-4:
            bmesh.ops.bevel(tmp, geom=list(tmp.edges), offset=eff, segments=1, affect="EDGES", clamp_overlap=True)
        mat = Matrix.Translation((cx, cy, cz))
        if rot_euler is not None:
            mat = mat @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
        verts, faces = _merge_tmp_bm(pb.bm, tmp, mat_idx=mi, matrix=mat)
        pb.recalc(faces)
        return verts
    verts = common.add_box(pb.bm, sx, sy, sz, cx=cx, cy=cy, cz=cz, mat_idx=mi, rot_euler=rot_euler)
    pb.recalc(_faces_of_verts(pb.bm, set(verts)))
    return verts


def add_xform_cyl(pb, r1, r2, h, segs=10, cx=0.0, cy=0.0, cz=0.0, mat_name="armor_silver", rot_euler=None):
    mi = pb.mat(mat_name)
    verts = common.add_cylinder(
        pb.bm, r1, r2, h, segs=segs, cx=cx, cy=cy, cz=cz, mat_idx=mi, rot_euler=rot_euler, cap_ends=True
    )
    pb.recalc(_faces_of_verts(pb.bm, set(verts)))
    return verts


def add_xform_sphere(pb, rx, ry, rz, segs=10, rings=6, cx=0.0, cy=0.0, cz=0.0, mat_name="armor_silver", rot_euler=None):
    mi = pb.mat(mat_name)
    verts = common.add_sphere(
        pb.bm, rx, ry, rz, segs=segs, rings=rings, cx=cx, cy=cy, cz=cz, mat_idx=mi, rot_euler=rot_euler
    )
    pb.recalc(_faces_of_verts(pb.bm, set(verts)))
    return verts


def add_loft(pb, rings_pts, mat_name="armor_silver", cap_bottom=True, cap_top=True, xform=None):
    mi = pb.mat(mat_name)
    bm = pb.bm
    n = len(rings_pts[0])
    v_rings = []
    all_verts = []
    for ring in rings_pts:
        vr = []
        for p in ring:
            pt = Vector(p)
            if xform is not None:
                pt = xform @ pt
            v = bm.verts.new(pt)
            vr.append(v)
            all_verts.append(v)
        v_rings.append(vr)

    faces = []
    for ri in range(len(v_rings) - 1):
        r0, r1 = v_rings[ri], v_rings[ri + 1]
        for i in range(n):
            j = (i + 1) % n
            try:
                f = bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
                f.material_index = mi
                faces.append(f)
            except ValueError:
                pass

    if cap_bottom and len(v_rings) > 0:
        center_b = sum((v.co for v in v_rings[0]), Vector((0, 0, 0))) / n
        vc = bm.verts.new(center_b)
        all_verts.append(vc)
        r0 = v_rings[0]
        for i in range(n):
            j = (i + 1) % n
            try:
                f = bm.faces.new((vc, r0[j], r0[i]))
                f.material_index = mi
                faces.append(f)
            except ValueError:
                pass

    if cap_top and len(v_rings) > 0:
        center_t = sum((v.co for v in v_rings[-1]), Vector((0, 0, 0))) / n
        vc = bm.verts.new(center_t)
        all_verts.append(vc)
        rt = v_rings[-1]
        for i in range(n):
            j = (i + 1) % n
            try:
                f = bm.faces.new((vc, rt[i], rt[j]))
                f.material_index = mi
                faces.append(f)
            except ValueError:
                pass

    pb.recalc(faces)
    return all_verts


def add_lathe_solid(pb, profile_rz, segs=12, cx=0.0, cy=0.0, cz=0.0, mat_name="armor_silver", rot_euler=None):
    xform = Matrix.Translation((cx, cy, cz))
    if rot_euler is not None:
        xform = xform @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    rings = []
    for r, z in profile_rz:
        rr = max(0.002, r)
        ring = []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            ring.append((rr * math.cos(a), rr * math.sin(a), z))
        rings.append(ring)
    return add_loft(pb, rings, mat_name=mat_name, cap_bottom=True, cap_top=True, xform=xform)


def add_curved_tube(pb, points, radii, segs=8, mat_name="iron_forged", cap_ends=True):
    if len(points) < 2:
        return []
    pts = [Vector(p) for p in points]
    rings = []
    prev_tan = (pts[1] - pts[0]).normalized()
    up = Vector((0, 0, 1)) if abs(prev_tan.z) < 0.9 else Vector((1, 0, 0))
    norm = prev_tan.cross(up).normalized()
    binorm = prev_tan.cross(norm).normalized()

    for idx, p in enumerate(pts):
        if idx == 0:
            tan = (pts[1] - pts[0]).normalized()
        elif idx == len(pts) - 1:
            tan = (pts[-1] - pts[-2]).normalized()
        else:
            tan = (pts[idx + 1] - pts[idx - 1]).normalized()
        if tan.length < 1e-6:
            tan = prev_tan
        rot_q = prev_tan.rotation_difference(tan)
        norm = (rot_q @ norm).normalized()
        binorm = tan.cross(norm).normalized()
        prev_tan = tan

        r = max(0.002, radii[idx])
        ring = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            offset = (norm * math.cos(a) + binorm * math.sin(a)) * r
            ring.append(tuple(p + offset))
        rings.append(ring)

    return add_loft(pb, rings, mat_name=mat_name, cap_bottom=cap_ends, cap_top=cap_ends)


def add_elliptical_tube(pb, samples, segs=10, mat_name="chainmail_dark", cap_ends=True):
    if len(samples) < 2:
        return []
    pts = [Vector(s[0]) for s in samples]
    rings = []
    prev_tan = (pts[1] - pts[0]).normalized()
    ref_x = Vector((1.0, 0.0, 0.0))
    if abs(prev_tan.dot(ref_x)) > 0.9:
        ref_x = Vector((0.0, 1.0, 0.0))
    axis_y = prev_tan.cross(ref_x).normalized()
    axis_x = axis_y.cross(prev_tan).normalized()

    for idx, (c, rx, ry) in enumerate(samples):
        p = Vector(c)
        if idx == 0:
            tan = (pts[1] - pts[0]).normalized()
        elif idx == len(pts) - 1:
            tan = (pts[-1] - pts[-2]).normalized()
        else:
            tan = (pts[idx + 1] - pts[idx - 1]).normalized()
        if tan.length < 1e-6:
            tan = prev_tan
        rot_q = prev_tan.rotation_difference(tan)
        axis_x = (rot_q @ axis_x).normalized()
        axis_y = tan.cross(axis_x).normalized()
        prev_tan = tan

        ring = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            pt = p + axis_x * (rx * math.cos(a)) + axis_y * (ry * math.sin(a))
            ring.append(tuple(pt))
        rings.append(ring)
    return add_loft(pb, rings, mat_name=mat_name, cap_bottom=cap_ends, cap_top=cap_ends)


def add_hollow_bell_skirt(
    pb,
    r_top_x,
    r_top_y,
    r_bot_x,
    r_bot_y,
    height,
    thickness=0.025,
    segs=16,
    wave_amp=0.0,
    wave_freq=6,
    jagged_amp=0.0,
    cz_top=0.0,
    mat_name="cloth_wraith",
    steps=5,
):
    mi = pb.mat(mat_name)
    bm = pb.bm
    outer_rings = []
    inner_rings = []
    for si in range(steps + 1):
        t = si / steps
        rx = r_top_x + (r_bot_x - r_top_x) * (t ** 0.85)
        ry = r_top_y + (r_bot_y - r_top_y) * (t ** 0.85)
        o_ring = []
        i_ring = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            pleat = 1.0 + wave_amp * t * math.sin(a * wave_freq + t * 0.4)
            z_drop = jagged_amp * (t ** 1.4) * (0.5 + 0.5 * math.cos(a * wave_freq * 1.5))
            z = cz_top - t * height - z_drop
            ox = rx * pleat * math.cos(a)
            oy = ry * pleat * math.sin(a)
            ix = max(0.01, (rx * pleat - thickness)) * math.cos(a)
            iy = max(0.01, (ry * pleat - thickness)) * math.sin(a)
            o_ring.append(bm.verts.new((ox, oy, z)))
            i_ring.append(bm.verts.new((ix, iy, z)))
        outer_rings.append(o_ring)
        inner_rings.append(i_ring)

    faces = []
    for si in range(steps):
        ro0, ro1 = outer_rings[si], outer_rings[si + 1]
        ri0, ri1 = inner_rings[si], inner_rings[si + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            f_out = bm.faces.new((ro0[s], ro1[s], ro1[sn], ro0[sn]))
            f_out.material_index = mi
            faces.append(f_out)
            f_in = bm.faces.new((ri0[sn], ri1[sn], ri1[s], ri0[s]))
            f_in.material_index = mi
            faces.append(f_in)

    for s in range(segs):
        sn = (s + 1) % segs
        ft = bm.faces.new((outer_rings[0][s], outer_rings[0][sn], inner_rings[0][sn], inner_rings[0][s]))
        ft.material_index = mi
        faces.append(ft)
        fb = bm.faces.new((outer_rings[-1][sn], outer_rings[-1][s], inner_rings[-1][s], inner_rings[-1][sn]))
        fb.material_index = mi
        faces.append(fb)

    pb.recalc(faces)
    return [v for r in outer_rings + inner_rings for v in r]


def add_chain_links(pb, p0, p1, count, link_len, link_w, wire_r, mat_name="iron_forged"):
    v0 = Vector(p0)
    v1 = Vector(p1)
    span = v1 - v0
    if span.length < 1e-5:
        return
    axis = span.normalized()
    up = Vector((1, 0, 0)) if abs(axis.x) < 0.9 else Vector((0, 1, 0))
    n1 = axis.cross(up).normalized()
    n2 = axis.cross(n1).normalized()

    for i in range(count):
        t = (i + 0.5) / count
        center = v0 + span * t
        d_lat = n1 if (i % 2 == 0) else n2
        hl = link_len * 0.48
        hw = link_w * 0.5
        loop_pts = [
            center - axis * hl - d_lat * hw * 0.7,
            center + axis * hl - d_lat * hw * 0.7,
            center + axis * hl + d_lat * hw * 0.7,
            center - axis * hl + d_lat * hw * 0.7,
            center - axis * hl - d_lat * hw * 0.7,
        ]
        add_curved_tube(pb, loop_pts, [wire_r] * len(loop_pts), segs=4, mat_name=mat_name, cap_ends=False)


def add_barnacles(pb, centers, scale=1.0, mat_name="stone_moss"):
    for cx, cy, cz, nx, ny, nz in centers:
        nvec = Vector((nx, ny, nz)).normalized()
        rot = Vector((0, 0, 1)).rotation_difference(nvec).to_euler("XYZ")
        add_xform_cyl(
            pb, 0.032 * scale, 0.016 * scale, 0.030 * scale, segs=6,
            cx=cx, cy=cy, cz=cz, mat_name=mat_name, rot_euler=rot,
        )


# ---------------------------------------------------------------------------
# Continuous Chainmail Underbody Builder (gap-free joint sleeves!)
# ---------------------------------------------------------------------------


def add_humanoid_chainmail_underbody(
    parts_list,
    *,
    scale=1.0,
    width_scale=1.0,
    mat_mail="chainmail_dark",
    pelvis_z=0.98,
    chest_z=1.39,
    head_z=1.71,
    shoulder_x=0.25,
    shoulder_z=1.56,
    elbow_x=0.29,
    elbow_z=1.27,
    wrist_x=0.31,
    wrist_z=1.00,
    hip_x=0.115,
    hip_z=0.94,
    knee_z=0.50,
    ankle_z=0.06,
    include_skirt=True,
):
    """Build continuous multi-ring chainmail sleeves across torso, arms, legs, and hauberk skirt."""
    s = scale
    ws = width_scale

    pb_torso = PartBuilder()
    torso_rings = []
    torso_specs = [
        (pelvis_z - 0.14 * s, 0.135 * s * ws, 0.095 * s * ws),
        (pelvis_z - 0.04 * s, 0.148 * s * ws, 0.105 * s * ws),
        (pelvis_z + 0.06 * s, 0.142 * s * ws, 0.102 * s * ws),
        (pelvis_z + 0.18 * s, 0.132 * s * ws, 0.096 * s * ws),
        (chest_z - 0.04 * s, 0.155 * s * ws, 0.110 * s * ws),
        (chest_z + 0.08 * s, 0.185 * s * ws, 0.125 * s * ws),
        (shoulder_z + 0.02 * s, 0.175 * s * ws, 0.115 * s * ws),
        (head_z - 0.08 * s, 0.085 * s, 0.082 * s),
        (head_z + 0.02 * s, 0.068 * s, 0.068 * s),
    ]
    for z, rx, ry in torso_specs:
        ring = []
        for i in range(10):
            a = 2.0 * math.pi * i / 10
            ring.append((rx * math.cos(a), ry * math.sin(a), z))
        torso_rings.append(ring)
    add_loft(pb_torso, torso_rings, mat_name=mat_mail, cap_bottom=True, cap_top=True)
    parts_list.append((
        pb_torso.to_object("mail_torso"),
        {"mode": "capsule", "bones": ["pelvis", "spine_01", "spine_02", "chest", "neck", "head"], "sigma": 0.12 * s},
    ))

    if include_skirt:
        pb_skirt = PartBuilder()
        skirt_rings = []
        z_top = pelvis_z + 0.04 * s
        z_bot = pelvis_z - 0.22 * s
        for idx in range(4):
            t = idx / 3.0
            z = z_top + (z_bot - z_top) * t
            rx = (0.158 + 0.045 * t) * s * ws
            ry = (0.118 + 0.032 * t) * s * ws
            ring = []
            for i in range(12):
                a = 2.0 * math.pi * i / 12
                pleat = 1.0 + 0.03 * t * math.sin(a * 6.0)
                ring.append((rx * pleat * math.cos(a), ry * pleat * math.sin(a), z))
            skirt_rings.append(ring)
        add_loft(pb_skirt, skirt_rings, mat_name=mat_mail, cap_bottom=True, cap_top=True)
        parts_list.append((
            pb_skirt.to_object("mail_skirt"),
            {"mode": "skirt", "z_top": z_top, "z_bot": z_bot, "side_deadzone": 0.05 * s},
        ))

    for side, sname in ((-1.0, "L"), (1.0, "R")):
        pb_arm = PartBuilder()
        arm_samples = [
            ((side * 0.14 * s * ws, 0.0, shoulder_z - 0.02 * s), 0.072 * s * ws, 0.072 * s * ws),
            ((side * shoulder_x, 0.0, shoulder_z), 0.062 * s * ws, 0.062 * s * ws),
            ((side * (shoulder_x + elbow_x) * 0.5, 0.0, (shoulder_z + elbow_z) * 0.5), 0.054 * s * ws, 0.054 * s * ws),
            ((side * elbow_x, 0.0, elbow_z + 0.045 * s), 0.050 * s * ws, 0.050 * s * ws),
            ((side * elbow_x, 0.0, elbow_z), 0.048 * s * ws, 0.048 * s * ws),
            ((side * elbow_x, 0.0, elbow_z - 0.045 * s), 0.048 * s * ws, 0.048 * s * ws),
            ((side * (elbow_x + wrist_x) * 0.5, 0.0, (elbow_z + wrist_z) * 0.5), 0.045 * s * ws, 0.045 * s * ws),
            ((side * wrist_x, 0.0, wrist_z - 0.02 * s), 0.036 * s * ws, 0.036 * s * ws),
        ]
        add_elliptical_tube(pb_arm, arm_samples, segs=8, mat_name=mat_mail, cap_ends=True)
        parts_list.append((
            pb_arm.to_object(f"mail_arm_{sname}"),
            {
                "mode": "capsule",
                "bones": ["chest", f"clavicle_{sname}", f"upper_arm_{sname}", f"forearm_{sname}", f"hand_{sname}"],
                "sigma": 0.085 * s,
            },
        ))

        pb_leg = PartBuilder()
        hx = side * hip_x
        leg_samples = [
            ((hx * 0.85, 0.0, hip_z + 0.04 * s), 0.086 * s * ws, 0.086 * s * ws),
            ((hx, 0.0, hip_z), 0.078 * s * ws, 0.080 * s * ws),
            ((hx, 0.0, (hip_z + knee_z) * 0.5), 0.070 * s * ws, 0.074 * s * ws),
            ((hx, 0.0, knee_z + 0.06 * s), 0.060 * s * ws, 0.064 * s * ws),
            ((hx, 0.0, knee_z), 0.056 * s * ws, 0.060 * s * ws),
            ((hx, 0.0, knee_z - 0.06 * s), 0.056 * s * ws, 0.060 * s * ws),
            ((hx, 0.0, (knee_z + ankle_z) * 0.5), 0.058 * s * ws, 0.062 * s * ws),
            ((hx, 0.0, ankle_z), 0.040 * s * ws, 0.042 * s * ws),
        ]
        add_elliptical_tube(pb_leg, leg_samples, segs=8, mat_name=mat_mail, cap_ends=True)
        parts_list.append((
            pb_leg.to_object(f"mail_leg_{sname}"),
            {
                "mode": "capsule",
                "bones": ["pelvis", f"thigh_{sname}", f"shin_{sname}", f"foot_{sname}"],
                "sigma": 0.095 * s,
            },
        ))


# ---------------------------------------------------------------------------
# Shared Rigid Gothic Armor Piece Builders
# ---------------------------------------------------------------------------


def build_gothic_cuirass(pb, scale=1.0, mat_main="armor_silver", mat_trim="armor_gold", mat_dark="armor_dark",
                         mat_cloth="cloth_crimson", fluted=True):
    s = scale
    segs = 14
    profile_specs = [
        (-0.04 * s, 0.150 * s, 0.112 * s, 0.106 * s, 0.018 * s),
        (0.04 * s, 0.178 * s, 0.132 * s, 0.122 * s, 0.036 * s),
        (0.14 * s, 0.215 * s, 0.155 * s, 0.135 * s, 0.044 * s),
        (0.22 * s, 0.195 * s, 0.136 * s, 0.126 * s, 0.026 * s),
        (0.27 * s, 0.118 * s, 0.098 * s, 0.098 * s, 0.010 * s),
    ]
    rings = []
    for z, rx, ryf, ryb, keel in profile_specs:
        ring = []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            ca, sa = math.cos(a), math.sin(a)
            x = rx * ca
            y = ryf * sa + keel * (sa ** 3) if sa >= 0 else ryb * sa - 0.012 * s * ((-sa) ** 3)
            ring.append((x, y, z))
        rings.append(ring)
    add_loft(pb, rings, mat_name=mat_main, cap_bottom=True, cap_top=True)

    if fluted:
        for side in (-1, 1):
            for fi in range(3):
                ox = side * (0.045 + fi * 0.042) * s
                rot_z = side * (0.12 + fi * 0.07)
                add_xform_box(
                    pb, 0.016 * s, 0.026 * s, 0.18 * s,
                    cx=ox, cy=(0.132 - fi * 0.016) * s, cz=0.12 * s,
                    mat_name=mat_main, rot_euler=(-0.18, side * -0.22, rot_z), bevel=0.003 * s,
                )

    add_xform_box(pb, 0.024 * s, 0.034 * s, 0.22 * s, cx=0.0, cy=0.182 * s, cz=0.12 * s,
                  mat_name=mat_trim, rot_euler=(-0.06, 0, 0), bevel=0.004 * s)
    add_lathe_solid(pb, [(0.125 * s, 0.23 * s), (0.110 * s, 0.265 * s), (0.096 * s, 0.29 * s)], segs=12, mat_name=mat_main)
    add_lathe_solid(pb, [(0.116 * s, 0.27 * s), (0.112 * s, 0.29 * s)], segs=12, mat_name=mat_trim)
    for side in (-1, 1):
        add_xform_box(
            pb, 0.045 * s, 0.18 * s, 0.026 * s,
            cx=side * 0.14 * s, cy=0.0, cz=0.24 * s,
            mat_name=mat_trim, rot_euler=(0.05, side * 0.28, 0), bevel=0.003 * s,
        )
    if mat_cloth:
        add_lathe_solid(pb, [(0.156 * s, -0.05 * s), (0.160 * s, -0.01 * s)], segs=12, mat_name=mat_cloth)


def build_pauldron(pb, side, scale=1.0, mat_main="armor_silver", mat_trim="armor_gold", mat_dark="armor_dark", spiked=False):
    s = scale
    add_xform_sphere(pb, 0.075 * s, 0.075 * s, 0.075 * s, segs=8, rings=5, mat_name=mat_dark)
    lame_specs = [
        (0.02 * s, 0.05 * s, 0.12 * s, 0.115 * s, 0.095 * s, side * 0.25),
        (0.05 * s, -0.01 * s, 0.105 * s, 0.105 * s, 0.075 * s, side * 0.42),
        (0.07 * s, -0.065 * s, 0.092 * s, 0.092 * s, 0.060 * s, side * 0.56),
    ]
    for idx, (ox, oz, rx, ry, rz, roll) in enumerate(lame_specs):
        add_xform_sphere(
            pb, rx, ry, rz, segs=10, rings=5,
            cx=side * ox, cy=0.0, cz=oz, mat_name=mat_main, rot_euler=(0.0, roll, 0.0),
        )
        if idx in (0, 2):
            add_xform_cyl(
                pb, rx * 1.03, rx * 1.03, 0.018 * s, segs=10,
                cx=side * (ox + 0.01 * s), cy=0.0, cz=oz - rz * 0.35,
                mat_name=mat_trim, rot_euler=(0.0, roll, 0.0),
            )
    add_xform_box(
        pb, 0.024 * s, 0.115 * s, 0.078 * s,
        cx=-side * 0.045 * s, cy=0.0, cz=0.095 * s,
        mat_name=mat_main, rot_euler=(0.0, -side * 0.28, 0.0), bevel=0.004 * s,
    )
    add_xform_box(
        pb, 0.028 * s, 0.120 * s, 0.016 * s,
        cx=-side * 0.052 * s, cy=0.0, cz=0.132 * s,
        mat_name=mat_trim, rot_euler=(0.0, -side * 0.28, 0.0),
    )
    if spiked:
        for sy_off, pitch in [(-0.055, -0.35), (0.0, 0.0), (0.055, 0.35)]:
            add_xform_cyl(
                pb, 0.028 * s, 0.004 * s, 0.17 * s, segs=6,
                cx=side * 0.06 * s, cy=sy_off * s, cz=0.12 * s,
                mat_name=mat_trim, rot_euler=(pitch, side * 0.55, 0.0),
            )


def build_arm_upper(pb, length, scale=1.0, mat_main="armor_silver", mat_trim="armor_gold", mat_dark="armor_dark"):
    s = scale
    add_lathe_solid(
        pb,
        [(0.050 * s, -length + 0.025 * s), (0.058 * s, -length * 0.55), (0.066 * s, -0.05 * s), (0.056 * s, 0.0)],
        segs=9, mat_name=mat_main,
    )
    add_xform_cyl(pb, 0.062 * s, 0.062 * s, 0.018 * s, segs=9, cz=-length * 0.24, mat_name=mat_trim)


def build_forearm(pb, side, length, scale=1.0, mat_main="armor_silver", mat_trim="armor_gold", mat_dark="armor_dark"):
    s = scale
    add_xform_sphere(pb, 0.055 * s, 0.062 * s, 0.055 * s, segs=8, rings=4, cy=-0.014 * s, mat_name=mat_main)
    add_xform_box(
        pb, 0.022 * s, 0.095 * s, 0.075 * s,
        cx=side * 0.062 * s, cy=-0.015 * s, cz=0.0,
        mat_name=mat_main, rot_euler=(0.0, side * 0.25, side * -0.25), bevel=0.004 * s,
    )
    add_xform_sphere(pb, 0.018 * s, 0.018 * s, 0.018 * s, segs=6, rings=4,
                     cx=side * 0.068 * s, cy=-0.018 * s, cz=0.0, mat_name=mat_trim)
    add_lathe_solid(
        pb,
        [(0.044 * s, -length + 0.02 * s), (0.054 * s, -length * 0.45), (0.058 * s, -0.04 * s)],
        segs=9, mat_name=mat_main,
    )
    add_xform_cyl(pb, 0.048 * s, 0.052 * s, 0.020 * s, segs=9, cz=-length + 0.03 * s, mat_name=mat_trim)


def build_hand_fist(pb, side, scale=1.0, mat_main="armor_silver", mat_trim="armor_gold", mat_dark="armor_dark"):
    s = scale
    add_xform_cyl(pb, 0.052 * s, 0.044 * s, 0.06 * s, segs=8, cz=0.02 * s, mat_name=mat_main)
    add_xform_box(pb, 0.064 * s, 0.068 * s, 0.078 * s, cx=side * 0.006 * s, cy=0.022 * s, cz=-0.032 * s,
                  mat_name=mat_main, bevel=0.006 * s)
    add_xform_box(pb, 0.068 * s, 0.026 * s, 0.022 * s, cx=side * 0.008 * s, cy=0.052 * s, cz=-0.065 * s,
                  mat_name=mat_trim)
    add_xform_box(pb, 0.056 * s, 0.046 * s, 0.036 * s, cx=0.0, cy=0.078 * s, cz=-0.045 * s,
                  mat_name=mat_dark, rot_euler=(0.35, 0, 0))
    add_xform_box(pb, 0.024 * s, 0.052 * s, 0.026 * s, cx=-side * 0.028 * s, cy=0.055 * s, cz=-0.015 * s,
                  mat_name=mat_dark, rot_euler=(-0.3, 0, side * 0.35))


def build_thigh(pb, length, scale=1.0, mat_main="armor_silver", mat_trim="armor_gold", mat_dark="armor_dark"):
    s = scale
    add_lathe_solid(
        pb,
        [(0.070 * s, -length + 0.035 * s), (0.084 * s, -length * 0.50), (0.098 * s, -0.06 * s), (0.084 * s, -0.01 * s)],
        segs=10, mat_name=mat_main,
    )
    add_xform_box(pb, 0.024 * s, 0.030 * s, length * 0.70, cx=0.0, cy=0.084 * s, cz=-length * 0.48,
                  mat_name=mat_main)
    add_xform_cyl(pb, 0.088 * s, 0.086 * s, 0.020 * s, segs=10, cz=-length * 0.74, mat_name=mat_trim)


def build_shin(pb, side, length, scale=1.0, mat_main="armor_silver", mat_trim="armor_gold", mat_dark="armor_dark"):
    s = scale
    add_xform_sphere(pb, 0.072 * s, 0.086 * s, 0.074 * s, segs=8, rings=4, cy=0.024 * s, mat_name=mat_main)
    add_xform_box(pb, 0.022 * s, 0.095 * s, 0.082 * s, cx=side * 0.076 * s, cy=0.005 * s, cz=0.0,
                  mat_name=mat_main, rot_euler=(0, 0, side * 0.28), bevel=0.004 * s)
    add_xform_sphere(pb, 0.018 * s, 0.020 * s, 0.018 * s, segs=6, rings=4,
                     cx=side * 0.083 * s, cy=0.005 * s, cz=0.0, mat_name=mat_trim)
    add_xform_box(pb, 0.026 * s, 0.028 * s, 0.090 * s, cx=0.0, cy=0.098 * s, cz=0.0, mat_name=mat_trim)
    add_lathe_solid(
        pb,
        [(0.050 * s, -length + 0.02 * s), (0.056 * s, -length * 0.78), (0.076 * s, -length * 0.42), (0.068 * s, -0.05 * s)],
        segs=10, mat_name=mat_main,
    )
    add_xform_box(pb, 0.020 * s, 0.026 * s, length * 0.74, cx=0.0, cy=0.066 * s, cz=-length * 0.50, mat_name=mat_main)
    add_xform_cyl(pb, 0.056 * s, 0.052 * s, 0.022 * s, segs=10, cz=-length + 0.045 * s, mat_name=mat_trim)


def build_sabaton(pb, sole_z, length=0.25, width=0.11, mat_main="armor_silver", mat_trim="armor_gold", mat_dark="armor_dark"):
    sole_h = 0.022
    sole_cz = sole_z + sole_h * 0.5
    rings = [
        [
            (-width * 0.45, -0.055, sole_z),
            (width * 0.45, -0.055, sole_z),
            (width * 0.50, length * 0.40, sole_z),
            (width * 0.22, length * 0.78, sole_z),
            (0.0, length * 0.96, sole_z + 0.004),
            (-width * 0.22, length * 0.78, sole_z),
            (-width * 0.50, length * 0.40, sole_z),
        ],
        [
            (-width * 0.44, -0.052, sole_z + 0.045),
            (width * 0.44, -0.052, sole_z + 0.045),
            (width * 0.46, length * 0.38, sole_z + 0.052),
            (width * 0.18, length * 0.75, sole_z + 0.032),
            (0.0, length * 0.92, sole_z + 0.016),
            (-width * 0.18, length * 0.75, sole_z + 0.032),
            (-width * 0.46, length * 0.38, sole_z + 0.052),
        ],
        [
            (-width * 0.36, -0.042, sole_z + 0.088),
            (width * 0.36, -0.042, sole_z + 0.088),
            (width * 0.30, length * 0.32, sole_z + 0.072),
            (width * 0.09, length * 0.65, sole_z + 0.040),
            (0.0, length * 0.78, sole_z + 0.022),
            (-width * 0.09, length * 0.65, sole_z + 0.040),
            (-width * 0.30, length * 0.32, sole_z + 0.072),
        ],
    ]
    add_loft(pb, rings, mat_name=mat_main, cap_bottom=True, cap_top=True)
    add_xform_box(pb, width * 0.88, length * 0.55, 0.018, cx=0.0, cy=length * 0.24, cz=sole_cz, mat_name=mat_dark)
    for t in (0.28, 0.46, 0.64):
        w_l = width * (0.88 - 0.52 * t)
        add_xform_box(pb, w_l, 0.022, 0.026, cx=0.0, cy=length * t, cz=sole_z + 0.068 - 0.038 * t,
                      mat_name=mat_trim, rot_euler=(0.28, 0, 0))
    add_xform_cyl(pb, width * 0.48, width * 0.50, 0.075, segs=9, cx=0.0, cy=-0.01, cz=sole_z + 0.085, mat_name=mat_main)


def build_pelvis_armor(pb, scale=1.0, mat_main="armor_silver", mat_trim="armor_gold", mat_dark="armor_dark", mat_cloth="cloth_crimson"):
    s = scale
    add_lathe_solid(pb, [(0.162 * s, 0.075 * s), (0.168 * s, 0.125 * s)], segs=12, mat_name=mat_dark)
    add_xform_box(pb, 0.072 * s, 0.032 * s, 0.065 * s, cx=0.0, cy=0.162 * s, cz=0.10 * s, mat_name=mat_trim, bevel=0.004 * s)
    add_lathe_solid(pb, [(0.185 * s, 0.015 * s), (0.165 * s, 0.075 * s)], segs=12, mat_name=mat_main)
    add_lathe_solid(pb, [(0.195 * s, -0.045 * s), (0.182 * s, 0.018 * s)], segs=12, mat_name=mat_main)
    add_lathe_solid(pb, [(0.200 * s, -0.052 * s), (0.195 * s, -0.035 * s)], segs=12, mat_name=mat_trim)
    for side in (-1, 1):
        add_xform_box(
            pb, 0.032 * s, 0.17 * s, 0.19 * s,
            cx=side * 0.195 * s, cy=0.01 * s, cz=-0.12 * s,
            mat_name=mat_main, rot_euler=(0.0, side * -0.14, 0.0), bevel=0.004 * s,
        )
        add_xform_box(
            pb, 0.036 * s, 0.175 * s, 0.022 * s,
            cx=side * 0.202 * s, cy=0.01 * s, cz=-0.205 * s,
            mat_name=mat_trim, rot_euler=(0.0, side * -0.14, 0.0),
        )
    if mat_cloth:
        for fy in (1, -1):
            add_xform_box(
                pb, 0.145 * s, 0.024 * s, 0.34 * s,
                cx=0.0, cy=fy * 0.168 * s, cz=-0.13 * s,
                mat_name=mat_cloth, rot_euler=(fy * -0.08, 0.0, 0.0),
            )
            add_xform_box(
                pb, 0.150 * s, 0.028 * s, 0.028 * s,
                cx=0.0, cy=fy * 0.180 * s, cz=-0.29 * s,
                mat_name=mat_trim, rot_euler=(fy * -0.08, 0.0, 0.0),
            )


def build_spine_lame(pb, z0, z1, r, scale=1.0, mat_main="armor_silver", mat_trim="armor_gold"):
    s = scale
    add_lathe_solid(pb, [(r * s, z0), ((r - 0.006) * s, z1)], segs=14, mat_name=mat_main)
    add_xform_sphere(pb, 0.016 * s, 0.016 * s, 0.016 * s, segs=6, rings=4,
                     cx=0.0, cy=r * s, cz=0.5 * (z0 + z1), mat_name=mat_trim)


def _ease_out(x):
    x = max(0.0, min(1.0, x))
    return 1.0 - (1.0 - x) ** 3


def _smooth(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3.0 - 2.0 * x)


# ---------------------------------------------------------------------------
# 1. HERO KNIGHT (1.89m Rigged & 11 Clips)
# ---------------------------------------------------------------------------


def _hero_arm_locomotion(solver, u, phase, is_run):
    s = math.sin(phase)
    c = math.cos(phase)
    if is_run:
        r_wrist = Vector((0.36 + 0.03 * s, 0.02 - 0.08 * s, 0.96 + 0.04 * abs(c)))
        l_wrist = Vector((-0.26 + 0.05 * s, 0.24 + 0.16 * s, 1.08 + 0.06 * abs(c)))
        solver.ik_arm(-1.0, l_wrist, elbow_out=0.50, elbow_up=-0.10)
        solver.ik_arm(1.0, r_wrist, elbow_out=0.55, elbow_up=-0.05)
        solver.set_hand_weapon_aim(Vector((0.35, -0.58, 0.72)), Vector((0.8, 0.4, 0.0)))
    else:
        r_wrist = Vector((0.33 + 0.02 * s, 0.08 + 0.10 * s, 0.96 + 0.02 * abs(c)))
        l_wrist = Vector((-0.30, 0.06 - 0.14 * s, 0.98 + 0.02 * abs(c)))
        solver.ik_arm(-1.0, l_wrist, elbow_out=0.45, elbow_up=-0.10)
        solver.ik_arm(1.0, r_wrist, elbow_out=0.48, elbow_up=-0.10)
        solver.set_hand_weapon_aim(Vector((0.18, 0.90 + 0.06 * s, 0.38)), Vector((0.9, -0.2, 0.0)))


def _bake_hero_knight_actions(arm_obj):
    fps = 24
    hip_x = 0.115
    hip_z = 0.94
    ankle_z = 0.06

    def anim_idle(solver, u):
        t = 2.0 * math.pi * u
        breath = math.sin(t)
        shift = math.sin(t * 0.5)
        solver.set_pelvis(offset_xyz=(0.01 * shift, 0.0, -0.035 + 0.012 * breath), pitch=0.04, yaw=-0.10)
        solver.set_spine_chain(forward_lean=0.04 - 0.018 * breath, twist_yaw=-0.12, side_roll=0.02 * breath)
        solver.ik_leg(-1.0, (-hip_x, 0.10, ankle_z), foot_yaw=0.08, knee_turnout=0.10)
        solver.ik_leg(1.0, (hip_x, -0.10, ankle_z), foot_yaw=-0.14, knee_turnout=0.10)
        solver.ik_arm(-1.0, Vector((-0.26, 0.16, 1.04 + 0.015 * breath)), elbow_out=0.42)
        solver.ik_arm(1.0, Vector((0.31, 0.12, 1.02 + 0.012 * breath)), elbow_out=0.48)
        solver.set_hand_weapon_aim(Vector((0.26, 0.88, 0.36 + 0.03 * breath)), Vector((0.85, -0.25, 0.1)))

    rigging.bake_action(arm_obj, "idle", 2.375, anim_idle, fps=fps, loop=True)

    def anim_walk(solver, u):
        rigging.eval_biomech_locomotion(
            solver, u,
            hip_x=hip_x, hip_z=hip_z, ankle_z_rest=ankle_z,
            stride_len=rigging.HERO_WALK_STRIDE, stance_frac=0.54, swing_height=0.13,
            pelvis_drop=0.050, bob_amp=0.025, sway_amp=0.032,
            pelvis_list_amp=0.045, pelvis_yaw_amp=0.09,
            forward_lean=math.radians(7.0), chest_twist_amp=0.13,
            arm_pose_fn=_hero_arm_locomotion, is_run=False,
        )

    rigging.bake_action(arm_obj, "walk", rigging.HERO_WALK_DURATION, anim_walk, fps=fps, loop=True)

    def anim_run(solver, u):
        rigging.eval_biomech_locomotion(
            solver, u,
            hip_x=hip_x, hip_z=hip_z, ankle_z_rest=ankle_z,
            stride_len=rigging.HERO_RUN_STRIDE, stance_frac=0.38, swing_height=0.28,
            pelvis_drop=0.095, bob_amp=0.042, sway_amp=0.028,
            pelvis_list_amp=0.06, pelvis_yaw_amp=0.14,
            forward_lean=math.radians(17.0), chest_twist_amp=0.22,
            arm_pose_fn=_hero_arm_locomotion, is_run=True,
        )

    rigging.bake_action(arm_obj, "run", rigging.HERO_RUN_DURATION, anim_run, fps=fps, loop=True)

    def anim_attack_1(solver, u):
        if u < 0.28:
            k = _smooth(u / 0.28)
            yaw, lean, lunge = -0.52 * k, -0.10 * k, -0.05 * k
            r_hand = Vector((0.46 * k + 0.30 * (1 - k), -0.05 * k + 0.12 * (1 - k), 1.48 * k + 1.02 * (1 - k)))
            l_hand = Vector((-0.24, 0.20, 1.08 + 0.14 * k))
            blade = Vector((0.65 * k + 0.26 * (1 - k), -0.20 * k + 0.88 * (1 - k), 0.74))
        elif u < 0.66:
            s = _ease_out((u - 0.28) / 0.38)
            yaw, lean, lunge = -0.52 + 1.18 * s, -0.10 + 0.34 * s, -0.05 + 0.20 * s
            r_hand = Vector((0.46 - 0.88 * s, -0.05 + 0.44 * s, 1.48 - 0.48 * s))
            l_hand = Vector((-0.24 - 0.14 * s, 0.20 - 0.15 * s, 1.22 - 0.24 * s))
            blade = Vector((0.65 - 1.45 * s, -0.20 + 0.85 * s, 0.74 - 0.62 * s))
        else:
            r = _smooth((u - 0.66) / 0.34)
            yaw = 0.66 * (1 - r) - 0.10 * r
            lean = 0.24 * (1 - r) + 0.04 * r
            lunge = 0.15 * (1 - r)
            r_hand = Vector((-0.42 * (1 - r) + 0.31 * r, 0.39 * (1 - r) + 0.12 * r, 1.00 + 0.02 * r))
            l_hand = Vector((-0.38 * (1 - r) - 0.26 * r, 0.05 * (1 - r) + 0.16 * r, 0.98 + 0.06 * r))
            blade = Vector((-0.80 * (1 - r) + 0.26 * r, 0.65 * (1 - r) + 0.88 * r, 0.12 * (1 - r) + 0.36 * r))

        solver.set_pelvis(offset_xyz=(0.0, lunge, -0.09 - 0.05 * abs(lean)), pitch=lean * 0.4, yaw=yaw * 0.45)
        solver.set_spine_chain(forward_lean=lean, twist_yaw=yaw * 0.75)
        solver.ik_leg(-1.0, (-hip_x - 0.03, 0.14 + max(0.0, lunge) * 0.9, ankle_z), foot_yaw=0.10)
        solver.ik_leg(1.0, (hip_x + 0.02, -0.18 - max(0.0, lunge) * 0.5, ankle_z), foot_yaw=-0.16)
        solver.ik_arm(-1.0, l_hand, elbow_out=0.52)
        solver.ik_arm(1.0, r_hand, elbow_out=0.56)
        solver.set_hand_weapon_aim(blade, Vector((0.0, 0.0, 1.0)))

    rigging.bake_action(arm_obj, "attack_1", 0.500, anim_attack_1, fps=fps, loop=False)

    def anim_attack_2(solver, u):
        if u < 0.26:
            k = _smooth(u / 0.26)
            yaw, lean = 0.58 * k, 0.12 * k
            r_hand = Vector((-0.26 * k + 0.31 * (1 - k), 0.32 * k + 0.12 * (1 - k), 0.94 * k + 1.02 * (1 - k)))
            l_hand = Vector((-0.34, 0.02, 1.00))
            blade = Vector((-0.78 * k + 0.26 * (1 - k), 0.25 * k + 0.88 * (1 - k), -0.35 * k + 0.36 * (1 - k)))
        elif u < 0.64:
            s = _ease_out((u - 0.26) / 0.38)
            yaw, lean = 0.58 - 1.24 * s, 0.12 - 0.18 * s
            r_hand = Vector((-0.26 + 0.74 * s, 0.32 + 0.05 * s, 0.94 + 0.52 * s))
            l_hand = Vector((-0.34 + 0.08 * s, 0.02 + 0.18 * s, 1.00 + 0.12 * s))
            blade = Vector((-0.78 + 1.48 * s, 0.25 + 0.35 * s, -0.35 + 1.05 * s))
        else:
            r = _smooth((u - 0.64) / 0.36)
            yaw = -0.66 * (1 - r) - 0.10 * r
            lean = -0.06 * (1 - r) + 0.04 * r
            r_hand = Vector((0.48 * (1 - r) + 0.31 * r, 0.37 * (1 - r) + 0.12 * r, 1.46 * (1 - r) + 1.02 * r))
            l_hand = Vector((-0.26, 0.20 * (1 - r) + 0.16 * r, 1.12 * (1 - r) + 1.04 * r))
            blade = Vector((0.70 * (1 - r) + 0.26 * r, 0.60 * (1 - r) + 0.88 * r, 0.70 * (1 - r) + 0.36 * r))

        solver.set_pelvis(offset_xyz=(0.0, 0.08 * math.sin(u * math.pi), -0.09), pitch=lean * 0.4, yaw=yaw * 0.45)
        solver.set_spine_chain(forward_lean=lean, twist_yaw=yaw * 0.75)
        solver.ik_leg(-1.0, (-hip_x - 0.02, -0.14, ankle_z), foot_yaw=0.10)
        solver.ik_leg(1.0, (hip_x + 0.03, 0.18, ankle_z), foot_yaw=-0.10)
        solver.ik_arm(-1.0, l_hand, elbow_out=0.48)
        solver.ik_arm(1.0, r_hand, elbow_out=0.52)
        solver.set_hand_weapon_aim(blade, Vector((0.0, 0.0, 1.0)))

    rigging.bake_action(arm_obj, "attack_2", 0.500, anim_attack_2, fps=fps, loop=False)

    def anim_attack_3(solver, u):
        if u < 0.38:
            k = _smooth(u / 0.38)
            lean, pelvis_z, lunge = -0.24 * k, 0.03 * k - 0.035 * (1 - k), -0.04 * k
            r_hand = Vector((0.12 * k + 0.31 * (1 - k), -0.04 * k + 0.12 * (1 - k), 1.88 * k + 1.02 * (1 - k)))
            l_hand = Vector((-0.02 * k - 0.26 * (1 - k), -0.02 * k + 0.16 * (1 - k), 1.80 * k + 1.04 * (1 - k)))
            blade = Vector((0.0, -0.85 * k + 0.88 * (1 - k), 0.52 * k + 0.36 * (1 - k)))
        elif u < 0.68:
            s = _ease_out((u - 0.38) / 0.30)
            lean, pelvis_z, lunge = -0.24 + 0.66 * s, 0.03 - 0.20 * s, -0.04 + 0.24 * s
            r_hand = Vector((0.12 - 0.06 * s, -0.04 + 0.52 * s, 1.88 - 1.06 * s))
            l_hand = Vector((-0.02 - 0.08 * s, -0.02 + 0.44 * s, 1.80 - 1.04 * s))
            blade = Vector((0.0, -0.85 + 1.80 * s, 0.52 - 0.85 * s))
        else:
            r = _smooth((u - 0.68) / 0.32)
            lean = 0.42 * (1 - r) + 0.04 * r
            pelvis_z = -0.17 * (1 - r) - 0.035 * r
            lunge = 0.20 * (1 - r)
            r_hand = Vector((0.06 * (1 - r) + 0.31 * r, 0.48 * (1 - r) + 0.12 * r, 0.82 * (1 - r) + 1.02 * r))
            l_hand = Vector((-0.10 * (1 - r) - 0.26 * r, 0.42 * (1 - r) + 0.16 * r, 0.76 * (1 - r) + 1.04 * r))
            blade = Vector((0.26 * r, 0.95 * (1 - r) + 0.88 * r, -0.33 * (1 - r) + 0.36 * r))

        solver.set_pelvis(offset_xyz=(0.0, lunge, pelvis_z), pitch=lean * 0.35)
        solver.set_spine_chain(forward_lean=lean, twist_yaw=0.0)
        solver.ik_leg(-1.0, (-hip_x - 0.02, 0.16 + max(0.0, lunge), ankle_z), foot_yaw=0.06)
        solver.ik_leg(1.0, (hip_x + 0.02, -0.16 - max(0.0, lunge) * 0.5, ankle_z), foot_yaw=-0.10)
        solver.ik_arm(-1.0, l_hand, elbow_out=0.55)
        solver.ik_arm(1.0, r_hand, elbow_out=0.55)
        solver.set_hand_weapon_aim(blade, Vector((1.0, 0.0, 0.0)))

    rigging.bake_action(arm_obj, "attack_3", 0.625, anim_attack_3, fps=fps, loop=False)

    def anim_cleave(solver, u):
        if u < 0.35:
            k = _smooth(u / 0.35)
            yaw, lean, lunge = -0.82 * k, -0.16 * k, -0.04 * k
            r_hand = Vector((0.48 * k + 0.31 * (1 - k), -0.12 * k + 0.12 * (1 - k), 1.44 * k + 1.02 * (1 - k)))
            l_hand = Vector((0.22 * k - 0.26 * (1 - k), 0.12 * k + 0.16 * (1 - k), 1.38 * k + 1.04 * (1 - k)))
            blade = Vector((0.92 * k + 0.26 * (1 - k), -0.38 * k + 0.88 * (1 - k), 0.25))
        elif u < 0.72:
            s = _ease_out((u - 0.35) / 0.37)
            yaw, lean, lunge = -0.82 + 1.85 * s, -0.16 + 0.44 * s, 0.22 * s
            ang = math.radians(-110.0 + 235.0 * s)
            r_hand = Vector((0.44 * math.cos(ang), 0.36 + 0.25 * math.sin(ang), 1.18))
            l_hand = Vector((0.28 * math.cos(ang - 0.3), 0.30 + 0.20 * math.sin(ang - 0.3), 1.12))
            blade = Vector((math.cos(ang), math.sin(ang), 0.05))
        else:
            r = _smooth((u - 0.72) / 0.28)
            yaw = 1.03 * (1 - r) - 0.10 * r
            lean = 0.28 * (1 - r) + 0.04 * r
            lunge = 0.22 * (1 - r)
            r_hand = Vector((-0.34 * (1 - r) + 0.31 * r, 0.42 * (1 - r) + 0.12 * r, 1.18 * (1 - r) + 1.02 * r))
            l_hand = Vector((-0.36 * (1 - r) - 0.26 * r, 0.22 * (1 - r) + 0.16 * r, 1.12 * (1 - r) + 1.04 * r))
            blade = Vector((-0.60 * (1 - r) + 0.26 * r, 0.80 * (1 - r) + 0.88 * r, 0.05 * (1 - r) + 0.36 * r))

        solver.set_pelvis(offset_xyz=(0.0, lunge, -0.11), pitch=lean * 0.35, yaw=yaw * 0.45)
        solver.set_spine_chain(forward_lean=lean, twist_yaw=yaw * 0.8)
        solver.ik_leg(-1.0, (-hip_x - 0.04, 0.18 + max(0.0, lunge), ankle_z), foot_yaw=0.14)
        solver.ik_leg(1.0, (hip_x + 0.04, -0.18 - max(0.0, lunge) * 0.5, ankle_z), foot_yaw=-0.14)
        solver.ik_arm(-1.0, l_hand, elbow_out=0.58)
        solver.ik_arm(1.0, r_hand, elbow_out=0.58)
        solver.set_hand_weapon_aim(blade, Vector((0.0, 0.0, 1.0)))

    rigging.bake_action(arm_obj, "cleave", 0.750, anim_cleave, fps=fps, loop=False)

    def anim_parry(solver, u):
        snap = math.sin(min(1.0, u * 1.6) * math.pi * 0.5) * (1.0 if u < 0.72 else (1.0 - _smooth((u - 0.72) / 0.28)))
        solver.set_pelvis(offset_xyz=(0.0, -0.04 * snap, -0.08 * snap - 0.035 * (1 - snap)), yaw=0.22 * snap - 0.10 * (1 - snap))
        solver.set_spine_chain(forward_lean=0.05, twist_yaw=0.28 * snap - 0.12 * (1 - snap))
        solver.ik_leg(-1.0, (-hip_x - 0.03 * snap, 0.14, ankle_z), foot_yaw=0.12)
        solver.ik_leg(1.0, (hip_x + 0.03 * snap, -0.12, ankle_z), foot_yaw=-0.14)
        l_hand = Vector((-0.26 + 0.22 * snap, 0.16 + 0.22 * snap, 1.04 + 0.28 * snap))
        r_hand = Vector((0.31 - 0.12 * snap, 0.12 + 0.28 * snap, 1.02 + 0.36 * snap))
        blade = Vector((0.26 - 0.90 * snap, 0.88 - 0.65 * snap, 0.36 + 0.42 * snap))
        solver.ik_arm(-1.0, l_hand, elbow_out=0.52)
        solver.ik_arm(1.0, r_hand, elbow_out=0.52)
        solver.set_hand_weapon_aim(blade, Vector((0.0, 1.0, 0.0)))

    rigging.bake_action(arm_obj, "parry", 0.417, anim_parry, fps=fps, loop=False)

    def anim_dash(solver, u):
        env = math.sin(math.pi * (u ** 0.7))
        solver.set_pelvis(offset_xyz=(0.0, 0.08 * env, -0.18 * env - 0.035), pitch=0.32 * env, yaw=-0.22 * env)
        solver.set_spine_chain(forward_lean=0.45 * env + 0.04, twist_yaw=-0.26 * env, neck_comp=0.7, head_comp=0.8)
        solver.ik_leg(-1.0, (-hip_x, 0.22 * env + 0.10, ankle_z + 0.05 * env))
        solver.ik_leg(1.0, (hip_x, -0.34 * env - 0.10, ankle_z + 0.14 * env), foot_pitch=-0.35 * env)
        l_hand = Vector((-0.24, 0.16 + 0.28 * env, 1.04 - 0.08 * env))
        r_hand = Vector((0.31 + 0.10 * env, 0.12 - 0.34 * env, 1.02 - 0.08 * env))
        blade = Vector((0.26 + 0.25 * env, 0.88 - 1.68 * env, 0.36 - 0.10 * env))
        solver.ik_arm(-1.0, l_hand, elbow_out=0.50)
        solver.ik_arm(1.0, r_hand, elbow_out=0.55)
        solver.set_hand_weapon_aim(blade, Vector((1.0, 0.0, 0.0)))

    rigging.bake_action(arm_obj, "dash", 0.417, anim_dash, fps=fps, loop=False)

    def anim_hurt(solver, u):
        rec = math.sin(u * math.pi)
        solver.set_pelvis(offset_xyz=(0.0, -0.06 * rec, -0.09 * rec - 0.035), pitch=-0.16 * rec, yaw=-0.14 * rec)
        solver.set_spine_chain(forward_lean=-0.32 * rec + 0.04, twist_yaw=-0.25 * rec)
        solver.ik_leg(-1.0, (-hip_x - 0.03 * rec, 0.10 - 0.06 * rec, ankle_z))
        solver.ik_leg(1.0, (hip_x + 0.03 * rec, -0.10 - 0.06 * rec, ankle_z))
        solver.ik_arm(-1.0, Vector((-0.26 - 0.18 * rec, 0.16 - 0.08 * rec, 1.04 + 0.16 * rec)), elbow_out=0.55)
        solver.ik_arm(1.0, Vector((0.31 + 0.18 * rec, 0.12 - 0.10 * rec, 1.02 + 0.14 * rec)), elbow_out=0.55)
        solver.set_hand_weapon_aim(Vector((0.35 + 0.2 * rec, 0.70 - 0.3 * rec, 0.45)), Vector((0.8, 0.0, 0.0)))

    rigging.bake_action(arm_obj, "hurt", 0.375, anim_hurt, fps=fps, loop=False)

    def anim_death(solver, u):
        if u < 0.45:
            k = _smooth(u / 0.45)
            solver.set_pelvis(offset_xyz=(0.0, -0.05 * k, -0.44 * k - 0.035), pitch=0.22 * k, roll=0.06 * k)
            solver.set_spine_chain(forward_lean=0.38 * k, twist_yaw=-0.15 * k, neck_comp=0.1, head_comp=0.1)
            solver.ik_leg(-1.0, (-hip_x - 0.04 * k, -0.12 * k + 0.08, ankle_z + 0.08 * k), foot_pitch=-0.5 * k)
            solver.ik_leg(1.0, (hip_x + 0.04 * k, -0.18 * k - 0.08, ankle_z + 0.06 * k), foot_pitch=-0.4 * k)
            solver.ik_arm(-1.0, Vector((-0.26 - 0.08 * k, 0.16 + 0.06 * k, 1.04 - 0.42 * k)), elbow_out=0.6)
            solver.ik_arm(1.0, Vector((0.31 + 0.06 * k, 0.12 + 0.04 * k, 1.02 - 0.44 * k)), elbow_out=0.6)
            solver.set_hand_weapon_aim(Vector((0.35, 0.70, 0.15 - 0.45 * k)), Vector((0.0, 0.0, 1.0)))
        else:
            k = _ease_out((u - 0.45) / 0.55)
            solver.set_pelvis(
                offset_xyz=(0.04 * k, 0.12 * k - 0.05, -0.475 - 0.34 * k),
                pitch=0.22 + 1.15 * k, roll=0.06 + 0.25 * k,
            )
            solver.set_spine_chain(forward_lean=0.38 - 0.15 * k, twist_yaw=-0.15 + 0.25 * k, neck_comp=0.0, head_comp=0.0)
            solver.ik_leg(-1.0, (-hip_x - 0.06, -0.22 * k - 0.04, ankle_z + 0.05), foot_pitch=-0.8 * k)
            solver.ik_leg(1.0, (hip_x + 0.06, -0.28 * k - 0.14, ankle_z + 0.04), foot_pitch=-0.7 * k)
            solver.ik_arm(-1.0, Vector((-0.34 - 0.12 * k, 0.22 + 0.28 * k, 0.62 - 0.46 * k)), elbow_out=0.6)
            solver.ik_arm(1.0, Vector((0.37 + 0.14 * k, 0.16 + 0.22 * k, 0.58 - 0.44 * k)), elbow_out=0.6)
            solver.set_hand_weapon_aim(Vector((0.75, 0.65, -0.05)), Vector((0.0, 0.0, 1.0)))

    rigging.bake_action(arm_obj, "death", 1.250, anim_death, fps=fps, loop=False)


def build_hero_knight():
    rigging.reset_rig_scene(fps=24)

    pelvis_z, spine1_z, spine2_z, chest_z = 0.98, 1.13, 1.26, 1.39
    neck_z, head_z, head_top_z = 1.63, 1.71, 1.89
    shoulder_x, shoulder_z = 0.25, 1.56
    elbow_x, elbow_z = 0.29, 1.27
    wrist_x, wrist_z = 0.31, 1.00
    hip_x, hip_z, knee_z, ankle_z = 0.115, 0.94, 0.50, 0.06
    ball_y, sole_z = 0.135, 0.02

    arm_obj = rigging.build_humanoid_armature(
        name="hero_knight_rig",
        pelvis_z=pelvis_z, spine1_z=spine1_z, spine2_z=spine2_z, chest_z=chest_z,
        neck_z=neck_z, head_z=head_z, head_top_z=head_top_z,
        neck_y=0.01, head_y=0.015,
        shoulder_x=shoulder_x, shoulder_z=shoulder_z, clavicle_x=0.06,
        elbow_x=elbow_x, elbow_z=elbow_z, wrist_x=wrist_x, wrist_z=wrist_z, hand_len=0.11,
        hip_x=hip_x, hip_z=hip_z, knee_z=knee_z, ankle_z=ankle_z, ankle_y=0.0,
        ball_y=ball_y, toe_tip_y=0.235, sole_z=sole_z,
        weapon_mode="sword", weapon_offset=(0.0, 0.06, -0.04),
        cape_y=-0.15, cape_x=0.21, cape_z=1.60, cape_c_y=-0.165, cape_c_z=1.62,
    )

    parts = []
    add_humanoid_chainmail_underbody(
        parts, scale=1.0, mat_mail="chainmail_dark",
        pelvis_z=pelvis_z, chest_z=chest_z, head_z=head_z,
        shoulder_x=shoulder_x, shoulder_z=shoulder_z,
        elbow_x=elbow_x, elbow_z=elbow_z, wrist_x=wrist_x, wrist_z=wrist_z,
        hip_x=hip_x, hip_z=hip_z, knee_z=knee_z, ankle_z=ankle_z,
    )

    pb_pelvis = PartBuilder()
    build_pelvis_armor(pb_pelvis, 1.0, "armor_silver", "armor_gold", "armor_dark", "cloth_crimson")
    parts.append((pb_pelvis.to_object("armor_pelvis", (0.0, 0.0, pelvis_z)), "pelvis"))

    pb_sp1 = PartBuilder()
    build_spine_lame(pb_sp1, 0.0, 0.09, 0.148, 1.0, "armor_silver", "armor_gold")
    parts.append((pb_sp1.to_object("armor_spine1", (0.0, 0.0, spine1_z)), "spine_01"))

    pb_sp2 = PartBuilder()
    build_spine_lame(pb_sp2, -0.01, 0.075, 0.145, 1.0, "armor_silver", "armor_gold")
    build_spine_lame(pb_sp2, 0.07, 0.14, 0.142, 1.0, "armor_silver", "armor_gold")
    parts.append((pb_sp2.to_object("armor_spine2", (0.0, 0.0, spine2_z)), "spine_02"))

    pb_chest = PartBuilder()
    build_gothic_cuirass(pb_chest, 1.0, "armor_silver", "armor_gold", "armor_dark", "cloth_crimson", fluted=True)
    for cx_p, cy_p, cz_p in [(-0.21, -0.15, 0.21), (0.0, -0.165, 0.23), (0.21, -0.15, 0.21)]:
        add_xform_sphere(pb_chest, 0.026, 0.022, 0.026, segs=8, rings=5, cx=cx_p, cy=cy_p, cz=cz_p, mat_name="armor_gold")
    parts.append((pb_chest.to_object("armor_chest", (0.0, 0.0, chest_z)), "chest"))

    pb_neck = PartBuilder()
    add_xform_cyl(pb_neck, 0.078, 0.070, 0.11, segs=10, cz=0.04, mat_name="armor_dark")
    add_xform_cyl(pb_neck, 0.082, 0.078, 0.03, segs=10, cz=0.0, mat_name="armor_silver")
    parts.append((pb_neck.to_object("armor_neck", (0.0, 0.01, neck_z)), "neck"))

    pb_head = PartBuilder()
    segs = 14
    sallet_specs = [
        (-0.045, -0.055, 0.105, 0.085, 0.195),
        (0.015, -0.030, 0.112, 0.115, 0.175),
        (0.065, -0.008, 0.108, 0.132, 0.132),
        (0.118, 0.000, 0.086, 0.105, 0.110),
        (0.155, 0.000, 0.038, 0.050, 0.055),
    ]
    s_rings = []
    for z, ys, rx, ryf, ryb in sallet_specs:
        r = []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            ca, sa = math.cos(a), math.sin(a)
            r.append((rx * ca, ys + (ryf * sa if sa >= 0 else ryb * sa), z))
        s_rings.append(r)
    add_loft(pb_head, s_rings, mat_name="armor_silver", cap_bottom=True, cap_top=True)
    add_xform_box(pb_head, 0.145, 0.115, 0.085, cx=0.0, cy=0.058, cz=-0.022,
                  mat_name="armor_silver", rot_euler=(-0.15, 0, 0), bevel=0.010)
    add_xform_box(pb_head, 0.040, 0.042, 0.090, cx=0.0, cy=0.110, cz=-0.018,
                  mat_name="armor_gold", rot_euler=(-0.22, 0, 0), bevel=0.004)
    add_xform_box(pb_head, 0.165, 0.032, 0.026, cx=0.0, cy=0.118, cz=0.042, mat_name="armor_dark")
    add_xform_box(pb_head, 0.130, 0.018, 0.012, cx=0.0, cy=0.125, cz=0.038, mat_name="eye_glow")
    add_xform_box(pb_head, 0.195, 0.055, 0.024, cx=0.0, cy=0.118, cz=0.062,
                  mat_name="armor_gold", rot_euler=(0.15, 0, 0), bevel=0.004)
    for k in range(6):
        t = k / 5.0
        ang = -0.3 + t * 1.45
        add_xform_box(
            pb_head, 0.022, 0.065, 0.038,
            cx=0.0, cy=0.06 - t * 0.21, cz=0.155 * math.cos(ang * 0.4) + 0.015,
            mat_name="armor_gold", rot_euler=(ang * 0.4, 0, 0), bevel=0.003,
        )
    add_curved_tube(
        pb_head,
        [(0.0, -0.02, 0.175), (0.0, -0.13, 0.155), (0.0, -0.24, 0.08), (0.0, -0.29, -0.05)],
        [0.020, 0.028, 0.024, 0.010],
        segs=7, mat_name="cloth_crimson",
    )
    parts.append((pb_head.to_object("armor_head", (0.0, 0.015, head_z)), "head"))

    for side, sname in ((-1.0, "L"), (1.0, "R")):
        ua_len = math.hypot(elbow_x - shoulder_x, shoulder_z - elbow_z)
        fa_len = math.hypot(wrist_x - elbow_x, elbow_z - wrist_z)

        pb_ua = PartBuilder()
        build_pauldron(pb_ua, side, 1.0, "armor_silver", "armor_gold", "armor_dark")
        build_arm_upper(pb_ua, ua_len, 1.0, "armor_silver", "armor_gold", "armor_dark")
        parts.append((pb_ua.to_object(f"armor_ua_{sname}", (side * shoulder_x, 0.0, shoulder_z)), f"upper_arm_{sname}"))

        pb_fa = PartBuilder()
        build_forearm(pb_fa, side, fa_len, 1.0, "armor_silver", "armor_gold", "armor_dark")
        parts.append((pb_fa.to_object(f"armor_fa_{sname}", (side * elbow_x, 0.0, elbow_z)), f"forearm_{sname}"))

        pb_ha = PartBuilder()
        build_hand_fist(pb_ha, side, 1.0, "armor_silver", "armor_gold", "armor_dark")
        parts.append((pb_ha.to_object(f"armor_ha_{sname}", (side * wrist_x, 0.0, wrist_z)), f"hand_{sname}"))

    for side, sname in ((-1.0, "L"), (1.0, "R")):
        th_len = hip_z - knee_z
        sn_len = knee_z - ankle_z

        pb_th = PartBuilder()
        build_thigh(pb_th, th_len, 1.0, "armor_silver", "armor_gold", "armor_dark")
        parts.append((pb_th.to_object(f"armor_th_{sname}", (side * hip_x, 0.0, hip_z)), f"thigh_{sname}"))

        pb_sn = PartBuilder()
        build_shin(pb_sn, side, sn_len, 1.0, "armor_silver", "armor_gold", "armor_dark")
        parts.append((pb_sn.to_object(f"armor_sn_{sname}", (side * hip_x, 0.0, knee_z)), f"shin_{sname}"))

        pb_ft = PartBuilder()
        build_sabaton(pb_ft, sole_z=-ankle_z, length=0.25, width=0.105,
                      mat_main="armor_silver", mat_trim="armor_gold", mat_dark="armor_dark")
        parts.append((
            pb_ft.to_object(f"armor_ft_{sname}", (side * hip_x, 0.0, ankle_z)),
            {"mode": "split_y", "bone_a": f"foot_{sname}", "bone_b": f"toe_{sname}", "y0": ball_y - 0.025, "y1": ball_y + 0.025},
        ))

    hero_mesh = rigging.bind_mesh_to_armature(arm_obj, parts, mesh_name="hero_knight_mesh", smooth_deg=44.0, uv_scale=0.55)
    _bake_hero_knight_actions(arm_obj)
    rigging.export_rigged_glb(arm_obj, [hero_mesh], os.path.join(OUT_DIR, "hero_knight.glb"))


# ---------------------------------------------------------------------------
# 2. BOSS ODRAN, THE BELL-WARDEN (4.50m Colossus, 7 Clips)
# ---------------------------------------------------------------------------


def _odran_arm_locomotion(solver, u, phase, is_run):
    s = math.sin(phase)
    c = math.cos(phase)
    if is_run:
        # Bell Charge bull-rush arms braced
        solver.ik_arm(-1.0, Vector((-0.68, 0.56 + 0.14 * s, 2.25 + 0.10 * c)), elbow_out=0.65)
        solver.ik_arm(1.0, Vector((0.88, -0.30 - 0.12 * s, 2.35 + 0.10 * c)), elbow_out=0.60)
        solver.set_hand_weapon_aim(Vector((0.25, -0.45, 0.85)), Vector((1.0, 0.0, 0.0)))
    else:
        # Heavy menacing flail walk
        solver.ik_arm(-1.0, Vector((-0.78, 0.16 - 0.30 * s, 2.24 + 0.08 * abs(c))), elbow_out=0.58)
        solver.ik_arm(1.0, Vector((0.84 + 0.06 * s, 0.24 + 0.26 * s, 2.20 + 0.08 * abs(c))), elbow_out=0.58)
        solver.set_hand_weapon_aim(Vector((0.18, 0.58 + 0.12 * s, 0.78)), Vector((1.0, 0.0, 0.0)))


def _bake_boss_odran_actions(arm_obj):
    fps = 24
    hip_x = 0.30
    hip_z = 2.04
    ankle_z = 0.12

    # 1. idle (2.80s loop)
    def anim_idle(solver, u):
        t = 2.0 * math.pi * u
        breath = math.sin(t)
        solver.set_pelvis(offset_xyz=(0.02 * math.sin(t * 0.5), 0.0, -0.06 + 0.03 * breath), pitch=0.05, yaw=-0.08)
        solver.set_spine_chain(forward_lean=0.06 - 0.025 * breath, twist_yaw=-0.10, side_roll=0.02 * breath)
        solver.ik_leg(-1.0, (-hip_x - 0.04, 0.20, ankle_z), foot_yaw=0.10, knee_turnout=0.12)
        solver.ik_leg(1.0, (hip_x + 0.04, -0.18, ankle_z), foot_yaw=-0.12, knee_turnout=0.12)
        solver.ik_arm(-1.0, Vector((-0.74, 0.28, 2.28 + 0.04 * breath)), elbow_out=0.52)
        solver.ik_arm(1.0, Vector((0.82, 0.26, 2.22 + 0.03 * breath)), elbow_out=0.56)
        solver.set_hand_weapon_aim(Vector((0.15, 0.62, 0.76 + 0.04 * breath)), Vector((1.0, 0.0, 0.0)))

    rigging.bake_action(arm_obj, "idle", 2.750, anim_idle, fps=fps, loop=True)

    # 2. walk (1.30s loop, stride=2.25m)
    def anim_walk(solver, u):
        rigging.eval_biomech_locomotion(
            solver, u,
            hip_x=hip_x, hip_z=hip_z, ankle_z_rest=ankle_z,
            stride_len=rigging.ODRAN_WALK_STRIDE, stance_frac=0.56, swing_height=0.30,
            pelvis_drop=0.16, bob_amp=0.07, sway_amp=0.09,
            pelvis_list_amp=0.05, pelvis_yaw_amp=0.11,
            forward_lean=math.radians(8.0), chest_twist_amp=0.16,
            arm_pose_fn=_odran_arm_locomotion, is_run=False,
        )

    rigging.bake_action(arm_obj, "walk", rigging.ODRAN_WALK_DURATION, anim_walk, fps=fps, loop=True)

    # 3. flail_slam (1.10s one-shot): Overhead two-handed smash into floor
    def anim_flail_slam(solver, u):
        if u < 0.44:
            k = _smooth(u / 0.44)
            lean, pel_z, lunge = -0.26 * k, 0.08 * k - 0.06, -0.12 * k
            r_hand = Vector((0.40 * k + 0.82 * (1 - k), -0.15 * k + 0.26 * (1 - k), 4.15 * k + 2.22 * (1 - k)))
            l_hand = Vector((-0.36 * k - 0.74 * (1 - k), -0.05 * k + 0.28 * (1 - k), 3.95 * k + 2.28 * (1 - k)))
            blade = Vector((0.0, -0.65 * k + 0.62 * (1 - k), 0.76))
        elif u < 0.70:
            s = _ease_out((u - 0.44) / 0.26)
            lean, pel_z, lunge = -0.26 + 0.78 * s, 0.02 - 0.34 * s, -0.12 + 0.44 * s
            r_hand = Vector((0.40 - 0.14 * s, -0.15 + 1.15 * s, 4.15 - 2.38 * s))
            l_hand = Vector((-0.36 + 0.12 * s, -0.05 + 1.00 * s, 3.95 - 2.24 * s))
            blade = Vector((0.0, -0.65 + 1.55 * s, 0.76 - 1.15 * s))
        else:
            r = _smooth((u - 0.70) / 0.30)
            lean = 0.52 * (1 - r) + 0.06 * r
            pel_z = -0.32 * (1 - r) - 0.06 * r
            lunge = 0.32 * (1 - r)
            r_hand = Vector((0.26 * (1 - r) + 0.82 * r, 1.00 * (1 - r) + 0.26 * r, 1.77 * (1 - r) + 2.22 * r))
            l_hand = Vector((-0.24 * (1 - r) - 0.74 * r, 0.95 * (1 - r) + 0.28 * r, 1.71 * (1 - r) + 2.28 * r))
            blade = Vector((0.15 * r, 0.90 * (1 - r) + 0.62 * r, -0.39 * (1 - r) + 0.76 * r))

        solver.set_pelvis(offset_xyz=(0.0, lunge, pel_z), pitch=lean * 0.35)
        solver.set_spine_chain(forward_lean=lean)
        solver.ik_leg(-1.0, (-hip_x - 0.05, 0.26 + max(0.0, lunge), ankle_z), foot_yaw=0.10)
        solver.ik_leg(1.0, (hip_x + 0.05, -0.24 - max(0.0, lunge) * 0.4, ankle_z), foot_yaw=-0.12)
        solver.ik_arm(-1.0, l_hand, elbow_out=0.58)
        solver.ik_arm(1.0, r_hand, elbow_out=0.58)
        solver.set_hand_weapon_aim(blade, Vector((1.0, 0.0, 0.0)))

    rigging.bake_action(arm_obj, "flail_slam", 1.125, anim_flail_slam, fps=fps, loop=False)

    # 4. bell_charge (0.75s loop): Thunderous bull-rush charge
    def anim_bell_charge(solver, u):
        rigging.eval_biomech_locomotion(
            solver, u,
            hip_x=hip_x, hip_z=hip_z, ankle_z_rest=ankle_z,
            stride_len=2.60, stance_frac=0.40, swing_height=0.48,
            pelvis_drop=0.28, bob_amp=0.09, sway_amp=0.07,
            pelvis_list_amp=0.06, pelvis_yaw_amp=0.14,
            forward_lean=math.radians(26.0), chest_twist_amp=0.18,
            arm_pose_fn=_odran_arm_locomotion, is_run=True,
        )

    rigging.bake_action(arm_obj, "bell_charge", 0.75, anim_bell_charge, fps=fps, loop=True)

    # 5. ring_cast (1.25s one-shot): Cathedral Bell Roar summoning lightning & shockwave
    def anim_ring_cast(solver, u):
        p = math.sin(math.pi * (u ** 0.85))
        solver.set_pelvis(offset_xyz=(0.0, -0.10 * p, 0.06 * p - 0.06), pitch=-0.22 * p)
        solver.set_spine_chain(forward_lean=-0.34 * p, twist_yaw=0.0, neck_comp=-0.4, head_comp=-0.5)
        solver.ik_leg(-1.0, (-hip_x - 0.06 * p, 0.20, ankle_z), foot_yaw=0.12)
        solver.ik_leg(1.0, (hip_x + 0.06 * p, -0.18, ankle_z), foot_yaw=-0.12)
        solver.ik_arm(-1.0, Vector((-0.74 - 0.36 * p, 0.28 - 0.22 * p, 2.28 + 1.38 * p)), elbow_out=0.65)
        solver.ik_arm(1.0, Vector((0.82 + 0.36 * p, 0.26 - 0.22 * p, 2.22 + 1.48 * p)), elbow_out=0.65)
        solver.set_hand_weapon_aim(Vector((0.25 * p + 0.15 * (1 - p), 0.10 * p + 0.62 * (1 - p), 0.98 * p + 0.76 * (1 - p))),
                                    Vector((1.0, 0.0, 0.0)))

    rigging.bake_action(arm_obj, "ring_cast", 1.25, anim_ring_cast, fps=fps, loop=False)

    # 6. kneel_stagger (1.375s one-shot ending in dramatic kneel-and-gasp punish pose)
    def anim_kneel_stagger(solver, u):
        k = _smooth(min(1.0, u / 0.28))
        gasp = math.sin((max(0.0, u - 0.28) / 0.72) * math.pi * 4.0) * 0.04 * k
        solver.set_pelvis(offset_xyz=(0.0, -0.12 * k, -0.94 * k - 0.06), pitch=0.20 * k)
        solver.set_spine_chain(forward_lean=0.48 * k + gasp, twist_yaw=0.08 * math.sin(u * 12.0) * k, neck_comp=0.1, head_comp=0.1)
        solver.ik_leg(-1.0, (-hip_x - 0.04, 0.34 * k + 0.20, ankle_z + 0.04 * k), knee_turnout=0.18)
        solver.ik_leg(1.0, (hip_x + 0.04, -0.38 * k - 0.18, ankle_z + 0.22 * k), foot_pitch=-0.65 * k, knee_turnout=0.14)
        solver.ik_arm(-1.0, Vector((-0.74 - 0.10 * k, 0.28 + 0.18 * k, 2.28 - 1.10 * k)), elbow_out=0.65)
        solver.ik_arm(1.0, Vector((0.82 + 0.14 * k, 0.26 + 0.10 * k, 2.22 - 1.15 * k)), elbow_out=0.65)
        solver.set_hand_weapon_aim(Vector((0.35, 0.75, 0.25 - 0.35 * k)), Vector((1.0, 0.0, 0.0)))

    rigging.bake_action(arm_obj, "kneel_stagger", 1.375, anim_kneel_stagger, fps=fps, loop=False)

    # 7. death (1.625s one-shot)
    def anim_death(solver, u):
        if u < 0.42:
            k = _smooth(u / 0.42)
            solver.set_pelvis(offset_xyz=(0.0, -0.10 * k, -0.94 * k - 0.06), pitch=0.24 * k)
            solver.set_spine_chain(forward_lean=0.45 * k, neck_comp=0.0, head_comp=0.0)
            solver.ik_leg(-1.0, (-hip_x - 0.04, 0.28 * k + 0.18, ankle_z + 0.05 * k))
            solver.ik_leg(1.0, (hip_x + 0.04, -0.34 * k - 0.18, ankle_z + 0.18 * k), foot_pitch=-0.5 * k)
            solver.ik_arm(-1.0, Vector((-0.78, 0.35, 2.28 - 1.15 * k)), elbow_out=0.65)
            solver.ik_arm(1.0, Vector((0.86, 0.30, 2.22 - 1.18 * k)), elbow_out=0.65)
            solver.set_hand_weapon_aim(Vector((0.40, 0.75, 0.10)), Vector((1.0, 0.0, 0.0)))
        else:
            k = _ease_out((u - 0.42) / 0.58)
            solver.set_pelvis(offset_xyz=(0.08 * k, 0.30 * k - 0.10, -1.00 - 0.62 * k), pitch=0.24 + 1.12 * k, roll=0.22 * k)
            solver.set_spine_chain(forward_lean=0.45 - 0.15 * k, twist_yaw=0.20 * k, neck_comp=0.0, head_comp=0.0)
            solver.ik_leg(-1.0, (-hip_x - 0.06, -0.35 * k, ankle_z + 0.05))
            solver.ik_leg(1.0, (hip_x + 0.06, -0.52 * k - 0.18, ankle_z + 0.06), foot_pitch=-0.7 * k)
            solver.ik_arm(-1.0, Vector((-0.78 - 0.35 * k, 0.35 + 0.75 * k, 1.13 - 0.85 * k)), elbow_out=0.7)
            solver.ik_arm(1.0, Vector((0.86 + 0.35 * k, 0.30 + 0.65 * k, 1.04 - 0.78 * k)), elbow_out=0.7)
            solver.set_hand_weapon_aim(Vector((0.85, 0.50, -0.05)), Vector((0.0, 0.0, 1.0)))

    rigging.bake_action(arm_obj, "death", 1.625, anim_death, fps=fps, loop=False)


def build_boss_odran():
    rigging.reset_rig_scene(fps=24)
    s = 2.28

    pelvis_z, spine1_z, spine2_z, chest_z = 2.12, 2.44, 2.74, 3.04
    neck_z, head_z, head_top_z = 3.60, 3.76, 4.50
    shoulder_x, shoulder_z = 0.66, 3.50
    elbow_x, elbow_z = 0.76, 2.86
    wrist_x, wrist_z = 0.80, 2.24
    hip_x, hip_z, knee_z, ankle_z = 0.30, 2.04, 1.07, 0.12
    ball_y, sole_z = 0.31, 0.04

    arm_obj = rigging.build_humanoid_armature(
        name="boss_odran_rig",
        pelvis_z=pelvis_z, spine1_z=spine1_z, spine2_z=spine2_z, chest_z=chest_z,
        neck_z=neck_z, head_z=head_z, head_top_z=head_top_z,
        neck_y=0.04, head_y=0.04,
        shoulder_x=shoulder_x, shoulder_z=shoulder_z, clavicle_x=0.14,
        elbow_x=elbow_x, elbow_z=elbow_z, wrist_x=wrist_x, wrist_z=wrist_z, hand_len=0.22,
        hip_x=hip_x, hip_z=hip_z, knee_z=knee_z, ankle_z=ankle_z, ankle_y=0.0,
        ball_y=ball_y, toe_tip_y=0.55, sole_z=sole_z,
        weapon_mode="flail", weapon_offset=(0.0, 0.12, -0.08),
        cape_y=-0.34, cape_x=0.46, cape_z=3.54, cape_c_y=-0.38, cape_c_z=3.60,
    )

    parts = []
    add_humanoid_chainmail_underbody(
        parts, scale=s, width_scale=1.02, mat_mail="chainmail_dark",
        pelvis_z=pelvis_z, chest_z=chest_z, head_z=head_z,
        shoulder_x=shoulder_x, shoulder_z=shoulder_z,
        elbow_x=elbow_x, elbow_z=elbow_z, wrist_x=wrist_x, wrist_z=wrist_z,
        hip_x=hip_x, hip_z=hip_z, knee_z=knee_z, ankle_z=ankle_z,
        include_skirt=False,
    )

    # Pelvis Armor + Layered Tattered Cathedral Vestments Skirt (smooth skirt weight fade!)
    pb_pelvis = PartBuilder()
    build_pelvis_armor(pb_pelvis, s, "iron_forged", "bronze_gilt", "armor_dark", None)
    for side in (-1, 1):
        add_lathe_solid(
            pb_pelvis, [(0.12, -0.24), (0.09, -0.15), (0.06, -0.04), (0.02, 0.0)],
            segs=8, cx=side * 0.52, cy=0.08, cz=-0.16, mat_name="bronze_gilt",
        )
    parts.append((pb_pelvis.to_object("odran_pelvis", (0.0, 0.0, pelvis_z)), "pelvis"))

    pb_skirt = PartBuilder()
    add_hollow_bell_skirt(
        pb_skirt, 0.44, 0.35, 0.68, 0.54, 0.94, thickness=0.05, segs=16,
        wave_amp=0.11, wave_freq=6, jagged_amp=0.08, cz_top=0.02, mat_name="cloth_crimson", steps=5,
    )
    add_hollow_bell_skirt(
        pb_skirt, 0.48, 0.38, 0.58, 0.45, 0.50, thickness=0.035, segs=14,
        wave_amp=0.14, wave_freq=8, jagged_amp=0.06, cz_top=0.04, mat_name="iron_forged", steps=4,
    )
    parts.append((
        pb_skirt.to_object("odran_skirt", (0.0, 0.0, pelvis_z)),
        {"mode": "skirt", "z_top": pelvis_z + 0.04, "z_bot": pelvis_z - 0.96, "side_deadzone": 0.10},
    ))

    pb_sp1 = PartBuilder()
    build_spine_lame(pb_sp1, -0.02, 0.24, 0.33, 1.0, "iron_forged", "bronze_gilt")
    parts.append((pb_sp1.to_object("odran_sp1", (0.0, 0.0, spine1_z)), "spine_01"))

    pb_sp2 = PartBuilder()
    build_spine_lame(pb_sp2, -0.02, 0.24, 0.32, 1.0, "iron_forged", "bronze_gilt")
    parts.append((pb_sp2.to_object("odran_sp2", (0.0, 0.0, spine2_z)), "spine_02"))

    # Chest Cuirass + Glowing Cyan Censer Ribcage Furnace Core
    pb_chest = PartBuilder()
    build_gothic_cuirass(pb_chest, s, "iron_forged", "bronze_gilt", "armor_dark", None, fluted=False)
    add_xform_box(pb_chest, 0.46, 0.10, 0.56, cx=0.0, cy=0.435, cz=0.28, mat_name="armor_dark", bevel=0.015)
    add_xform_sphere(pb_chest, 0.19, 0.10, 0.24, segs=12, rings=7, cx=0.0, cy=0.430, cz=0.28, mat_name="flame_blue")
    for rx_off in (-0.13, -0.045, 0.045, 0.13):
        add_xform_box(pb_chest, 0.034, 0.050, 0.48, cx=rx_off, cy=0.515, cz=0.28, mat_name="iron_forged", bevel=0.005)
    for rz_off in (0.14, 0.28, 0.42):
        add_xform_box(pb_chest, 0.40, 0.048, 0.038, cx=0.0, cy=0.520, cz=rz_off, mat_name="bronze_gilt", bevel=0.005)
    parts.append((pb_chest.to_object("odran_chest", (0.0, 0.0, chest_z)), "chest"))

    pb_neck = PartBuilder()
    add_xform_cyl(pb_neck, 0.20, 0.18, 0.28, segs=10, cz=0.08, mat_name="armor_dark")
    add_xform_cyl(pb_neck, 0.24, 0.22, 0.08, segs=12, cz=0.0, mat_name="cloth_crimson")
    parts.append((pb_neck.to_object("odran_neck", (0.0, 0.04, neck_z)), "neck"))

    # Head: Massive Cracked Bronze Bell Helm + Cloven Bishop-Mitre Crown (top = 4.50m)
    pb_head = PartBuilder()
    # Cracked flared bronze bell helm base
    add_lathe_solid(pb_head, [(0.29, -0.10), (0.25, 0.02), (0.24, 0.18), (0.20, 0.28)], segs=14, mat_name="bronze_gilt")
    # Dark inner face cage + glowing cyan eye slit
    add_xform_box(pb_head, 0.34, 0.042, 0.036, cx=0.0, cy=0.248, cz=0.10, mat_name="eye_glow")
    add_xform_box(pb_head, 0.048, 0.065, 0.36, cx=0.0, cy=0.252, cz=0.06, mat_name="iron_forged", bevel=0.006)
    # Jagged crack fissure ribs across front/side of bell helm
    add_xform_box(pb_head, 0.024, 0.045, 0.22, cx=0.14, cy=0.22, cz=0.04,
                  mat_name="flame_blue", rot_euler=(0.0, 0.22, -0.35))
    add_xform_box(pb_head, 0.020, 0.040, 0.18, cx=-0.16, cy=0.20, cz=0.08,
                  mat_name="armor_dark", rot_euler=(0.0, -0.25, 0.40))
    # Towering cloven Gothic Bishop-Mitre Crown reaching world z = 4.50m!
    for side_y in (-1, 1):
        mitre_rings = [
            [(-0.22, side_y * 0.02, 0.20), (0.22, side_y * 0.02, 0.20),
             (0.18, side_y * 0.22, 0.20), (-0.18, side_y * 0.22, 0.20)],
            [(-0.17, side_y * 0.03, 0.44), (0.17, side_y * 0.03, 0.44),
             (0.13, side_y * 0.17, 0.44), (-0.13, side_y * 0.17, 0.44)],
            [(-0.07, side_y * 0.05, 0.64), (0.07, side_y * 0.05, 0.64),
             (0.05, side_y * 0.10, 0.64), (-0.05, side_y * 0.10, 0.64)],
            [(-0.015, side_y * 0.06, 0.74), (0.015, side_y * 0.06, 0.74),
             (0.010, side_y * 0.08, 0.74), (-0.010, side_y * 0.08, 0.74)],
        ]
        add_loft(pb_head, mitre_rings, mat_name="iron_forged", cap_bottom=True, cap_top=True)
        add_xform_box(pb_head, 0.045, 0.035, 0.48, cx=0.0, cy=side_y * 0.155, cz=0.44,
                      mat_name="armor_gold", rot_euler=(side_y * 0.22, 0, 0), bevel=0.005)
    add_xform_box(pb_head, 0.26, 0.040, 0.045, cx=0.0, cy=0.19, cz=0.38, mat_name="armor_gold", bevel=0.005)
    add_lathe_solid(pb_head, [(0.255, 0.18), (0.250, 0.24)], segs=14, mat_name="bronze_gilt")
    parts.append((pb_head.to_object("odran_head", (0.0, 0.04, head_z)), "head"))

    # Arms with Massive Chained Bronze Bell Pauldrons
    for side, sname in ((-1.0, "L"), (1.0, "R")):
        ua_len = math.hypot(elbow_x - shoulder_x, shoulder_z - elbow_z)
        fa_len = math.hypot(wrist_x - elbow_x, elbow_z - wrist_z)

        pb_ua = PartBuilder()
        add_xform_sphere(pb_ua, 0.20, 0.20, 0.20, segs=8, rings=5, mat_name="armor_dark")
        bell_profile = [(0.46, -0.32), (0.36, -0.26), (0.30, -0.14), (0.28, 0.08), (0.24, 0.22), (0.14, 0.30), (0.05, 0.34)]
        add_lathe_solid(pb_ua, bell_profile, segs=14, cx=side * 0.12, cy=0.0, cz=0.06,
                        mat_name="bronze_gilt", rot_euler=(0.0, side * 0.24, 0.0))
        add_lathe_solid(pb_ua, [(0.47, -0.32), (0.43, -0.28)], segs=14, cx=side * 0.12, cy=0.0, cz=0.06,
                        mat_name="armor_gold", rot_euler=(0.0, side * 0.24, 0.0))
        add_lathe_solid(pb_ua, [(0.31, -0.02), (0.31, 0.04)], segs=14, cx=side * 0.12, cy=0.0, cz=0.06,
                        mat_name="iron_forged", rot_euler=(0.0, side * 0.24, 0.0))
        add_xform_box(pb_ua, 0.06, 0.22, 0.16, cx=side * 0.06, cy=0.0, cz=0.44,
                      mat_name="iron_forged", rot_euler=(0, side * 0.24, 0), bevel=0.008)
        # Hanging clapper + iron chains draped around pauldron bell!
        add_xform_cyl(pb_ua, 0.024, 0.024, 0.18, segs=8, cx=side * 0.36, cy=0.0, cz=-0.30, mat_name="iron_forged")
        add_xform_sphere(pb_ua, 0.075, 0.075, 0.085, segs=8, rings=5, cx=side * 0.36, cy=0.0, cz=-0.39, mat_name="bronze_gilt")
        add_chain_links(pb_ua, (side * 0.04, 0.24, 0.22), (side * 0.38, 0.18, -0.22), count=4,
                        link_len=0.14, link_w=0.065, wire_r=0.015, mat_name="iron_forged")
        add_chain_links(pb_ua, (side * 0.04, -0.24, 0.22), (side * 0.38, -0.18, -0.22), count=4,
                        link_len=0.14, link_w=0.065, wire_r=0.015, mat_name="iron_forged")
        build_arm_upper(pb_ua, ua_len, s, "iron_forged", "bronze_gilt", "cloth_crimson")
        parts.append((pb_ua.to_object(f"odran_ua_{sname}", (side * shoulder_x, 0.0, shoulder_z)), f"upper_arm_{sname}"))

        pb_fa = PartBuilder()
        build_forearm(pb_fa, side, fa_len, s, "iron_forged", "bronze_gilt", "armor_dark")
        parts.append((pb_fa.to_object(f"odran_fa_{sname}", (side * elbow_x, 0.0, elbow_z)), f"forearm_{sname}"))

        pb_ha = PartBuilder()
        build_hand_fist(pb_ha, side, s, "iron_forged", "bronze_gilt", "armor_dark")
        parts.append((pb_ha.to_object(f"odran_ha_{sname}", (side * wrist_x, 0.0, wrist_z)), f"hand_{sname}"))

    for side, sname in ((-1.0, "L"), (1.0, "R")):
        th_len = hip_z - knee_z
        sn_len = knee_z - ankle_z
        pb_th = PartBuilder()
        build_thigh(pb_th, th_len, s, "armor_dark", "bronze_gilt", "iron_forged")
        parts.append((pb_th.to_object(f"odran_th_{sname}", (side * hip_x, 0.0, hip_z)), f"thigh_{sname}"))

        pb_sn = PartBuilder()
        build_shin(pb_sn, side, sn_len, s, "iron_forged", "bronze_gilt", "armor_dark")
        parts.append((pb_sn.to_object(f"odran_sn_{sname}", (side * hip_x, 0.0, knee_z)), f"shin_{sname}"))

        pb_ft = PartBuilder()
        build_sabaton(pb_ft, sole_z=-ankle_z, length=0.58, width=0.26,
                      mat_main="iron_forged", mat_trim="bronze_gilt", mat_dark="armor_dark")
        parts.append((
            pb_ft.to_object(f"odran_ft_{sname}", (side * hip_x, 0.0, ankle_z)),
            {"mode": "split_y", "bone_a": f"foot_{sname}", "bone_b": f"toe_{sname}", "y0": ball_y - 0.05, "y1": ball_y + 0.05},
        ))

    odran_mesh = rigging.bind_mesh_to_armature(arm_obj, parts, mesh_name="boss_odran_mesh", smooth_deg=44.0, uv_scale=0.32)
    _bake_boss_odran_actions(arm_obj)
    rigging.export_rigged_glb(arm_obj, [odran_mesh], os.path.join(OUT_DIR, "boss_odran.glb"))


# ---------------------------------------------------------------------------
# 3 & 4. ENEMY SENTINEL (2.05m) & ENEMY REAVER (2.45m) — 6 Clips Each
# ---------------------------------------------------------------------------


def _bake_sentinel_or_reaver_actions(arm_obj, *, scale, stride, duration, hip_x, hip_z, ankle_z, is_reaver):
    fps = 24
    s = scale

    def arm_loco(solver, u, phase, is_run):
        sp = math.sin(phase)
        cp = math.cos(phase)
        if is_reaver:
            l_w = Vector((-0.38 * s, 0.16 * s - 0.14 * s * sp, 1.04 * s + 0.03 * abs(cp)))
            r_w = Vector((0.38 * s, 0.14 * s + 0.12 * s * sp, 1.02 * s + 0.03 * abs(cp)))
            solver.ik_arm(-1.0, l_w, elbow_out=0.52)
            solver.ik_arm(1.0, r_w, elbow_out=0.52)
            solver.set_hand_weapon_aim(Vector((0.20, 0.72 + 0.08 * sp, 0.65)), Vector((0.9, 0.0, 0.0)))
        else:
            # Sentinel holds shield forward on left arm while marching
            l_w = Vector((-0.26 * s, 0.34 * s, 1.18 * s + 0.02 * abs(cp)))
            r_w = Vector((0.34 * s, 0.10 * s + 0.12 * s * sp, 1.02 * s + 0.02 * abs(cp)))
            solver.ik_arm(-1.0, l_w, elbow_out=0.45)
            solver.ik_arm(1.0, r_w, elbow_out=0.48)
            solver.set_hand_weapon_aim(Vector((0.15, 0.78 + 0.08 * sp, 0.56)), Vector((0.9, 0.0, 0.0)))

    # 1. idle (2.20s loop)
    def anim_idle(solver, u):
        t = 2.0 * math.pi * u
        b = math.sin(t)
        solver.set_pelvis(offset_xyz=(0.0, 0.0, -0.04 * s + 0.015 * s * b), pitch=0.04, yaw=-0.08)
        solver.set_spine_chain(forward_lean=0.05 - 0.02 * b, twist_yaw=-0.10)
        solver.ik_leg(-1.0, (-hip_x, 0.09 * s, ankle_z), foot_yaw=0.08)
        solver.ik_leg(1.0, (hip_x, -0.09 * s, ankle_z), foot_yaw=-0.12)
        if is_reaver:
            solver.ik_arm(-1.0, Vector((-0.34 * s, 0.16 * s, 1.05 * s + 0.015 * b)), elbow_out=0.50)
            solver.ik_arm(1.0, Vector((0.36 * s, 0.15 * s, 1.04 * s + 0.015 * b)), elbow_out=0.52)
            solver.set_hand_weapon_aim(Vector((0.22, 0.78, 0.58 + 0.04 * b)), Vector((0.9, 0.0, 0.0)))
        else:
            solver.ik_arm(-1.0, Vector((-0.26 * s, 0.34 * s, 1.18 * s + 0.015 * b)), elbow_out=0.44)
            solver.ik_arm(1.0, Vector((0.33 * s, 0.14 * s, 1.04 * s + 0.015 * b)), elbow_out=0.48)
            solver.set_hand_weapon_aim(Vector((0.14, 0.80, 0.54 + 0.03 * b)), Vector((0.9, 0.0, 0.0)))

    rigging.bake_action(arm_obj, "idle", 2.25, anim_idle, fps=fps, loop=True)

    # 2. walk
    def anim_walk(solver, u):
        rigging.eval_biomech_locomotion(
            solver, u,
            hip_x=hip_x, hip_z=hip_z, ankle_z_rest=ankle_z,
            stride_len=stride, stance_frac=0.56, swing_height=0.14 * s,
            pelvis_drop=0.08 * s, bob_amp=0.028 * s, sway_amp=0.036 * s,
            pelvis_list_amp=0.045, pelvis_yaw_amp=0.09,
            forward_lean=math.radians(8.0), chest_twist_amp=0.13,
            arm_pose_fn=arm_loco, is_run=False,
        )

    rigging.bake_action(arm_obj, "walk", duration, anim_walk, fps=fps, loop=True)

    # 3. windup (0.708s one-shot): Draw weapon high & back
    def anim_windup(solver, u):
        k = _smooth(u)
        solver.set_pelvis(offset_xyz=(0.0, -0.06 * s * k, -0.06 * s * k - 0.04 * s), pitch=-0.06 * k, yaw=-0.38 * k)
        solver.set_spine_chain(forward_lean=-0.16 * k + 0.05, twist_yaw=-0.52 * k)
        solver.ik_leg(-1.0, (-hip_x - 0.02 * s * k, 0.14 * s, ankle_z))
        solver.ik_leg(1.0, (hip_x + 0.02 * s * k, -0.14 * s, ankle_z))
        if is_reaver:
            solver.ik_arm(-1.0, Vector((0.08 * s * k - 0.34 * s * (1 - k), 0.16 * s, (1.66 * k + 1.05 * (1 - k)) * s)), elbow_out=0.55)
            solver.ik_arm(1.0, Vector((0.36 * s + 0.14 * s * k, -0.08 * s * k + 0.15 * s, (1.74 * k + 1.04 * (1 - k)) * s)), elbow_out=0.58)
            solver.set_hand_weapon_aim(Vector((0.25 * k + 0.22 * (1 - k), -0.75 * k + 0.78 * (1 - k), 0.60)), Vector((1.0, 0.0, 0.0)))
        else:
            solver.ik_arm(-1.0, Vector((-0.26 * s, 0.36 * s, 1.24 * s)), elbow_out=0.48)
            solver.ik_arm(1.0, Vector((0.46 * s * k + 0.33 * s * (1 - k), -0.05 * s * k + 0.14 * s, (1.64 * k + 1.04 * (1 - k)) * s)), elbow_out=0.55)
            solver.set_hand_weapon_aim(Vector((0.35 * k + 0.14 * (1 - k), -0.68 * k + 0.80 * (1 - k), 0.65)), Vector((1.0, 0.0, 0.0)))

    rigging.bake_action(arm_obj, "windup", 0.708, anim_windup, fps=fps, loop=False)

    # 4. attack (0.583s one-shot): Explosive lunge cleave
    def anim_attack(solver, u):
        if u < 0.45:
            e = _ease_out(u / 0.45)
            yaw = -0.52 + 1.25 * e
            lean = -0.14 + 0.48 * e
            lunge = 0.18 * s * e
            r_hand = Vector((0.46 * s - 0.56 * s * e, -0.05 * s + 0.50 * s * e, 1.66 * s - 0.76 * s * e))
            l_hand = Vector((0.08 * s - 0.42 * s * e, 0.16 * s + 0.20 * s * e, 1.66 * s - 0.64 * s * e)) if is_reaver else Vector((-0.34 * s, 0.24 * s, 1.18 * s))
            blade = Vector((0.30 - 0.85 * e, -0.70 + 1.60 * e, 0.65 - 0.90 * e))
        else:
            r = _smooth((u - 0.45) / 0.55)
            yaw = 0.73 * (1 - r) - 0.10 * r
            lean = 0.34 * (1 - r) + 0.05 * r
            lunge = 0.18 * s * (1 - r)
            r_hand = Vector(((-0.10 * (1 - r) + 0.34 * r) * s, (0.45 * (1 - r) + 0.14 * r) * s, (0.90 * (1 - r) + 1.04 * r) * s))
            l_hand = Vector((-0.34 * s, (0.36 * (1 - r) + 0.16 * r) * s, (1.02 * (1 - r) + 1.05 * r) * s)) if is_reaver else Vector(((-0.34 * (1 - r) - 0.26 * r) * s, (0.24 * (1 - r) + 0.34 * r) * s, 1.18 * s))
            blade = Vector((-0.55 * (1 - r) + 0.18 * r, 0.90 * (1 - r) + 0.78 * r, -0.25 * (1 - r) + 0.56 * r))

        solver.set_pelvis(offset_xyz=(0.0, lunge, -0.10 * s), pitch=lean * 0.35, yaw=yaw * 0.45)
        solver.set_spine_chain(forward_lean=lean, twist_yaw=yaw * 0.75)
        solver.ik_leg(-1.0, (-hip_x - 0.03 * s, 0.16 * s + max(0.0, lunge), ankle_z))
        solver.ik_leg(1.0, (hip_x + 0.03 * s, -0.16 * s - max(0.0, lunge) * 0.4, ankle_z))
        solver.ik_arm(-1.0, l_hand, elbow_out=0.52)
        solver.ik_arm(1.0, r_hand, elbow_out=0.55)
        solver.set_hand_weapon_aim(blade, Vector((0.0, 0.0, 1.0)))

    rigging.bake_action(arm_obj, "attack", 0.583, anim_attack, fps=fps, loop=False)

    # 5. stagger (0.708s one-shot)
    def anim_stagger(solver, u):
        k = math.sin(math.pi * (u ** 0.75))
        wobble = math.sin(u * math.pi * 4.0) * 0.06 * k
        solver.set_pelvis(offset_xyz=(0.0, -0.08 * s * k, -0.18 * s * k - 0.04 * s), pitch=-0.16 * k)
        solver.set_spine_chain(forward_lean=-0.32 * k, twist_yaw=-0.28 * k, side_roll=wobble)
        solver.ik_leg(-1.0, (-hip_x - 0.04 * s * k, 0.12 * s, ankle_z))
        solver.ik_leg(1.0, (hip_x + 0.04 * s * k, -0.14 * s, ankle_z))
        solver.ik_arm(-1.0, Vector((-0.34 * s - 0.22 * s * k, 0.20 * s, 1.15 * s + 0.14 * s * k)), elbow_out=0.58)
        solver.ik_arm(1.0, Vector((0.36 * s + 0.22 * s * k, 0.10 * s, 1.08 * s + 0.14 * s * k)), elbow_out=0.58)
        solver.set_hand_weapon_aim(Vector((0.45 * k + 0.18 * (1 - k), 0.40, 0.70)), Vector((0.9, 0.0, 0.0)))

    rigging.bake_action(arm_obj, "stagger", 0.708, anim_stagger, fps=fps, loop=False)

    # 6. death (1.125s one-shot)
    def anim_death(solver, u):
        if u < 0.45:
            k = _smooth(u / 0.45)
            solver.set_pelvis(offset_xyz=(0.0, -0.06 * s * k, -0.44 * s * k - 0.04 * s), pitch=0.22 * k)
            solver.set_spine_chain(forward_lean=0.40 * k, neck_comp=0.0, head_comp=0.0)
            solver.ik_leg(-1.0, (-hip_x - 0.04 * s, 0.06 * s, ankle_z + 0.06 * s * k), foot_pitch=-0.5 * k)
            solver.ik_leg(1.0, (hip_x + 0.04 * s, -0.14 * s, ankle_z + 0.05 * s * k), foot_pitch=-0.4 * k)
            solver.ik_arm(-1.0, Vector((-0.34 * s, 0.20 * s, 1.05 * s - 0.45 * s * k)), elbow_out=0.6)
            solver.ik_arm(1.0, Vector((0.36 * s, 0.16 * s, 1.04 * s - 0.46 * s * k)), elbow_out=0.6)
            solver.set_hand_weapon_aim(Vector((0.35, 0.65, 0.10)), Vector((0.0, 0.0, 1.0)))
        else:
            k = _ease_out((u - 0.45) / 0.55)
            solver.set_pelvis(offset_xyz=(0.04 * s * k, 0.12 * s * k - 0.06 * s, -0.48 * s - 0.34 * s * k),
                              pitch=0.22 + 1.12 * k, roll=0.20 * k)
            solver.set_spine_chain(forward_lean=0.40 - 0.15 * k, neck_comp=0.0, head_comp=0.0)
            solver.ik_leg(-1.0, (-hip_x - 0.05 * s, -0.18 * s * k, ankle_z + 0.04 * s))
            solver.ik_leg(1.0, (hip_x + 0.05 * s, -0.28 * s * k - 0.10 * s, ankle_z + 0.04 * s), foot_pitch=-0.7 * k)
            solver.ik_arm(-1.0, Vector((-0.44 * s, 0.42 * s * k + 0.20 * s, 0.60 * s - 0.42 * s * k)), elbow_out=0.6)
            solver.ik_arm(1.0, Vector((0.46 * s, 0.36 * s * k + 0.16 * s, 0.58 * s - 0.40 * s * k)), elbow_out=0.6)
            solver.set_hand_weapon_aim(Vector((0.80, 0.50, -0.05)), Vector((0.0, 0.0, 1.0)))

    rigging.bake_action(arm_obj, "death", 1.125, anim_death, fps=fps, loop=False)


def build_enemy_sentinel():
    rigging.reset_rig_scene(fps=24)
    s = 1.09
    pelvis_z, spine1_z, spine2_z, chest_z = 1.04, 1.20, 1.35, 1.50
    neck_z, head_z, head_top_z = 1.76, 1.85, 2.05
    shoulder_x, shoulder_z = 0.28, 1.69
    elbow_x, elbow_z = 0.33, 1.37
    wrist_x, wrist_z = 0.35, 1.08
    hip_x, hip_z, knee_z, ankle_z = 0.135, 0.99, 0.53, 0.07
    ball_y, sole_z = 0.15, 0.02

    arm_obj = rigging.build_humanoid_armature(
        name="enemy_sentinel_rig",
        pelvis_z=pelvis_z, spine1_z=spine1_z, spine2_z=spine2_z, chest_z=chest_z,
        neck_z=neck_z, head_z=head_z, head_top_z=head_top_z,
        neck_y=0.02, head_y=0.02,
        shoulder_x=shoulder_x, shoulder_z=shoulder_z, clavicle_x=0.07,
        elbow_x=elbow_x, elbow_z=elbow_z, wrist_x=wrist_x, wrist_z=wrist_z, hand_len=0.12,
        hip_x=hip_x, hip_z=hip_z, knee_z=knee_z, ankle_z=ankle_z, ankle_y=0.0,
        ball_y=ball_y, toe_tip_y=0.26, sole_z=sole_z,
        weapon_mode="sword", weapon_offset=(0.0, 0.06, -0.04),
        shield_offset=(-0.09, 0.0, -0.14),
        cape_y=-0.16, cape_x=0.23, cape_z=1.72, cape_c_y=-0.18, cape_c_z=1.74,
    )

    parts = []
    add_humanoid_chainmail_underbody(
        parts, scale=s, mat_mail="chainmail_dark",
        pelvis_z=pelvis_z, chest_z=chest_z, head_z=head_z,
        shoulder_x=shoulder_x, shoulder_z=shoulder_z,
        elbow_x=elbow_x, elbow_z=elbow_z, wrist_x=wrist_x, wrist_z=wrist_z,
        hip_x=hip_x, hip_z=hip_z, knee_z=knee_z, ankle_z=ankle_z,
    )

    pb_pelvis = PartBuilder()
    build_pelvis_armor(pb_pelvis, s, "armor_dark", "bronze_gilt", "iron_forged", None)
    add_barnacles(pb_pelvis, [(0.19, 0.08, -0.08, 1, 0.4, 0), (-0.18, -0.05, 0.04, -1, -0.2, 0)], scale=1.1)
    parts.append((pb_pelvis.to_object("sent_pelvis", (0.0, 0.0, pelvis_z)), "pelvis"))

    pb_sp1 = PartBuilder()
    build_spine_lame(pb_sp1, -0.01, 0.11, 0.155, s, "armor_dark", "bronze_gilt")
    parts.append((pb_sp1.to_object("sent_sp1", (0.0, 0.0, spine1_z)), "spine_01"))

    pb_sp2 = PartBuilder()
    build_spine_lame(pb_sp2, -0.01, 0.12, 0.150, s, "armor_dark", "bronze_gilt")
    parts.append((pb_sp2.to_object("sent_sp2", (0.0, 0.0, spine2_z)), "spine_02"))

    pb_chest = PartBuilder()
    build_gothic_cuirass(pb_chest, s, "armor_dark", "bronze_gilt", "iron_forged", None, fluted=False)
    add_xform_box(pb_chest, 0.28, 0.04, 0.032, cy=0.155, cz=0.06, mat_name="bronze_gilt", bevel=0.004)
    add_xform_box(pb_chest, 0.30, 0.04, 0.032, cy=0.165, cz=0.16, mat_name="bronze_gilt", bevel=0.004)
    add_barnacles(
        pb_chest,
        [(-0.14, 0.14, 0.20, -0.4, 0.9, 0.2), (0.16, -0.12, 0.10, 0.5, -0.8, 0.2)],
        scale=1.25,
    )
    parts.append((pb_chest.to_object("sent_chest", (0.0, 0.0, chest_z)), "chest"))

    pb_neck = PartBuilder()
    add_xform_cyl(pb_neck, 0.082, 0.075, 0.14, segs=10, cz=0.04, mat_name="iron_forged")
    parts.append((pb_neck.to_object("sent_neck", (0.0, 0.02, neck_z)), "neck"))

    pb_head = PartBuilder()
    add_xform_cyl(pb_head, 0.095, 0.092, 0.15, segs=10, cz=0.03, mat_name="iron_forged")
    for side in (-1, 1):
        add_xform_sphere(pb_head, 0.018, 0.016, 0.014, segs=6, rings=4,
                         cx=side * 0.036, cy=0.092, cz=0.050, mat_name="eye_glow")
    for bx in (-0.06, -0.02, 0.02, 0.06):
        add_xform_box(pb_head, 0.014, 0.020, 0.12, cx=bx, cy=0.112, cz=0.025, mat_name="armor_dark")
    add_xform_box(pb_head, 0.145, 0.022, 0.018, cx=0.0, cy=0.114, cz=-0.020, mat_name="bronze_gilt")
    add_lathe_solid(
        pb_head, [(0.185, 0.075), (0.135, 0.105), (0.115, 0.155), (0.065, 0.192), (0.015, 0.200)],
        segs=14, mat_name="armor_dark",
    )
    add_lathe_solid(pb_head, [(0.192, 0.072), (0.186, 0.088)], segs=14, mat_name="bronze_gilt")
    add_barnacles(pb_head, [(0.14, 0.09, 0.09, 0.7, 0.5, 0.5), (-0.12, -0.10, 0.12, -0.6, -0.6, 0.5)], scale=1.15)
    parts.append((pb_head.to_object("sent_head", (0.0, 0.02, head_z)), "head"))

    for side, sname in ((-1.0, "L"), (1.0, "R")):
        ua_len = math.hypot(elbow_x - shoulder_x, shoulder_z - elbow_z)
        fa_len = math.hypot(wrist_x - elbow_x, elbow_z - wrist_z)

        pb_ua = PartBuilder()
        build_pauldron(pb_ua, side, s, "armor_dark", "bronze_gilt", "iron_forged")
        add_barnacles(pb_ua, [(side * 0.09, 0.04, 0.03, side, 0.4, 0.3)], scale=1.1)
        build_arm_upper(pb_ua, ua_len, s, "armor_dark", "bronze_gilt", "iron_forged")
        parts.append((pb_ua.to_object(f"sent_ua_{sname}", (side * shoulder_x, 0.0, shoulder_z)), f"upper_arm_{sname}"))

        pb_fa = PartBuilder()
        build_forearm(pb_fa, side, fa_len, s, "armor_dark", "bronze_gilt", "iron_forged")
        parts.append((pb_fa.to_object(f"sent_fa_{sname}", (side * elbow_x, 0.0, elbow_z)), f"forearm_{sname}"))

        pb_ha = PartBuilder()
        build_hand_fist(pb_ha, side, s, "armor_dark", "bronze_gilt", "iron_forged")
        parts.append((pb_ha.to_object(f"sent_ha_{sname}", (side * wrist_x, 0.0, wrist_z)), f"hand_{sname}"))

    for side, sname in ((-1.0, "L"), (1.0, "R")):
        th_len = hip_z - knee_z
        sn_len = knee_z - ankle_z
        pb_th = PartBuilder()
        build_thigh(pb_th, th_len, s, "armor_dark", "bronze_gilt", "iron_forged")
        parts.append((pb_th.to_object(f"sent_th_{sname}", (side * hip_x, 0.0, hip_z)), f"thigh_{sname}"))

        pb_sn = PartBuilder()
        build_shin(pb_sn, side, sn_len, s, "armor_dark", "bronze_gilt", "iron_forged")
        add_barnacles(pb_sn, [(side * 0.05, 0.04, -0.28, side, 0.6, 0)], scale=1.0)
        parts.append((pb_sn.to_object(f"sent_sn_{sname}", (side * hip_x, 0.0, knee_z)), f"shin_{sname}"))

        pb_ft = PartBuilder()
        build_sabaton(pb_ft, sole_z=-ankle_z, length=0.28, width=0.12,
                      mat_main="armor_dark", mat_trim="bronze_gilt", mat_dark="iron_forged")
        parts.append((
            pb_ft.to_object(f"sent_ft_{sname}", (side * hip_x, 0.0, ankle_z)),
            {"mode": "split_y", "bone_a": f"foot_{sname}", "bone_b": f"toe_{sname}", "y0": ball_y - 0.03, "y1": ball_y + 0.03},
        ))

    sent_mesh = rigging.bind_mesh_to_armature(arm_obj, parts, mesh_name="enemy_sentinel_mesh", smooth_deg=44.0, uv_scale=0.50)
    _bake_sentinel_or_reaver_actions(
        arm_obj, scale=s, stride=rigging.SENTINEL_WALK_STRIDE, duration=rigging.SENTINEL_WALK_DURATION,
        hip_x=hip_x, hip_z=hip_z, ankle_z=ankle_z, is_reaver=False,
    )
    rigging.export_rigged_glb(arm_obj, [sent_mesh], os.path.join(OUT_DIR, "enemy_sentinel.glb"))


def build_enemy_reaver():
    rigging.reset_rig_scene(fps=24)
    s = 1.28
    pelvis_z, spine1_z, spine2_z, chest_z = 1.18, 1.38, 1.54, 1.70
    neck_z, head_z, head_top_z = 2.04, 2.13, 2.45
    shoulder_x, shoulder_z = 0.37, 1.94
    elbow_x, elbow_z = 0.43, 1.58
    wrist_x, wrist_z = 0.45, 1.24
    hip_x, hip_z, knee_z, ankle_z = 0.17, 1.12, 0.60, 0.08
    ball_y, sole_z = 0.18, 0.025

    arm_obj = rigging.build_humanoid_armature(
        name="enemy_reaver_rig",
        pelvis_z=pelvis_z, spine1_z=spine1_z, spine2_z=spine2_z, chest_z=chest_z,
        neck_z=neck_z, head_z=head_z, head_top_z=head_top_z,
        neck_y=0.03, head_y=0.03,
        shoulder_x=shoulder_x, shoulder_z=shoulder_z, clavicle_x=0.09,
        elbow_x=elbow_x, elbow_z=elbow_z, wrist_x=wrist_x, wrist_z=wrist_z, hand_len=0.14,
        hip_x=hip_x, hip_z=hip_z, knee_z=knee_z, ankle_z=ankle_z, ankle_y=0.0,
        ball_y=ball_y, toe_tip_y=0.31, sole_z=sole_z,
        weapon_mode="sword", weapon_offset=(0.0, 0.07, -0.05),
        cape_y=-0.20, cape_x=0.28, cape_z=1.96, cape_c_y=-0.22, cape_c_z=1.98,
    )

    parts = []
    add_humanoid_chainmail_underbody(
        parts, scale=s, width_scale=1.08, mat_mail="chainmail_dark",
        pelvis_z=pelvis_z, chest_z=chest_z, head_z=head_z,
        shoulder_x=shoulder_x, shoulder_z=shoulder_z,
        elbow_x=elbow_x, elbow_z=elbow_z, wrist_x=wrist_x, wrist_z=wrist_z,
        hip_x=hip_x, hip_z=hip_z, knee_z=knee_z, ankle_z=ankle_z,
    )

    pb_pelvis = PartBuilder()
    build_pelvis_armor(pb_pelvis, s * 1.04, "armor_dark", "bronze_gilt", "iron_forged", None)
    parts.append((pb_pelvis.to_object("reav_pelvis", (0.0, 0.0, pelvis_z)), "pelvis"))

    pb_sp1 = PartBuilder()
    build_spine_lame(pb_sp1, -0.01, 0.13, 0.16, s * 1.06, "armor_dark", "bronze_gilt")
    parts.append((pb_sp1.to_object("reav_sp1", (0.0, 0.0, spine1_z)), "spine_01"))

    pb_sp2 = PartBuilder()
    build_spine_lame(pb_sp2, -0.01, 0.13, 0.155, s * 1.06, "armor_dark", "bronze_gilt")
    parts.append((pb_sp2.to_object("reav_sp2", (0.0, 0.0, spine2_z)), "spine_02"))

    pb_chest = PartBuilder()
    build_gothic_cuirass(pb_chest, s * 1.12, "armor_dark", "bronze_gilt", "iron_forged", None, fluted=False)
    add_xform_cyl(pb_chest, 0.095, 0.088, 0.055, segs=10, cy=0.282, cz=0.18,
                  mat_name="bronze_gilt", rot_euler=(math.radians(84), 0, 0))
    add_xform_sphere(pb_chest, 0.072, 0.058, 0.084, segs=10, rings=6, cy=0.296, cz=0.18, mat_name="crystal_tide")
    add_barnacles(pb_chest, [(-0.22, 0.18, 0.22, -0.4, 0.8, 0.3), (0.24, -0.14, 0.14, 0.5, -0.8, 0.2)], scale=1.4)
    parts.append((pb_chest.to_object("reav_chest", (0.0, 0.0, chest_z)), "chest"))

    pb_neck = PartBuilder()
    add_xform_cyl(pb_neck, 0.105, 0.095, 0.16, segs=10, cz=0.04, mat_name="iron_forged")
    parts.append((pb_neck.to_object("reav_neck", (0.0, 0.03, neck_z)), "neck"))

    pb_head = PartBuilder()
    add_lathe_solid(pb_head, [(0.145, -0.05), (0.142, 0.09), (0.125, 0.19), (0.072, 0.24), (0.015, 0.25)], segs=12, mat_name="armor_dark")
    add_xform_box(pb_head, 0.034, 0.045, 0.24, cx=0.0, cy=0.145, cz=0.08, mat_name="bronze_gilt", bevel=0.004)
    add_xform_box(pb_head, 0.22, 0.045, 0.032, cx=0.0, cy=0.142, cz=0.08, mat_name="bronze_gilt", bevel=0.004)
    for side in (-1, 1):
        add_xform_box(pb_head, 0.055, 0.024, 0.020, cx=side * 0.048, cy=0.148, cz=0.105, mat_name="eye_glow")
        add_curved_tube(
            pb_head,
            [(side * 0.11, 0.02, 0.16), (side * 0.24, 0.06, 0.20), (side * 0.33, 0.15, 0.27), (side * 0.29, 0.23, 0.32)],
            [0.048, 0.038, 0.024, 0.006], segs=8, mat_name="iron_forged",
        )
    parts.append((pb_head.to_object("reav_head", (0.0, 0.03, head_z)), "head"))

    for side, sname in ((-1.0, "L"), (1.0, "R")):
        ua_len = math.hypot(elbow_x - shoulder_x, shoulder_z - elbow_z)
        fa_len = math.hypot(wrist_x - elbow_x, elbow_z - wrist_z)

        pb_ua = PartBuilder()
        build_pauldron(pb_ua, side, s * 1.15, "armor_dark", "bronze_gilt", "iron_forged", spiked=True)
        build_arm_upper(pb_ua, ua_len, s * 1.08, "armor_dark", "bronze_gilt", "iron_forged")
        parts.append((pb_ua.to_object(f"reav_ua_{sname}", (side * shoulder_x, 0.0, shoulder_z)), f"upper_arm_{sname}"))

        pb_fa = PartBuilder()
        build_forearm(pb_fa, side, fa_len, s * 1.08, "armor_dark", "bronze_gilt", "iron_forged")
        parts.append((pb_fa.to_object(f"reav_fa_{sname}", (side * elbow_x, 0.0, elbow_z)), f"forearm_{sname}"))

        pb_ha = PartBuilder()
        build_hand_fist(pb_ha, side, s * 1.08, "armor_dark", "bronze_gilt", "iron_forged")
        parts.append((pb_ha.to_object(f"reav_ha_{sname}", (side * wrist_x, 0.0, wrist_z)), f"hand_{sname}"))

    # Integrated Poleaxe bound 1.0 to weapon_R bone in Armature space
    pb_pax = PartBuilder()
    add_xform_cyl(pb_pax, 0.034, 0.032, 2.35, segs=8, cz=0.58, mat_name="iron_forged")
    add_xform_cyl(pb_pax, 0.052, 0.056, 0.30, segs=10, cz=1.45, mat_name="bronze_gilt")
    add_xform_cyl(pb_pax, 0.044, 0.005, 0.42, segs=8, cz=1.80, mat_name="armor_dark")
    pax_rings = []
    for x, zb, zt, hy in [(0.03, 1.32, 1.56, 0.024), (0.24, 1.16, 1.66, 0.018), (0.44, 0.98, 1.76, 0.004)]:
        zm = 0.5 * (zb + zt)
        pax_rings.append([(x, 0.0, zt), (x, hy, zm), (x, 0.0, zb), (x, -hy, zm)])
    add_loft(pb_pax, pax_rings, mat_name="armor_dark", cap_bottom=True, cap_top=True)
    add_xform_box(pb_pax, 0.18, 0.028, 0.052, cx=0.20, cy=0.0, cz=1.44, mat_name="crystal_tide")
    add_xform_box(pb_pax, 0.24, 0.030, 0.075, cx=-0.14, cy=0.0, cz=1.48,
                  mat_name="iron_forged", rot_euler=(0, -0.25, 0), bevel=0.005)
    pax_obj = pb_pax.to_object("reaver_poleaxe")
    # Transform poleaxe from weapon_R space to Armature rest space!
    bpy_wp_m = arm_obj.data.bones["weapon_R"].matrix_local.copy()
    # Note: bone +Y is glTF/weapon +Y (which is Blender weapon +Z!). Re-orient Blender weapon (+Z blade, +X guard) -> bone (+Y blade, +X guard):
    # weapon local (x, y, z) -> bone local (x, z, -y) == Rx(-90 deg)
    pax_obj.matrix_world = bpy_wp_m @ Matrix.Rotation(math.radians(-90.0), 4, "X")
    parts.append((pax_obj, "weapon_R"))

    for side, sname in ((-1.0, "L"), (1.0, "R")):
        th_len = hip_z - knee_z
        sn_len = knee_z - ankle_z
        pb_th = PartBuilder()
        build_thigh(pb_th, th_len, s * 1.15, "armor_dark", "bronze_gilt", "iron_forged")
        parts.append((pb_th.to_object(f"reav_th_{sname}", (side * hip_x, 0.0, hip_z)), f"thigh_{sname}"))

        pb_sn = PartBuilder()
        build_shin(pb_sn, side, sn_len, s * 1.15, "armor_dark", "bronze_gilt", "iron_forged")
        parts.append((pb_sn.to_object(f"reav_sn_{sname}", (side * hip_x, 0.0, knee_z)), f"shin_{sname}"))

        pb_ft = PartBuilder()
        build_sabaton(pb_ft, sole_z=-ankle_z, length=0.35, width=0.155,
                      mat_main="armor_dark", mat_trim="bronze_gilt", mat_dark="iron_forged")
        parts.append((
            pb_ft.to_object(f"reav_ft_{sname}", (side * hip_x, 0.0, ankle_z)),
            {"mode": "split_y", "bone_a": f"foot_{sname}", "bone_b": f"toe_{sname}", "y0": ball_y - 0.035, "y1": ball_y + 0.035},
        ))

    reav_mesh = rigging.bind_mesh_to_armature(arm_obj, parts, mesh_name="enemy_reaver_mesh", smooth_deg=44.0, uv_scale=0.45)
    _bake_sentinel_or_reaver_actions(
        arm_obj, scale=s, stride=rigging.REAVER_WALK_STRIDE, duration=rigging.REAVER_WALK_DURATION,
        hip_x=hip_x, hip_z=hip_z, ankle_z=ankle_z, is_reaver=True,
    )
    rigging.export_rigged_glb(arm_obj, [reav_mesh], os.path.join(OUT_DIR, "enemy_reaver.glb"))


# ---------------------------------------------------------------------------
# 5. ENEMY WRAITH (2.15m Tattered Shroud Choir Wraith, 5 Clips)
# ---------------------------------------------------------------------------


def _bake_wraith_actions(arm_obj):
    fps = 24

    def set_shroud_wave(solver, t_phase, move_back=0.0):
        solver.set_bone_local_euler("robe_01", rx=-move_back + 0.07 * math.sin(t_phase), rz=0.06 * math.cos(t_phase * 0.8))
        solver.set_bone_local_euler("robe_02", rx=-move_back * 0.8 + 0.12 * math.sin(t_phase - 0.7), rz=0.10 * math.cos(t_phase * 0.8 - 0.7))
        solver.set_bone_local_euler("robe_03", rx=-move_back * 0.7 + 0.18 * math.sin(t_phase - 1.4), rz=0.15 * math.cos(t_phase * 0.8 - 1.4))

    # 1. idle (2.40s loop)
    def anim_idle(solver, u):
        t = 2.0 * math.pi * u
        bob = 0.11 * math.sin(t)
        solver.set_pelvis(offset_xyz=(0.03 * math.sin(t * 0.5), 0.0, bob), pitch=0.04, roll=0.04 * math.cos(t))
        solver.set_spine_chain(forward_lean=0.06 + 0.04 * math.sin(t), side_roll=0.04 * math.cos(t))
        solver.ik_arm(-1.0, Vector((-0.34, 0.24, 1.18 + bob + 0.04 * math.sin(t + 0.5))), elbow_out=0.45)
        solver.ik_arm(1.0, Vector((0.32, 0.42, 1.32 + bob + 0.05 * math.sin(t))), elbow_out=0.45)
        solver.set_bone_world_rot("hand_R", Matrix.Identity(3))
        set_shroud_wave(solver, t, move_back=0.05)

    rigging.bake_action(arm_obj, "idle", 2.375, anim_idle, fps=fps, loop=True)

    # 2. float_move (1.250s loop)
    def anim_float_move(solver, u):
        t = 2.0 * math.pi * u
        bob = 0.08 * math.sin(t)
        solver.set_pelvis(offset_xyz=(0.0, 0.0, bob), pitch=0.20, roll=0.04 * math.sin(t))
        solver.set_spine_chain(forward_lean=0.22, twist_yaw=0.08 * math.sin(t), neck_comp=0.7, head_comp=0.8)
        solver.ik_arm(-1.0, Vector((-0.36, -0.04, 1.16 + bob)), elbow_out=0.45)
        solver.ik_arm(1.0, Vector((0.30, 0.54, 1.38 + bob)), elbow_out=0.45)
        solver.set_bone_world_rot("hand_R", Matrix.Identity(3))
        set_shroud_wave(solver, t, move_back=0.28)

    rigging.bake_action(arm_obj, "float_move", 1.250, anim_float_move, fps=fps, loop=True)

    # 3. cast (0.917s one-shot)
    def anim_cast(solver, u):
        p = math.sin(math.pi * (u ** 0.75))
        solver.set_pelvis(offset_xyz=(0.0, 0.0, 0.16 * p), pitch=-0.16 * p)
        solver.set_spine_chain(forward_lean=-0.22 * p + 0.06, neck_comp=0.3, head_comp=0.3)
        solver.ik_arm(-1.0, Vector((-0.36 + 0.12 * p, 0.24 + 0.34 * p, 1.18 + 0.48 * p)), elbow_out=0.52)
        solver.ik_arm(1.0, Vector((0.32 - 0.06 * p, 0.42 + 0.26 * p, 1.32 + 0.52 * p)), elbow_out=0.52)
        solver.set_bone_world_rot("hand_R", Euler((0.28 * p, 0.0, 0.0), "XYZ").to_matrix())
        set_shroud_wave(solver, u * 4.0 * math.pi, move_back=0.12 * p)

    rigging.bake_action(arm_obj, "cast", 0.917, anim_cast, fps=fps, loop=False)

    # 4. stagger (0.625s one-shot)
    def anim_stagger(solver, u):
        k = math.sin(math.pi * (u ** 0.75))
        trem = math.sin(u * math.pi * 6.0) * 0.08 * k
        solver.set_pelvis(offset_xyz=(0.0, -0.06 * k, -0.18 * k), pitch=-0.24 * k, roll=trem)
        solver.set_spine_chain(forward_lean=-0.30 * k, side_roll=-trem)
        solver.ik_arm(-1.0, Vector((-0.48 * k - 0.34 * (1 - k), 0.10, 1.28)), elbow_out=0.6)
        solver.ik_arm(1.0, Vector((0.48 * k + 0.32 * (1 - k), 0.14, 1.32)), elbow_out=0.6)
        set_shroud_wave(solver, u * 6.0 * math.pi, move_back=-0.18 * k)

    rigging.bake_action(arm_obj, "stagger", 0.625, anim_stagger, fps=fps, loop=False)

    # 5. death (1.125s one-shot)
    def anim_death(solver, u):
        k = _ease_out(u)
        solver.set_pelvis(offset_xyz=(0.0, 0.05 * k, -0.96 * k), pitch=1.10 * k, roll=0.18 * k)
        solver.set_spine_chain(forward_lean=0.35 * k, neck_comp=0.0, head_comp=0.0)
        solver.ik_arm(-1.0, Vector((-0.44, 0.24 + 0.36 * k, 1.18 - 1.00 * k)), elbow_out=0.65)
        solver.ik_arm(1.0, Vector((0.42, 0.42 + 0.34 * k, 1.32 - 1.12 * k)), elbow_out=0.65)
        solver.set_bone_local_euler("robe_01", rx=-0.35 * k)
        solver.set_bone_local_euler("robe_02", rx=-0.25 * k)
        solver.set_bone_local_euler("robe_03", rx=-0.15 * k)

    rigging.bake_action(arm_obj, "death", 1.125, anim_death, fps=fps, loop=False)


def build_enemy_wraith():
    rigging.reset_rig_scene(fps=24)

    pelvis_z, spine1_z, spine2_z, chest_z = 1.14, 1.28, 1.42, 1.54
    neck_z, head_z, head_top_z = 1.72, 1.78, 2.20
    shoulder_x, shoulder_z = 0.25, 1.56
    elbow_x, elbow_z = 0.30, 1.30
    wrist_x, wrist_z = 0.32, 1.04
    hip_x, hip_z, knee_z, ankle_z = 0.10, 1.10, 0.62, 0.16

    arm_obj = rigging.build_humanoid_armature(
        name="enemy_wraith_rig",
        pelvis_z=pelvis_z, spine1_z=spine1_z, spine2_z=spine2_z, chest_z=chest_z,
        neck_z=neck_z, head_z=head_z, head_top_z=head_top_z,
        neck_y=0.02, head_y=0.03,
        shoulder_x=shoulder_x, shoulder_z=shoulder_z, clavicle_x=0.06,
        elbow_x=elbow_x, elbow_z=elbow_z, wrist_x=wrist_x, wrist_z=wrist_z, hand_len=0.10,
        hip_x=hip_x, hip_z=hip_z, knee_z=knee_z, ankle_z=ankle_z, ankle_y=0.0,
        ball_y=0.12, toe_tip_y=0.20, sole_z=0.14,
        weapon_mode="censer", weapon_offset=(0.0, 0.06, -0.05),
        cape_y=-0.14, cape_x=0.20, cape_z=1.60, cape_c_y=-0.16, cape_c_z=1.62,
        robe_chains=True,
    )

    parts = []
    # Gaunt dark spinal core + skeletal ribcage inside open tattered cassock
    pb_skel = PartBuilder()
    add_xform_cyl(pb_skel, 0.036, 0.032, 0.56, segs=8, cy=-0.04, cz=1.42, mat_name="iron_forged")
    for rz in (1.28, 1.36, 1.44, 1.52, 1.60):
        add_xform_cyl(pb_skel, 0.014, 0.012, 0.22, segs=6, cx=0.0, cy=0.04, cz=rz,
                      mat_name="marble_pale", rot_euler=(0.0, math.pi * 0.5, 0.0))
        for side in (-1, 1):
            add_curved_tube(
                pb_skel,
                [(side * 0.02, -0.04, rz + 0.02), (side * 0.13, 0.02, rz), (side * 0.08, 0.11, rz - 0.015)],
                [0.014, 0.012, 0.008], segs=6, mat_name="marble_pale",
            )
    add_xform_box(pb_skel, 0.04, 0.025, 0.28, cx=0.0, cy=0.11, cz=1.46, mat_name="marble_pale", bevel=0.005)
    parts.append((
        pb_skel.to_object("wraith_ribs"),
        {"mode": "capsule", "bones": ["pelvis", "spine_01", "spine_02", "chest", "neck"], "sigma": 0.12},
    ))

    # Open-front dark blue liturgical torso vestment + golden stole + chest seal
    pb_torso = PartBuilder()
    add_lathe_solid(pb_torso, [(0.13, 1.12), (0.14, 1.34), (0.19, 1.56), (0.15, 1.66), (0.09, 1.72)], segs=12, mat_name="cloth_wraith")
    for side in (-1, 1):
        add_xform_box(pb_torso, 0.055, 0.035, 0.44, cx=side * 0.09, cy=0.155, cz=1.40,
                      mat_name="bronze_gilt", rot_euler=(-0.12, side * 0.08, 0), bevel=0.004)
    add_xform_cyl(pb_torso, 0.055, 0.055, 0.024, segs=10, cy=0.185, cz=1.54,
                  mat_name="bronze_gilt", rot_euler=(math.radians(82), 0, 0))
    parts.append((
        pb_torso.to_object("wraith_torso"),
        {"mode": "capsule", "bones": ["pelvis", "spine_01", "spine_02", "chest", "neck"], "sigma": 0.13},
    ))

    # Pointed Choir Hood Cowl + Hollow Void + Glowing Eyes + Spiked Halo (top = 2.20m)
    pb_head = PartBuilder()
    add_xform_sphere(pb_head, 0.088, 0.082, 0.115, segs=10, rings=6, cy=0.02, cz=0.08, mat_name="armor_dark")
    for side in (-1, 1):
        add_xform_sphere(pb_head, 0.020, 0.018, 0.016, segs=6, rings=4, cx=side * 0.036, cy=0.096, cz=0.105, mat_name="eye_glow")
    hood_specs = [
        (-0.04, -0.01, 0.135, 0.125, 0.78),
        (0.08, 0.00, 0.145, 0.140, 0.85),
        (0.19, 0.01, 0.130, 0.145, 0.68),
        (0.29, -0.02, 0.092, 0.115, 0.35),
        (0.39, -0.06, 0.042, 0.060, 0.05),
        (0.42, -0.10, 0.012, 0.018, 0.00),
    ]
    n_arc = 11
    thick = 0.024
    mi_cw = pb_head.mat("cloth_wraith")
    bm_h = pb_head.bm
    outer_arcs, inner_arcs = [], []
    for z, ys, rx, ry, open_r in hood_specs:
        a_start = math.pi * 0.5 + open_r
        a_end = math.pi * 2.5 - open_r
        oa, ia = [], []
        for i in range(n_arc):
            a = a_start + (a_end - a_start) * (i / (n_arc - 1))
            ca, sa = math.cos(a), math.sin(a)
            oa.append(bm_h.verts.new((rx * ca, ys + ry * sa, z)))
            ia.append(bm_h.verts.new((max(0.005, rx - thick) * ca, ys + max(0.005, ry - thick) * sa, z)))
        outer_arcs.append(oa)
        inner_arcs.append(ia)
    h_faces = []
    for ri in range(len(outer_arcs) - 1):
        o0, o1, i0, i1 = outer_arcs[ri], outer_arcs[ri + 1], inner_arcs[ri], inner_arcs[ri + 1]
        for s_i in range(n_arc - 1):
            f1 = bm_h.faces.new((o0[s_i], o0[s_i + 1], o1[s_i + 1], o1[s_i]))
            f1.material_index = mi_cw
            h_faces.append(f1)
            f2 = bm_h.faces.new((i0[s_i + 1], i0[s_i], i1[s_i], i1[s_i + 1]))
            f2.material_index = mi_cw
            h_faces.append(f2)
        fl = bm_h.faces.new((o0[0], o1[0], i1[0], i0[0]))
        fl.material_index = mi_cw
        h_faces.append(fl)
        fr = bm_h.faces.new((o1[-1], o0[-1], i0[-1], i1[-1]))
        fr.material_index = mi_cw
        h_faces.append(fr)
    for s_i in range(n_arc - 1):
        fb = bm_h.faces.new((outer_arcs[0][s_i + 1], outer_arcs[0][s_i], inner_arcs[0][s_i], inner_arcs[0][s_i + 1]))
        fb.material_index = mi_cw
        h_faces.append(fb)
        ft = bm_h.faces.new((outer_arcs[-1][s_i], outer_arcs[-1][s_i + 1], inner_arcs[-1][s_i + 1], inner_arcs[-1][s_i]))
        ft.material_index = mi_cw
        h_faces.append(ft)
    pb_head.recalc(h_faces)
    add_xform_cyl(pb_head, 0.22, 0.22, 0.024, segs=14, cy=-0.06, cz=0.18,
                  mat_name="bronze_gilt", rot_euler=(math.radians(82), 0, 0))
    for k in range(7):
        a = -0.9 + k * 0.3
        add_xform_cyl(pb_head, 0.016, 0.002, 0.10, segs=6, cx=0.24 * math.sin(a), cy=-0.06, cz=0.18 + 0.24 * math.cos(a),
                      mat_name="bronze_gilt", rot_euler=(0, a, 0))
    parts.append((pb_head.to_object("wraith_head", (0.0, 0.03, head_z)), "head"))

    # Continuous Draped Arm Sleeves + Skeletal Claw Hands
    for side, sname in ((-1.0, "L"), (1.0, "R")):
        pb_sl = PartBuilder()
        samples = [
            ((side * 0.16, 0.0, shoulder_z), 0.070, 0.070),
            ((side * shoulder_x, 0.0, shoulder_z), 0.075, 0.075),
            ((side * elbow_x, -0.02, elbow_z), 0.095, 0.105),
            ((side * wrist_x, -0.02, wrist_z + 0.04), 0.115, 0.130),
            ((side * wrist_x, 0.0, wrist_z), 0.060, 0.065),
        ]
        add_elliptical_tube(pb_sl, samples, segs=10, mat_name="cloth_wraith", cap_ends=True)
        add_xform_cyl(pb_sl, 0.088, 0.092, 0.022, segs=10, cx=side * wrist_x, cy=0.0, cz=wrist_z + 0.05, mat_name="bronze_gilt")
        parts.append((
            pb_sl.to_object(f"wraith_sleeve_{sname}"),
            {"mode": "capsule", "bones": ["chest", f"clavicle_{sname}", f"upper_arm_{sname}", f"forearm_{sname}", f"hand_{sname}"], "sigma": 0.10},
        ))

        pb_ha = PartBuilder()
        add_xform_box(pb_ha, 0.048, 0.056, 0.075, cx=0.0, cy=0.01, cz=-0.02, mat_name="iron_forged", bevel=0.005)
        for fi in (-1, 0, 1):
            add_xform_cyl(pb_ha, 0.010, 0.003, 0.075, segs=6, cx=fi * 0.018, cy=0.032, cz=-0.075,
                          mat_name="iron_forged", rot_euler=(0.35, 0, 0))
        parts.append((pb_ha.to_object(f"wraith_hand_{sname}", (side * wrist_x, 0.0, wrist_z)), f"hand_{sname}"))

    # Continuous Swaying Lower Shroud (pelvis -> robe_01 -> robe_02 -> robe_03 down to z=0.14m)
    pb_robe = PartBuilder()
    add_hollow_bell_skirt(
        pb_robe, 0.145, 0.125, 0.44, 0.38, 0.96, thickness=0.022, segs=18,
        wave_amp=0.18, wave_freq=7, jagged_amp=0.08, cz_top=1.18, mat_name="cloth_wraith", steps=8,
    )
    add_xform_cyl(pb_robe, 0.155, 0.160, 0.032, segs=14, cz=1.16, mat_name="bronze_gilt")
    parts.append((
        pb_robe.to_object("wraith_shroud"),
        {"mode": "capsule", "bones": ["pelvis", "robe_01", "robe_02", "robe_03"], "sigma": 0.22},
    ))

    wraith_mesh = rigging.bind_mesh_to_armature(arm_obj, parts, mesh_name="enemy_wraith_mesh", smooth_deg=44.0, uv_scale=0.50, floor_boost=False)
    _bake_wraith_actions(arm_obj)
    rigging.export_rigged_glb(arm_obj, [wraith_mesh], os.path.join(OUT_DIR, "enemy_wraith.glb"))


# ---------------------------------------------------------------------------
# 6-10. UPGRADED BEVELED WEAPONS & SHIELDS
# ---------------------------------------------------------------------------


def build_hero_greatsword():
    common.reset_scene()
    root = common.create_empty("root", (0.0, 0.0, 0.0))

    pb = PartBuilder()
    add_lathe_solid(pb, [(0.006, -0.26), (0.036, -0.22), (0.038, -0.19), (0.018, -0.15)], segs=10, mat_name="armor_gold")
    add_xform_sphere(pb, 0.016, 0.022, 0.016, segs=8, rings=5, cz=-0.205, mat_name="crystal_tide")
    add_lathe_solid(pb, [(0.017, -0.15), (0.020, -0.02), (0.019, 0.05), (0.022, 0.10)], segs=10, mat_name="cloth_crimson")
    for z_ring in (-0.11, -0.03, 0.04):
        add_xform_cyl(pb, 0.022, 0.022, 0.012, segs=10, cz=z_ring, mat_name="armor_gold")

    add_xform_box(pb, 0.115, 0.054, 0.056, cz=0.125, mat_name="armor_gold", bevel=0.008)
    for side in (-1, 1):
        add_curved_tube(
            pb,
            [(side * 0.04, 0.0, 0.125), (side * 0.13, 0.0, 0.132), (side * 0.21, 0.0, 0.165), (side * 0.235, 0.0, 0.195)],
            [0.018, 0.015, 0.012, 0.005], segs=8, mat_name="armor_gold",
        )
        add_xform_box(pb, 0.040, 0.018, 0.028, cx=side * 0.048, cy=0.0, cz=0.33,
                      mat_name="armor_silver", rot_euler=(0, side * 0.35, 0), bevel=0.003)

    blade_rings = []
    specs = [(0.14, 0.054, 0.017), (0.32, 0.049, 0.015), (0.75, 0.043, 0.013), (1.18, 0.032, 0.010), (1.36, 0.014, 0.006), (1.42, 0.002, 0.002)]
    for z, hx, hy in specs:
        blade_rings.append([(hx, 0.0, z), (hx * 0.32, hy, z), (-hx * 0.32, hy, z), (-hx, 0.0, z), (-hx * 0.32, -hy, z), (hx * 0.32, -hy, z)])
    add_loft(pb, blade_rings, mat_name="armor_silver", cap_bottom=True, cap_top=True)
    add_xform_box(pb, 0.018, 0.023, 0.72, cz=0.56, mat_name="iron_forged", bevel=0.003)
    pb.to_object("greatsword", (0.0, 0.0, 0.0), parent=root)

    # Distinct submesh & `sword_rune` material for dynamic brazier power-up glow in JS
    pb_rune = PartBuilder()
    add_xform_box(pb_rune, 0.008, 0.025, 0.66, cz=0.55, mat_name="sword_rune", bevel=0.001)
    for k in range(5):
        zr = 0.25 + k * 0.15
        add_xform_box(pb_rune, 0.022, 0.026, 0.022, cz=zr, mat_name="sword_rune", rot_euler=(0, math.radians(45), 0))
    pb_rune.to_object("greatsword_runes", (0.0, 0.0, 0.0), parent=root)

    common.ground_and_export([root], os.path.join(OUT_DIR, "hero_greatsword.glb"), preserve_hierarchy=True)


def build_sentinel_halberd():
    common.reset_scene()
    root = common.create_empty("root", (0.0, 0.0, 0.0))
    pb = PartBuilder()

    add_lathe_solid(pb, [(0.004, -0.65), (0.026, -0.52), (0.022, -0.45)], segs=8, mat_name="iron_forged")
    add_xform_cyl(pb, 0.022, 0.020, 1.74, segs=8, cz=0.41, mat_name="wood_wet")
    add_xform_cyl(pb, 0.026, 0.026, 0.12, segs=10, cz=0.0, mat_name="bronze_gilt")
    add_xform_cyl(pb, 0.032, 0.036, 0.24, segs=10, cz=1.22, mat_name="bronze_gilt")
    add_xform_box(pb, 0.055, 0.028, 0.36, cz=1.16, mat_name="iron_forged", bevel=0.004)
    spear_rings = [
        [(0.032, 0.0, 1.30), (0.0, 0.018, 1.30), (-0.032, 0.0, 1.30), (0.0, -0.018, 1.30)],
        [(0.026, 0.0, 1.44), (0.0, 0.014, 1.44), (-0.026, 0.0, 1.44), (0.0, -0.014, 1.44)],
        [(0.002, 0.0, 1.60), (0.0, 0.002, 1.60), (-0.002, 0.0, 1.60), (0.0, -0.002, 1.60)],
    ]
    add_loft(pb, spear_rings, mat_name="armor_dark", cap_bottom=True, cap_top=True)

    axe_rings = []
    for x, zb, zt, hy in [(0.03, 1.18, 1.28, 0.016), (0.14, 1.12, 1.34, 0.014), (0.24, 1.04, 1.44, 0.010), (0.32, 0.96, 1.54, 0.003)]:
        zm = 0.5 * (zb + zt)
        axe_rings.append([(x, 0.0, zt), (x, hy, zm), (x, 0.0, zb), (x, -hy, zm)])
    add_loft(pb, axe_rings, mat_name="iron_forged", cap_bottom=True, cap_top=True)
    add_xform_box(pb, 0.19, 0.020, 0.055, cx=-0.11, cy=0.0, cz=1.24,
                  mat_name="iron_forged", rot_euler=(0.0, -0.25, 0.0), bevel=0.004)
    add_barnacles(pb, [(0.05, 0.02, 1.16, 0.2, 0.9, 0.1), (-0.02, -0.02, 0.80, -0.5, -0.8, 0)], scale=0.8)

    pb.to_object("halberd", (0.0, 0.0, 0.0), parent=root)
    common.ground_and_export([root], os.path.join(OUT_DIR, "sentinel_halberd.glb"), preserve_hierarchy=True)


def build_sentinel_shield():
    common.reset_scene()
    root = common.create_empty("root", (0.0, 0.0, 0.0))
    pb = PartBuilder()

    z_levels = [(-0.62, 0.04, 0.02, 0.00), (-0.46, 0.20, 0.05, 0.00), (-0.20, 0.29, 0.07, 0.00),
                (0.18, 0.31, 0.07, 0.00), (0.36, 0.29, 0.065, 0.08), (0.53, 0.25, 0.05, 0.00)]
    rings = []
    for z, hw, curve_y, notch_cut in z_levels:
        x_r = hw - notch_cut
        x_l = -hw
        rings.append([
            (x_r, curve_y * 0.25 + 0.025, z), (x_r * 0.45, curve_y + 0.032, z),
            (x_l * 0.45, curve_y + 0.032, z), (x_l, curve_y * 0.25 + 0.025, z),
            (x_l, curve_y * 0.25 - 0.015, z), (x_l * 0.45, curve_y - 0.008, z),
            (x_r * 0.45, curve_y - 0.008, z), (x_r, curve_y * 0.25 - 0.015, z),
        ])
    add_loft(pb, rings, mat_name="armor_dark", cap_bottom=True, cap_top=True)

    add_xform_box(pb, 0.048, 0.040, 1.06, cx=0.0, cy=0.095, cz=-0.04, mat_name="iron_forged", bevel=0.006)
    for side in (-1, 1):
        top_z = 0.38 if side > 0 else 0.50
        h_s = 0.70 if side > 0 else 0.82
        add_xform_box(pb, 0.042, 0.046, h_s, cx=side * 0.285, cy=0.042, cz=top_z - h_s * 0.5,
                      mat_name="iron_forged", bevel=0.006)
    add_xform_box(pb, 0.52, 0.046, 0.042, cx=0.0, cy=0.072, cz=0.51, mat_name="iron_forged", bevel=0.006)
    add_xform_box(pb, 0.46, 0.030, 0.048, cx=0.0, cy=0.098, cz=0.14, mat_name="bronze_gilt", bevel=0.005)
    add_xform_box(pb, 0.056, 0.032, 0.72, cx=0.0, cy=0.102, cz=-0.02, mat_name="bronze_gilt", bevel=0.005)
    add_xform_sphere(pb, 0.078, 0.052, 0.092, segs=10, rings=6, cx=0.0, cy=0.112, cz=0.14, mat_name="bronze_gilt")
    add_barnacles(pb, [(-0.18, 0.08, -0.38, -0.3, 0.9, 0), (0.14, 0.08, -0.44, 0.2, 0.9, 0)], scale=1.0)
    add_xform_box(pb, 0.16, 0.045, 0.032, cx=0.0, cy=-0.015, cz=0.06, mat_name="iron_forged", bevel=0.004)
    add_xform_box(pb, 0.16, 0.045, 0.032, cx=0.0, cy=-0.015, cz=-0.10, mat_name="iron_forged", bevel=0.004)

    pb.to_object("shield", (0.0, 0.0, 0.0), parent=root)
    common.ground_and_export([root], os.path.join(OUT_DIR, "sentinel_shield.glb"), preserve_hierarchy=True)


def build_wraith_censer():
    common.reset_scene()
    root = common.create_empty("root", (0.0, 0.0, 0.0))
    pb = PartBuilder()

    add_xform_cyl(pb, 0.032, 0.032, 0.016, segs=10, cz=0.0, mat_name="bronze_gilt", rot_euler=(math.pi * 0.5, 0, 0))
    for k in range(3):
        a = 2.0 * math.pi * k / 3.0
        add_chain_links(
            pb, (0.0, 0.0, -0.02), (0.11 * math.cos(a), 0.11 * math.sin(a), -0.36),
            count=5, link_len=0.078, link_w=0.028, wire_r=0.006, mat_name="iron_forged",
        )
    add_lathe_solid(pb, [(0.11, -0.36), (0.07, -0.39), (0.14, -0.45), (0.13, -0.48)], segs=12, mat_name="bronze_gilt")
    add_lathe_solid(pb, [(0.13, -0.58), (0.14, -0.61), (0.06, -0.71), (0.005, -0.82)], segs=12, mat_name="bronze_gilt")
    for k in range(6):
        a = 2.0 * math.pi * k / 6.0
        cx_r, cy_r = 0.125 * math.cos(a), 0.125 * math.sin(a)
        add_xform_box(pb, 0.020, 0.020, 0.17, cx=cx_r, cy=cy_r, cz=-0.53,
                      mat_name="bronze_gilt", rot_euler=(0, 0, a), bevel=0.003)
        add_xform_cyl(pb, 0.016, 0.002, 0.075, segs=6, cx=cx_r * 1.25, cy=cy_r * 1.25, cz=-0.59,
                      mat_name="iron_forged", rot_euler=(0, math.radians(105), a))
    add_xform_sphere(pb, 0.088, 0.088, 0.095, segs=10, rings=6, cz=-0.53, mat_name="flame_blue")

    pb.to_object("censer", (0.0, 0.0, 0.0), parent=root)
    common.ground_and_export([root], os.path.join(OUT_DIR, "wraith_censer.glb"), preserve_hierarchy=True)


def build_odran_flail():
    common.reset_scene()
    root = common.create_empty("root", (0.0, 0.0, 0.0))

    pb_staff = PartBuilder()
    add_lathe_solid(pb_staff, [(0.006, -0.58), (0.055, -0.42), (0.042, -0.35)], segs=10, mat_name="bronze_gilt")
    add_xform_cyl(pb_staff, 0.044, 0.040, 3.65, segs=10, cz=1.42, mat_name="iron_forged")
    for z_band in (-0.18, 0.18, 1.15, 2.25, 2.85):
        add_xform_cyl(pb_staff, 0.054, 0.054, 0.08, segs=10, cz=z_band, mat_name="bronze_gilt")
    add_lathe_solid(pb_staff, [(0.055, 2.95), (0.075, 3.05), (0.032, 3.24), (0.005, 3.42)], segs=8, mat_name="bronze_gilt")
    add_curved_tube(
        pb_staff, [(0.0, 0.0, 2.85), (0.0, 0.18, 3.04), (0.0, 0.36, 2.95)],
        [0.040, 0.034, 0.028], segs=8, mat_name="iron_forged",
    )
    staff = pb_staff.to_object("flail_staff", (0.0, 0.0, 0.0), parent=root)

    pb_c1 = PartBuilder()
    add_chain_links(pb_c1, (0.0, 0.0, 0.0), (0.0, 0.0, -0.45), count=4, link_len=0.125, link_w=0.060, wire_r=0.014, mat_name="iron_forged")
    c1 = pb_c1.to_object("flail_chain_1", (0.0, 0.36, 2.95), parent=staff)

    pb_c2 = PartBuilder()
    add_chain_links(pb_c2, (0.0, 0.0, 0.0), (0.0, 0.0, -0.45), count=4, link_len=0.125, link_w=0.060, wire_r=0.014, mat_name="iron_forged")
    add_xform_cyl(pb_c2, 0.045, 0.045, 0.04, segs=10, cz=-0.44, mat_name="bronze_gilt")
    c2 = pb_c2.to_object("flail_chain_2", (0.0, 0.0, -0.45), parent=c1)

    pb_head = PartBuilder()
    add_lathe_solid(pb_head, [(0.28, -0.18), (0.24, -0.10), (0.14, -0.02), (0.06, 0.02)], segs=14, mat_name="bronze_gilt")
    add_lathe_solid(pb_head, [(0.44, -0.68), (0.36, -0.62), (0.31, -0.46), (0.30, -0.42)], segs=14, mat_name="bronze_gilt")
    add_lathe_solid(pb_head, [(0.45, -0.68), (0.43, -0.62)], segs=14, mat_name="iron_forged")
    for k in range(6):
        a = 2.0 * math.pi * k / 6.0
        add_xform_box(pb_head, 0.048, 0.048, 0.28, cx=0.28 * math.cos(a), cy=0.28 * math.sin(a), cz=-0.30,
                      mat_name="iron_forged", rot_euler=(0, 0, a), bevel=0.005)
    for k in range(8):
        a = 2.0 * math.pi * k / 8.0
        add_xform_cyl(pb_head, 0.048, 0.005, 0.22, segs=7, cx=0.42 * math.cos(a) * 1.12, cy=0.42 * math.sin(a) * 1.12,
                      cz=-0.62, mat_name="iron_forged", rot_euler=(0, math.radians(82), a))
    add_xform_sphere(pb_head, 0.24, 0.24, 0.24, segs=10, rings=6, cz=-0.32, mat_name="flame_blue")
    add_lathe_solid(pb_head, [(0.005, -0.92), (0.075, -0.72), (0.06, -0.62)], segs=10, mat_name="iron_forged")
    pb_head.to_object("flail_head", (0.0, 0.0, -0.45), parent=c2)

    common.ground_and_export([root], os.path.join(OUT_DIR, "odran_flail.glb"), preserve_hierarchy=True)


# ---------------------------------------------------------------------------
# Main Build Entrypoint
# ---------------------------------------------------------------------------


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    only = None
    if "--only" in argv:
        idx = argv.index("--only")
        only = set(argv[idx + 1:])

    builders = [
        ("hero_knight", build_hero_knight),
        ("hero_greatsword", build_hero_greatsword),
        ("enemy_sentinel", build_enemy_sentinel),
        ("sentinel_halberd", build_sentinel_halberd),
        ("sentinel_shield", build_sentinel_shield),
        ("enemy_wraith", build_enemy_wraith),
        ("wraith_censer", build_wraith_censer),
        ("enemy_reaver", build_enemy_reaver),
        ("boss_odran", build_boss_odran),
        ("odran_flail", build_odran_flail),
    ]
    for label, fn in builders:
        if only is not None and label not in only:
            continue
        print(f"[build_chars] Building {label}...")
        fn()
    print("[build_chars] All requested character & weapon GLBs exported.")


if __name__ == "__main__":
    main()
