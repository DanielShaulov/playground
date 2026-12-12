"""Procedural Gothic character, enemy, boss, and weapon GLB sculptor for Vesper Tide.

Generates 10 hierarchical articulated GLB assets into games/vesper-tide/assets/chars/:
  1. hero_knight.glb      (~1.88m tall, grounded at z=0, facing +Y in Blender / -Z in glTF)
  2. hero_greatsword.glb  (1.68m greatsword, grip at (0,0,0), blade along +Z / glTF +Y)
  3. enemy_sentinel.glb   (~2.05m tall corroded Drowned Sentinel, grounded at z=0)
  4. sentinel_halberd.glb (2.25m crescent axe-halberd, grip at (0,0,0), shaft along +Z / glTF +Y)
  5. sentinel_shield.glb  (1.15m notched Gothic heater-tower shield, forearm mount at (0,0,0))
  6. enemy_wraith.glb     (~2.20m floating Choir Wraith, ragged hem at z=0.15m)
  7. wraith_censer.glb    (hanging spiked bronze thurible, mount at (0,0,0), hangs -Z / glTF -Y)
  8. enemy_reaver.glb     (~2.45m hulking horned Tide Reaver w/ socketed poleaxe, grounded at z=0)
  9. boss_odran.glb       (~4.50m colossal Odran, the Bell-Warden, grounded at z=0)
 10. odran_flail.glb      (4.00m Sanctuary Censer-Flail w/ hierarchical chain & brazier-bell)

Coordinate & Socket Conventions:
  - Blender uses +Z up, +Y forward, +X right.
  - common.ground_and_export(..., export_yup=True) maps Blender (x, y, z) -> glTF (x, z, -y),
    so Blender +Z -> glTF +Y (up), Blender +Y -> glTF -Z (forward), Blender +X -> glTF +X (right).
  - weapon_socket orientation on hero_knight, enemy_sentinel, enemy_reaver:
      Euler(Rx(-75 deg) @ Rz(+90 deg), 'XYZ')
      When weapon (blade along glTF +Y, guard along glTF +/-X) is attached at identity transform
      to weapon_socket, the blade points forward (-Z) and 15 deg up (+Y) with cutting edge in
      the vertical swing plane.
  - weapon_socket on enemy_wraith:
      Identity (0, 0, 0) so wraith_censer hangs straight down (-Y in glTF).
  - weapon_socket on boss_odran:
      Euler((-42 deg, 0, 0), 'XYZ') so odran_flail tilts proudly 42 deg forward/up with its
      hanging chain & brazier-bell dangling clear in front.
  - shield_socket on enemy_sentinel (on forearm_L):
      Euler((0, 0, +90 deg), 'XYZ') so shield front faces outward (-X at rest, +Y forward on guard).

Run headless via:
  blender --background --python tools/blender/build_chars.py
"""

import math
import os
import sys
import bmesh
from mathutils import Matrix, Vector, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
LIB_DIR = os.path.join(SCRIPT_DIR, "lib")
if LIB_DIR not in sys.path:
    sys.path.insert(0, LIB_DIR)

import common  # noqa: E402

REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_DIR = os.path.join(REPO_ROOT, "games", "vesper-tide", "assets", "chars")


# ---------------------------------------------------------------------------
# Material Slot Helper
# ---------------------------------------------------------------------------


class PartBuilder:
    """Accumulates bmesh geometry for one joint/mesh with automatic material slot mapping."""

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


def socket_rot_sword():
    """Return XYZ Euler orienting a +Z-blade/+X-guard weapon forward+15deg up in vertical swing plane."""
    m = Matrix.Rotation(math.radians(-75.0), 3, "X") @ Matrix.Rotation(math.radians(90.0), 3, "Z")
    return tuple(m.to_euler("XYZ"))


# ---------------------------------------------------------------------------
# Sculpting Primitives (closed, clean, outward-facing normals)
# ---------------------------------------------------------------------------


def add_xform_box(pb, sx, sy, sz, cx=0.0, cy=0.0, cz=0.0, mat_name="armor_silver", rot_euler=None):
    mi = pb.mat(mat_name)
    verts = common.add_box(pb.bm, sx, sy, sz, cx=cx, cy=cy, cz=cz, mat_idx=mi, rot_euler=rot_euler)
    pb.recalc(_faces_of_verts(pb.bm, set(verts)))
    return verts


def add_xform_cyl(pb, r1, r2, h, segs=14, cx=0.0, cy=0.0, cz=0.0, mat_name="armor_silver", rot_euler=None):
    mi = pb.mat(mat_name)
    verts = common.add_cylinder(
        pb.bm, r1, r2, h, segs=segs, cx=cx, cy=cy, cz=cz, mat_idx=mi, rot_euler=rot_euler, cap_ends=True
    )
    pb.recalc(_faces_of_verts(pb.bm, set(verts)))
    return verts


def add_xform_sphere(pb, rx, ry, rz, segs=14, rings=9, cx=0.0, cy=0.0, cz=0.0, mat_name="armor_silver", rot_euler=None):
    mi = pb.mat(mat_name)
    verts = common.add_sphere(
        pb.bm, rx, ry, rz, segs=segs, rings=rings, cx=cx, cy=cy, cz=cz, mat_idx=mi, rot_euler=rot_euler
    )
    pb.recalc(_faces_of_verts(pb.bm, set(verts)))
    return verts


def add_loft(pb, rings_pts, mat_name="armor_silver", cap_bottom=True, cap_top=True, xform=None):
    """Loft a closed tube/solid across matching 3D rings [(x,y,z), ...], capping poles cleanly."""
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


def add_lathe_solid(pb, profile_rz, segs=16, cx=0.0, cy=0.0, cz=0.0, mat_name="armor_silver", rot_euler=None):
    """Build closed surface of revolution from [(r, z), ...] bottom-to-top."""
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


def add_curved_tube(pb, points, radii, segs=10, mat_name="iron_forged", cap_ends=True):
    """Sweep a circular/elliptical tube along a 3D polyline with parallel transport frames."""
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


def add_hollow_bell_skirt(
    pb,
    r_top_x,
    r_top_y,
    r_bot_x,
    r_bot_y,
    height,
    thickness=0.025,
    segs=22,
    wave_amp=0.0,
    wave_freq=6,
    jagged_amp=0.0,
    cz_top=0.0,
    mat_name="cloth_wraith",
):
    """Watertight double-walled flowing robe/skirt extending from cz_top down to cz_top - height."""
    mi = pb.mat(mat_name)
    bm = pb.bm
    steps = 4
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

    # Top and bottom wall closures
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
    """Sculpt alternating rotated rectangular/oval chain links along p0 -> p1."""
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
            center - axis * hl - d_lat * hw,
            center - axis * (hl * 0.45) - d_lat * hw,
            center + axis * (hl * 0.45) - d_lat * hw,
            center + axis * hl - d_lat * (hw * 0.3),
            center + axis * hl + d_lat * (hw * 0.3),
            center + axis * (hl * 0.45) + d_lat * hw,
            center - axis * (hl * 0.45) + d_lat * hw,
            center - axis * hl + d_lat * hw,
            center - axis * hl - d_lat * hw,
        ]
        add_curved_tube(pb, loop_pts, [wire_r] * len(loop_pts), segs=6, mat_name=mat_name, cap_ends=False)


def add_barnacles(pb, centers, scale=1.0, mat_name="stone_moss"):
    """Add small crustacean barnacle cluster cones at given (x, y, z, nx, ny, nz) tuples."""
    for cx, cy, cz, nx, ny, nz in centers:
        nvec = Vector((nx, ny, nz)).normalized()
        rot = Vector((0, 0, 1)).rotation_difference(nvec).to_euler("XYZ")
        add_xform_cyl(
            pb,
            0.032 * scale,
            0.016 * scale,
            0.030 * scale,
            segs=7,
            cx=cx,
            cy=cy,
            cz=cz,
            mat_name=mat_name,
            rot_euler=rot,
        )


# ---------------------------------------------------------------------------
# Shared Humanoid Armor Building Blocks
# ---------------------------------------------------------------------------


def build_gothic_cuirass(pb, scale=1.0, mat_main="armor_silver", mat_trim="armor_gold", mat_dark="armor_dark",
                         mat_cloth="cloth_crimson", fluted=True):
    """Sculpt a Gothic breastplate cuirass + gorget + backplate relative to chest pivot (0,0,0)."""
    s = scale
    # Lofted waist-to-collar torso armor with prominent front keel (+Y) and spine ridge (-Y)
    segs = 18
    profile_specs = [
        # (z, rx, ry_front, ry_back, keel_front)
        (-0.08 * s, 0.145 * s, 0.105 * s, 0.100 * s, 0.018 * s),
        (0.02 * s, 0.175 * s, 0.130 * s, 0.120 * s, 0.036 * s),
        (0.13 * s, 0.215 * s, 0.155 * s, 0.135 * s, 0.044 * s),
        (0.22 * s, 0.195 * s, 0.135 * s, 0.125 * s, 0.026 * s),
        (0.28 * s, 0.115 * s, 0.095 * s, 0.095 * s, 0.010 * s),
    ]
    rings = []
    for z, rx, ryf, ryb, keel in profile_specs:
        ring = []
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            ca, sa = math.cos(a), math.sin(a)
            x = rx * ca
            if sa >= 0:
                y = ryf * sa + keel * (sa ** 3)
            else:
                y = ryb * sa - 0.012 * s * ((-sa) ** 3)
            ring.append((x, y, z))
        rings.append(ring)
    add_loft(pb, rings, mat_name=mat_main, cap_bottom=True, cap_top=True)

    # Fluted Gothic V-ridges across chest
    if fluted:
        for side in (-1, 1):
            for fi in range(3):
                ox = side * (0.045 + fi * 0.042) * s
                rot_z = side * (0.12 + fi * 0.07)
                add_xform_box(
                    pb,
                    0.016 * s,
                    0.026 * s,
                    0.18 * s,
                    cx=ox,
                    cy=(0.132 - fi * 0.016) * s,
                    cz=0.11 * s,
                    mat_name=mat_main,
                    rot_euler=(-0.18, side * -0.22, rot_z),
                )

    # Central sternum ridge & gold trim collar
    add_xform_box(pb, 0.024 * s, 0.034 * s, 0.24 * s, cx=0.0, cy=0.182 * s, cz=0.11 * s, mat_name=mat_trim,
                  rot_euler=(-0.06, 0, 0))
    # Gorget collar ring
    add_lathe_solid(
        pb,
        [(0.125 * s, 0.24 * s), (0.110 * s, 0.275 * s), (0.096 * s, 0.305 * s)],
        segs=16,
        cz=0.0,
        mat_name=mat_main,
    )
    add_lathe_solid(
        pb,
        [(0.116 * s, 0.285 * s), (0.112 * s, 0.305 * s)],
        segs=16,
        cz=0.0,
        mat_name=mat_trim,
    )
    # Shoulder strap trim & waist sash
    for side in (-1, 1):
        add_xform_box(
            pb, 0.045 * s, 0.18 * s, 0.026 * s,
            cx=side * 0.14 * s, cy=0.0, cz=0.25 * s,
            mat_name=mat_trim, rot_euler=(0.05, side * 0.28, 0),
        )
    if mat_cloth:
        add_lathe_solid(
            pb,
            [(0.155 * s, -0.09 * s), (0.160 * s, -0.04 * s)],
            segs=16,
            cz=0.0,
            mat_name=mat_cloth,
        )
    # Dark under-arm gussets
    for side in (-1, 1):
        add_xform_sphere(pb, 0.075 * s, 0.085 * s, 0.085 * s, segs=8, rings=5,
                         cx=side * 0.20 * s, cy=0.0, cz=0.18 * s, mat_name=mat_dark)


def build_pauldron(pb, side, scale=1.0, mat_main="armor_silver", mat_trim="armor_gold", mat_dark="armor_dark",
                   spiked=False):
    """Sculpt 3-tier overlapping layered Gothic pauldron centered on shoulder pivot (0,0,0)."""
    s = scale
    # Inner arming ball
    add_xform_sphere(pb, 0.075 * s, 0.075 * s, 0.075 * s, segs=8, rings=5, mat_name=mat_dark)
    # 3 stepped overlapping lames sweeping outward & down
    lame_specs = [
        (0.02 * s, 0.05 * s, 0.12 * s, 0.115 * s, 0.095 * s, side * 0.25),
        (0.05 * s, -0.01 * s, 0.105 * s, 0.105 * s, 0.075 * s, side * 0.42),
        (0.07 * s, -0.065 * s, 0.092 * s, 0.092 * s, 0.060 * s, side * 0.56),
    ]
    for idx, (ox, oz, rx, ry, rz, roll) in enumerate(lame_specs):
        add_xform_sphere(
            pb, rx, ry, rz, segs=10, rings=6,
            cx=side * ox, cy=0.0, cz=oz,
            mat_name=mat_main, rot_euler=(0.0, roll, 0.0),
        )
        # Gold rim ridge on top lame & bottom lame
        if idx in (0, 2):
            add_xform_cyl(
                pb, rx * 1.03, rx * 1.03, 0.018 * s, segs=10,
                cx=side * (ox + 0.01 * s), cy=0.0, cz=oz - rz * 0.35,
                mat_name=mat_trim, rot_euler=(0.0, roll, 0.0),
            )
    # Haute-piece neck guard ridge
    add_xform_box(
        pb, 0.024 * s, 0.115 * s, 0.078 * s,
        cx=-side * 0.045 * s, cy=0.0, cz=0.095 * s,
        mat_name=mat_main, rot_euler=(0.0, -side * 0.28, 0.0),
    )
    add_xform_box(
        pb, 0.028 * s, 0.120 * s, 0.016 * s,
        cx=-side * 0.052 * s, cy=0.0, cz=0.132 * s,
        mat_name=mat_trim, rot_euler=(0.0, -side * 0.28, 0.0),
    )
    if spiked:
        for si, (sy_off, pitch) in enumerate([(-0.055, -0.35), (0.0, 0.0), (0.055, 0.35)]):
            add_xform_cyl(
                pb, 0.028 * s, 0.004 * s, 0.17 * s, segs=7,
                cx=side * 0.06 * s, cy=sy_off * s, cz=0.12 * s,
                mat_name=mat_trim, rot_euler=(pitch, side * 0.55, 0.0),
            )


def build_arm_upper(pb, length, scale=1.0, mat_main="armor_silver", mat_trim="armor_gold", mat_dark="armor_dark"):
    """Sculpt rerebrace upper arm armor extending from z=0 down to z=-length."""
    s = scale
    add_xform_sphere(pb, 0.056 * s, 0.056 * s, 0.056 * s, segs=8, rings=5, mat_name=mat_dark)
    add_lathe_solid(
        pb,
        [
            (0.050 * s, -length + 0.01 * s),
            (0.058 * s, -length * 0.55),
            (0.066 * s, -0.05 * s),
            (0.056 * s, 0.0),
        ],
        segs=10,
        mat_name=mat_main,
    )
    add_xform_cyl(pb, 0.062 * s, 0.062 * s, 0.018 * s, segs=10, cz=-length * 0.22, mat_name=mat_trim)
    add_xform_sphere(pb, 0.050 * s, 0.050 * s, 0.050 * s, segs=8, rings=5, cz=-length, mat_name=mat_dark)


def build_forearm(pb, side, length, scale=1.0, mat_main="armor_silver", mat_trim="armor_gold", mat_dark="armor_dark"):
    """Sculpt winged Gothic couter elbow + tapered vambrace extending from z=0 down to z=-length."""
    s = scale
    # Elbow couter cup & flared lateral fan wing
    add_xform_sphere(pb, 0.055 * s, 0.062 * s, 0.055 * s, segs=10, rings=5, cy=-0.012 * s, mat_name=mat_main)
    add_xform_box(
        pb, 0.022 * s, 0.095 * s, 0.075 * s,
        cx=side * 0.062 * s, cy=-0.015 * s, cz=0.0,
        mat_name=mat_main, rot_euler=(0.0, side * 0.25, side * -0.25),
    )
    add_xform_sphere(pb, 0.018 * s, 0.018 * s, 0.018 * s, segs=6, rings=4,
                     cx=side * 0.068 * s, cy=-0.018 * s, cz=0.0, mat_name=mat_trim)
    # Tapered vambrace forearm tube
    add_lathe_solid(
        pb,
        [
            (0.044 * s, -length + 0.02 * s),
            (0.054 * s, -length * 0.45),
            (0.058 * s, -0.04 * s),
        ],
        segs=10,
        mat_name=mat_main,
    )
    add_xform_cyl(pb, 0.048 * s, 0.052 * s, 0.020 * s, segs=10, cz=-length + 0.03 * s, mat_name=mat_trim)
    add_xform_sphere(pb, 0.040 * s, 0.040 * s, 0.032 * s, segs=8, rings=5, cz=-length, mat_name=mat_dark)


def build_hand_fist(pb, side, scale=1.0, mat_main="armor_silver", mat_trim="armor_gold", mat_dark="armor_dark"):
    """Sculpt armored gauntlet fist centered on wrist (0,0,0), gripping around (0, 0.06*s, -0.04*s)."""
    s = scale
    # Flared gothic cuff
    add_xform_cyl(pb, 0.052 * s, 0.044 * s, 0.06 * s, segs=10, cz=0.02 * s, mat_name=mat_main)
    # Metacarpal backplate & palm
    add_xform_box(pb, 0.064 * s, 0.068 * s, 0.078 * s, cx=side * 0.006 * s, cy=0.022 * s, cz=-0.032 * s,
                  mat_name=mat_main)
    # Gold knuckle ridge
    add_xform_box(pb, 0.068 * s, 0.026 * s, 0.022 * s, cx=side * 0.008 * s, cy=0.052 * s, cz=-0.065 * s,
                  mat_name=mat_trim)
    # Curled armored fingers wrapping around weapon grip channel (0, 0.06*s, -0.04*s)
    add_xform_box(pb, 0.056 * s, 0.046 * s, 0.036 * s, cx=0.0, cy=0.078 * s, cz=-0.045 * s,
                  mat_name=mat_dark, rot_euler=(0.35, 0, 0))
    add_xform_box(pb, 0.024 * s, 0.052 * s, 0.026 * s, cx=-side * 0.028 * s, cy=0.055 * s, cz=-0.015 * s,
                  mat_name=mat_dark, rot_euler=(-0.3, 0, side * 0.35))


def build_thigh(pb, length, scale=1.0, mat_main="armor_silver", mat_trim="armor_gold", mat_dark="armor_dark"):
    """Sculpt cuisse thigh armor extending from z=0 down to z=-length."""
    s = scale
    add_xform_sphere(pb, 0.086 * s, 0.090 * s, 0.082 * s, segs=8, rings=5, mat_name=mat_dark)
    add_lathe_solid(
        pb,
        [
            (0.068 * s, -length + 0.02 * s),
            (0.082 * s, -length * 0.50),
            (0.096 * s, -0.06 * s),
            (0.082 * s, 0.0),
        ],
        segs=12,
        mat_name=mat_main,
    )
    # Front cuisse keel ridge & upper gold band
    add_xform_box(pb, 0.024 * s, 0.030 * s, length * 0.72, cx=0.0, cy=0.082 * s, cz=-length * 0.48, mat_name=mat_main)
    add_xform_cyl(pb, 0.088 * s, 0.086 * s, 0.020 * s, segs=12, cz=-length * 0.75, mat_name=mat_trim)
    add_xform_sphere(pb, 0.062 * s, 0.065 * s, 0.060 * s, segs=8, rings=5, cz=-length, mat_name=mat_dark)


def build_shin(pb, side, length, scale=1.0, mat_main="armor_silver", mat_trim="armor_gold", mat_dark="armor_dark"):
    """Sculpt winged poleyn knee cop + contoured fluted greave from z=0 down to z=-length."""
    s = scale
    # Poleyn knee cop + flared lateral wing
    add_xform_sphere(pb, 0.070 * s, 0.082 * s, 0.072 * s, segs=10, rings=5, cy=0.022 * s, mat_name=mat_main)
    add_xform_box(pb, 0.022 * s, 0.095 * s, 0.082 * s, cx=side * 0.075 * s, cy=0.005 * s, cz=0.0,
                  mat_name=mat_main, rot_euler=(0, 0, side * 0.28))
    add_xform_sphere(pb, 0.018 * s, 0.020 * s, 0.018 * s, segs=6, rings=4,
                     cx=side * 0.082 * s, cy=0.005 * s, cz=0.0, mat_name=mat_trim)
    add_xform_box(pb, 0.026 * s, 0.028 * s, 0.090 * s, cx=0.0, cy=0.095 * s, cz=0.0, mat_name=mat_trim)
    # Contoured fluted greave (bulges at calf, tapers to ankle)
    add_lathe_solid(
        pb,
        [
            (0.050 * s, -length + 0.015 * s),
            (0.056 * s, -length * 0.78),
            (0.076 * s, -length * 0.42),
            (0.068 * s, -0.05 * s),
        ],
        segs=12,
        mat_name=mat_main,
    )
    add_xform_box(pb, 0.020 * s, 0.026 * s, length * 0.75, cx=0.0, cy=0.066 * s, cz=-length * 0.50, mat_name=mat_main)
    add_xform_cyl(pb, 0.056 * s, 0.052 * s, 0.022 * s, segs=12, cz=-length + 0.04 * s, mat_name=mat_trim)
    # Keep ankle ball strictly above sabaton sole!
    add_xform_sphere(pb, 0.046 * s, 0.046 * s, 0.030 * s, segs=8, rings=5, cz=-length + 0.018 * s, mat_name=mat_dark)


def build_sabaton(pb, sole_z, length=0.25, width=0.11, mat_main="armor_silver", mat_trim="armor_gold",
                  mat_dark="armor_dark"):
    """Sculpt pointed Gothic sabaton foot resting strictly with sole at local z = sole_z."""
    # Flat iron sole resting exactly at z = sole_z
    sole_h = 0.022
    sole_cz = sole_z + sole_h * 0.5
    # Heel + midfoot + pointed toe box-loft
    rings = [
        # Bottom ring strictly at z = sole_z
        [
            (-width * 0.45, -0.055, sole_z),
            (width * 0.45, -0.055, sole_z),
            (width * 0.50, length * 0.40, sole_z),
            (width * 0.22, length * 0.78, sole_z),
            (0.0, length * 0.96, sole_z + 0.004),
            (-width * 0.22, length * 0.78, sole_z),
            (-width * 0.50, length * 0.40, sole_z),
        ],
        # Mid-arch ring
        [
            (-width * 0.44, -0.052, sole_z + 0.045),
            (width * 0.44, -0.052, sole_z + 0.045),
            (width * 0.46, length * 0.38, sole_z + 0.052),
            (width * 0.18, length * 0.75, sole_z + 0.032),
            (0.0, length * 0.92, sole_z + 0.016),
            (-width * 0.18, length * 0.75, sole_z + 0.032),
            (-width * 0.46, length * 0.38, sole_z + 0.052),
        ],
        # Instep top ridge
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
    # Dark sole rim & overlapping gold instep bands
    add_xform_box(pb, width * 0.88, length * 0.55, 0.018, cx=0.0, cy=length * 0.24, cz=sole_cz, mat_name=mat_dark)
    for t in (0.28, 0.46, 0.64):
        w_l = width * (0.88 - 0.52 * t)
        add_xform_box(pb, w_l, 0.022, 0.026, cx=0.0, cy=length * t, cz=sole_z + 0.068 - 0.038 * t,
                      mat_name=mat_trim, rot_euler=(0.28, 0, 0))
    # Ankle cuff
    add_xform_cyl(pb, width * 0.48, width * 0.50, 0.075, segs=12, cx=0.0, cy=-0.01, cz=sole_z + 0.085,
                  mat_name=mat_main)


def build_pelvis_armor(pb, scale=1.0, mat_main="armor_silver", mat_trim="armor_gold", mat_dark="armor_dark",
                       mat_cloth="cloth_crimson"):
    """Sculpt belt, segmented faulds, hinged side tassets, and front/back cloth tabard."""
    s = scale
    # Core dark armored pelvis block
    add_xform_sphere(pb, 0.165 * s, 0.125 * s, 0.11 * s, segs=8, rings=5, cz=-0.01 * s, mat_name=mat_dark)
    # Belt & Gothic buckle
    add_lathe_solid(pb, [(0.162 * s, 0.075 * s), (0.168 * s, 0.125 * s)], segs=16, mat_name=mat_dark)
    add_xform_box(pb, 0.072 * s, 0.032 * s, 0.065 * s, cx=0.0, cy=0.162 * s, cz=0.10 * s, mat_name=mat_trim)
    # 2 overlapping segmented steel fauld skirt bands
    add_lathe_solid(pb, [(0.185 * s, 0.015 * s), (0.165 * s, 0.075 * s)], segs=16, mat_name=mat_main)
    add_lathe_solid(pb, [(0.195 * s, -0.045 * s), (0.182 * s, 0.018 * s)], segs=16, mat_name=mat_main)
    add_lathe_solid(pb, [(0.200 * s, -0.052 * s), (0.195 * s, -0.035 * s)], segs=16, mat_name=mat_trim)
    # Side diamond tassets over hips
    for side in (-1, 1):
        add_xform_box(
            pb, 0.032 * s, 0.17 * s, 0.19 * s,
            cx=side * 0.195 * s, cy=0.01 * s, cz=-0.12 * s,
            mat_name=mat_main, rot_euler=(0.0, side * -0.14, 0.0),
        )
        add_xform_box(
            pb, 0.036 * s, 0.175 * s, 0.022 * s,
            cx=side * 0.202 * s, cy=0.01 * s, cz=-0.205 * s,
            mat_name=mat_trim, rot_euler=(0.0, side * -0.14, 0.0),
        )
    # Front and rear surcoat tabard apron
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


def build_spine_armor(pb, height, scale=1.0, mat_main="armor_silver", mat_trim="armor_gold", mat_dark="armor_dark"):
    """Sculpt tapered articulated abdomen lames from z=0 up to z=height."""
    s = scale
    add_lathe_solid(pb, [(0.145 * s, -0.02 * s), (0.132 * s, height * 0.55), (0.142 * s, height + 0.02 * s)],
                    segs=14, mat_name=mat_dark)
    for idx in range(3):
        zt = 0.02 * s + idx * (height * 0.34)
        add_lathe_solid(
            pb,
            [(0.148 * s, zt), (0.142 * s, zt + height * 0.28)],
            segs=16,
            mat_name=mat_main,
        )
        add_xform_sphere(pb, 0.016 * s, 0.016 * s, 0.016 * s, segs=8, rings=5,
                         cx=0.0, cy=0.146 * s, cz=zt + height * 0.14, mat_name=mat_trim)


# ---------------------------------------------------------------------------
# 1. HERO KNIGHT (1.88m, grounded at z=0)
# ---------------------------------------------------------------------------


def build_hero_knight():
    common.reset_scene()
    root = common.create_empty("root", (0.0, 0.0, 0.0))

    # Pelvis (world z = 0.96)
    pb_pelvis = PartBuilder()
    build_pelvis_armor(pb_pelvis, 1.0, "armor_silver", "armor_gold", "armor_dark", "cloth_crimson")
    pelvis = pb_pelvis.to_object("pelvis", (0.0, 0.0, 0.96), parent=root)

    # Spine (world z = 1.10)
    pb_spine = PartBuilder()
    build_spine_armor(pb_spine, 0.24, 1.0, "armor_silver", "armor_gold", "armor_dark")
    spine = pb_spine.to_object("spine", (0.0, 0.0, 0.14), parent=pelvis)

    # Chest (world z = 1.34)
    pb_chest = PartBuilder()
    build_gothic_cuirass(pb_chest, 1.0, "armor_silver", "armor_gold", "armor_dark", "cloth_crimson", fluted=True)
    chest = pb_chest.to_object("chest", (0.0, 0.0, 0.24), parent=spine)

    # Cape pins on chest
    common.create_empty("cape_pin_L", (-0.21, -0.14, 0.24), parent=chest)
    common.create_empty("cape_pin_C", (0.0, -0.16, 0.26), parent=chest)
    common.create_empty("cape_pin_R", (0.21, -0.14, 0.24), parent=chest)

    # Neck (world z = 1.62)
    pb_neck = PartBuilder()
    add_xform_cyl(pb_neck, 0.072, 0.064, 0.13, segs=12, cz=0.03, mat_name="armor_dark")
    add_xform_cyl(pb_neck, 0.078, 0.074, 0.03, segs=12, cz=0.0, mat_name="armor_silver")
    neck = pb_neck.to_object("neck", (0.0, 0.02, 0.28), parent=chest)

    # Head (world z = 1.70, top of sallet crest = 1.88m!)
    pb_head = PartBuilder()
    # Sallet cranial dome sweeping backward into dramatic lobster-tail neck guard
    segs = 16
    sallet_specs = [
        # (z, y_shift, rx, ry_f, ry_b)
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
            x = rx * ca
            y = ys + (ryf * sa if sa >= 0 else ryb * sa)
            r.append((x, y, z))
        s_rings.append(r)
    add_loft(pb_head, s_rings, mat_name="armor_silver", cap_bottom=True, cap_top=True)
    # Articulated pointed bevor chin guard
    add_xform_box(pb_head, 0.145, 0.115, 0.085, cx=0.0, cy=0.058, cz=-0.022, mat_name="armor_silver",
                  rot_euler=(-0.15, 0, 0))
    add_xform_box(pb_head, 0.040, 0.042, 0.090, cx=0.0, cy=0.110, cz=-0.018, mat_name="armor_gold",
                  rot_euler=(-0.22, 0, 0))
    # Recessed dark visor brow + faint eye_glow visor slit
    add_xform_box(pb_head, 0.165, 0.032, 0.026, cx=0.0, cy=0.118, cz=0.042, mat_name="armor_dark")
    add_xform_box(pb_head, 0.130, 0.018, 0.012, cx=0.0, cy=0.125, cz=0.038, mat_name="eye_glow")
    # Sallet brow ridge + gold crown comb (reaches local z = +0.18 -> world 1.88m)
    add_xform_box(pb_head, 0.195, 0.055, 0.024, cx=0.0, cy=0.118, cz=0.062, mat_name="armor_gold",
                  rot_euler=(0.15, 0, 0))
    for k in range(6):
        t = k / 5.0
        ang = -0.3 + t * 1.45
        cz_c = 0.155 * math.cos(ang * 0.4) + 0.015
        cy_c = 0.06 - t * 0.21
        add_xform_box(pb_head, 0.022, 0.065, 0.038, cx=0.0, cy=cy_c, cz=cz_c, mat_name="armor_gold",
                      rot_euler=(ang * 0.4, 0, 0))
    # Sweeping crimson crest plume flowing off tail
    add_curved_tube(
        pb_head,
        [(0.0, -0.02, 0.175), (0.0, -0.13, 0.155), (0.0, -0.24, 0.08), (0.0, -0.29, -0.05)],
        [0.020, 0.028, 0.024, 0.010],
        segs=8,
        mat_name="cloth_crimson",
    )
    head = pb_head.to_object("head", (0.0, 0.0, 0.08), parent=neck)

    # Arms
    for side, sname in ((-1, "L"), (1, "R")):
        pb_sh = PartBuilder()
        build_pauldron(pb_sh, side, 1.0, "armor_silver", "armor_gold", "armor_dark")
        sh = pb_sh.to_object(f"shoulder_{sname}", (side * 0.25, 0.0, 0.21), parent=chest)

        pb_ua = PartBuilder()
        build_arm_upper(pb_ua, 0.28, 1.0, "armor_silver", "armor_gold", "armor_dark")
        ua = pb_ua.to_object(f"upperArm_{sname}", (side * 0.04, 0.0, -0.06), parent=sh)

        pb_fa = PartBuilder()
        build_forearm(pb_fa, side, 0.26, 1.0, "armor_silver", "armor_gold", "armor_dark")
        fa = pb_fa.to_object(f"forearm_{sname}", (0.0, 0.0, -0.28), parent=ua)

        pb_ha = PartBuilder()
        build_hand_fist(pb_ha, side, 1.0, "armor_silver", "armor_gold", "armor_dark")
        ha = pb_ha.to_object(f"hand_{sname}", (0.0, 0.0, -0.26), parent=fa)

        if sname == "R":
            common.create_empty("weapon_socket", (0.0, 0.06, -0.04), rotation=socket_rot_sword(), parent=ha)

    # Legs (foot world z = 0.04 -> sole at local z = -0.04 => world z = 0.00!)
    for side, sname in ((-1, "L"), (1, "R")):
        pb_th = PartBuilder()
        build_thigh(pb_th, 0.44, 1.0, "armor_silver", "armor_gold", "armor_dark")
        th = pb_th.to_object(f"thigh_{sname}", (side * 0.12, 0.0, -0.05), parent=pelvis)

        pb_sn = PartBuilder()
        build_shin(pb_sn, side, 0.43, 1.0, "armor_silver", "armor_gold", "armor_dark")
        sn = pb_sn.to_object(f"shin_{sname}", (0.0, 0.0, -0.44), parent=th)

        pb_ft = PartBuilder()
        build_sabaton(pb_ft, sole_z=-0.04, length=0.25, width=0.105,
                      mat_main="armor_silver", mat_trim="armor_gold", mat_dark="armor_dark")
        pb_ft.to_object(f"foot_{sname}", (0.0, 0.04, -0.43), parent=sn)

    common.ground_and_export([root], os.path.join(OUT_DIR, "hero_knight.glb"), preserve_hierarchy=True)


# ---------------------------------------------------------------------------
# 2. HERO GREATSWORD (1.68m, grip at (0,0,0), blade along +Z / glTF +Y)
# ---------------------------------------------------------------------------


def build_hero_greatsword():
    common.reset_scene()
    root = common.create_empty("root", (0.0, 0.0, 0.0))
    pb = PartBuilder()

    # Pommel z = -0.26 .. -0.15
    add_lathe_solid(
        pb,
        [(0.006, -0.26), (0.036, -0.22), (0.038, -0.19), (0.018, -0.15)],
        segs=8,
        mat_name="armor_gold",
    )
    add_xform_sphere(pb, 0.016, 0.022, 0.016, segs=8, rings=6, cz=-0.205, mat_name="crystal_tide")

    # Grip z = -0.15 .. +0.10 (center at 0,0,0)
    add_lathe_solid(
        pb,
        [(0.017, -0.15), (0.020, -0.02), (0.019, 0.05), (0.022, 0.10)],
        segs=10,
        mat_name="cloth_crimson",
    )
    for z_ring in (-0.11, -0.03, 0.04):
        add_xform_cyl(pb, 0.022, 0.022, 0.012, segs=10, cz=z_ring, mat_name="armor_gold")

    # Crossguard z = +0.10 .. +0.16 spanning X in [-0.23, +0.23]
    add_xform_box(pb, 0.11, 0.052, 0.055, cz=0.125, mat_name="armor_gold")
    for side in (-1, 1):
        add_curved_tube(
            pb,
            [(side * 0.04, 0.0, 0.125), (side * 0.13, 0.0, 0.132), (side * 0.21, 0.0, 0.165), (side * 0.235, 0.0, 0.195)],
            [0.018, 0.015, 0.012, 0.005],
            segs=8,
            mat_name="armor_gold",
        )
        # Parrying lugs on blade
        add_xform_box(pb, 0.040, 0.018, 0.028, cx=side * 0.048, cy=0.0, cz=0.33,
                      mat_name="armor_silver", rot_euler=(0, side * 0.35, 0))

    # Diamond-bevelled blade with recessed fuller groove z = +0.14 .. +1.42
    blade_rings = []
    specs = [
        (0.14, 0.052, 0.016),
        (0.32, 0.048, 0.015),
        (0.75, 0.042, 0.013),
        (1.18, 0.032, 0.010),
        (1.36, 0.014, 0.006),
        (1.42, 0.002, 0.002),
    ]
    for z, hx, hy in specs:
        # 6-point diamond+fuller cross section
        blade_rings.append([
            (hx, 0.0, z),
            (hx * 0.32, hy, z),
            (-hx * 0.32, hy, z),
            (-hx, 0.0, z),
            (-hx * 0.32, -hy, z),
            (hx * 0.32, -hy, z),
        ])
    add_loft(pb, blade_rings, mat_name="armor_silver", cap_bottom=True, cap_top=True)

    # Darker iron fuller ridge & glowing Tide rune inlay strip
    add_xform_box(pb, 0.016, 0.022, 0.72, cz=0.56, mat_name="iron_forged")
    for k in range(5):
        zr = 0.26 + k * 0.14
        add_xform_box(pb, 0.010, 0.025, 0.065, cz=zr, mat_name="crystal_tide")

    pb.to_object("greatsword", (0.0, 0.0, 0.0), parent=root)
    common.ground_and_export([root], os.path.join(OUT_DIR, "hero_greatsword.glb"), preserve_hierarchy=True)


# ---------------------------------------------------------------------------
# 3. ENEMY SENTINEL (2.05m corroded Drowned Sentinel, grounded at z=0)
# ---------------------------------------------------------------------------


def build_enemy_sentinel():
    common.reset_scene()
    root = common.create_empty("root", (0.0, 0.0, 0.0))
    s = 1.09  # scale factor for 2.05m heavy knight

    # Pelvis (world z = 1.04)
    pb_pelvis = PartBuilder()
    build_pelvis_armor(pb_pelvis, s, "armor_dark", "bronze_gilt", "iron_forged", None)
    add_barnacles(pb_pelvis, [(0.19, 0.08, -0.08, 1, 0.4, 0), (-0.18, -0.05, 0.04, -1, -0.2, 0)], scale=1.1)
    pelvis = pb_pelvis.to_object("pelvis", (0.0, 0.0, 1.04), parent=root)

    # Spine (world z = 1.20)
    pb_spine = PartBuilder()
    build_spine_armor(pb_spine, 0.26, s, "armor_dark", "bronze_gilt", "iron_forged")
    spine = pb_spine.to_object("spine", (0.0, 0.0, 0.16), parent=pelvis)

    # Chest (world z = 1.46)
    pb_chest = PartBuilder()
    build_gothic_cuirass(pb_chest, s, "armor_dark", "bronze_gilt", "iron_forged", None, fluted=False)
    # Heavy corroded rib-straps & barnacle crust
    add_xform_box(pb_chest, 0.28, 0.04, 0.032, cy=0.155, cz=0.06, mat_name="bronze_gilt")
    add_xform_box(pb_chest, 0.30, 0.04, 0.032, cy=0.165, cz=0.16, mat_name="bronze_gilt")
    add_barnacles(
        pb_chest,
        [(-0.14, 0.14, 0.20, -0.4, 0.9, 0.2), (0.16, -0.12, 0.10, 0.5, -0.8, 0.2), (0.08, 0.16, 0.02, 0.2, 1.0, 0.0)],
        scale=1.25,
    )
    chest = pb_chest.to_object("chest", (0.0, 0.0, 0.26), parent=spine)

    # Neck (world z = 1.76)
    pb_neck = PartBuilder()
    add_xform_cyl(pb_neck, 0.082, 0.075, 0.14, segs=12, cz=0.04, mat_name="iron_forged")
    neck = pb_neck.to_object("neck", (0.0, 0.02, 0.30), parent=chest)

    # Head (world z = 1.85 -> kettle-helm dome reaches 2.05m!)
    pb_head = PartBuilder()
    # Dark inner head shadow & glowing eyes
    add_xform_cyl(pb_head, 0.095, 0.092, 0.15, segs=12, cz=0.03, mat_name="iron_forged")
    for side in (-1, 1):
        add_xform_sphere(pb_head, 0.018, 0.016, 0.014, segs=8, rings=5,
                         cx=side * 0.036, cy=0.092, cz=0.050, mat_name="eye_glow")
    # Vertical iron face bars
    for bx in (-0.06, -0.02, 0.02, 0.06):
        add_xform_box(pb_head, 0.014, 0.020, 0.12, cx=bx, cy=0.112, cz=0.025, mat_name="armor_dark")
    add_xform_box(pb_head, 0.145, 0.022, 0.018, cx=0.0, cy=0.114, cz=-0.020, mat_name="bronze_gilt")
    # Kettle-helm dome & wide flared brim (top at local z = +0.20 => world 2.05m)
    add_lathe_solid(
        pb_head,
        [
            (0.185, 0.075),
            (0.135, 0.105),
            (0.115, 0.155),
            (0.065, 0.192),
            (0.015, 0.200),
        ],
        segs=16,
        mat_name="armor_dark",
    )
    add_lathe_solid(pb_head, [(0.192, 0.072), (0.186, 0.088)], segs=16, mat_name="bronze_gilt")
    add_barnacles(pb_head, [(0.14, 0.09, 0.09, 0.7, 0.5, 0.5), (-0.12, -0.10, 0.12, -0.6, -0.6, 0.5)], scale=1.15)
    head = pb_head.to_object("head", (0.0, 0.0, 0.09), parent=neck)

    # Arms
    for side, sname in ((-1, "L"), (1, "R")):
        pb_sh = PartBuilder()
        build_pauldron(pb_sh, side, s, "armor_dark", "bronze_gilt", "iron_forged")
        add_barnacles(pb_sh, [(side * 0.09, 0.04, 0.03, side, 0.4, 0.3)], scale=1.1)
        sh = pb_sh.to_object(f"shoulder_{sname}", (side * 0.28, 0.0, 0.23), parent=chest)

        pb_ua = PartBuilder()
        build_arm_upper(pb_ua, 0.30, s, "armor_dark", "bronze_gilt", "iron_forged")
        ua = pb_ua.to_object(f"upperArm_{sname}", (side * 0.05, 0.0, -0.07), parent=sh)

        pb_fa = PartBuilder()
        build_forearm(pb_fa, side, 0.28, s, "armor_dark", "bronze_gilt", "iron_forged")
        fa = pb_fa.to_object(f"forearm_{sname}", (0.0, 0.0, -0.30), parent=ua)
        if sname == "L":
            common.create_empty("shield_socket", (-0.09, 0.0, -0.14), rotation=(0.0, 0.0, math.radians(90.0)), parent=fa)

        pb_ha = PartBuilder()
        build_hand_fist(pb_ha, side, s, "armor_dark", "bronze_gilt", "iron_forged")
        ha = pb_ha.to_object(f"hand_{sname}", (0.0, 0.0, -0.28), parent=fa)
        if sname == "R":
            common.create_empty("weapon_socket", (0.0, 0.06, -0.04), rotation=socket_rot_sword(), parent=ha)

    # Legs (foot world z = 0.05 -> sole at local z = -0.05 => world z = 0.00!)
    for side, sname in ((-1, "L"), (1, "R")):
        pb_th = PartBuilder()
        build_thigh(pb_th, 0.47, s, "armor_dark", "bronze_gilt", "iron_forged")
        th = pb_th.to_object(f"thigh_{sname}", (side * 0.14, 0.0, -0.06), parent=pelvis)

        pb_sn = PartBuilder()
        build_shin(pb_sn, side, 0.46, s, "armor_dark", "bronze_gilt", "iron_forged")
        add_barnacles(pb_sn, [(side * 0.05, 0.04, -0.28, side, 0.6, 0)], scale=1.0)
        sn = pb_sn.to_object(f"shin_{sname}", (0.0, 0.0, -0.47), parent=th)

        pb_ft = PartBuilder()
        build_sabaton(pb_ft, sole_z=-0.05, length=0.28, width=0.12,
                      mat_main="armor_dark", mat_trim="bronze_gilt", mat_dark="iron_forged")
        pb_ft.to_object(f"foot_{sname}", (0.0, 0.04, -0.46), parent=sn)

    common.ground_and_export([root], os.path.join(OUT_DIR, "enemy_sentinel.glb"), preserve_hierarchy=True)


# ---------------------------------------------------------------------------
# 4. SENTINEL HALBERD (2.25m crescent axe-halberd, grip at (0,0,0), +Z up)
# ---------------------------------------------------------------------------


def build_sentinel_halberd():
    common.reset_scene()
    root = common.create_empty("root", (0.0, 0.0, 0.0))
    pb = PartBuilder()

    # Counterweight butt-spike z = -0.65 .. -0.46
    add_lathe_solid(pb, [(0.004, -0.65), (0.026, -0.52), (0.022, -0.45)], segs=8, mat_name="iron_forged")
    # Octagonal wooden pole shaft z = -0.46 .. +1.28
    add_xform_cyl(pb, 0.022, 0.020, 1.74, segs=8, cz=0.41, mat_name="wood_wet")
    # Bronze grip collar & head collar
    add_xform_cyl(pb, 0.026, 0.026, 0.12, segs=10, cz=0.0, mat_name="bronze_gilt")
    add_xform_cyl(pb, 0.032, 0.036, 0.24, segs=10, cz=1.22, mat_name="bronze_gilt")
    add_xform_box(pb, 0.055, 0.028, 0.36, cz=1.16, mat_name="iron_forged")
    # Tall diamond spear tip z = +1.30 .. +1.60 (total length = 2.25m)
    spear_rings = [
        [(0.032, 0.0, 1.30), (0.0, 0.018, 1.30), (-0.032, 0.0, 1.30), (0.0, -0.018, 1.30)],
        [(0.026, 0.0, 1.44), (0.0, 0.014, 1.44), (-0.026, 0.0, 1.44), (0.0, -0.014, 1.44)],
        [(0.002, 0.0, 1.60), (0.0, 0.002, 1.60), (-0.002, 0.0, 1.60), (0.0, -0.002, 1.60)],
    ]
    add_loft(pb, spear_rings, mat_name="armor_dark", cap_bottom=True, cap_top=True)

    # Crescent axe blade sweeping out on +X
    axe_specs = [
        (0.03, 1.18, 1.28, 0.016),
        (0.14, 1.12, 1.34, 0.014),
        (0.24, 1.04, 1.44, 0.010),
        (0.32, 0.96, 1.54, 0.003),
    ]
    axe_rings = []
    for x, zb, zt, hy in axe_specs:
        zm = 0.5 * (zb + zt)
        axe_rings.append([
            (x, 0.0, zt),
            (x, hy, zm),
            (x, 0.0, zb),
            (x, -hy, zm),
        ])
    add_loft(pb, axe_rings, mat_name="iron_forged", cap_bottom=True, cap_top=True)
    # Rear beak spike on -X
    add_xform_box(pb, 0.19, 0.020, 0.055, cx=-0.11, cy=0.0, cz=1.24, mat_name="iron_forged",
                  rot_euler=(0.0, -0.25, 0.0))
    add_barnacles(pb, [(0.05, 0.02, 1.16, 0.2, 0.9, 0.1), (-0.02, -0.02, 0.80, -0.5, -0.8, 0)], scale=0.8)

    pb.to_object("halberd", (0.0, 0.0, 0.0), parent=root)
    common.ground_and_export([root], os.path.join(OUT_DIR, "sentinel_halberd.glb"), preserve_hierarchy=True)


# ---------------------------------------------------------------------------
# 5. SENTINEL SHIELD (1.15m notched Gothic heater-tower shield, mount at (0,0,0))
# ---------------------------------------------------------------------------


def build_sentinel_shield():
    common.reset_scene()
    root = common.create_empty("root", (0.0, 0.0, 0.0))
    pb = PartBuilder()

    # Convex curved Gothic shield hull: height 1.15m (z in [-0.62, +0.53]), width 0.62m
    # Build as layered extruded curved slices across Z so front face (+Y) has convex arch & spear notch!
    z_levels = [
        (-0.62, 0.04, 0.02, 0.00),
        (-0.46, 0.20, 0.05, 0.00),
        (-0.20, 0.29, 0.07, 0.00),
        (0.18, 0.31, 0.07, 0.00),
        (0.36, 0.29, 0.065, 0.08),   # notched upper right shoulder cut!
        (0.53, 0.25, 0.05, 0.00),
    ]
    rings = []
    for z, hw, curve_y, notch_cut in z_levels:
        x_r = hw - notch_cut
        x_l = -hw
        # 8-point convex thick plate cross section
        rings.append([
            (x_r, curve_y * 0.25 + 0.025, z),
            (x_r * 0.45, curve_y + 0.032, z),
            (x_l * 0.45, curve_y + 0.032, z),
            (x_l, curve_y * 0.25 + 0.025, z),
            (x_l, curve_y * 0.25 - 0.015, z),
            (x_l * 0.45, curve_y - 0.008, z),
            (x_r * 0.45, curve_y - 0.008, z),
            (x_r, curve_y * 0.25 - 0.015, z),
        ])
    add_loft(pb, rings, mat_name="armor_dark", cap_bottom=True, cap_top=True)

    # Thick iron rim & vertical center keel
    add_xform_box(pb, 0.048, 0.040, 1.06, cx=0.0, cy=0.095, cz=-0.04, mat_name="iron_forged")
    for side in (-1, 1):
        top_z = 0.38 if side > 0 else 0.50
        h_s = 0.70 if side > 0 else 0.82
        add_xform_box(pb, 0.042, 0.046, h_s, cx=side * 0.285, cy=0.042, cz=top_z - h_s * 0.5, mat_name="iron_forged")
    add_xform_box(pb, 0.52, 0.046, 0.042, cx=0.0, cy=0.072, cz=0.51, mat_name="iron_forged")

    # Ornate bronze Gothic cross & skull boss on front (+Y)
    add_xform_box(pb, 0.46, 0.030, 0.048, cx=0.0, cy=0.098, cz=0.14, mat_name="bronze_gilt")
    add_xform_box(pb, 0.056, 0.032, 0.72, cx=0.0, cy=0.102, cz=-0.02, mat_name="bronze_gilt")
    add_xform_sphere(pb, 0.078, 0.052, 0.092, segs=12, rings=8, cx=0.0, cy=0.112, cz=0.14, mat_name="bronze_gilt")
    add_barnacles(pb, [(-0.18, 0.08, -0.38, -0.3, 0.9, 0), (0.14, 0.08, -0.44, 0.2, 0.9, 0)], scale=1.0)

    # Inner forearm strap & handle at (0, -0.02, 0)
    add_xform_box(pb, 0.16, 0.045, 0.032, cx=0.0, cy=-0.015, cz=0.06, mat_name="iron_forged")
    add_xform_box(pb, 0.16, 0.045, 0.032, cx=0.0, cy=-0.015, cz=-0.10, mat_name="iron_forged")

    pb.to_object("shield", (0.0, 0.0, 0.0), parent=root)
    common.ground_and_export([root], os.path.join(OUT_DIR, "sentinel_shield.glb"), preserve_hierarchy=True)


# ---------------------------------------------------------------------------
# 6. ENEMY WRAITH (2.20m floating Choir Wraith, hem at z=0.15m)
# ---------------------------------------------------------------------------


def build_enemy_wraith():
    common.reset_scene()
    root = common.create_empty("root", (0.0, 0.0, 0.0))

    # Torso (world z = 1.32)
    pb_torso = PartBuilder()
    add_lathe_solid(
        pb_torso,
        [(0.125, -0.18), (0.140, 0.05), (0.195, 0.26), (0.155, 0.36), (0.090, 0.42)],
        segs=14,
        mat_name="cloth_wraith",
    )
    # Liturgical bronze stole & chest medallion
    for side in (-1, 1):
        add_xform_box(pb_torso, 0.055, 0.035, 0.46, cx=side * 0.085, cy=0.155, cz=0.10,
                      mat_name="bronze_gilt", rot_euler=(-0.12, side * 0.08, 0))
    add_xform_cyl(pb_torso, 0.055, 0.055, 0.024, segs=12, cy=0.185, cz=0.22,
                  mat_name="bronze_gilt", rot_euler=(math.radians(82), 0, 0))
    torso = pb_torso.to_object("torso", (0.0, 0.0, 1.32), parent=root)

    # Hood Head (world z = 1.74 -> pointed choir cowl reaches z = 2.20m!)
    pb_head = PartBuilder()
    # Hollow dark face void & glowing spectral eyes (clearly visible inside open front cowl!)
    add_xform_sphere(pb_head, 0.088, 0.082, 0.115, segs=10, rings=7, cy=0.02, cz=0.08, mat_name="armor_dark")
    for side in (-1, 1):
        add_xform_sphere(pb_head, 0.020, 0.018, 0.016, segs=8, rings=5,
                         cx=side * 0.036, cy=0.096, cz=0.105, mat_name="eye_glow")
    # Open-front thick double-walled pointed choir cowl arch
    hood_specs = [
        # (z, y_shift, rx, ry, open_half_rad)
        (-0.04, -0.01, 0.135, 0.125, 0.78),
        (0.08, 0.00, 0.145, 0.140, 0.85),
        (0.19, 0.01, 0.130, 0.145, 0.68),
        (0.29, -0.02, 0.092, 0.115, 0.35),
        (0.39, -0.06, 0.042, 0.060, 0.05),
        (0.46, -0.10, 0.012, 0.018, 0.00),
    ]
    n_arc = 13
    thick = 0.024
    mi_cw = pb_head.mat("cloth_wraith")
    bm_h = pb_head.bm
    outer_arcs, inner_arcs = [], []
    for z, ys, rx, ry, open_r in hood_specs:
        a_start = math.pi * 0.5 + open_r
        a_end = math.pi * 2.5 - open_r
        oa, ia = [], []
        for i in range(n_arc):
            t = i / (n_arc - 1)
            a = a_start + (a_end - a_start) * t
            ca, sa = math.cos(a), math.sin(a)
            oa.append(bm_h.verts.new((rx * ca, ys + ry * sa, z)))
            ia.append(bm_h.verts.new((max(0.005, rx - thick) * ca, ys + max(0.005, ry - thick) * sa, z)))
        outer_arcs.append(oa)
        inner_arcs.append(ia)
    h_faces = []
    for ri in range(len(outer_arcs) - 1):
        o0, o1 = outer_arcs[ri], outer_arcs[ri + 1]
        i0, i1 = inner_arcs[ri], inner_arcs[ri + 1]
        for s_i in range(n_arc - 1):
            f1 = bm_h.faces.new((o0[s_i], o0[s_i + 1], o1[s_i + 1], o1[s_i]))
            f1.material_index = mi_cw
            h_faces.append(f1)
            f2 = bm_h.faces.new((i0[s_i + 1], i0[s_i], i1[s_i], i1[s_i + 1]))
            f2.material_index = mi_cw
            h_faces.append(f2)
        # Front cowl edge lips closing outer to inner wall
        fl = bm_h.faces.new((o0[0], o1[0], i1[0], i0[0]))
        fl.material_index = mi_cw
        h_faces.append(fl)
        fr = bm_h.faces.new((o1[-1], o0[-1], i0[-1], i1[-1]))
        fr.material_index = mi_cw
        h_faces.append(fr)
    # Bottom & top rim closures
    for s_i in range(n_arc - 1):
        fb = bm_h.faces.new((outer_arcs[0][s_i + 1], outer_arcs[0][s_i], inner_arcs[0][s_i], inner_arcs[0][s_i + 1]))
        fb.material_index = mi_cw
        h_faces.append(fb)
        ft = bm_h.faces.new((outer_arcs[-1][s_i], outer_arcs[-1][s_i + 1], inner_arcs[-1][s_i + 1], inner_arcs[-1][s_i]))
        ft.material_index = mi_cw
        h_faces.append(ft)
    pb_head.recalc(h_faces)
    # Pointed brow peak tip
    add_xform_sphere(pb_head, 0.020, 0.025, 0.020, segs=8, rings=5, cx=0.0, cy=-0.10, cz=0.455, mat_name="cloth_wraith")
    # Ornate spiked bronze halo collar framing the cowl
    add_xform_cyl(pb_head, 0.22, 0.22, 0.024, segs=18, cy=-0.06, cz=0.18,
                  mat_name="bronze_gilt", rot_euler=(math.radians(82), 0, 0))
    for k in range(7):
        a = -0.9 + k * 0.3
        sx = 0.24 * math.sin(a)
        sz = 0.18 + 0.24 * math.cos(a)
        add_xform_cyl(pb_head, 0.016, 0.002, 0.10, segs=6, cx=sx, cy=-0.06, cz=sz,
                      mat_name="bronze_gilt", rot_euler=(0, a, 0))
    pb_head.to_object("hood_head", (0.0, 0.03, 0.42), parent=torso)

    # Flowing Arms & Gaunt Clawed Hands (angled gracefully forward & outward clear of robes)
    for side, sname in ((-1, "L"), (1, "R")):
        pb_arm = PartBuilder()
        add_xform_sphere(pb_arm, 0.072, 0.072, 0.072, segs=8, rings=5, mat_name="cloth_wraith")
        # Draped sleeve sweeping forward (+Y) and outward (side * X) as it descends
        sleeve_specs = [
            (0.0, 0.0, 0.0, 0.068, 0.068),
            (side * 0.04, 0.08, -0.14, 0.082, 0.088),
            (side * 0.08, 0.16, -0.28, 0.105, 0.118),
            (side * 0.11, 0.22, -0.40, 0.125, 0.145),
        ]
        s_rings = []
        for cx_s, cy_s, cz_s, rx_s, ry_s in sleeve_specs:
            ring = []
            for i in range(12):
                a = 2.0 * math.pi * i / 12
                pleat = 1.0 + 0.12 * math.sin(a * 4.0)
                ring.append((cx_s + rx_s * pleat * math.cos(a), cy_s + ry_s * pleat * math.sin(a), cz_s))
            s_rings.append(ring)
        add_loft(pb_arm, s_rings, mat_name="cloth_wraith", cap_bottom=True, cap_top=True)
        add_xform_cyl(pb_arm, 0.082, 0.088, 0.022, segs=12, cx=side * 0.10, cy=0.20, cz=-0.35,
                      mat_name="bronze_gilt", rot_euler=(-0.45, side * -0.24, 0))
        arm = pb_arm.to_object(f"arm_{sname}", (side * 0.26, 0.0, 0.22), parent=torso)

        pb_ha = PartBuilder()
        add_xform_box(pb_ha, 0.048, 0.056, 0.075, cx=0.0, cy=0.01, cz=-0.02, mat_name="iron_forged")
        for fi in (-1, 0, 1):
            add_xform_cyl(pb_ha, 0.010, 0.003, 0.075, segs=6, cx=fi * 0.018, cy=0.032, cz=-0.075,
                          mat_name="iron_forged", rot_euler=(0.35, 0, 0))
        ha = pb_ha.to_object(f"hand_{sname}", (side * 0.11, 0.24, -0.38), parent=arm)
        if sname == "R":
            common.create_empty("weapon_socket", (0.0, 0.06, -0.05), rotation=(0.0, 0.0, 0.0), parent=ha)

    # Tiered Flowing Ragged Vestments: robe_tier_1 -> robe_tier_2 -> robe_tier_3 (bottom hem z = 0.15m)
    pb_t1 = PartBuilder()
    add_hollow_bell_skirt(
        pb_t1, 0.145, 0.125, 0.245, 0.215, 0.42, thickness=0.022, segs=18,
        wave_amp=0.10, wave_freq=6, jagged_amp=0.02, cz_top=0.05, mat_name="cloth_wraith"
    )
    add_xform_cyl(pb_t1, 0.155, 0.160, 0.032, segs=16, cz=0.02, mat_name="bronze_gilt")
    t1 = pb_t1.to_object("robe_tier_1", (0.0, 0.0, 1.18), parent=root)

    pb_t2 = PartBuilder()
    add_hollow_bell_skirt(
        pb_t2, 0.225, 0.195, 0.340, 0.300, 0.40, thickness=0.022, segs=20,
        wave_amp=0.15, wave_freq=7, jagged_amp=0.045, cz_top=0.04, mat_name="cloth_wraith"
    )
    add_xform_cyl(pb_t2, 0.240, 0.245, 0.022, segs=18, cz=-0.02, mat_name="bronze_gilt")
    t2 = pb_t2.to_object("robe_tier_2", (0.0, 0.0, -0.34), parent=t1)

    pb_t3 = PartBuilder()
    # Bottom tip at local z = 0.04 - 0.32 - 0.07 = -0.35 => world z = 1.18 - 0.34 - 0.34 - 0.35 = 0.15m!
    add_hollow_bell_skirt(
        pb_t3, 0.315, 0.275, 0.440, 0.390, 0.32, thickness=0.020, segs=22,
        wave_amp=0.20, wave_freq=8, jagged_amp=0.07, cz_top=0.04, mat_name="cloth_wraith"
    )
    pb_t3.to_object("robe_tier_3", (0.0, 0.0, -0.34), parent=t2)

    common.ground_and_export([root], os.path.join(OUT_DIR, "enemy_wraith.glb"), preserve_hierarchy=True)


# ---------------------------------------------------------------------------
# 7. WRAITH CENSER (hanging down -Z from mount at (0,0,0))
# ---------------------------------------------------------------------------


def build_wraith_censer():
    common.reset_scene()
    root = common.create_empty("root", (0.0, 0.0, 0.0))
    pb = PartBuilder()

    # Mount suspension ring at (0,0,0)
    add_xform_cyl(pb, 0.032, 0.032, 0.016, segs=12, cz=0.0, mat_name="bronze_gilt", rot_euler=(math.pi * 0.5, 0, 0))

    # 3 hanging chains descending from (0,0,-0.02) to thurible crown rim
    for k in range(3):
        a = 2.0 * math.pi * k / 3.0
        add_chain_links(
            pb,
            (0.0, 0.0, -0.02),
            (0.11 * math.cos(a), 0.11 * math.sin(a), -0.36),
            count=6, link_len=0.068, link_w=0.026, wire_r=0.006, mat_name="iron_forged",
        )

    # Ornate spiked bronze gothic thurible cage (-0.36 .. -0.82)
    add_lathe_solid(pb, [(0.11, -0.36), (0.07, -0.39), (0.14, -0.45), (0.13, -0.48)], segs=12, mat_name="bronze_gilt")
    add_lathe_solid(pb, [(0.13, -0.58), (0.14, -0.61), (0.06, -0.71), (0.005, -0.82)], segs=12, mat_name="bronze_gilt")
    # 6 vertical spiked cage ribs enclosing glowing spirit core
    for k in range(6):
        a = 2.0 * math.pi * k / 6.0
        cx_r = 0.125 * math.cos(a)
        cy_r = 0.125 * math.sin(a)
        add_xform_box(pb, 0.020, 0.020, 0.17, cx=cx_r, cy=cy_r, cz=-0.53, mat_name="bronze_gilt", rot_euler=(0, 0, a))
        add_xform_cyl(pb, 0.016, 0.002, 0.075, segs=6, cx=cx_r * 1.25, cy=cy_r * 1.25, cz=-0.59,
                      mat_name="iron_forged", rot_euler=(0, math.radians(105), a))
    # Glowing flame_blue core inside cage
    add_xform_sphere(pb, 0.088, 0.088, 0.095, segs=12, rings=8, cz=-0.53, mat_name="flame_blue")

    pb.to_object("censer", (0.0, 0.0, 0.0), parent=root)
    common.ground_and_export([root], os.path.join(OUT_DIR, "wraith_censer.glb"), preserve_hierarchy=True)


# ---------------------------------------------------------------------------
# 8. ENEMY REAVER (2.45m hulking horned Tide Reaver w/ socketed poleaxe)
# ---------------------------------------------------------------------------


def build_enemy_reaver():
    common.reset_scene()
    root = common.create_empty("root", (0.0, 0.0, 0.0))
    s = 1.28  # hulking scale

    # Pelvis (world z = 1.18)
    pb_pelvis = PartBuilder()
    build_pelvis_armor(pb_pelvis, s * 1.04, "armor_dark", "bronze_gilt", "iron_forged", None)
    pelvis = pb_pelvis.to_object("pelvis", (0.0, 0.0, 1.18), parent=root)

    # Spine (world z = 1.38)
    pb_spine = PartBuilder()
    build_spine_armor(pb_spine, 0.30, s * 1.06, "armor_dark", "bronze_gilt", "iron_forged")
    spine = pb_spine.to_object("spine", (0.0, 0.0, 0.20), parent=pelvis)

    # Chest (world z = 1.68)
    pb_chest = PartBuilder()
    build_gothic_cuirass(pb_chest, s * 1.12, "armor_dark", "bronze_gilt", "iron_forged", None, fluted=False)
    # Glowing crystal_tide chest core & bronze bezel protruding cleanly on chest front (y_surface ~ 0.285)
    add_xform_cyl(pb_chest, 0.095, 0.088, 0.055, segs=12, cy=0.282, cz=0.18,
                  mat_name="bronze_gilt", rot_euler=(math.radians(84), 0, 0))
    add_xform_sphere(pb_chest, 0.072, 0.058, 0.084, segs=12, rings=8, cy=0.296, cz=0.18, mat_name="crystal_tide")
    add_barnacles(pb_chest, [(-0.22, 0.18, 0.22, -0.4, 0.8, 0.3), (0.24, -0.14, 0.14, 0.5, -0.8, 0.2)], scale=1.4)
    chest = pb_chest.to_object("chest", (0.0, 0.0, 0.30), parent=spine)

    # Neck (world z = 2.04)
    pb_neck = PartBuilder()
    add_xform_cyl(pb_neck, 0.105, 0.095, 0.16, segs=12, cz=0.04, mat_name="iron_forged")
    neck = pb_neck.to_object("neck", (0.0, 0.03, 0.36), parent=chest)

    # Head (world z = 2.13 -> greathelm crown at 2.38, sweeping horns reach 2.45m!)
    pb_head = PartBuilder()
    add_lathe_solid(
        pb_head,
        [(0.145, -0.05), (0.142, 0.09), (0.125, 0.19), (0.072, 0.24), (0.015, 0.25)],
        segs=14,
        mat_name="armor_dark",
    )
    add_xform_box(pb_head, 0.034, 0.045, 0.24, cx=0.0, cy=0.145, cz=0.08, mat_name="bronze_gilt")
    add_xform_box(pb_head, 0.22, 0.045, 0.032, cx=0.0, cy=0.142, cz=0.08, mat_name="bronze_gilt")
    for side in (-1, 1):
        add_xform_box(pb_head, 0.055, 0.024, 0.020, cx=side * 0.048, cy=0.148, cz=0.105, mat_name="eye_glow")
        # Huge sweeping sea-bull horns reaching z = +0.32 => world 2.45m!
        add_curved_tube(
            pb_head,
            [
                (side * 0.11, 0.02, 0.16),
                (side * 0.24, 0.06, 0.20),
                (side * 0.33, 0.15, 0.27),
                (side * 0.29, 0.23, 0.32),
            ],
            [0.048, 0.038, 0.024, 0.006],
            segs=10,
            mat_name="iron_forged",
        )
    head = pb_head.to_object("head", (0.0, 0.0, 0.09), parent=neck)

    # Hulking Spiked Arms + Integrated Socketed Poleaxe
    for side, sname in ((-1, "L"), (1, "R")):
        pb_sh = PartBuilder()
        build_pauldron(pb_sh, side, s * 1.15, "armor_dark", "bronze_gilt", "iron_forged", spiked=True)
        sh = pb_sh.to_object(f"shoulder_{sname}", (side * 0.37, 0.0, 0.26), parent=chest)

        pb_ua = PartBuilder()
        build_arm_upper(pb_ua, 0.35, s * 1.08, "armor_dark", "bronze_gilt", "iron_forged")
        ua = pb_ua.to_object(f"upperArm_{sname}", (side * 0.06, 0.0, -0.09), parent=sh)

        pb_fa = PartBuilder()
        build_forearm(pb_fa, side, 0.33, s * 1.08, "armor_dark", "bronze_gilt", "iron_forged")
        fa = pb_fa.to_object(f"forearm_{sname}", (0.0, 0.0, -0.35), parent=ua)

        pb_ha = PartBuilder()
        build_hand_fist(pb_ha, side, s * 1.08, "armor_dark", "bronze_gilt", "iron_forged")
        ha = pb_ha.to_object(f"hand_{sname}", (0.0, 0.0, -0.33), parent=fa)

        if sname == "R":
            ws = common.create_empty("weapon_socket", (0.0, 0.07, -0.05), rotation=socket_rot_sword(), parent=ha)
            # Attach heavy sculpted poleaxe directly under weapon_socket
            pb_pax = PartBuilder()
            add_xform_cyl(pb_pax, 0.034, 0.032, 2.35, segs=8, cz=0.58, mat_name="iron_forged")
            add_xform_cyl(pb_pax, 0.052, 0.056, 0.30, segs=10, cz=1.45, mat_name="bronze_gilt")
            add_xform_cyl(pb_pax, 0.044, 0.005, 0.42, segs=8, cz=1.80, mat_name="armor_dark")
            # Massive bearded reaver axe head on +X
            pax_rings = []
            for x, zb, zt, hy in [
                (0.03, 1.32, 1.56, 0.024),
                (0.24, 1.16, 1.66, 0.018),
                (0.44, 0.98, 1.76, 0.004),
            ]:
                zm = 0.5 * (zb + zt)
                pax_rings.append([(x, 0.0, zt), (x, hy, zm), (x, 0.0, zb), (x, -hy, zm)])
            add_loft(pb_pax, pax_rings, mat_name="armor_dark", cap_bottom=True, cap_top=True)
            add_xform_box(pb_pax, 0.18, 0.028, 0.052, cx=0.20, cy=0.0, cz=1.44, mat_name="crystal_tide")
            add_xform_box(pb_pax, 0.24, 0.030, 0.075, cx=-0.14, cy=0.0, cz=1.48, mat_name="iron_forged",
                          rot_euler=(0, -0.25, 0))
            pb_pax.to_object("reaver_poleaxe", (0.0, 0.0, 0.0), parent=ws)

    # Legs (foot world z = 0.07 -> sole at local z = -0.07 => world z = 0.00!)
    for side, sname in ((-1, "L"), (1, "R")):
        pb_th = PartBuilder()
        build_thigh(pb_th, 0.52, s * 1.15, "armor_dark", "bronze_gilt", "iron_forged")
        th = pb_th.to_object(f"thigh_{sname}", (side * 0.17, 0.0, -0.07), parent=pelvis)

        pb_sn = PartBuilder()
        build_shin(pb_sn, side, 0.52, s * 1.15, "armor_dark", "bronze_gilt", "iron_forged")
        sn = pb_sn.to_object(f"shin_{sname}", (0.0, 0.0, -0.52), parent=th)

        pb_ft = PartBuilder()
        build_sabaton(pb_ft, sole_z=-0.07, length=0.35, width=0.155,
                      mat_main="armor_dark", mat_trim="bronze_gilt", mat_dark="iron_forged")
        pb_ft.to_object(f"foot_{sname}", (0.0, 0.05, -0.52), parent=sn)

    common.ground_and_export([root], os.path.join(OUT_DIR, "enemy_reaver.glb"), preserve_hierarchy=True)


# ---------------------------------------------------------------------------
# 9. BOSS ODRAN, THE BELL-WARDEN (4.50m colossal juggernaut, grounded at z=0)
# ---------------------------------------------------------------------------


def build_boss_odran():
    common.reset_scene()
    root = common.create_empty("root", (0.0, 0.0, 0.0))
    s = 2.28  # colossal 4.5m juggernaut scale

    # Pelvis (world z = 2.12)
    pb_pelvis = PartBuilder()
    build_pelvis_armor(pb_pelvis, s, "iron_forged", "bronze_gilt", "armor_dark", None)
    # Heavy cathedral sanctuary vestments skirt & gold lower hem trim & hip reliquary bells
    add_hollow_bell_skirt(
        pb_pelvis, 0.44, 0.35, 0.66, 0.52, 0.92, thickness=0.05, segs=18,
        wave_amp=0.09, wave_freq=6, jagged_amp=0.03, cz_top=0.02, mat_name="cloth_crimson"
    )
    add_lathe_solid(pb_pelvis, [(0.66, -0.88), (0.64, -0.82)], segs=18, mat_name="bronze_gilt")
    for side in (-1, 1):
        add_lathe_solid(
            pb_pelvis,
            [(0.12, -0.24), (0.09, -0.15), (0.06, -0.04), (0.02, 0.0)],
            segs=10, cx=side * 0.52, cy=0.08, cz=-0.16, mat_name="bronze_gilt",
        )
    pelvis = pb_pelvis.to_object("pelvis", (0.0, 0.0, 2.12), parent=root)

    # Spine (world z = 2.46)
    pb_spine = PartBuilder()
    build_spine_armor(pb_spine, 0.52, s, "iron_forged", "bronze_gilt", "armor_dark")
    spine = pb_spine.to_object("spine", (0.0, 0.0, 0.34), parent=pelvis)

    # Chest (world z = 2.98)
    pb_chest = PartBuilder()
    build_gothic_cuirass(pb_chest, s, "iron_forged", "bronze_gilt", "armor_dark", None, fluted=False)
    # Glowing flame_blue furnace ribcage grate protruding cleanly on chest front (y_surface ~ 0.454)!
    add_xform_box(pb_chest, 0.44, 0.09, 0.54, cx=0.0, cy=0.435, cz=0.28, mat_name="armor_dark")
    add_xform_sphere(pb_chest, 0.18, 0.095, 0.23, segs=12, rings=8, cx=0.0, cy=0.430, cz=0.28, mat_name="flame_blue")
    # Sculpted cathedral rib-grate bars framing the blazing furnace core
    for rx_off in (-0.13, -0.045, 0.045, 0.13):
        add_xform_box(pb_chest, 0.032, 0.048, 0.46, cx=rx_off, cy=0.515, cz=0.28, mat_name="iron_forged")
    for rz_off in (0.14, 0.28, 0.42):
        add_xform_box(pb_chest, 0.38, 0.046, 0.036, cx=0.0, cy=0.520, cz=rz_off, mat_name="bronze_gilt")
    chest = pb_chest.to_object("chest", (0.0, 0.0, 0.52), parent=spine)

    # Neck (world z = 3.60)
    pb_neck = PartBuilder()
    add_xform_cyl(pb_neck, 0.20, 0.18, 0.28, segs=12, cz=0.08, mat_name="armor_dark")
    add_xform_cyl(pb_neck, 0.24, 0.22, 0.08, segs=14, cz=0.0, mat_name="cloth_crimson")
    neck = pb_neck.to_object("neck", (0.0, 0.04, 0.62), parent=chest)

    # Head (world z = 3.76 -> Bishop-Mitre crown reaches z = 4.50m!)
    pb_head = PartBuilder()
    # Hammered iron face cage & fierce eye_glow slit
    add_lathe_solid(pb_head, [(0.23, -0.10), (0.24, 0.12), (0.20, 0.26)], segs=14, mat_name="armor_dark")
    add_xform_box(pb_head, 0.32, 0.036, 0.032, cx=0.0, cy=0.240, cz=0.10, mat_name="eye_glow")
    add_xform_box(pb_head, 0.045, 0.060, 0.34, cx=0.0, cy=0.245, cz=0.06, mat_name="bronze_gilt")
    # Towering cloven Gothic Bishop-Mitre Crown (local z = +0.20 .. +0.74 => world 4.50m!)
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
        # Gilded mitre cross trim
        add_xform_box(pb_head, 0.045, 0.035, 0.48, cx=0.0, cy=side_y * 0.155, cz=0.44,
                      mat_name="armor_gold", rot_euler=(side_y * 0.22, 0, 0))
    add_xform_box(pb_head, 0.26, 0.040, 0.045, cx=0.0, cy=0.19, cz=0.38, mat_name="armor_gold")
    add_lathe_solid(pb_head, [(0.255, 0.18), (0.250, 0.24)], segs=14, mat_name="bronze_gilt")
    head = pb_head.to_object("head", (0.0, 0.0, 0.16), parent=neck)

    # Arms with Massive Sculpted Bronze Bell Pauldrons!
    for side, sname in ((-1, "L"), (1, "R")):
        pb_sh = PartBuilder()
        add_xform_sphere(pb_sh, 0.20, 0.20, 0.20, segs=8, rings=5, mat_name="armor_dark")
        # Colossal flared cathedral bell pauldron!
        bell_profile = [
            (0.46, -0.32),
            (0.36, -0.26),
            (0.30, -0.14),
            (0.28, 0.08),
            (0.24, 0.22),
            (0.14, 0.30),
            (0.05, 0.34),
        ]
        add_lathe_solid(
            pb_sh, bell_profile, segs=14,
            cx=side * 0.12, cy=0.0, cz=0.06,
            mat_name="bronze_gilt", rot_euler=(0.0, side * 0.24, 0.0),
        )
        # Raised relief rings + iron yoke crest + hanging clapper ball on outer bell flank
        add_lathe_solid(
            pb_sh, [(0.47, -0.32), (0.43, -0.28)], segs=14,
            cx=side * 0.12, cy=0.0, cz=0.06,
            mat_name="armor_gold", rot_euler=(0.0, side * 0.24, 0.0),
        )
        add_lathe_solid(
            pb_sh, [(0.31, -0.02), (0.31, 0.04)], segs=14,
            cx=side * 0.12, cy=0.0, cz=0.06,
            mat_name="iron_forged", rot_euler=(0.0, side * 0.24, 0.0),
        )
        add_xform_box(pb_sh, 0.06, 0.22, 0.16, cx=side * 0.06, cy=0.0, cz=0.44,
                      mat_name="iron_forged", rot_euler=(0, side * 0.24, 0))
        add_xform_cyl(pb_sh, 0.024, 0.024, 0.18, segs=8, cx=side * 0.36, cy=0.0, cz=-0.30, mat_name="iron_forged")
        add_xform_sphere(pb_sh, 0.075, 0.075, 0.085, segs=8, rings=5, cx=side * 0.36, cy=0.0, cz=-0.39,
                         mat_name="bronze_gilt")
        sh = pb_sh.to_object(f"shoulder_{sname}", (side * 0.66, 0.0, 0.48), parent=chest)

        pb_ua = PartBuilder()
        build_arm_upper(pb_ua, 0.64, s, "iron_forged", "bronze_gilt", "cloth_crimson")
        ua = pb_ua.to_object(f"upperArm_{sname}", (side * 0.10, 0.0, -0.18), parent=sh)

        pb_fa = PartBuilder()
        build_forearm(pb_fa, side, 0.60, s, "iron_forged", "bronze_gilt", "armor_dark")
        fa = pb_fa.to_object(f"forearm_{sname}", (0.0, 0.0, -0.64), parent=ua)

        pb_ha = PartBuilder()
        build_hand_fist(pb_ha, side, s, "iron_forged", "bronze_gilt", "armor_dark")
        ha = pb_ha.to_object(f"hand_{sname}", (0.0, 0.0, -0.60), parent=fa)

        if sname == "R":
            common.create_empty(
                "weapon_socket", (0.0, 0.12, -0.08), rotation=(math.radians(-42.0), 0.0, 0.0), parent=ha
            )

    # Legs (foot world z = 0.10 -> sole at local z = -0.10 => world z = 0.00!)
    for side, sname in ((-1, "L"), (1, "R")):
        pb_th = PartBuilder()
        build_thigh(pb_th, 0.96, s, "armor_dark", "bronze_gilt", "iron_forged")
        th = pb_th.to_object(f"thigh_{sname}", (side * 0.32, 0.0, -0.12), parent=pelvis)

        pb_sn = PartBuilder()
        build_shin(pb_sn, side, 0.94, s, "iron_forged", "bronze_gilt", "armor_dark")
        sn = pb_sn.to_object(f"shin_{sname}", (0.0, 0.0, -0.96), parent=th)

        pb_ft = PartBuilder()
        build_sabaton(pb_ft, sole_z=-0.10, length=0.58, width=0.26,
                      mat_main="iron_forged", mat_trim="bronze_gilt", mat_dark="armor_dark")
        pb_ft.to_object(f"foot_{sname}", (0.0, 0.08, -0.94), parent=sn)

    common.ground_and_export([root], os.path.join(OUT_DIR, "boss_odran.glb"), preserve_hierarchy=True)


# ---------------------------------------------------------------------------
# 10. ODRAN FLAIL (4.0m Sanctuary Censer-Flail w/ hierarchical chain & brazier-bell)
# ---------------------------------------------------------------------------


def build_odran_flail():
    common.reset_scene()
    root = common.create_empty("root", (0.0, 0.0, 0.0))

    # Staff (grip at 0,0,0; butt-spike z=-0.58 to cathedral spear finial z=+3.42 -> 4.00m total!)
    pb_staff = PartBuilder()
    add_lathe_solid(pb_staff, [(0.006, -0.58), (0.055, -0.42), (0.042, -0.35)], segs=10, mat_name="bronze_gilt")
    add_xform_cyl(pb_staff, 0.044, 0.040, 3.65, segs=12, cz=1.42, mat_name="iron_forged")
    for z_band in (-0.18, 0.18, 1.15, 2.25, 2.85):
        add_xform_cyl(pb_staff, 0.054, 0.054, 0.08, segs=12, cz=z_band, mat_name="bronze_gilt")
    # Cathedral spear finial on top of staff (z = +2.90 .. +3.42)
    add_lathe_solid(
        pb_staff,
        [(0.055, 2.95), (0.075, 3.05), (0.032, 3.24), (0.005, 3.42)],
        segs=8,
        mat_name="bronze_gilt",
    )
    # Forward crane-hook neck supporting chain at (0, 0.36, 2.95)
    add_curved_tube(
        pb_staff,
        [(0.0, 0.0, 2.85), (0.0, 0.18, 3.04), (0.0, 0.36, 2.95)],
        [0.040, 0.034, 0.028],
        segs=8,
        mat_name="iron_forged",
    )
    staff = pb_staff.to_object("flail_staff", (0.0, 0.0, 0.0), parent=root)

    # Hierarchical flail_chain_1 -> flail_chain_2 -> flail_head
    pb_c1 = PartBuilder()
    add_chain_links(pb_c1, (0.0, 0.0, 0.0), (0.0, 0.0, -0.45), count=4, link_len=0.125, link_w=0.060,
                    wire_r=0.014, mat_name="iron_forged")
    c1 = pb_c1.to_object("flail_chain_1", (0.0, 0.36, 2.95), parent=staff)

    pb_c2 = PartBuilder()
    add_chain_links(pb_c2, (0.0, 0.0, 0.0), (0.0, 0.0, -0.45), count=4, link_len=0.125, link_w=0.060,
                    wire_r=0.014, mat_name="iron_forged")
    add_xform_cyl(pb_c2, 0.045, 0.045, 0.04, segs=10, cz=-0.44, mat_name="bronze_gilt")
    c2 = pb_c2.to_object("flail_chain_2", (0.0, 0.0, -0.45), parent=c1)

    # Massive spiked bronze-iron glowing brazier-bell head!
    pb_head = PartBuilder()
    # Bell upper crown & lower rim skirt (open furnace cage in center)
    add_lathe_solid(
        pb_head,
        [(0.28, -0.18), (0.24, -0.10), (0.14, -0.02), (0.06, 0.02)],
        segs=16,
        mat_name="bronze_gilt",
    )
    add_lathe_solid(
        pb_head,
        [(0.44, -0.68), (0.36, -0.62), (0.31, -0.46), (0.30, -0.42)],
        segs=16,
        mat_name="bronze_gilt",
    )
    add_lathe_solid(pb_head, [(0.45, -0.68), (0.43, -0.62)], segs=16, mat_name="iron_forged")
    # 6 heavy vertical iron ribs around glowing brazier core
    for k in range(6):
        a = 2.0 * math.pi * k / 6.0
        rx, ry = 0.28 * math.cos(a), 0.28 * math.sin(a)
        add_xform_box(pb_head, 0.048, 0.048, 0.28, cx=rx, cy=ry, cz=-0.30, mat_name="iron_forged", rot_euler=(0, 0, a))
    # 8 brutal conical spikes radiating outward from bell rim
    for k in range(8):
        a = 2.0 * math.pi * k / 8.0
        sx, sy = 0.42 * math.cos(a), 0.42 * math.sin(a)
        add_xform_cyl(
            pb_head, 0.048, 0.005, 0.22, segs=8,
            cx=sx * 1.12, cy=sy * 1.12, cz=-0.62,
            mat_name="iron_forged", rot_euler=(0, math.radians(82), a),
        )
    # Glowing flame_blue brazier core + clapper spike
    add_xform_sphere(pb_head, 0.24, 0.24, 0.24, segs=12, rings=8, cz=-0.32, mat_name="flame_blue")
    add_lathe_solid(pb_head, [(0.005, -0.92), (0.075, -0.72), (0.06, -0.62)], segs=10, mat_name="iron_forged")
    pb_head.to_object("flail_head", (0.0, 0.0, -0.45), parent=c2)

    common.ground_and_export([root], os.path.join(OUT_DIR, "odran_flail.glb"), preserve_hierarchy=True)


# ---------------------------------------------------------------------------
# Main Build Entrypoint
# ---------------------------------------------------------------------------


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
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
        print(f"[build_chars] Building {label}...")
        fn()
    print("[build_chars] All 10 character & weapon GLBs exported.")


if __name__ == "__main__":
    main()
