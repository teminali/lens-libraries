"""
Lens Blender 5.1 Headless Asset & Character Forge.

Usage:
  blender --background --python blender_forge.py -- mannequin --style manny|quinn|training --out path/to/out.glb
  blender --background --python blender_forge.py -- optimize --in raw.glb --out game.glb [--height 1.8] [--max-tris 35000]
  blender --background --python blender_forge.py -- pack-gltf --in file.gltf --out file.glb
  blender --background --python blender_forge.py -- image-relief --image ref.jpg --out scene.glb [--mode prop|terrain|backdrop] [--size 12] [--depth 2.5]
"""
import bpy
import bmesh
import math
import os
import sys
from mathutils import Vector, Euler, Matrix


def parse_args():
    argv = sys.argv
    if "--" not in argv:
        return "mannequin", {}
    args = argv[argv.index("--") + 1:]
    cmd = args[0] if args else "mannequin"
    opts = {}
    i = 1
    while i < len(args):
        if args[i].startswith("--"):
            key = args[i][2:]
            if i + 1 < len(args) and not args[i + 1].startswith("--"):
                opts[key] = args[i + 1]
                i += 2
            else:
                opts[key] = True
                i += 1
        else:
            i += 1
    return cmd, opts


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_pbr_mat(name, base_color, metallic=0.0, roughness=0.4, coat=0.0, coat_rough=0.1, emission=None, emission_strength=0.0):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*base_color, 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = coat_rough
    if emission is not None and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_sculpted_part(name, kind, loc, scale, rot=(0, 0, 0), mat=None, bevel=0.008, subdiv=2, segments=24):
    mesh = bpy.data.meshes.new(name + "_mesh")
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm = bmesh.new()
    if kind == "capsule":
        # Smooth anatomical tapered capsule along Z
        bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=16, radius=1.0)
        for v in bm.verts:
            if v.co.z > 0:
                v.co.z = v.co.z * 0.45 + 0.55
            else:
                v.co.z = v.co.z * 0.45 - 0.55
    elif kind == "taper":
        # Tapered anatomical limb segment (wider at top +Z, slimmer at bottom -Z)
        bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=18, radius=1.0)
        for v in bm.verts:
            t = (v.co.z + 1.0) * 0.5  # 0 bottom .. 1 top
            rad = 0.72 + 0.36 * math.sin(t * math.pi * 0.72 + 0.25)
            v.co.x *= rad
            v.co.y *= rad * 0.94
            v.co.z *= 1.0
    elif kind == "chest":
        # Sculpted UE5 anatomical pectoral/ribcage armor plate
        bmesh.ops.create_uvsphere(bm, u_segments=28, v_segments=20, radius=1.0)
        for v in bm.verts:
            z = v.co.z
            # Broad shoulders at top, athletic V-taper toward waist
            w = 0.80 + 0.34 * max(0.0, z + 0.3)
            # Subtle sternum recess + defined pectoral shelf in front (-Y is forward in Blender -> +Z/Y)
            v.co.x *= w
            if v.co.y < 0:
                pec = math.exp(-((z - 0.28) * 2.8) ** 2) * math.exp(-((abs(v.co.x) - 0.42) * 2.6) ** 2)
                sternum = math.exp(-(v.co.x * 5.0) ** 2) * math.exp(-((z - 0.25) * 2.5) ** 2)
                v.co.y -= pec * 0.16
                v.co.y += sternum * 0.08
            else:
                # Scapula contour on back
                scap = math.exp(-((z - 0.25) * 2.4) ** 2) * math.exp(-((abs(v.co.x) - 0.4) * 2.5) ** 2)
                v.co.y += scap * 0.1
    elif kind == "head":
        # Sleek UE5 mannequin helmeted head with jawline & subtle visor plane
        bmesh.ops.create_uvsphere(bm, u_segments=28, v_segments=20, radius=1.0)
        for v in bm.verts:
            if v.co.z < 0:
                t = -v.co.z
                v.co.x *= (1.0 - 0.28 * t)
                v.co.y *= (1.0 - 0.15 * t)
                if v.co.y < 0:
                    v.co.y -= 0.08 * t * (1.0 - t)  # chin definition
            if v.co.y < -0.55 and -0.35 < v.co.z < 0.45:
                v.co.y = v.co.y * 0.92 - 0.04  # crisp faceplate plane
    elif kind == "shoe":
        bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts:
            if v.co.y < 0:  # toe box tapers smoothly
                v.co.x *= 0.82
                if v.co.z > 0:
                    v.co.z *= 0.62
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.22, segments=3, affect='EDGES', clamp_overlap=True)
    elif kind == "box":
        bmesh.ops.create_cube(bm, size=1.0)
        if bevel > 0:
            bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=3, affect='EDGES', clamp_overlap=True)
    else:
        bmesh.ops.create_uvsphere(bm, u_segments=segments, v_segments=14, radius=1.0)

    bm.to_mesh(mesh)
    bm.free()

    # Smooth shading on all polygons
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    obj.location = Vector(loc)
    obj.rotation_euler = Euler(rot, 'XYZ')
    obj.scale = Vector(scale)
    if mat:
        obj.data.materials.append(mat)
    if subdiv > 0 and kind not in ("sphere",):
        mod = obj.modifiers.new("Subsurf", 'SUBSURF')
        lvl = min(subdiv, 1)
        mod.levels = lvl
        mod.render_levels = lvl
    return obj


def build_ue5_mannequin(style="manny", out_path="ue5_manny.glb", opts=None):
    """
    Generates an Unreal Engine 5-inspired articulated humanoid mannequin (Manny / Quinn / Training)
    with hard-surface anatomical armor plates, recessed dark mechanical joints, emissive chest core,
    and a clean standard humanoid skeleton compatible with lens-graphics model.js + traversal.js.
    Faces -Y in Blender (which glTF exports as +Z forward, +Y up, feet on y = 0).
    """
    opts = opts or {}
    clear_scene()
    fem = 1.0 if style == "quinn" else 0.0
    training = (style == "training")

    def parse_hex(h, default):
        if not h:
            return default
        s = str(h).strip().lstrip("#")
        if len(s) != 6:
            return default
        return tuple(((int(s[i:i+2], 16) / 255.0) ** 2.2) for i in (0, 2, 4))

    if style == "manny":
        shell_mat = make_pbr_mat("ArmorShell", parse_hex(opts.get("primary-hex"), (0.56, 0.59, 0.63)), metallic=float(opts.get("metallic", 0.82)), roughness=0.26, coat=0.35, coat_rough=0.1)
        accent_mat = make_pbr_mat("ArmorTrim", parse_hex(opts.get("secondary-hex"), (0.20, 0.22, 0.25)), metallic=0.72, roughness=0.34)
        joint_mat = make_pbr_mat("MechJoint", (0.06, 0.065, 0.075), metallic=0.45, roughness=0.42)
        core_col = parse_hex(opts.get("accent-hex"), (0.18, 0.88, 1.0))
        core_mat = make_pbr_mat("CoreGlow", core_col, metallic=0.0, roughness=0.1, emission=core_col, emission_strength=4.5)
    elif style == "quinn":
        shell_mat = make_pbr_mat("ArmorShell", parse_hex(opts.get("primary-hex"), (0.86, 0.87, 0.90)), metallic=float(opts.get("metallic", 0.15)), roughness=0.24, coat=0.65, coat_rough=0.08)
        accent_mat = make_pbr_mat("ArmorTrim", parse_hex(opts.get("secondary-hex"), (0.28, 0.30, 0.35)), metallic=0.6, roughness=0.32)
        joint_mat = make_pbr_mat("MechJoint", (0.08, 0.085, 0.10), metallic=0.4, roughness=0.45)
        core_col = parse_hex(opts.get("accent-hex"), (0.25, 0.85, 1.0))
        core_mat = make_pbr_mat("CoreGlow", core_col, metallic=0.0, roughness=0.1, emission=core_col, emission_strength=4.0)
    else:  # UE5 Game Animation Sample Orange Training Mannequin or custom-paletted character
        c1 = parse_hex(opts.get("primary-hex"), (0.86, 0.44, 0.18))
        c2 = parse_hex(opts.get("secondary-hex"), (c1[0] * 0.72, c1[1] * 0.72, c1[2] * 0.72))
        c3 = parse_hex(opts.get("accent-hex"), (c1[0] * 0.55, c1[1] * 0.55, c1[2] * 0.55))
        shell_mat = make_pbr_mat("TrainingShell", c1, metallic=float(opts.get("metallic", 0.04)), roughness=0.36, coat=0.22, coat_rough=0.18)
        accent_mat = make_pbr_mat("TrainingTrim", c2, metallic=0.05, roughness=0.42)
        joint_mat = make_pbr_mat("TrainingJoint", c3, metallic=0.08, roughness=0.38)
        core_mat = make_pbr_mat("TrainingCore", c1, metallic=0.05, roughness=0.36)

    # Height & proportions in Blender Z-up metres (1.80 m Manny/Training, 1.72 m Quinn)
    H = 1.72 if fem else 1.80
    S = H / 1.80
    sh_x = (0.185 if fem else 0.212) * S
    hip_x = (0.104 if fem else 0.098) * S

    # Key joint heights (Z-up in Blender, -Y forward)
    z_foot = 0.085 * S
    z_knee = 0.50 * S
    z_hip = 0.94 * S
    z_spine = 1.07 * S
    z_chest = 1.24 * S
    z_neck = 1.48 * S
    z_head = 1.59 * S
    z_sh = 1.43 * S
    # T-pose arms horizontal (matches universal_mocap.glb / Mixamo bind pose for 1:1 clip retargeting)
    arm_u = 0.29 * S
    arm_l = 0.26 * S
    arm_ang = math.radians(84)
    ex = sh_x + math.sin(arm_ang) * arm_u
    ez = z_sh - math.cos(arm_ang) * arm_u
    wx = ex + math.sin(arm_ang * 1.02) * arm_l
    wz = ez - math.cos(arm_ang * 1.02) * arm_l

    # 1. Create Armature (standard names for lens-graphics model.js + animator.js)
    arm_data = bpy.data.armatures.new("MannequinRig")
    arm_obj = bpy.data.objects.new("Armature", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode='EDIT')
    eb = arm_data.edit_bones

    def add_bone(name, head, tail, parent=None):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        if parent:
            b.parent = eb[parent]
        return b

    add_bone("hips", (0, 0, z_hip), (0, 0, z_spine))
    add_bone("spine", (0, 0, z_spine), (0, 0, z_chest), "hips")
    add_bone("chest", (0, 0, z_chest), (0, 0, z_neck), "spine")
    add_bone("neck", (0, 0, z_neck), (0, 0, z_head), "chest")
    add_bone("head", (0, 0, z_head), (0, 0, H), "neck")

    for side_s, tag in ((1, "L"), (-1, "R")):  # In Blender -Y forward, +X is character's LEFT? Wait: facing -Y, right is +X, left is -X!
        # Let's check: facing -Y, up is +Z => right = fwd x up = (0,-1,0) x (0,0,1) = (-1, 0, 0)? Wait:
        # (0,-1,0) x (0,0,1) = (-1*1 - 0, 0 - 0, 0 - 0) = (-1, 0, 0)!
        # So when facing -Y in Blender, character's LEFT is +X (and in glTF +Z forward, +X is character's LEFT)!
        # Let's double check: glTF converts Blender (x, y, z) -> (x, z, -y).
        # Blender -Y becomes glTF +Z (forward), Blender +Z becomes glTF +Y (up), Blender +X stays glTF +X!
        # Facing +Z with +Y up: Left = +X, Right = -X! Perfect!
        sx = side_s
        add_bone(f"shoulder{tag}", (0.04 * sx * S, 0, z_sh + 0.01 * S), (sh_x * sx, 0.01 * S, z_sh), "chest")
        add_bone(f"upperArm{tag}", (sh_x * sx, 0.01 * S, z_sh), (ex * sx, 0.02 * S, ez), f"shoulder{tag}")
        add_bone(f"lowerArm{tag}", (ex * sx, 0.02 * S, ez), (wx * sx, -0.01 * S, wz), f"upperArm{tag}")
        add_bone(f"hand{tag}", (wx * sx, -0.01 * S, wz), ((wx + 0.04) * sx, -0.02 * S, wz - 0.14 * S), f"lowerArm{tag}")

        add_bone(f"thigh{tag}", (hip_x * sx, 0, z_hip - 0.02 * S), (hip_x * sx, -0.015 * S, z_knee), "hips")
        add_bone(f"shin{tag}", (hip_x * sx, -0.015 * S, z_knee), (hip_x * sx, 0.01 * S, z_foot), f"thigh{tag}")
        add_bone(f"foot{tag}", (hip_x * sx, 0.01 * S, z_foot), (hip_x * sx, -0.11 * S, 0.028 * S), f"shin{tag}")
        add_bone(f"toe{tag}", (hip_x * sx, -0.11 * S, 0.028 * S), (hip_x * sx, -0.19 * S, 0.025 * S), f"foot{tag}")

    bpy.ops.object.mode_set(mode='OBJECT')

    # 2. Build articulated hard-surface parts bound cleanly to each bone
    parts = []

    def bind(obj, bone_name):
        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.convert(target='MESH')
        vg = obj.vertex_groups.new(name=bone_name)
        vg.add(range(len(obj.data.vertices)), 1.0, 'REPLACE')
        parts.append(obj)
        return obj

    # Pelvis & Waist (overlapping cleanly so deep torso bends never leave an air gap)
    bind(add_sculpted_part("Pelvis", "taper", (0, 0, z_hip + 0.015 * S), (0.148 * S, 0.105 * S, 0.105 * S), mat=shell_mat, subdiv=2), "hips")
    bind(add_sculpted_part("BeltTrim", "capsule", (0, 0, z_hip + 0.085 * S), (0.138 * S, 0.098 * S, 0.042 * S), mat=accent_mat, subdiv=1), "hips")
    # Abdomen / Spine (tall overlapping core between hips and chest)
    bind(add_sculpted_part("Abdomen", "taper", (0, 0.005 * S, (z_spine + z_chest) * 0.5 + 0.01 * S), ((0.132 - 0.012 * fem) * S, 0.098 * S, 0.145 * S), mat=joint_mat if not training else accent_mat, subdiv=2), "spine")
    bind(add_sculpted_part("AbPlate", "box", (0, -0.068 * S, (z_spine + z_chest) * 0.5 + 0.01 * S), (0.138 * S, 0.042 * S, 0.13 * S), mat=shell_mat, bevel=0.18, subdiv=1), "spine")
    # Chest Cuirass + Glowing Reactor Core
    bind(add_sculpted_part("Chest", "chest", (0, 0.005 * S, (z_chest + z_neck) * 0.5 - 0.018 * S), ((0.172 - 0.018 * fem) * S, 0.118 * S, 0.168 * S), mat=shell_mat, subdiv=2), "chest")
    bind(add_sculpted_part("BackPackPlate", "box", (0, 0.102 * S, (z_chest + z_neck) * 0.5 + 0.01 * S), (0.185 * S, 0.048 * S, 0.185 * S), mat=accent_mat, bevel=0.18, subdiv=1), "chest")
    if not training:
        bind(add_sculpted_part("CoreRim", "sphere", (0, -0.116 * S, z_chest + 0.125 * S), (0.042 * S, 0.016 * S, 0.042 * S), mat=joint_mat, subdiv=0), "chest")
        bind(add_sculpted_part("CoreLight", "sphere", (0, -0.125 * S, z_chest + 0.125 * S), (0.028 * S, 0.012 * S, 0.028 * S), mat=core_mat, subdiv=0), "chest")
    # Neck & Head
    bind(add_sculpted_part("Neck", "taper", (0, 0.005 * S, (z_neck + z_head) * 0.5), (0.056 * S, 0.058 * S, 0.078 * S), mat=joint_mat, subdiv=1), "neck")
    bind(add_sculpted_part("Collar", "sphere", (0, 0.005 * S, z_neck + 0.005 * S), (0.084 * S, 0.080 * S, 0.036 * S), mat=accent_mat, subdiv=1), "chest")
    bind(add_sculpted_part("Head", "head", (0, -0.005 * S, z_head + 0.092 * S), (0.088 * S, 0.104 * S, 0.118 * S), mat=shell_mat, subdiv=2), "head")
    if not training:
        # Subtle recessed helmet brow seam (flush, non-protruding)
        bind(add_sculpted_part("BrowSeam", "capsule", (0, -0.015 * S, z_head + 0.12 * S), (0.088 * S, 0.092 * S, 0.014 * S), mat=joint_mat, subdiv=0), "head")

    # Limbs (Left +X, Right -X)
    def aim_rot(a, b):
        d = (Vector(b) - Vector(a)).normalized()
        q = Vector((0, 0, -1)).rotation_difference(d)
        return q.to_euler()

    for sx, tag in ((1, "L"), (-1, "R")):
        # Shoulders & Arms
        sh_p = Vector((sh_x * sx, 0.01 * S, z_sh))
        el_p = Vector((ex * sx, 0.02 * S, ez))
        wr_p = Vector((wx * sx, -0.01 * S, wz))
        hd_p = Vector(((wx + 0.035) * sx, -0.02 * S, wz - 0.11 * S))

        bind(add_sculpted_part(f"ShJoint{tag}", "sphere", sh_p, (0.058 * S, 0.058 * S, 0.058 * S), mat=joint_mat, subdiv=0), f"upperArm{tag}")
        bind(add_sculpted_part(f"Pauldron{tag}", "taper", sh_p + Vector((0.016 * sx * S, 0, 0.018 * S)), (0.064 * S, 0.066 * S, 0.055 * S), rot=(0, -0.45 * sx, 0), mat=shell_mat, subdiv=2), f"upperArm{tag}")
        bind(add_sculpted_part(f"UpperArm{tag}", "taper", (sh_p + el_p) * 0.5, ((0.052 - 0.005 * fem) * S, 0.054 * S, (el_p - sh_p).length * 0.46), rot=aim_rot(sh_p, el_p), mat=shell_mat, subdiv=2), f"upperArm{tag}")
        bind(add_sculpted_part(f"ElbJoint{tag}", "sphere", el_p, (0.042 * S, 0.042 * S, 0.042 * S), mat=joint_mat, subdiv=0), f"lowerArm{tag}")
        bind(add_sculpted_part(f"LowerArm{tag}", "taper", (el_p + wr_p) * 0.5, ((0.043 - 0.004 * fem) * S, 0.045 * S, (wr_p - el_p).length * 0.46), rot=aim_rot(el_p, wr_p), mat=shell_mat, subdiv=2), f"lowerArm{tag}")
        bind(add_sculpted_part(f"WrJoint{tag}", "sphere", wr_p, (0.031 * S, 0.031 * S, 0.031 * S), mat=joint_mat, subdiv=0), f"hand{tag}")
        bind(add_sculpted_part(f"Hand{tag}", "box", (wr_p + hd_p) * 0.5, (0.036 * S, 0.072 * S, 0.115 * S), rot=aim_rot(wr_p, hd_p), mat=accent_mat, bevel=0.22, subdiv=1), f"hand{tag}")

        # Legs & Athletic Shoes
        hp_p = Vector((hip_x * sx, 0, z_hip - 0.02 * S))
        kn_p = Vector((hip_x * sx, -0.015 * S, z_knee))
        an_p = Vector((hip_x * sx, 0.01 * S, z_foot))

        bind(add_sculpted_part(f"HipJoint{tag}", "sphere", hp_p, (0.068 * S, 0.068 * S, 0.068 * S), mat=joint_mat, subdiv=0), f"thigh{tag}")
        bind(add_sculpted_part(f"Thigh{tag}", "taper", (hp_p + kn_p) * 0.5, ((0.082 + 0.004 * fem) * S, 0.088 * S, (kn_p - hp_p).length * 0.47), rot=aim_rot(hp_p, kn_p), mat=shell_mat, subdiv=2), f"thigh{tag}")
        bind(add_sculpted_part(f"KneeJoint{tag}", "sphere", kn_p, (0.056 * S, 0.056 * S, 0.056 * S), mat=joint_mat, subdiv=0), f"shin{tag}")
        bind(add_sculpted_part(f"KneeCap{tag}", "box", kn_p + Vector((0, -0.048 * S, 0.008 * S)), (0.068 * S, 0.03 * S, 0.072 * S), mat=accent_mat, bevel=0.25, subdiv=1), f"shin{tag}")
        bind(add_sculpted_part(f"Shin{tag}", "taper", (kn_p + an_p) * 0.5, (0.062 * S, 0.068 * S, (an_p - kn_p).length * 0.46), rot=aim_rot(kn_p, an_p), mat=shell_mat, subdiv=2), f"shin{tag}")
        bind(add_sculpted_part(f"AnkJoint{tag}", "sphere", an_p, (0.040 * S, 0.040 * S, 0.040 * S), mat=joint_mat, subdiv=0), f"foot{tag}")
        bind(add_sculpted_part(f"Foot{tag}", "shoe", (hip_x * sx, -0.052 * S, 0.042 * S), (0.095 * S, 0.235 * S, 0.082 * S), mat=shell_mat, subdiv=1), f"foot{tag}")
        bind(add_sculpted_part(f"Sole{tag}", "box", (hip_x * sx, -0.055 * S, 0.012 * S), (0.098 * S, 0.242 * S, 0.024 * S), mat=joint_mat, bevel=0.18, subdiv=0), f"foot{tag}")

    # 3. Join all parts into one clean skinned mesh attached to Armature
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    mesh_obj = bpy.context.active_object
    mesh_obj.name = f"UE5_{style.capitalize()}"
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Ensure feet rest cleanly on z = 0
    min_z = min((mesh_obj.matrix_world @ v.co).z for v in mesh_obj.data.vertices)
    if abs(min_z) > 1e-4:
        mesh_obj.location.z -= min_z
        arm_obj.location.z -= min_z
        bpy.ops.object.select_all(action='DESELECT')
        mesh_obj.select_set(True)
        arm_obj.select_set(True)
        bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)

    mesh_obj.parent = arm_obj
    mod = mesh_obj.modifiers.new("Armature", 'ARMATURE')
    mod.object = arm_obj

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format='GLB',
        use_selection=False,
        export_apply=False,
        export_skins=True,
        export_materials='EXPORT',
        export_normals=True,
        export_yup=True,
    )
    print(f"FORGE_OK mannequin={style} verts={len(mesh_obj.data.vertices)} tris={len(mesh_obj.data.polygons)} out={out_path}")


def optimize_asset(in_path, out_path, target_height=None, max_tris=35000):
    clear_scene()
    ext = os.path.splitext(in_path)[1].lower()
    if ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=in_path)
    elif ext == ".obj":
        bpy.ops.wm.obj_import(filepath=in_path)
    elif ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=in_path)
    else:
        raise ValueError(f"Unsupported format: {ext}")

    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    if not meshes:
        raise RuntimeError("No meshes found in input asset")

    # Compute world bounds
    min_v = Vector((1e9, 1e9, 1e9))
    max_v = Vector((-1e9, -1e9, -1e9))
    for m in meshes:
        for corner in m.bound_box:
            w = m.matrix_world @ Vector(corner)
            min_v.x = min(min_v.x, w.x); min_v.y = min(min_v.y, w.y); min_v.z = min(min_v.z, w.z)
            max_v.x = max(max_v.x, w.x); max_v.y = max(max_v.y, w.y); max_v.z = max(max_v.z, w.z)

    # Center horizontally and rest on Z=0
    roots = [o for o in bpy.context.scene.objects if o.parent is None]
    cx = (min_v.x + max_v.x) * 0.5
    cy = (min_v.y + max_v.y) * 0.5
    cur_h = max(1e-4, max_v.z - min_v.z)
    sc = (float(target_height) / cur_h) if target_height else 1.0
    for r in roots:
        r.location.x = (r.location.x - cx) * sc
        r.location.y = (r.location.y - cy) * sc
        r.location.z = (r.location.z - min_v.z) * sc
        r.scale *= sc

    # Decimate heavy non-skinned meshes if over budget
    total_tris = sum(len(m.data.polygons) for m in meshes)
    if max_tris and total_tris > int(max_tris):
        ratio = max(0.08, int(max_tris) / total_tris)
        for m in meshes:
            if any(mod.type == 'ARMATURE' for mod in m.modifiers):
                continue
            dec = m.modifiers.new("Decimate", 'DECIMATE')
            dec.ratio = ratio

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format='GLB',
        export_skins=True,
        export_animations=True,
        export_materials='EXPORT',
        export_normals=True,
        export_yup=True,
    )
    print(f"FORGE_OK optimize in={in_path} out={out_path} meshes={len(meshes)} height={cur_h*sc:.2f}m")


def pack_gltf(in_path, out_path):
    clear_scene()
    bpy.ops.import_scene.gltf(filepath=in_path)
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format='GLB',
        export_skins=True,
        export_animations=True,
        export_materials='EXPORT',
        export_yup=True,
    )
    print(f"FORGE_OK pack-gltf in={in_path} out={out_path} actions={len(bpy.data.actions)}")


def image_relief(image_path, out_path, mode="terrain", size=12.0, depth=2.2):
    """
    Offline local Image-to-3D geometry reconstruction in Blender 5.1:
    Converts a reference image into a UV-mapped, luminance/depth-displaced 3D relief mesh
    with PBR normal/roughness shading derived from the image itself.
    """
    clear_scene()
    img = bpy.data.images.load(os.path.abspath(image_path))
    w, h = img.size[0], img.size[1]
    aspect = (w / h) if h > 0 else 1.5
    sx = float(size) * aspect if mode != "terrain" else float(size)
    sy = float(size)

    res_x = 128
    res_y = max(64, int(128 / max(0.5, aspect))) if mode != "terrain" else 128
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=res_x, y_subdivisions=res_y, size=1.0)
    obj = bpy.context.active_object
    obj.name = f"Image3D_{mode}"
    obj.scale = (sx, sy, 1.0)
    if mode in ("prop", "backdrop"):
        obj.rotation_euler = (math.radians(90), 0, 0)
        obj.location.z = sy * 0.5
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)

    # Displace using image luminance
    tex = bpy.data.textures.new("RefHeight", type='IMAGE')
    tex.image = img
    disp = obj.modifiers.new("Displace", 'DISPLACE')
    disp.texture = tex
    disp.texture_coords = 'UV'
    disp.strength = float(depth)
    disp.mid_level = 0.35
    smooth = obj.modifiers.new("Smooth", 'SMOOTH')
    smooth.factor = 0.5
    smooth.iterations = 3
    bpy.ops.object.convert(target='MESH')
    obj.data.polygons.foreach_set("use_smooth", [True] * len(obj.data.polygons))

    # Material using the reference image for albedo + bump + roughness
    mat = bpy.data.materials.new("Image3DMat")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.image = img
    nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.35
    nt.links.new(tex_node.outputs["Color"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    bsdf.inputs["Roughness"].default_value = 0.72
    obj.data.materials.append(mat)

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format='GLB',
        export_materials='EXPORT',
        export_normals=True,
        export_yup=True,
    )
    print(f"FORGE_OK image-relief mode={mode} verts={len(obj.data.vertices)} out={out_path}")


if __name__ == "__main__":
    cmd, opts = parse_args()
    if cmd == "mannequin":
        build_ue5_mannequin(opts.get("style", "manny"), opts.get("out", "ue5_manny.glb"), opts)
    elif cmd == "optimize":
        optimize_asset(opts["in"], opts["out"], opts.get("height"), opts.get("max-tris", 35000))
    elif cmd == "pack-gltf":
        pack_gltf(opts["in"], opts["out"])
    elif cmd == "image-relief":
        image_relief(opts["image"], opts["out"], opts.get("mode", "terrain"), float(opts.get("size", 12)), float(opts.get("depth", 2.2)))
    else:
        raise ValueError(f"Unknown command: {cmd}")
