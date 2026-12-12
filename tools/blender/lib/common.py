"""Shared procedural sculpting, vertex-AO baking, box-UV, and GLB export library for Vesper Tide.

Runs cleanly under headless `blender --background --python ...` without relying on
viewport-context `bpy.ops` operators (geometry, UVs, AO, and joins are pure `bmesh`/data).
"""

import math
import os
import random
import bpy
import bmesh
from mathutils import Matrix, Vector, Euler

CANONICAL_MATS = {
    "stone_gothic": ((0.27, 0.29, 0.35, 1.0), 0.02, 0.85, (0.0, 0.0, 0.0), 0.0),
    "stone_moss": ((0.20, 0.27, 0.25, 1.0), 0.00, 0.88, (0.0, 0.0, 0.0), 0.0),
    "stone_wet": ((0.14, 0.16, 0.22, 1.0), 0.05, 0.34, (0.0, 0.0, 0.0), 0.0),
    "stone_carved": ((0.35, 0.37, 0.44, 1.0), 0.02, 0.78, (0.0, 0.0, 0.0), 0.0),
    "stone_cracked": ((0.30, 0.26, 0.28, 1.0), 0.04, 0.80, (0.14, 0.48, 0.90), 0.75),
    "stone_fracture_inner": ((0.49, 0.53, 0.59, 1.0), 0.00, 0.94, (0.0, 0.0, 0.0), 0.0),
    "wood_splinter_inner": ((0.61, 0.48, 0.32, 1.0), 0.00, 0.88, (0.0, 0.0, 0.0), 0.0),
    "bronze_inner": ((0.77, 0.60, 0.32, 1.0), 0.82, 0.38, (0.0, 0.0, 0.0), 0.0),
    "chainmail_dark": ((0.17, 0.19, 0.24, 1.0), 0.85, 0.42, (0.0, 0.0, 0.0), 0.0),
    "sword_rune": ((0.22, 0.82, 1.00, 1.0), 0.20, 0.22, (0.24, 0.82, 1.00), 1.8),
    "marble_pale": ((0.64, 0.67, 0.72, 1.0), 0.02, 0.44, (0.0, 0.0, 0.0), 0.0),
    "basalt_dark": ((0.11, 0.12, 0.16, 1.0), 0.06, 0.76, (0.0, 0.0, 0.0), 0.0),
    "iron_forged": ((0.15, 0.16, 0.20, 1.0), 0.88, 0.44, (0.0, 0.0, 0.0), 0.0),
    "bronze_gilt": ((0.60, 0.46, 0.22, 1.0), 0.90, 0.34, (0.0, 0.0, 0.0), 0.0),
    "armor_silver": ((0.76, 0.80, 0.87, 1.0), 0.92, 0.25, (0.0, 0.0, 0.0), 0.0),
    "armor_dark": ((0.18, 0.21, 0.27, 1.0), 0.84, 0.38, (0.0, 0.0, 0.0), 0.0),
    "armor_gold": ((0.88, 0.70, 0.28, 1.0), 0.94, 0.24, (0.0, 0.0, 0.0), 0.0),
    "cloth_crimson": ((0.58, 0.08, 0.12, 1.0), 0.02, 0.82, (0.0, 0.0, 0.0), 0.0),
    "cloth_wraith": ((0.12, 0.16, 0.28, 1.0), 0.04, 0.75, (0.05, 0.18, 0.38), 0.42),
    "wood_wet": ((0.22, 0.15, 0.10, 1.0), 0.00, 0.64, (0.0, 0.0, 0.0), 0.0),
    "flame_blue": ((0.26, 0.80, 1.00, 1.0), 0.00, 0.30, (0.24, 0.78, 1.00), 3.2),
    "flame_gold": ((1.00, 0.70, 0.24, 1.0), 0.00, 0.30, (1.00, 0.64, 0.18), 2.8),
    "glass_rose": ((0.24, 0.62, 0.98, 1.0), 0.08, 0.12, (0.25, 0.65, 1.00), 2.6),
    "crystal_tide": ((0.20, 0.88, 1.00, 1.0), 0.15, 0.14, (0.20, 0.85, 1.00), 2.4),
    "eye_glow": ((0.50, 0.94, 1.00, 1.0), 0.00, 0.20, (0.50, 0.94, 1.00), 3.6),
}


def reset_scene():
    """Remove all objects, meshes, materials, and orphaned data blocks."""
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for mesh in list(bpy.data.meshes):
        bpy.data.meshes.remove(mesh, do_unlink=True)
    for mat in list(bpy.data.materials):
        bpy.data.materials.remove(mat, do_unlink=True)
    for img in list(bpy.data.images):
        bpy.data.images.remove(img, do_unlink=True)


def get_mat(name):
    """Return existing or newly created canonical Principled BSDF material."""
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    base_color, metallic, roughness, emission, emission_strength = CANONICAL_MATS.get(
        name, ((0.5, 0.5, 0.5, 1.0), 0.0, 0.7, (0.0, 0.0, 0.0), 0.0)
    )
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = base_color
        bsdf.inputs["Metallic"].default_value = metallic
        bsdf.inputs["Roughness"].default_value = roughness
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
            bsdf.inputs["Emission Strength"].default_value = emission_strength
        elif "Emission" in bsdf.inputs:
            bsdf.inputs["Emission"].default_value = (*emission, 1.0)
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def create_empty(name, location=(0.0, 0.0, 0.0), rotation=(0.0, 0.0, 0.0), parent=None):
    obj = bpy.data.objects.new(name, None)
    obj.empty_display_type = "PLAIN_AXES"
    obj.empty_display_size = 0.12
    obj.location = Vector(location)
    obj.rotation_euler = Euler(rotation, "XYZ")
    bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def create_mesh_object(name, bm, mat_names=None, location=(0.0, 0.0, 0.0), parent=None):
    mesh = bpy.data.meshes.new(name + "_mesh")
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = Vector(location)
    bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent

    if mat_names:
        if isinstance(mat_names, str):
            mat_names = [mat_names]
        for mname in mat_names:
            obj.data.materials.append(get_mat(mname))
    return obj


def apply_bevel_and_modifiers(obj, bevel_width=0.015, segments=2, angle_deg=32.0):
    """Apply bevel modifier cleanly via evaluated depsgraph (safe headless)."""
    if obj.type != "MESH" or len(obj.data.polygons) == 0:
        return
    if bevel_width > 0:
        mod = obj.modifiers.new(name="Bevel", type="BEVEL")
        mod.width = bevel_width
        mod.segments = segments
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(angle_deg)
        mod.harden_normals = False
        mod.clamp_overlap = True

    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_obj = obj.evaluated_get(depsgraph)
    new_mesh = bpy.data.meshes.new_from_object(eval_obj, preserve_all_data_layers=True, depsgraph=depsgraph)
    old_mesh = obj.data
    obj.modifiers.clear()
    obj.data = new_mesh
    if old_mesh.users == 0:
        bpy.data.meshes.remove(old_mesh)


def apply_smooth_with_creases(obj, smooth_deg=44.0):
    """Split sharp edges above smooth_deg and smooth-shade faces cleanly in Blender 4.x."""
    if obj.type != "MESH" or len(obj.data.polygons) == 0:
        return
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.normal_update()
    thresh = math.radians(smooth_deg)
    sharp = []
    for e in bm.edges:
        if len(e.link_faces) == 2:
            ang = e.link_faces[0].normal.angle(e.link_faces[1].normal, 0.0)
            if ang > thresh:
                sharp.append(e)
    if sharp:
        bmesh.ops.split_edges(bm, edges=sharp)
    for f in bm.faces:
        f.smooth = True
    bm.normal_update()
    bm.to_mesh(obj.data)
    bm.free()


def smart_box_uv(obj, scale=0.45):
    """Triplanar cubic UV projection directly in bmesh (zero bpy.ops required)."""
    if obj.type != "MESH" or len(obj.data.polygons) == 0:
        return
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            v = loop.vert.co
            if az >= ax and az >= ay:
                u, w = v.x * scale, v.y * scale
            elif ax >= ay and ax >= az:
                u, w = v.y * scale, v.z * scale
            else:
                u, w = v.x * scale, v.z * scale
            loop[uv_layer].uv = (u, w)
    bm.to_mesh(obj.data)
    bm.free()


def bake_vertex_ao(obj, floor_boost=True, min_z_world=None):
    """Bake sculptural geometric crevice AO & height wetness gradient into active color attribute."""
    if obj.type != "MESH" or len(obj.data.polygons) == 0:
        return
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.normal_update()

    zs = [v.co.z for v in bm.verts]
    z0 = min_z_world if min_z_world is not None else (min(zs) if zs else 0.0)
    z_span = max(0.25, (max(zs) - z0) if zs else 1.0)

    vert_ao = {}
    for v in bm.verts:
        neighbors = []
        for e in v.link_edges:
            ov = e.other_vert(v)
            d = ov.co - v.co
            ln = d.length
            if ln > 1e-5:
                neighbors.append(d / ln)
        concavity = 0.0
        if neighbors:
            avg_dir = sum(neighbors, Vector((0.0, 0.0, 0.0))) / len(neighbors)
            concavity = max(-0.5, min(0.8, avg_dir.dot(v.normal)))
        # Concave joints have avg neighbor pointing along normal -> darken!
        ao = 1.0 - max(0.0, concavity) * 0.46
        # Boost slightly on ridges
        ao += max(0.0, -concavity) * 0.08
        if floor_boost:
            h_norm = max(0.0, min(1.0, (v.co.z - z0) / min(1.4, z_span)))
            # Damp waterline near base darkens slightly
            ao *= 0.72 + 0.28 * (h_norm ** 0.7)
        ao = max(0.42, min(1.0, ao))
        vert_ao[v.index] = ao

    bm.to_mesh(obj.data)
    bm.free()

    mesh = obj.data
    while len(mesh.color_attributes) > 0:
        mesh.color_attributes.remove(mesh.color_attributes[0])
    col_attr = mesh.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
    mesh.color_attributes.active_color = col_attr

    for poly in mesh.polygons:
        for loop_idx in poly.loop_indices:
            v_idx = mesh.loops[loop_idx].vertex_index
            c = vert_ao.get(v_idx, 0.9)
            col_attr.data[loop_idx].color = (c, c, c, 1.0)


def join_objects(objs, name="Merged"):
    """Join multiple mesh objects into one object while preserving material slots."""
    objs = [o for o in objs if o is not None and o.type == "MESH"]
    if not objs:
        raise ValueError("join_objects called with empty object list")
    if len(objs) == 1:
        objs[0].name = name
        return objs[0]

    mat_list = []
    mat_index_map = {}

    def register_mat(m):
        if m is None:
            return 0
        if m.name not in mat_index_map:
            mat_index_map[m.name] = len(mat_list)
            mat_list.append(m)
        return mat_index_map[m.name]

    merged_bm = bmesh.new()
    for obj in objs:
        local_mats = list(obj.data.materials)
        slot_remap = {}
        for idx, m in enumerate(local_mats):
            slot_remap[idx] = register_mat(m)
        if not local_mats:
            slot_remap[0] = register_mat(get_mat("stone_gothic"))

        bm = bmesh.new()
        bm.from_mesh(obj.data)
        xform = obj.matrix_world.copy()
        bmesh.ops.transform(bm, matrix=xform, verts=bm.verts)

        vert_map = {}
        for v in bm.verts:
            vert_map[v.index] = merged_bm.verts.new(v.co)
        for f in bm.faces:
            try:
                nf = merged_bm.faces.new([vert_map[v.index] for v in f.verts])
                nf.material_index = slot_remap.get(f.material_index, 0)
                nf.smooth = f.smooth
            except ValueError:
                pass
        bm.free()

    for obj in objs:
        bpy.data.objects.remove(obj, do_unlink=True)

    mesh = bpy.data.meshes.new(name + "_mesh")
    merged_bm.normal_update()
    merged_bm.to_mesh(mesh)
    merged_bm.free()

    for m in mat_list:
        mesh.materials.append(m)

    out = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(out)
    return out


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


def ground_and_export(
    objs,
    out_path,
    center_xy=False,
    preserve_hierarchy=False,
    smooth_deg=44.0,
    uv_scale=0.45,
    floor_boost=True,
    ground=True,
):
    """Prepare UVs, smooth creases, bake vertex AO, ground min-Z to 0, and export GLB."""
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    if not isinstance(objs, (list, tuple)):
        objs = [objs]

    if not preserve_hierarchy:
        obj = join_objects(objs, name=os.path.splitext(os.path.basename(out_path))[0])
        verts = obj.data.vertices
        if len(verts) > 0:
            xs = [v.co.x for v in verts]
            ys = [v.co.y for v in verts]
            zs = [v.co.z for v in verts]
            dx = -(min(xs) + max(xs)) * 0.5 if center_xy else 0.0
            dy = -(min(ys) + max(ys)) * 0.5 if center_xy else 0.0
            dz = -min(zs) if ground else 0.0
            if abs(dx) > 1e-6 or abs(dy) > 1e-6 or abs(dz) > 1e-6:
                for v in verts:
                    v.co.x += dx
                    v.co.y += dy
                    v.co.z += dz
                obj.data.update()
        apply_smooth_with_creases(obj, smooth_deg=smooth_deg)
        smart_box_uv(obj, scale=uv_scale)
        bake_vertex_ao(obj, floor_boost=floor_boost)
        _select_only([obj])
    else:
        all_objs = _collect_hierarchy(objs)
        for o in all_objs:
            if o.type == "MESH":
                apply_smooth_with_creases(o, smooth_deg=smooth_deg)
                smart_box_uv(o, scale=uv_scale)
                bake_vertex_ao(o, floor_boost=False)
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
        export_hierarchy_flatten_bones=False,
    )


# ---------------------------------------------------------------------------
# Sculpting Primitives (pure bmesh)
# ---------------------------------------------------------------------------


def add_box(bm, sx, sy, sz, cx=0.0, cy=0.0, cz=0.0, mat_idx=0, rot_euler=None):
    ret = bmesh.ops.create_cube(bm, size=1.0)
    verts = ret["verts"]
    mat = Matrix.Translation((cx, cy, cz))
    if rot_euler is not None:
        mat = mat @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    mat = mat @ Matrix.Diagonal((sx, sy, sz, 1.0))
    bmesh.ops.transform(bm, matrix=mat, verts=verts)
    vert_set = set(verts)
    for f in bm.faces:
        if all(v in vert_set for v in f.verts):
            f.material_index = mat_idx
    return verts


def add_cylinder(bm, r1, r2, h, segs=16, cx=0.0, cy=0.0, cz=0.0, mat_idx=0, rot_euler=None, cap_ends=True):
    ret = bmesh.ops.create_cone(
        bm, cap_ends=cap_ends, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=h
    )
    verts = ret["verts"]
    mat = Matrix.Translation((cx, cy, cz))
    if rot_euler is not None:
        mat = mat @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=mat, verts=verts)
    vert_set = set(verts)
    for f in bm.faces:
        if all(v in vert_set for v in f.verts):
            f.material_index = mat_idx
    return verts


def add_sphere(bm, rx, ry, rz, segs=16, rings=10, cx=0.0, cy=0.0, cz=0.0, mat_idx=0, rot_euler=None):
    ret = bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0)
    verts = ret["verts"]
    mat = Matrix.Translation((cx, cy, cz))
    if rot_euler is not None:
        mat = mat @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    mat = mat @ Matrix.Diagonal((rx, ry, rz, 1.0))
    bmesh.ops.transform(bm, matrix=mat, verts=verts)
    vert_set = set(verts)
    for f in bm.faces:
        if all(v in vert_set for v in f.verts):
            f.material_index = mat_idx
    return verts


def add_lathe(bm, profile_rz, segs=20, cx=0.0, cy=0.0, cz=0.0, mat_idx=0, close_top=False, close_bottom=False, rot_euler=None):
    """Build surface of revolution around Z from [(radius, z), ...] bottom-to-top."""
    rings = []
    for r, z in profile_rz:
        ring = []
        r_safe = max(1e-4, r)
        for i in range(segs):
            a = 2.0 * math.pi * i / segs
            v = bm.verts.new((r_safe * math.cos(a), r_safe * math.sin(a), z))
            ring.append(v)
        rings.append(ring)

    new_verts = [v for ring in rings for v in ring]
    for r_i in range(len(rings) - 1):
        r0 = rings[r_i]
        r1 = rings[r_i + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            f.material_index = mat_idx
    if close_bottom and len(rings) > 0:
        f = bm.faces.new(list(reversed(rings[0])))
        f.material_index = mat_idx
    if close_top and len(rings) > 0:
        f = bm.faces.new(rings[-1])
        f.material_index = mat_idx

    mat = Matrix.Translation((cx, cy, cz))
    if rot_euler is not None:
        mat = mat @ Euler(rot_euler, "XYZ").to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=mat, verts=new_verts)
    return new_verts


def add_extruded_strip(bm, points_xz, depth_y, cy=0.0, mat_idx=0):
    """Extrude a closed 2D polygon in XZ along Y from cy - depth_y/2 to cy + depth_y/2."""
    n = len(points_xz)
    front = [bm.verts.new((x, cy - depth_y * 0.5, z)) for x, z in points_xz]
    back = [bm.verts.new((x, cy + depth_y * 0.5, z)) for x, z in points_xz]
    f_front = bm.faces.new(front)
    f_front.material_index = mat_idx
    f_back = bm.faces.new(list(reversed(back)))
    f_back.material_index = mat_idx
    for i in range(n):
        j = (i + 1) % n
        f = bm.faces.new((front[i], back[i], back[j], front[j]))
        f.material_index = mat_idx
    return front + back


def add_pointed_arch(bm, half_span, spring_z, apex_z, rib_w, depth_y, segs=9, cx=0.0, cy=0.0, mat_idx=0):
    """Sculpt a Gothic pointed lancet arch rib spanning [-half_span, +half_span] in X."""
    verts_created = []
    for side in (-1, 1):
        # Arc from outer spring point up to central pointed apex
        pts_in = []
        pts_out = []
        for i in range(segs + 1):
            t = i / segs
            # Pointed Gothic curve: quadratic blend upward to apex
            x_in = side * half_span * (1.0 - t) ** 1.15
            z_in = spring_z + (apex_z - spring_z) * math.sin(t * math.pi * 0.5) ** 0.92
            nx = side * math.cos(t * math.pi * 0.42)
            nz = math.sin(t * math.pi * 0.42)
            x_out = x_in + nx * rib_w
            z_out = z_in + nz * rib_w
            pts_in.append((cx + x_in, z_in))
            pts_out.append((cx + x_out, z_out))
        poly = pts_in + list(reversed(pts_out))
        verts_created.extend(add_extruded_strip(bm, poly, depth_y, cy=cy, mat_idx=mat_idx))
    return verts_created


def add_fluted_column(bm, radius, height, flutes=12, segs=24, cx=0.0, cy=0.0, cz=0.0, mat_idx=0):
    """Build a fluted Gothic shaft from cz to cz + height."""
    rings = []
    steps_z = 4
    for zi in range(steps_z + 1):
        tz = zi / steps_z
        z = cz + tz * height
        taper = 1.0 - 0.07 * tz
        ring = []
        for s in range(segs):
            a = 2.0 * math.pi * s / segs
            flute = 0.08 * abs(math.sin(a * flutes * 0.5)) if 0.08 < tz < 0.92 else 0.0
            r = radius * taper * (1.0 - flute)
            ring.append(bm.verts.new((cx + r * math.cos(a), cy + r * math.sin(a), z)))
        rings.append(ring)

    for zi in range(steps_z):
        r0, r1 = rings[zi], rings[zi + 1]
        for s in range(segs):
            sn = (s + 1) % segs
            f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
            f.material_index = mat_idx
    bm.faces.new(list(reversed(rings[0]))).material_index = mat_idx
    bm.faces.new(rings[-1]).material_index = mat_idx
    return [v for r in rings for v in r]


def add_fractured_rock(bm, rx, ry, rz, seed=1, subdivs=2, cx=0.0, cy=0.0, cz=0.0, mat_idx=0, sharp=0.28):
    """Build angular fractured masonry chunk or sea-stack rock via displaced icosphere."""
    rng = random.Random(seed)
    ret = bmesh.ops.create_icosphere(bm, subdivisions=subdivs, radius=1.0)
    verts = ret["verts"]
    angles = [(rng.uniform(1.5, 4.5), rng.uniform(0, 6.28)) for _ in range(3)]
    for v in verts:
        p = v.co
        disp = 1.0
        for freq, phase in angles:
            disp += sharp * 0.45 * math.sin(p.x * freq + phase) * math.cos(p.y * freq - phase)
            disp += sharp * 0.35 * math.cos(p.z * freq * 1.3 + phase)
        # Flatten angular cleavage planes
        if p.z < -0.55:
            p.z *= 0.65
        v.co = Vector((cx + p.x * rx * disp, cy + p.y * ry * disp, cz + p.z * rz * disp))
    vert_set = set(verts)
    for f in bm.faces:
        if all(v in vert_set for v in f.verts):
            f.material_index = mat_idx
            f.smooth = False
    return verts


def add_curved_wing(bm, span=2.4, height=3.2, side=1, cx=0.0, cy=0.0, cz=0.0, mat_idx=0):
    """Sculpt layered curved angel wing feathers arching down/back in dramatic silhouette."""
    verts_all = []
    # Main shoulder arch beam
    feather_count = 9
    for i in range(feather_count):
        t = i / (feather_count - 1)
        fx = cx + side * (0.28 + t * span * 0.85)
        fy = cy - 0.15 - math.sin(t * math.pi * 0.75) * 0.65
        fz = cz + 0.55 - (t ** 1.35) * height * 0.72
        fw = 0.24 - 0.08 * t
        fh = height * (0.46 - 0.18 * t)
        ft = 0.085
        roll = side * (0.22 + 0.55 * t)
        pitch = 0.25 + 0.22 * t
        verts_all.extend(
            add_box(bm, fw, ft, fh, cx=fx, cy=fy, cz=fz - fh * 0.42, mat_idx=mat_idx, rot_euler=(pitch, roll, side * 0.18))
        )
    # Upper pinion ridge
    verts_all.extend(
        add_box(
            bm,
            span * 0.85,
            0.18,
            0.24,
            cx=cx + side * span * 0.42,
            cy=cy - 0.32,
            cz=cz + 0.38,
            mat_idx=mat_idx,
            rot_euler=(0.15, side * -0.45, side * 0.25),
        )
    )
    return verts_all
