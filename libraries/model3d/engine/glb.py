"""Minimal glTF 2.0 binary writer for model3d: one mesh (positions, smooth normals, vertex colours or a baked texture) and, optionally, a skin.

write_glb(path, pos, nrm, idx, colors=None, uvs=None, png=None, skin=None, name="model")
  pos/nrm float (N,3), idx int (M,3), colors float (N,3|4) 0..1, uvs float (N,2) in glTF order (origin top-left: texel row = v * height), png = PNG bytes of the base-colour texture.
  skin = { "joints": [ { "name", "parent" (index or -1), "pos" [x,y,z] world bind position } ], "jidx" int (N,4), "w" float (N,4) }
  Joints are written with identity rotations (bind pose = translations only), so inverse bind matrices are pure translations.
"""
import json, struct
import numpy as np


def write_glb(path, pos, nrm, idx, colors=None, uvs=None, png=None, skin=None, name="model"):
    blob, views, accessors = bytearray(), [], []

    def view(data, target=None):
        while len(blob) % 4:
            blob.append(0)
        v = {"buffer": 0, "byteOffset": len(blob), "byteLength": len(data)}
        if target:
            v["target"] = target
        blob.extend(data)
        views.append(v)
        return len(views) - 1

    def acc(arr, ctype, typ, target=34962, minmax=False, normalized=False):
        arr = np.ascontiguousarray(arr)
        a = {"bufferView": view(arr.tobytes(), target), "componentType": ctype, "count": int(arr.shape[0]), "type": typ}
        if minmax:
            a["min"], a["max"] = arr.min(0).tolist(), arr.max(0).tolist()
        if normalized:
            a["normalized"] = True
        accessors.append(a)
        return len(accessors) - 1

    pos = np.asarray(pos, np.float32)
    attrs = {"POSITION": acc(pos, 5126, "VEC3", minmax=True), "NORMAL": acc(np.asarray(nrm, np.float32), 5126, "VEC3")}
    mat = {"name": name, "pbrMetallicRoughness": {"metallicFactor": 0.0, "roughnessFactor": 0.85}, "doubleSided": False}
    gltf = {"asset": {"version": "2.0", "generator": "lens model3d"}, "scene": 0, "scenes": [{"nodes": [0]}], "materials": [mat]}
    if colors is not None:
        c = np.clip(np.asarray(colors, np.float32)[:, :3], 0, 1)
        rgba = np.concatenate([(c * 255 + 0.5).astype(np.uint8), np.full((len(c), 1), 255, np.uint8)], 1)
        attrs["COLOR_0"] = acc(rgba, 5121, "VEC4", normalized=True)
    if uvs is not None and png is not None:
        attrs["TEXCOORD_0"] = acc(np.asarray(uvs, np.float32), 5126, "VEC2")
        gltf["images"] = [{"bufferView": view(png), "mimeType": "image/png"}]
        gltf["samplers"] = [{"magFilter": 9729, "minFilter": 9987, "wrapS": 33071, "wrapT": 33071}]
        gltf["textures"] = [{"sampler": 0, "source": 0}]
        mat["pbrMetallicRoughness"]["baseColorTexture"] = {"index": 0}
    nodes = [{"name": name, "mesh": 0}]
    if skin:
        J = skin["joints"]
        attrs["JOINTS_0"] = acc(np.asarray(skin["jidx"], np.uint16), 5123, "VEC4")
        w = np.asarray(skin["w"], np.float32)
        attrs["WEIGHTS_0"] = acc(w / np.maximum(w.sum(1, keepdims=True), 1e-8), 5126, "VEC4")
        base = len(nodes)
        P = np.array([j["pos"] for j in J], np.float32)
        for i, j in enumerate(J):
            t = P[i] - (P[j["parent"]] if j["parent"] >= 0 else 0)
            nodes.append({"name": j["name"], "translation": [float(x) for x in t]})
        for i, j in enumerate(J):
            if j["parent"] >= 0:
                nodes[base + j["parent"]].setdefault("children", []).append(base + i)
        ibm = np.zeros((len(J), 16), np.float32)
        ibm[:, [0, 5, 10, 15]] = 1
        ibm[:, 12:15] = -P
        roots = [base + i for i, j in enumerate(J) if j["parent"] < 0]
        gltf["skins"] = [{"joints": [base + i for i in range(len(J))], "inverseBindMatrices": acc(ibm, 5126, "MAT4", target=None), "skeleton": roots[0]}]
        nodes[0]["skin"] = 0
        gltf["scenes"][0]["nodes"] = [0] + roots
    idx = np.asarray(idx).reshape(-1)
    itype = 5125 if pos.shape[0] > 65535 else 5123
    ind = acc(idx.astype(np.uint32 if itype == 5125 else np.uint16), itype, "SCALAR", target=34963)
    gltf["meshes"] = [{"name": name, "primitives": [{"attributes": attrs, "indices": ind, "material": 0}]}]
    gltf["nodes"], gltf["accessors"], gltf["bufferViews"] = nodes, accessors, views
    while len(blob) % 4:
        blob.append(0)
    gltf["buffers"] = [{"byteLength": len(blob)}]
    js = json.dumps(gltf, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(blob)))
        f.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
        f.write(struct.pack("<II", len(blob), 0x004E4942) + bytes(blob))
