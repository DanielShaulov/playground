"""Humanoid & Colossus Skeletal Rigging, Skinning, 2-Bone IK, and Action Baker for Vesper Tide 2.0.

Coordinate Convention (matching existing Vesper Tide & game.js):
  - Blender Armature/Mesh Space: +Y forward, +X character Right, -X character Left, +Z Up.
  - glTF Export (export_yup=True): -Z forward, +X character Right, -X character Left, +Y Up.
  - Anatomical Poles:
      * Knees bend toward +Y (forward in Blender, -Z in Three.js).
      * Elbows bend toward -Y (backward in Blender, +Z in Three.js).
  - Bone Local Axes:
      * Torso/Head/Clavicle: +Y along bone, +Z toward -Y (back), +X toward +X (right).
      * Limbs (thigh, shin, upper_arm, forearm, hand): +Y down along bone, +Z forward (+Y), +X right (+X).
        So +rx in local bone space swings legs/arms FORWARD (+Y Blender / -Z Three.js),
        and -rx swings them BACKWARD (-Y Blender / +Z Three.js).
      * Foot & Toe: +Y forward along foot, +Z up (+Z), +X right (+X).
        So +rx dorsiflexes (toe up), -rx plantarflexes (toe down).
"""

import math
import os
import bmesh
import bpy
from mathutils import Euler, Matrix, Quaternion, Vector

import common


# ---------------------------------------------------------------------------
# Calibrated Stride & Animation Metrics (exported for JS timeScale matching)
# ---------------------------------------------------------------------------

HERO_WALK_DURATION = 0.875   # 21 frames @ 24fps
HERO_WALK_STRIDE = 1.24
HERO_WALK_SPEED = HERO_WALK_STRIDE / HERO_WALK_DURATION

HERO_RUN_DURATION = 0.625    # 15 frames @ 24fps
HERO_RUN_STRIDE = 2.08
HERO_RUN_SPEED = HERO_RUN_STRIDE / HERO_RUN_DURATION

ODRAN_WALK_DURATION = 1.250  # 30 frames @ 24fps
ODRAN_WALK_STRIDE = 2.25
ODRAN_WALK_SPEED = ODRAN_WALK_STRIDE / ODRAN_WALK_DURATION

SENTINEL_WALK_DURATION = 1.000  # 24 frames @ 24fps
SENTINEL_WALK_STRIDE = 1.24
SENTINEL_WALK_SPEED = SENTINEL_WALK_STRIDE / SENTINEL_WALK_DURATION

REAVER_WALK_DURATION = 1.125  # 27 frames @ 24fps
REAVER_WALK_STRIDE = 1.40
REAVER_WALK_SPEED = REAVER_WALK_STRIDE / REAVER_WALK_DURATION

RIG_METRICS = {
    "fps": 24,
    "HERO_WALK_STRIDE": HERO_WALK_STRIDE,
    "HERO_WALK_DURATION": HERO_WALK_DURATION,
    "HERO_WALK_SPEED": HERO_WALK_SPEED,
    "HERO_RUN_STRIDE": HERO_RUN_STRIDE,
    "HERO_RUN_DURATION": HERO_RUN_DURATION,
    "HERO_RUN_SPEED": HERO_RUN_SPEED,
    "ODRAN_WALK_STRIDE": ODRAN_WALK_STRIDE,
    "ODRAN_WALK_DURATION": ODRAN_WALK_DURATION,
    "ODRAN_WALK_SPEED": ODRAN_WALK_SPEED,
    "SENTINEL_WALK_STRIDE": SENTINEL_WALK_STRIDE,
    "SENTINEL_WALK_DURATION": SENTINEL_WALK_DURATION,
    "REAVER_WALK_STRIDE": REAVER_WALK_STRIDE,
    "REAVER_WALK_DURATION": REAVER_WALK_DURATION,
    "hero_knight": {
        "height": 1.90,
        "walk_duration": HERO_WALK_DURATION,
        "walk_stride": HERO_WALK_STRIDE,
        "walk_speed": HERO_WALK_SPEED,
        "run_duration": HERO_RUN_DURATION,
        "run_stride": HERO_RUN_STRIDE,
        "run_speed": HERO_RUN_SPEED,
        "clips": [
            "idle", "walk", "run", "attack_1", "attack_2", "attack_3",
            "cleave", "parry", "dash", "hurt", "death",
        ],
    },
    "boss_odran": {
        "height": 4.50,
        "walk_duration": ODRAN_WALK_DURATION,
        "walk_stride": ODRAN_WALK_STRIDE,
        "walk_speed": ODRAN_WALK_SPEED,
        "clips": [
            "idle", "walk", "flail_slam", "bell_charge",
            "ring_cast", "kneel_stagger", "death",
        ],
    },
    "enemy_sentinel": {
        "height": 2.05,
        "walk_duration": SENTINEL_WALK_DURATION,
        "walk_stride": SENTINEL_WALK_STRIDE,
        "walk_speed": SENTINEL_WALK_SPEED,
        "clips": ["idle", "walk", "windup", "attack", "stagger", "death"],
    },
    "enemy_reaver": {
        "height": 2.45,
        "walk_duration": REAVER_WALK_DURATION,
        "walk_stride": REAVER_WALK_STRIDE,
        "walk_speed": REAVER_WALK_SPEED,
        "clips": ["idle", "walk", "windup", "attack", "stagger", "death"],
    },
    "enemy_wraith": {
        "height": 2.15,
        "clips": ["idle", "float_move", "cast", "stagger", "death"],
    },
}


# ---------------------------------------------------------------------------
# Scene Cleanup
# ---------------------------------------------------------------------------


def reset_rig_scene(fps=30):
    """Clear all objects, meshes, materials, images, armatures, and actions."""
    common.reset_scene()
    for arm in list(bpy.data.armatures):
        bpy.data.armatures.remove(arm, do_unlink=True)
    for act in list(bpy.data.actions):
        bpy.data.actions.remove(act, do_unlink=True)
    bpy.context.scene.render.fps = fps
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = 1


# ---------------------------------------------------------------------------
# Humanoid Armature Builder
# ---------------------------------------------------------------------------


def _add_edit_bone(edit_bones, name, head, tail, parent=None, roll_align=None, use_deform=True):
    eb = edit_bones.new(name)
    eb.head = Vector(head)
    tail_v = Vector(tail)
    if (tail_v - eb.head).length < 1e-4:
        tail_v = eb.head + Vector((0.0, 0.0, 0.05))
    eb.tail = tail_v
    if parent is not None:
        eb.parent = parent
    eb.use_connect = False
    eb.use_deform = use_deform
    if roll_align is not None:
        eb.align_roll(Vector(roll_align))
    return eb


def _add_orthonormal_bone(edit_bones, name, head, length, axis_x, axis_y, axis_z, parent=None, use_deform=True):
    """Create a bone whose local X/Y/Z axes match the given orthonormal basis in Armature space."""
    eb = edit_bones.new(name)
    eb.head = Vector(head)
    ay = Vector(axis_y).normalized()
    az = Vector(axis_z).normalized()
    eb.tail = eb.head + ay * length
    if parent is not None:
        eb.parent = parent
    eb.use_connect = False
    eb.use_deform = use_deform
    eb.align_roll(az)
    return eb


def build_humanoid_armature(
    name="Armature",
    pelvis_z=0.96,
    spine1_z=1.12,
    spine2_z=1.26,
    chest_z=1.40,
    neck_z=1.64,
    head_z=1.73,
    head_top_z=1.88,
    neck_y=0.01,
    head_y=0.015,
    shoulder_x=0.25,
    shoulder_z=1.56,
    clavicle_x=0.06,
    elbow_x=0.29,
    elbow_z=1.25,
    wrist_x=0.31,
    wrist_z=0.98,
    hand_len=0.11,
    hip_x=0.115,
    hip_z=0.90,
    knee_z=0.47,
    ankle_z=0.07,
    ankle_y=0.0,
    ball_y=0.135,
    toe_tip_y=0.235,
    sole_z=0.02,
    weapon_mode="sword",
    weapon_offset=(0.0, 0.06, -0.04),
    shield_offset=(-0.09, 0.0, -0.14),
    cape_y=-0.15,
    cape_x=0.21,
    cape_z=1.59,
    cape_c_y=-0.165,
    cape_c_z=1.61,
    robe_chains=False,
):
    """Create a clean humanoid Armature with standard Vesper Tide 2.0 bones and sockets."""
    arm_data = bpy.data.armatures.new(name + "_Data")
    arm_obj = bpy.data.objects.new(name, arm_data)
    bpy.context.scene.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    ebs = arm_data.edit_bones
    up_roll = Vector((0.0, -1.0, 0.0))      # +Z bone axis toward -Y (back), +X right, +Y up
    limb_roll = Vector((0.0, 1.0, 0.0))     # +Z bone axis toward +Y (forward), +X right, +Y down
    foot_roll = Vector((0.0, 0.0, 1.0))     # +Z bone axis toward +Z (up), +X right, +Y forward

    eb_root = _add_edit_bone(ebs, "root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.20), roll_align=up_roll)
    eb_pelvis = _add_edit_bone(ebs, "pelvis", (0.0, 0.0, pelvis_z), (0.0, 0.0, spine1_z), eb_root, roll_align=up_roll)
    eb_sp1 = _add_edit_bone(ebs, "spine_01", (0.0, 0.0, spine1_z), (0.0, 0.0, spine2_z), eb_pelvis, roll_align=up_roll)
    eb_sp2 = _add_edit_bone(ebs, "spine_02", (0.0, 0.0, spine2_z), (0.0, 0.0, chest_z), eb_sp1, roll_align=up_roll)
    eb_chest = _add_edit_bone(ebs, "chest", (0.0, 0.0, chest_z), (0.0, neck_y, neck_z), eb_sp2, roll_align=up_roll)
    eb_neck = _add_edit_bone(ebs, "neck", (0.0, neck_y, neck_z), (0.0, head_y, head_z), eb_chest, roll_align=up_roll)
    _add_edit_bone(ebs, "head", (0.0, head_y, head_z), (0.0, head_y, head_top_z), eb_neck, roll_align=up_roll)

    # Cape shoulder clasp bones (attached to chest)
    _add_edit_bone(
        ebs, "cape_L", (-cape_x, cape_y, cape_z), (-cape_x, cape_y - 0.08, cape_z - 0.14),
        eb_chest, roll_align=up_roll, use_deform=False,
    )
    _add_edit_bone(
        ebs, "cape_C", (0.0, cape_c_y, cape_c_z), (0.0, cape_c_y - 0.08, cape_c_z - 0.14),
        eb_chest, roll_align=up_roll, use_deform=False,
    )
    _add_edit_bone(
        ebs, "cape_R", (cape_x, cape_y, cape_z), (cape_x, cape_y - 0.08, cape_z - 0.14),
        eb_chest, roll_align=up_roll, use_deform=False,
    )

    # Arms + Sockets
    for side, sname in ((-1.0, "L"), (1.0, "R")):
        eb_clav = _add_edit_bone(
            ebs, f"clavicle_{sname}",
            (side * clavicle_x, 0.0, shoulder_z),
            (side * shoulder_x, 0.0, shoulder_z),
            eb_chest, roll_align=up_roll,
        )
        eb_ua = _add_edit_bone(
            ebs, f"upper_arm_{sname}",
            (side * shoulder_x, 0.0, shoulder_z),
            (side * elbow_x, 0.0, elbow_z),
            eb_clav, roll_align=limb_roll,
        )
        eb_fa = _add_edit_bone(
            ebs, f"forearm_{sname}",
            (side * elbow_x, 0.0, elbow_z),
            (side * wrist_x, 0.0, wrist_z),
            eb_ua, roll_align=limb_roll,
        )
        eb_ha = _add_edit_bone(
            ebs, f"hand_{sname}",
            (side * wrist_x, 0.0, wrist_z),
            (side * wrist_x, 0.0, wrist_z - hand_len),
            eb_fa, roll_align=limb_roll,
        )
        if sname == "R":
            wp_head = Vector((side * wrist_x, 0.0, wrist_z)) + Vector(weapon_offset)
            if weapon_mode == "sword":
                # Sword blade (+Y glTF) points forward (+Y Blender) & 15 deg up (+Z Blender)
                c15, s15 = math.cos(math.radians(15.0)), math.sin(math.radians(15.0))
                _add_orthonormal_bone(
                    ebs, "weapon_R", wp_head, 0.18,
                    axis_x=(0.0, s15, -c15),
                    axis_y=(0.0, c15, s15),
                    axis_z=(1.0, 0.0, 0.0),
                    parent=eb_ha, use_deform=False,
                )
            elif weapon_mode == "flail":
                # Odran flail tilts 42 deg forward (+Y) from vertical (+Z)
                c42, s42 = math.cos(math.radians(42.0)), math.sin(math.radians(42.0))
                _add_orthonormal_bone(
                    ebs, "weapon_R", wp_head, 0.25,
                    axis_x=(1.0, 0.0, 0.0),
                    axis_y=(0.0, s42, c42),
                    axis_z=(0.0, -c42, s42),
                    parent=eb_ha, use_deform=False,
                )
            else:  # "censer" / vertical hanging weapon
                _add_orthonormal_bone(
                    ebs, "weapon_R", wp_head, 0.18,
                    axis_x=(1.0, 0.0, 0.0),
                    axis_y=(0.0, 0.0, 1.0),
                    axis_z=(0.0, -1.0, 0.0),
                    parent=eb_ha, use_deform=False,
                )
        else:
            sh_head = Vector((side * elbow_x, 0.0, elbow_z)) + Vector(shield_offset)
            # Shield up along +Z Blender (+Y glTF), front facing outward -X (+Y local shield -> -X)
            _add_orthonormal_bone(
                ebs, "shield_L", sh_head, 0.18,
                axis_x=(0.0, 1.0, 0.0),
                axis_y=(0.0, 0.0, 1.0),
                axis_z=(1.0, 0.0, 0.0),
                parent=eb_fa, use_deform=False,
            )

    # Legs
    for side, sname in ((-1.0, "L"), (1.0, "R")):
        hx = side * hip_x
        eb_th = _add_edit_bone(
            ebs, f"thigh_{sname}",
            (hx, 0.0, hip_z), (hx, 0.0, knee_z),
            eb_pelvis, roll_align=limb_roll,
        )
        eb_sn = _add_edit_bone(
            ebs, f"shin_{sname}",
            (hx, 0.0, knee_z), (hx, ankle_y, ankle_z),
            eb_th, roll_align=limb_roll,
        )
        eb_ft = _add_edit_bone(
            ebs, f"foot_{sname}",
            (hx, ankle_y, ankle_z), (hx, ball_y, sole_z),
            eb_sn, roll_align=foot_roll,
        )
        _add_edit_bone(
            ebs, f"toe_{sname}",
            (hx, ball_y, sole_z), (hx, toe_tip_y, sole_z),
            eb_ft, roll_align=foot_roll,
        )

    # Optional cascading lower shroud bones for Wraith
    if robe_chains:
        eb_r1 = _add_edit_bone(ebs, "robe_01", (0.0, 0.0, pelvis_z), (0.0, 0.0, pelvis_z - 0.34), eb_pelvis, roll_align=limb_roll)
        eb_r2 = _add_edit_bone(ebs, "robe_02", (0.0, 0.0, pelvis_z - 0.34), (0.0, 0.0, pelvis_z - 0.68), eb_r1, roll_align=limb_roll)
        _add_edit_bone(ebs, "robe_03", (0.0, 0.0, pelvis_z - 0.68), (0.0, 0.0, pelvis_z - 1.00), eb_r2, roll_align=limb_roll)

    bpy.ops.object.mode_set(mode="OBJECT")
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "QUATERNION"

    arm_obj.animation_data_create()
    return arm_obj


# ---------------------------------------------------------------------------
# Smooth Skinning & Rigid Plate Weight Binding
# ---------------------------------------------------------------------------


def _dist_point_to_segment(p, a, b):
    ab = b - a
    ab_len_sq = ab.length_squared
    if ab_len_sq < 1e-10:
        return (p - a).length, 0.0
    t = max(0.0, min(1.0, (p - a).dot(ab) / ab_len_sq))
    proj = a + ab * t
    return (p - proj).length, t


def _capsule_weights_for_point(p, segments, default_sigma=0.065):
    """Compute top-4 normalized bone weights from segment capsules [(bone, a, b, sigma), ...]."""
    raw = {}
    for item in segments:
        bname, a, b = item[0], item[1], item[2]
        sigma = item[3] if len(item) > 3 else default_sigma
        d, _ = _dist_point_to_segment(p, a, b)
        w = math.exp(-((d / max(1e-4, sigma)) ** 2))
        if w > raw.get(bname, 0.0):
            raw[bname] = w

    # Keep top 4 weights (glTF limit per vertex)
    pairs = sorted(raw.items(), key=lambda kv: kv[1], reverse=True)[:4]
    total = sum(w for _, w in pairs)
    if total < 1e-8:
        # Fallback to nearest segment strictly
        best_b = min(segments, key=lambda s: _dist_point_to_segment(p, s[1], s[2])[0])[0]
        return [(best_b, 1.0)]
    return [(b, w / total) for b, w in pairs if w / total > 1e-4]


def _get_bone_segments(arm_obj, bone_names):
    segs = []
    for bname in bone_names:
        b = arm_obj.data.bones.get(bname)
        if b is None:
            continue
        segs.append((bname, b.head_local.copy(), b.tail_local.copy()))
    return segs


def _compute_part_vertex_weights(arm_obj, pos, spec):
    """Return list[(bone_name, weight)] summing to 1.0 for Armature-space vertex `pos`."""
    if isinstance(spec, str):
        return [(spec, 1.0)]
    if callable(spec):
        res = spec(pos)
        if isinstance(res, dict):
            items = sorted(res.items(), key=lambda kv: kv[1], reverse=True)[:4]
        else:
            items = sorted(list(res), key=lambda kv: kv[1], reverse=True)[:4]
        s = sum(w for _, w in items)
        return [(b, w / s) for b, w in items] if s > 1e-8 else [("pelvis", 1.0)]

    mode = spec.get("mode", "rigid")
    if mode == "rigid":
        return [(spec["bone"], 1.0)]

    if mode == "split_y":
        y0, y1 = spec["y0"], spec["y1"]
        ba, bb = spec["bone_a"], spec["bone_b"]
        if pos.y <= y0:
            return [(ba, 1.0)]
        if pos.y >= y1:
            return [(bb, 1.0)]
        t = (pos.y - y0) / max(1e-5, y1 - y0)
        return [(ba, 1.0 - t), (bb, t)]

    if mode == "split_z":
        z0, z1 = spec["z0"], spec["z1"]
        ba, bb = spec["bone_a"], spec["bone_b"]
        if pos.z <= z0:
            return [(ba, 1.0)]
        if pos.z >= z1:
            return [(bb, 1.0)]
        t = (pos.z - z0) / max(1e-5, z1 - z0)
        return [(ba, 1.0 - t), (bb, t)]

    if mode == "capsule":
        sigma = spec.get("sigma", 0.065)
        segs = spec.get("segments")
        if segs is None:
            segs = _get_bone_segments(arm_obj, spec["bones"])
        return _capsule_weights_for_point(pos, segs, default_sigma=sigma)

    if mode == "skirt":
        # Waist-to-thigh flared skirt / hauberk: blends pelvis with thigh_L/R smoothly
        z_top = spec["z_top"]
        z_bot = spec["z_bot"]
        t_z = max(0.0, min(1.0, (z_top - pos.z) / max(1e-5, z_top - z_bot)))
        # Upper skirt tracks pelvis; lower hem follows nearest thigh smoothly + pelvis stability
        leg_blend = 0.55 * (t_z ** 1.2)
        side_x = spec.get("side_deadzone", 0.04)
        if abs(pos.x) <= side_x:
            t_lr = (pos.x + side_x) / (2.0 * side_x)
            w_l = leg_blend * (1.0 - t_lr)
            w_r = leg_blend * t_lr
            w_p = 1.0 - leg_blend
            out = [("pelvis", w_p), ("thigh_L", w_l), ("thigh_R", w_r)]
        elif pos.x < 0:
            out = [("pelvis", 1.0 - leg_blend), ("thigh_L", leg_blend)]
        else:
            out = [("pelvis", 1.0 - leg_blend), ("thigh_R", leg_blend)]
        return [(b, w) for b, w in out if w > 1e-4]

    raise ValueError(f"Unknown weight spec mode: {mode}")


def bind_mesh_to_armature(
    arm_obj,
    parts_with_weights,
    mesh_name="CharacterMesh",
    smooth_deg=44.0,
    uv_scale=0.55,
    floor_boost=True,
):
    """Merge rigged mesh parts, preserve material slots & weights, smooth/UV/AO-bake, and bind to Armature."""
    bpy.context.view_layer.update()
    bone_names = [b.name for b in arm_obj.data.bones]
    bone_idx_map = {n: i for i, n in enumerate(bone_names)}

    mat_list = []
    mat_index_map = {}

    def register_mat(m):
        if m is None:
            m = common.get_mat("armor_silver")
        if m.name not in mat_index_map:
            mat_index_map[m.name] = len(mat_list)
            mat_list.append(m)
        return mat_index_map[m.name]

    arm_inv = arm_obj.matrix_world.inverted()
    merged_bm = bmesh.new()
    deform_layer = merged_bm.verts.layers.deform.verify()

    for part_obj, weight_spec in parts_with_weights:
        if part_obj is None or part_obj.type != "MESH":
            continue
        local_mats = list(part_obj.data.materials)
        slot_remap = {idx: register_mat(m) for idx, m in enumerate(local_mats)}
        if not local_mats:
            slot_remap[0] = register_mat(common.get_mat("armor_silver"))

        bm = bmesh.new()
        bm.from_mesh(part_obj.data)
        xform = arm_inv @ part_obj.matrix_world
        bmesh.ops.transform(bm, matrix=xform, verts=bm.verts)

        vert_map = {}
        for v in bm.verts:
            nv = merged_bm.verts.new(v.co)
            w_pairs = _compute_part_vertex_weights(arm_obj, v.co, weight_spec)
            dvert = nv[deform_layer]
            w_sum = 0.0
            for bname, w in w_pairs:
                gi = bone_idx_map.get(bname)
                if gi is not None and w > 1e-5:
                    dvert[gi] = w
                    w_sum += w
            if w_sum > 1e-8 and abs(w_sum - 1.0) > 1e-5:
                for gi in list(dvert.keys()):
                    dvert[gi] /= w_sum
            elif w_sum <= 1e-8:
                dvert[bone_idx_map.get("pelvis", 0)] = 1.0
            vert_map[v.index] = nv

        for f in bm.faces:
            try:
                nf = merged_bm.faces.new([vert_map[v.index] for v in f.verts])
                nf.material_index = slot_remap.get(f.material_index, 0)
                nf.smooth = f.smooth
            except ValueError:
                pass
        bm.free()

    for part_obj, _ in parts_with_weights:
        if part_obj is not None:
            bpy.data.objects.remove(part_obj, do_unlink=True)

    mesh = bpy.data.meshes.new(mesh_name + "_Mesh")
    for m in mat_list:
        mesh.materials.append(m)

    out_obj = bpy.data.objects.new(mesh_name, mesh)
    bpy.context.scene.collection.objects.link(out_obj)
    for bname in bone_names:
        out_obj.vertex_groups.new(name=bname)

    merged_bm.normal_update()
    merged_bm.to_mesh(mesh)
    merged_bm.free()

    # Creases, Box UVs, and Vertex AO (preserving deform vertex groups!)
    common.apply_smooth_with_creases(out_obj, smooth_deg=smooth_deg)
    common.smart_box_uv(out_obj, scale=uv_scale)
    common.bake_vertex_ao(out_obj, floor_boost=floor_boost, min_z_world=0.0)

    out_obj.parent = arm_obj
    out_obj.matrix_parent_inverse = Matrix.Identity(4)

    mod = out_obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj
    mod.use_vertex_groups = True

    return out_obj


# ---------------------------------------------------------------------------
# Analytical 2-Bone IK & Top-Down Quaternion Pose Solver
# ---------------------------------------------------------------------------


def solve_2bone_ik(hip_pos, target_pos, L1, L2, pole_dir):
    """Compute exact 3D joint (knee/elbow) position in Armature space with guaranteed forward/backward pole."""
    hip = Vector(hip_pos)
    tgt = Vector(target_pos)
    d_vec = tgt - hip
    d_raw = d_vec.length
    if d_raw < 1e-5:
        u = Vector((0.0, 0.0, -1.0))
        d = max(abs(L1 - L2) + 1e-4, 0.1)
    else:
        u = d_vec / d_raw
        min_d = abs(L1 - L2) + 2e-3
        max_d = (L1 + L2) * 0.996
        d = max(min_d, min(max_d, d_raw))

    p = Vector(pole_dir)
    p_ortho = p - u * p.dot(u)
    if p_ortho.length < 1e-5:
        fallback = Vector((0.0, 1.0, 0.0)) if abs(u.y) < 0.9 else Vector((1.0, 0.0, 0.0))
        p_ortho = fallback - u * fallback.dot(u)
    p_ortho.normalize()

    cos_a = (L1 * L1 + d * d - L2 * L2) / (2.0 * L1 * d)
    cos_a = max(-1.0, min(1.0, cos_a))
    sin_a = math.sqrt(max(0.0, 1.0 - cos_a * cos_a))
    return hip + u * (L1 * cos_a) + p_ortho * (L1 * sin_a)


def _ortho_basis_from_yz(y_dir, z_hint):
    y = Vector(y_dir).normalized()
    z = Vector(z_hint)
    z = z - y * z.dot(y)
    if z.length < 1e-5:
        fb = Vector((0.0, 1.0, 0.0)) if abs(y.y) < 0.9 else Vector((1.0, 0.0, 0.0))
        z = fb - y * fb.dot(y)
    z.normalize()
    x = y.cross(z).normalized()
    z = x.cross(y).normalized()
    # Columns of 3x3 matrix are bone local X, Y, Z in Armature space
    return Matrix(((x.x, y.x, z.x), (x.y, y.y, z.y), (x.z, y.z, z.z)))


def _ortho_basis_from_xy(x_hint, y_dir):
    y = Vector(y_dir).normalized()
    x = Vector(x_hint)
    x = x - y * x.dot(y)
    if x.length < 1e-5:
        fb = Vector((1.0, 0.0, 0.0)) if abs(y.x) < 0.9 else Vector((0.0, 1.0, 0.0))
        x = fb - y * fb.dot(y)
    x.normalize()
    z = x.cross(y).normalized()
    x = y.cross(z).normalized()
    return Matrix(((x.x, y.x, z.x), (x.y, y.y, z.y), (x.z, y.z, z.z)))


class PoseSolver:
    """Top-down Armature-space Quaternion Pose Solver with 2-Bone IK."""

    def __init__(self, arm_obj):
        self.arm_obj = arm_obj
        self.bones = arm_obj.data.bones
        self.pose_bones = arm_obj.pose.bones
        self.rest_rel = {}
        self.bone_len = {}
        for b in self.bones:
            self.bone_len[b.name] = (b.tail_local - b.head_local).length
            if b.parent is not None:
                self.rest_rel[b.name] = b.parent.matrix_local.inverted() @ b.matrix_local
            else:
                self.rest_rel[b.name] = b.matrix_local.copy()

    def reset_pose(self):
        for pb in self.pose_bones:
            pb.rotation_mode = "QUATERNION"
            pb.location = (0.0, 0.0, 0.0)
            pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
            pb.scale = (1.0, 1.0, 1.0)
        bpy.context.view_layer.update()

    def _base_rot3(self, bname):
        pb = self.pose_bones[bname]
        if pb.parent is not None:
            return (pb.parent.matrix @ self.rest_rel[bname]).to_3x3()
        return self.rest_rel[bname].to_3x3()

    def set_bone_world_rot(self, bname, rot3):
        if bname not in self.pose_bones:
            return
        r_base = self._base_rot3(bname)
        q = (r_base.inverted() @ rot3).to_quaternion().normalized()
        self.pose_bones[bname].rotation_quaternion = q

    def set_bone_local_euler(self, bname, rx=0.0, ry=0.0, rz=0.0):
        if bname not in self.pose_bones:
            return
        q = Euler((rx, ry, rz), "XYZ").to_quaternion().normalized()
        self.pose_bones[bname].rotation_quaternion = q

    def set_pelvis(self, offset_xyz=(0.0, 0.0, 0.0), pitch=0.0, roll=0.0, yaw=0.0):
        """Position & orient pelvis in Armature space: pitch (+ = lean back, - = lean forward), roll, yaw."""
        pb = self.pose_bones["pelvis"]
        r_rest = self.bones["pelvis"].matrix_local.to_3x3()
        pb.location = r_rest.inverted() @ Vector(offset_xyz)
        # Desired Armature rotation relative to rest pelvis orientation:
        # In Armature space: X=right, Y=forward, Z=up.
        # Note: Euler((-pitch, roll, yaw)) -> positive pitch tilts top (-Z? wait: Rx(+a) tilts +Z toward -Y back!)
        # Let's make convention explicit: pitch > 0 = forward lean (+Y), roll > 0 = tilt right (+X), yaw > 0 = turn left (+Z CCW)
        r_arm = Euler((-pitch, roll, yaw), "XYZ").to_matrix()
        r_desired = r_arm @ r_rest
        self.set_bone_world_rot("pelvis", r_desired)

    def set_spine_chain(self, forward_lean=0.0, twist_yaw=0.0, side_roll=0.0, neck_comp=0.5, head_comp=0.6):
        """Distribute forward lean, twist, and lateral bend smoothly across spine_01, spine_02, chest, neck, head."""
        # Spine bones have local +X=right, +Y=up(+Z), +Z=back(-Y).
        # Wait: in spine local frame: Rx(-a) rotates +Y(up) toward +Y(forward) -> forward_lean > 0 is local Rx(-forward_lean)!
        # Ry(+yaw) rotates +Z(back) toward +X(right) -> CCW yaw looking from top is local Ry(-yaw) or Ry(+yaw)?
        # Check: bone_Y = (0,0,1) up. Rotating around bone_Y = rotating around world +Z!
        # Right-hand rule around +Z: +angle rotates +X toward +Y (forward, turning character's face toward -X Left)!
        # Wait: spine_Y = +Z, so local Ry(+theta) IS world +Z CCW rotation!
        # Local Rx(-theta) leans torso FORWARD (+Y)!
        # Local Rz(-theta) tilts torso RIGHT (+X)! (since bone_Z = -Y, rotating around -Y by -theta = rotating around +Y by +theta = leaning +Z toward +X!)
        weights = [("spine_01", 0.30), ("spine_02", 0.35), ("chest", 0.35)]
        for bname, w in weights:
            self.set_bone_local_euler(
                bname,
                rx=-forward_lean * w,
                ry=twist_yaw * w,
                rz=-side_roll * w,
            )
        # Head & neck compensate so gaze remains steady forward
        self.set_bone_local_euler(
            "neck",
            rx=forward_lean * neck_comp * 0.45,
            ry=-twist_yaw * neck_comp * 0.45,
            rz=side_roll * neck_comp * 0.45,
        )
        self.set_bone_local_euler(
            "head",
            rx=forward_lean * head_comp * 0.55,
            ry=-twist_yaw * head_comp * 0.55,
            rz=side_roll * head_comp * 0.55,
        )
        bpy.context.view_layer.update()

    def aim_bone_world(self, bname, target_dir, z_hint):
        r_des = _ortho_basis_from_yz(target_dir, z_hint)
        self.set_bone_world_rot(bname, r_des)

    def aim_bone_world_xy(self, bname, x_hint, target_dir):
        r_des = _ortho_basis_from_xy(x_hint, target_dir)
        self.set_bone_world_rot(bname, r_des)

    def ik_leg(self, side, ankle_pos, foot_pitch=0.0, foot_roll=0.0, foot_yaw=0.0, toe_pitch=0.0, knee_turnout=0.08):
        """Solve 2-bone leg IK in Armature space with guaranteed forward (+Y) knee bend."""
        sname = "L" if side < 0 else "R"
        th_name = f"thigh_{sname}"
        sn_name = f"shin_{sname}"
        ft_name = f"foot_{sname}"
        to_name = f"toe_{sname}"

        bpy.context.view_layer.update()
        hip_pos = self.pose_bones[th_name].head.copy()
        l1 = self.bone_len[th_name]
        l2 = self.bone_len[sn_name]

        # Knee pole points forward along pelvis yaw + subtle outward anatomical turnout
        pelvis_fwd = self.pose_bones["pelvis"].matrix.to_3x3() @ Vector((0.0, 0.0, -1.0))
        pelvis_fwd.z = 0.0
        if pelvis_fwd.length < 1e-4:
            pelvis_fwd = Vector((0.0, 1.0, 0.0))
        pelvis_fwd.normalize()
        pelvis_right = Vector((pelvis_fwd.y, -pelvis_fwd.x, 0.0))
        knee_pole = (pelvis_fwd + pelvis_right * (side * knee_turnout)).normalized()

        knee_pos = solve_2bone_ik(hip_pos, ankle_pos, l1, l2, knee_pole)

        self.aim_bone_world(th_name, knee_pos - hip_pos, knee_pole)
        bpy.context.view_layer.update()

        actual_knee = self.pose_bones[sn_name].head.copy()
        self.aim_bone_world(sn_name, Vector(ankle_pos) - actual_knee, knee_pole)
        bpy.context.view_layer.update()

        # Foot orientation: rest foot has +X=right, +Y=forward, +Z=up
        # foot_pitch > 0 lifts toe (+Z), foot_roll > 0 tilts right, foot_yaw > 0 turns left
        r_foot_rest = self.bones[ft_name].matrix_local.to_3x3()
        r_foot_arm = Euler((foot_pitch, foot_roll, foot_yaw), "XYZ").to_matrix() @ r_foot_rest
        self.set_bone_world_rot(ft_name, r_foot_arm)
        bpy.context.view_layer.update()

        if to_name in self.pose_bones:
            self.set_bone_local_euler(to_name, rx=toe_pitch)

    def ik_arm(self, side, wrist_pos, hand_world_rot3=None, elbow_out=0.45, elbow_up=-0.12):
        """Solve 2-bone arm IK in Armature space with guaranteed backward (-Y) elbow bend."""
        sname = "L" if side < 0 else "R"
        ua_name = f"upper_arm_{sname}"
        fa_name = f"forearm_{sname}"
        ha_name = f"hand_{sname}"

        bpy.context.view_layer.update()
        sh_pos = self.pose_bones[ua_name].head.copy()
        l1 = self.bone_len[ua_name]
        l2 = self.bone_len[fa_name]

        # Chest forward/back frame in full 3D (avoid flat-Z flip when torso pitches steeply)
        chest_m = self.pose_bones["chest"].matrix.to_3x3()
        chest_back = (chest_m @ Vector((0.0, 0.0, 1.0))).normalized()
        chest_right = (chest_m @ Vector((1.0, 0.0, 0.0))).normalized()
        chest_up = (chest_m @ Vector((0.0, 1.0, 0.0))).normalized()
        elbow_pole = (chest_back + chest_right * (side * elbow_out) + chest_up * elbow_up).normalized()

        elbow_pos = solve_2bone_ik(sh_pos, wrist_pos, l1, l2, elbow_pole)

        chest_fwd = -chest_back
        self.aim_bone_world(ua_name, elbow_pos - sh_pos, chest_fwd)
        bpy.context.view_layer.update()

        actual_elbow = self.pose_bones[fa_name].head.copy()
        fa_dir = (Vector(wrist_pos) - actual_elbow).normalized()
        bend_in = (Vector(wrist_pos) - sh_pos) * 0.5 - (actual_elbow - sh_pos)
        if bend_in.length < 1e-4:
            bend_in = chest_fwd
        self.aim_bone_world(fa_name, fa_dir, bend_in)
        bpy.context.view_layer.update()

        if hand_world_rot3 is not None:
            self.set_bone_world_rot(ha_name, hand_world_rot3)
            bpy.context.view_layer.update()

    def set_hand_weapon_aim(self, blade_dir_world, guard_plane_normal=None):
        """Orient hand_R so weapon_R's +Y axis (blade) points along blade_dir_world in Armature space."""
        if "hand_R" not in self.pose_bones or "weapon_R" not in self.pose_bones:
            return
        bpy.context.view_layer.update()
        # weapon_R is rigidly attached to hand_R via rest_rel["weapon_R"]
        # In Armature space: R_weapon = R_hand @ R_wp_rel
        # So desired R_hand = R_weapon_des @ R_wp_rel.T
        r_wp_rel = self.rest_rel["weapon_R"].to_3x3()
        b_dir = Vector(blade_dir_world).normalized()
        if guard_plane_normal is None:
            # Default: flat of blade faces right/left (+X or orthogonal), guard in vertical swing plane
            side_hint = Vector((1.0, 0.0, 0.0))
            if abs(b_dir.dot(side_hint)) > 0.9:
                side_hint = Vector((0.0, 0.0, 1.0))
            r_wp_des = _ortho_basis_from_yz(b_dir, side_hint)
        else:
            r_wp_des = _ortho_basis_from_yz(b_dir, guard_plane_normal)
        r_hand_des = r_wp_des @ r_wp_rel.inverted()
        self.set_bone_world_rot("hand_R", r_hand_des)
        bpy.context.view_layer.update()


# ---------------------------------------------------------------------------
# Action Baker (with Hemisphere Continuity & Clean Looping)
# ---------------------------------------------------------------------------


def bake_action(arm_obj, action_name, duration, eval_pose_fn, fps=30, loop=True):
    """Bake a procedural pose callback `eval_pose_fn(solver, u)` across `u in [0, 1]` into an Action."""
    n_steps = max(2, int(round(duration * fps)))
    frame_start = 1
    frame_end = frame_start + n_steps

    bpy.context.scene.render.fps = fps
    bpy.context.scene.frame_start = frame_start
    bpy.context.scene.frame_end = frame_end

    act = bpy.data.actions.new(name=action_name)
    act.use_fake_user = True
    if arm_obj.animation_data is None:
        arm_obj.animation_data_create()
    arm_obj.animation_data.action = act

    solver = PoseSolver(arm_obj)
    prev_quats = {}
    loc_bones = {"root", "pelvis"}

    for step in range(n_steps + 1):
        frame = frame_start + step
        u = step / n_steps
        if loop and step == n_steps:
            u = 0.0  # exact seam match!

        bpy.context.scene.frame_set(frame)
        solver.reset_pose()
        eval_pose_fn(solver, u)
        bpy.context.view_layer.update()

        for pb in arm_obj.pose.bones:
            q = pb.rotation_quaternion.copy().normalized()
            if pb.name in prev_quats and prev_quats[pb.name].dot(q) < 0.0:
                q = -q
            pb.rotation_quaternion = q
            prev_quats[pb.name] = q.copy()

            pb.keyframe_insert(data_path="rotation_quaternion", frame=frame)
            if pb.name in loc_bones:
                pb.keyframe_insert(data_path="location", frame=frame)

    # Set linear interpolation so dense 30fps samples play back without spline overshoot
    for fcurve in act.fcurves:
        for kp in fcurve.keyframe_points:
            kp.interpolation = "LINEAR"

    solver.reset_pose()
    return act


# ---------------------------------------------------------------------------
# Biomechanical Stride-Calibrated Walk & Run Generator
# ---------------------------------------------------------------------------


def _smoothstep(edge0, edge1, x):
    t = max(0.0, min(1.0, (x - edge0) / max(1e-6, edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def eval_biomech_locomotion(
    solver,
    u,
    *,
    hip_x=0.115,
    hip_z=0.90,
    ankle_z_rest=0.07,
    stride_len=1.24,
    stance_frac=0.54,
    swing_height=0.13,
    pelvis_drop=0.032,
    bob_amp=0.026,
    sway_amp=0.032,
    pelvis_list_amp=0.05,
    pelvis_yaw_amp=0.10,
    forward_lean=0.12,
    chest_twist_amp=0.14,
    arm_pose_fn=None,
    is_run=False,
):
    """Evaluate one phase `u in [0, 1]` of a zero-foot-slide biomechanical walk or run cycle.

    Cycle definition:
      - Left foot starts heel-strike at u = 0.0, moves smoothly backward at constant velocity
        during stance [0.0, stance_frac], lifts in swing arc during [stance_frac, 1.0].
      - Right foot is exactly 0.5 out of phase: u_R = (u + 0.5) % 1.0.
    """
    phase = 2.0 * math.pi * u
    stance_travel = stride_len * stance_frac
    half_travel = 0.5 * stance_travel

    # 2x vertical bob (lowest slightly after strike u=0.08 & u=0.58, highest at mid-stance u=0.28 & u=0.78)
    # Using -cos(4*pi*u - 0.55): peak at mid-stance, trough during weight acceptance!
    bob = -bob_amp * math.cos(2.0 * phase - 0.45)

    # 1x lateral weight shift toward stance leg: L stance peak around u=0.25 -> -X, R stance around u=0.75 -> +X
    sway_x = -sway_amp * math.sin(phase)

    # Pelvic yaw: L foot forward at u=0 -> pelvis rotated right (+Z CW = -yaw_amp), R foot forward at u=0.5 -> +yaw_amp
    pelvis_yaw = -pelvis_yaw_amp * math.cos(phase)
    # Pelvic list (roll around Y): drops slightly on swing side
    pelvis_roll = -pelvis_list_amp * math.sin(phase)

    solver.set_pelvis(
        offset_xyz=(sway_x, 0.0, -pelvis_drop + bob),
        pitch=forward_lean * 0.25,
        roll=pelvis_roll,
        yaw=pelvis_yaw,
    )
    solver.set_spine_chain(
        forward_lean=forward_lean * 0.85,
        twist_yaw=chest_twist_amp * math.cos(phase),
        side_roll=-pelvis_roll * 0.8,
        neck_comp=0.55,
        head_comp=0.65,
    )

    # Compute L & R foot trajectories
    for side in (-1.0, 1.0):
        u_leg = u if side < 0 else (u + 0.5) % 1.0
        foot_x = side * hip_x * 0.96

        if u_leg <= stance_frac:
            # STANCE PHASE: constant backward speed relative to pelvis => zero ground slide!
            s = u_leg / stance_frac
            foot_y = half_travel - stance_travel * s

            # Heel-strike (s in 0..0.16) -> Flat sole (0.16..0.70) -> Toe-off push (0.70..1.0)
            if s < 0.16:
                k = 1.0 - _smoothstep(0.0, 0.16, s)
                foot_pitch = 0.26 * k        # +rx: toes up at heel strike
                toe_pitch = -0.10 * k
                ankle_lift = 0.014 * k
            elif s < 0.70:
                foot_pitch = 0.0
                toe_pitch = 0.0
                ankle_lift = 0.0
            else:
                k = _smoothstep(0.70, 1.0, s)
                foot_pitch = -0.44 * k       # -rx: heel lifts, ball pushes ground
                toe_pitch = 0.44 * k         # toes stay flat on ground!
                ankle_lift = 0.062 * k       # ankle rises as heel lifts over planted ball
            foot_z = ankle_z_rest + ankle_lift
        else:
            # SWING PHASE: foot clears ground in smooth arc, knee bends forward (+Y)
            v = (u_leg - stance_frac) / (1.0 - stance_frac)
            # Smooth forward swing from -half_travel back to +half_travel
            swing_s = _smoothstep(0.0, 1.0, v)
            foot_y = -half_travel + stance_travel * swing_s
            # Height arc peaking at v ~ 0.45
            arc = math.sin(math.pi * (v ** 0.85))
            foot_z = ankle_z_rest + 0.062 * (1.0 - v) + swing_height * arc
            # Plantarflex at early swing -> dorsiflex before heel-strike
            foot_pitch = -0.44 * (1.0 - v) ** 1.4 + 0.26 * (v ** 2.0)
            toe_pitch = 0.44 * max(0.0, 1.0 - 2.2 * v) - 0.10 * (v ** 2.0)

        solver.ik_leg(
            side,
            (foot_x, foot_y, foot_z),
            foot_pitch=foot_pitch,
            foot_roll=0.0,
            foot_yaw=side * -0.04,
            toe_pitch=toe_pitch,
            knee_turnout=0.07,
        )

    if arm_pose_fn is not None:
        arm_pose_fn(solver, u, phase, is_run)


# ---------------------------------------------------------------------------
# Export Helper
# ---------------------------------------------------------------------------


def export_rigged_glb(arm_obj, mesh_objs, out_path):
    """Export rigged Armature + SkinnedMesh(es) + all Actions as glTF 2.0 binary (.glb)."""
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    if not isinstance(mesh_objs, (list, tuple)):
        mesh_objs = [mesh_objs]

    # Reset pose to rest pose cleanly before export
    solver = PoseSolver(arm_obj)
    solver.reset_pose()

    for o in bpy.data.objects:
        o.select_set(False)
    arm_obj.select_set(True)
    for m in mesh_objs:
        if m is not None:
            m.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj

    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=True,
        export_apply=False,
        export_skins=True,
        export_def_bones=False,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_bake_animation=True,
        export_anim_slide_to_zero=True,
        export_anim_single_armature=True,
        export_optimize_animation_size=True,
        export_yup=True,
        export_colors=True,
        export_normals=True,
        export_texcoords=True,
        export_materials="EXPORT",
    )
    print(f"[rigging] Exported rigged GLB -> {out_path} ({len(bpy.data.actions)} actions)")
