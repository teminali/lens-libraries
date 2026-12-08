"""
Converts the free CC0 Quaternius character packs into compact web files for lens-graphics people.js (docs/3d/CHARTER.md, phase 1).

  blender --background --factory-startup --python tools/3d/packs/quaternius_web.py -- <packs dir> <out dir> [--max=2048] [--quality=95]

<packs dir> holds the unpacked downloads (universal-base-characters, modular-character-outfits-fantasy, universal-animation-library,
universal-animation-library-2, each with unpacked/). Every body, hair piece, outfit and outfit part becomes one .glb (WebP textures no
larger than --max); the two animation libraries become one clips-only .glb (all share the 65-bone skeleton, so the clips bind to any
body by bone name); manifest.json lists every file with its source pack and licence (CC0 1.0, models by Quaternius).
"""
import bpy, sys, os, glob, json, re

argv = sys.argv[sys.argv.index("--") + 1:]
SRC, OUT = argv[0], argv[1]
MAX = int(next((a.split("=")[1] for a in argv if a.startswith("--max=")), 2048))
# WebP quality: Blender's default 75 left a 2048 px skin at 37 KB and blurred normal maps; detail comes first (owner 2026-12-08), so 95
QUALITY = int(next((a.split("=")[1] for a in argv if a.startswith("--quality=")), 95))
ONLY = set(next((a.split("=")[1] for a in argv if a.startswith("--only=")), "").split(",")) - {""}
want = lambda part: not ONLY or part in ONLY
MF = os.path.join(OUT, "manifest.json")
os.makedirs(OUT, exist_ok=True)
manifest = json.load(open(MF)) if ONLY and os.path.exists(MF) else {"licence": "CC0 1.0 Universal (public domain dedication)", "author": "Quaternius (quaternius.com)", "files": {}}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def shrink_images():
    for img in bpy.data.images:
        if img.size[0] > MAX or img.size[1] > MAX:
            s = MAX / max(img.size[0], img.size[1])
            img.scale(max(1, int(img.size[0] * s)), max(1, int(img.size[1] * s)))


def image_missing(img):
    """True when an image has no pixels to export (its file is gone and nothing is packed)."""
    if img.packed_file or img.source not in {"FILE", "TILED"}:
        return False
    return not os.path.exists(bpy.path.abspath(img.filepath)) and not img.has_data


def drop_missing_images():
    """Some pack materials point at files the pack does not ship (eye and hair normal maps). Blender still writes a texture with no
    source for them, which three.js GLTFLoader cannot read (the whole file fails), so such texture nodes are removed before export."""
    gone = {img.name for img in bpy.data.images if image_missing(img)}
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        for node in [n for n in mat.node_tree.nodes if n.type == "TEX_IMAGE" and (n.image is None or n.image.name in gone)]:
            mat.node_tree.nodes.remove(node)
    return gone


def glb_problems(path):
    """Reads the written GLB's JSON and names every texture that has no image source (the class of file three.js cannot load)."""
    import struct
    if path.endswith(".gltf"):
        doc = json.load(open(path))
    else:
        with open(path, "rb") as f:
            head = f.read(20)
            doc = json.loads(f.read(struct.unpack("<I", head[12:16])[0]))
    bad = []
    for i, t in enumerate(doc.get("textures", [])):
        src = t.get("source", next((e.get("source") for e in t.get("extensions", {}).values() if isinstance(e, dict) and "source" in e), None))
        if src is None or src >= len(doc.get("images", [])):
            bad.append(f"texture {i} has no image")
    return bad


def export(name, pack, kind, animations=False, shared=False):
    """shared=True writes <out>/people/<name>.gltf + .bin with its textures in <out>/people/textures/, one file per image name, so the parts of one
    outfit (each carries the outfit's whole texture set) download and sit on the GPU once. An image name that comes back with other pixels is refused."""
    folder = os.path.join(OUT, "people") if shared else OUT
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, name + (".gltf" if shared else ".glb"))
    gone = drop_missing_images()
    if gone:
        print(f"PACK_NOTE {name}: dropped missing images {sorted(gone)}")
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLTF_SEPARATE" if shared else "GLB", export_texture_dir="textures", export_image_format="WEBP", export_image_quality=QUALITY,
                              export_animations=animations, export_animation_mode="ACTIONS", export_morph=True, export_skins=True, export_yup=True, export_apply=False)
    bad = glb_problems(path)
    if shared:   # every image this part uses must be the same bytes any earlier part of THIS run wrote under that name (a file from an older run may change)
        for im in json.load(open(path)).get("images", []):
            f = os.path.join(folder, im.get("uri", "")); h = file_hash(f) if os.path.isfile(f) else None
            if RUN_TEX.setdefault(im.get("uri"), h) != h:
                bad.append(f"{im.get('uri')} differs from the copy another part of this run wrote")
    if bad:
        raise RuntimeError(f"PACK_BAD {os.path.basename(path)}: {'; '.join(bad)}")
    size = os.path.getsize(path) + (os.path.getsize(path[:-5] + ".bin") if shared else 0)
    manifest["files"][("people/" if shared else "") + os.path.basename(path)] = {"pack": pack, "kind": kind, "bytes": size}
    print(f"PACK_OK {os.path.basename(path)} {size // 1024} KB")


RUN_TEX = {}


def file_hash(path):
    import hashlib
    return hashlib.sha1(open(path, "rb").read()).hexdigest()


def slug(path):
    return re.sub(r"[^a-z0-9]+", "_", os.path.splitext(os.path.basename(path))[0].lower()).strip("_")


def convert(pattern, pack, kind, prefix, shared=False):
    for f in sorted(glob.glob(os.path.join(SRC, pattern), recursive=True)):
        reset()
        bpy.ops.import_scene.gltf(filepath=f)
        shrink_images()
        export(prefix + slug(f), pack, kind, shared=shared)


# bodies, hair (rigged to the head bone), whole outfits and their separate parts. Heads, hair and outfit parts (what people.js puts together) go to
# <out>/people/ as .gltf sharing one textures/ folder; bodies, whole outfits and animals stay single .glb files (previews, props).
if want("bodies"):
    convert("universal-base-characters/unpacked/*/Base Characters/Godot - UE/*.gltf", "Universal Base Characters", "body", "body_")
if want("hair"):
    convert("universal-base-characters/unpacked/*/Hairstyles/Rigged to Head Bone/*/*.gltf", "Universal Base Characters", "hair", "hair_", shared=True)
if want("outfits"):
    convert("modular-character-outfits-fantasy/unpacked/*/Exports/glTF*/Outfits/*.gltf", "Modular Character Outfits - Fantasy", "outfit", "outfit_")
    convert("modular-character-outfits-fantasy/unpacked/*/Exports/glTF*/Modular Parts/*.gltf", "Modular Character Outfits - Fantasy", "part", "part_", shared=True)

# heads: a clothed person is a head plus outfit parts (the pack's own rule: the full body under clothes clips). The free kit has only full bodies,
# so the head is cut from each: the skin vertices driven mostly by the Head and neck bones are kept, with the eyes and eyebrows.
HEAD_BONES = {"Head", "neck_01"}
if want("heads"):
    for f in sorted(glob.glob(os.path.join(SRC, "universal-base-characters/unpacked/*/Base Characters/Godot - UE/*.gltf"))):
        reset()
        bpy.ops.import_scene.gltf(filepath=f)
        shrink_images()
        for ob in [o for o in bpy.data.objects if o.type == "MESH"]:
            if len(ob.data.vertices) < 2000:
                continue   # eyes, eyebrows: kept whole
            names = {g.index: g.name for g in ob.vertex_groups}
            drop = []
            for v in ob.data.vertices:
                top = max(v.groups, key=lambda g: g.weight, default=None)
                if top is None or names.get(top.group) not in HEAD_BONES:
                    drop.append(v.index)
            import bmesh
            bm = bmesh.new(); bm.from_mesh(ob.data)
            bm.verts.ensure_lookup_table()
            bmesh.ops.delete(bm, geom=[bm.verts[i] for i in drop], context="VERTS")
            bm.to_mesh(ob.data); bm.free()
            print(f"HEAD {ob.name}: kept {len(ob.data.vertices)} of {len(ob.data.vertices) + len(drop)}")
        export("head_" + ("female" if "Female" in f else "male"), "Universal Base Characters", "head", shared=True)

# the low-poly animal set (Ultimate Animated Animals, July 2021): one .glb per animal with its own skeleton and its 12-13 clips
for f in (sorted(glob.glob(os.path.join(SRC, "ultimate-animated-animals/unpacked/*/glTF/*.gltf"))) if want("animals") else []):
    reset()
    bpy.ops.import_scene.gltf(filepath=f)
    export("animal_lowpoly_" + slug(f), "Ultimate Animated Animals", "animal", animations=True)

# the HD pass on the same animals (owner 2026-12-08: consistency with the HD people comes first): their anatomy and clips are good, what reads as low poly
# is the facets. One Catmull-Clark level applied under the armature (Blender interpolates the vertex groups, so the rig and every clip keep working) and
# smooth shading; horns, antlers and hooves keep their edges (creased). --animals=horse,wolf limits the run (the two that prove the pass first).
ANIMALS = set(next((a.split("=")[1] for a in argv if a.startswith("--animals=")), "").split(",")) - {""}
SHARP = re.compile(r"horn|antler|hoof|hooves|claw|teeth|tooth|nail", re.I)
for f in (sorted(glob.glob(os.path.join(SRC, "ultimate-animated-animals/unpacked/*/glTF/*.gltf"))) if want("animals_hd") else []):
    if ANIMALS and slug(f) not in ANIMALS:
        continue
    reset()
    bpy.ops.import_scene.gltf(filepath=f)
    # an unparented helper sphere (no material) sits in every file at the origin: it would draw as a white ball and stretch the bounds one unit below the feet
    for ob in [o for o in bpy.data.objects if o.type == "MESH" and o.parent is None]:
        print(f"HD {slug(f)} {ob.name}: helper removed"); bpy.data.objects.remove(ob)
    # some animals (husky, stag) name materials Material.00N: give each its role like the named animals (Main, Main_Light, Main_Dark, Eyes_Nose, Antler), so
    # the coat knows eyes and noses from fur and a breed tint finds the coat: the largest is Main, near-black ones are eyes and nose, the rest lighter or darker
    for ob in sorted([o for o in bpy.data.objects if o.type == "MESH"], key=lambda o: not SHARP.search(o.name)):   # antler objects first: they share a material with the hooves
        me = ob.data
        def lum(m):
            bsdf = next((n for n in (m.node_tree.nodes if m.node_tree else []) if n.type == "BSDF_PRINCIPLED"), None)
            c = list(bsdf.inputs["Base Color"].default_value)[:3] if bsdf else [1, 1, 1]
            return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], max(c)
        generic = [(i, m) for i, m in enumerate(me.materials) if m and re.fullmatch(r"Material(\.\d+)?", m.name)]
        if not generic:
            continue
        if SHARP.search(ob.name):
            for _, m in generic: m.name = "Antler"
            continue
        area = {i: 0.0 for i, _ in generic}
        for poly in me.polygons:
            if poly.material_index in area: area[poly.material_index] += poly.area
        coat = [(i, m) for i, m in generic if lum(m)[1] >= 0.035]
        main = max(coat, key=lambda im: area[im[0]]) if coat else None
        for i, m in generic:
            if lum(m)[1] < 0.035: m.name = "Eyes_Nose"
            elif main and i == main[0]: m.name = "Main"
            else: m.name = "Main_Light" if lum(m)[0] > lum(main[1])[0] else "Main_Dark"
    for ob in [o for o in bpy.data.objects if o.type == "MESH"]:
        me = ob.data
        if SHARP.search(ob.name):   # antlers stay as modelled: sharp tines, flat facets read as bone
            print(f"HD {slug(f)} {ob.name}: kept sharp ({len(me.vertices)} verts)"); continue
        # a faceted export stores each face as its own island (every corner split for flat normals): subdivided as is, each face rounds into a
        # separate scale with gaps between (2026-12-08 first try). Weld the corners that sit together first; vertex groups merge with them.
        import bmesh
        bm = bmesh.new(); bm.from_mesh(me); n0 = len(bm.verts)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4); bm.to_mesh(me); bm.free()
        print(f"WELD {slug(f)} {ob.name}: {n0} -> {len(me.vertices)} verts")
        sharp_mats = {i for i, m in enumerate(me.materials) if m and SHARP.search(m.name)}
        if sharp_mats:   # crease every edge of a sharp material's faces so subdivision keeps them crisp
            import bmesh
            bm = bmesh.new(); bm.from_mesh(me); cl = bm.edges.layers.float.get("crease_edge") or bm.edges.layers.float.new("crease_edge")
            for e in bm.edges:
                if any(fc.material_index in sharp_mats for fc in e.link_faces): e[cl] = 1.0
            bm.to_mesh(me); bm.free()
        bpy.context.view_layer.objects.active = ob
        mod = ob.modifiers.new("hd", "SUBSURF"); mod.levels = mod.render_levels = int(next((a.split("=")[1] for a in argv if a.startswith("--subdiv=")), 1)); mod.uv_smooth = "PRESERVE_CORNERS"
        while ob.modifiers[0] != mod: bpy.ops.object.modifier_move_up(modifier=mod.name)
        bpy.ops.object.modifier_apply(modifier=mod.name)
        for poly in me.polygons: poly.use_smooth = True
        print(f"HD {slug(f)} {ob.name}: {len(me.vertices)} verts, sharp materials {sorted(me.materials[i].name for i in sharp_mats)}, all materials {[m.name for m in me.materials if m]}")
    export("animal_hd_" + slug(f), "Ultimate Animated Animals", "animal", animations=True)

# the skin's light and dark base colours, for a continuous skin tone blend at run time
for f in (sorted(glob.glob(os.path.join(SRC, "universal-base-characters/unpacked/*/Base Characters/Textures/T_Superhero_*_*.png"))) if want("skin") else []):
    m = re.search(r"T_Superhero_(Male|Female)_(Dark|Light|Ligh)", f)
    if not m:
        continue
    img = bpy.data.images.load(f)
    if img.size[0] > MAX:
        img.scale(MAX, MAX)
    img.file_format = "WEBP"
    name = f"skin_{m.group(1).lower()}_{'dark' if m.group(2) == 'Dark' else 'light'}.webp"
    img.filepath_raw = os.path.join(OUT, name)
    img.save()
    manifest["files"][name] = {"pack": "Universal Base Characters", "kind": "skin", "bytes": os.path.getsize(os.path.join(OUT, name))}
    print(f"PACK_OK {name}")

# clips: both libraries (no root motion) on one armature, no mesh
def merge_clips():
    reset()
    for f in sorted(glob.glob(os.path.join(SRC, "universal-animation-library*/unpacked/*/Unreal-Godot/UAL*_Standard.glb"))):
        bpy.ops.import_scene.gltf(filepath=f)
    keep = next(o for o in bpy.data.objects if o.type == "ARMATURE")
    for o in list(bpy.data.objects):
        if o is not keep:
            bpy.data.objects.remove(o, do_unlink=True)
    seen = set()
    keep.animation_data_create()
    for act in list(bpy.data.actions):
        base = re.sub(r"\.\d+$", "", act.name)
        if base in seen or base == "A_TPose":
            bpy.data.actions.remove(act)
            continue
        seen.add(base)
        act.name = base
        tr = keep.animation_data.nla_tracks.new()
        tr.name = base
        tr.strips.new(base, 0, act)
        act.use_fake_user = True
    export("clips_ual", "Universal Animation Library 1 + 2", "clips", animations=True)
    manifest["files"]["clips_ual.glb"]["clips"] = sorted(seen)


if want("clips"):
    merge_clips()

json.dump(manifest, open(os.path.join(OUT, "manifest.json"), "w"), indent=1)
print(f"PACK_DONE {len(manifest['files'])} files")
