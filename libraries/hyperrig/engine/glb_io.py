"""Pure Python + NumPy glTF 2.0 (.glb) and Wavefront .obj mesh reader + skinned .glb writer.

Preserves embedded PBR materials, baseColor/normal/metallicRoughness textures, and UVs while
writing normalized JOINTS_0 / WEIGHTS_0, inverseBindMatrices, and hierarchical skeleton nodes
directly consumable by lens-graphics model.js, skinning.js (Dual Quaternion Skinning), and ragdoll.js.
"""
from __future__ import annotations

import json
import os
import struct
from typing import Any

import numpy as np

GLB_MAGIC = 0x46546C67
GLB_VERSION = 2
CHUNK_JSON = 0x4E4F534A
CHUNK_BIN = 0x004E4942

COMP_DTYPE = {
    5120: np.int8,
    5121: np.uint8,
    5122: np.int16,
    5123: np.uint16,
    5125: np.uint32,
    5126: np.float32,
}
TYPE_COUNT = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT2": 4, "MAT3": 9, "MAT4": 16}


def _pad4(b: bytes, fill: bytes = b"\x00") -> bytes:
    rem = len(b) & 3
    return b if rem == 0 else b + fill * (4 - rem)


def _read_accessor(gltf: dict, bin_blob: bytes, acc_idx: int) -> np.ndarray:
    acc = gltf["accessors"][acc_idx]
    dtype = np.dtype(COMP_DTYPE[acc["componentType"]])
    cnt = TYPE_COUNT[acc["type"]]
    count = int(acc["count"])
    if "sparse" in acc:
        raise ValueError("sparse glTF accessors are not supported: re-export the model without sparse data (Blender: File > Export > glTF)")
    if "bufferView" not in acc:
        return np.zeros((count, cnt) if cnt > 1 else count, dtype=np.float64 if acc.get("normalized") else dtype)
    bv = gltf["bufferViews"][acc["bufferView"]]
    offset = int(bv.get("byteOffset", 0)) + int(acc.get("byteOffset", 0))
    stride = bv.get("byteStride")
    elem_bytes = dtype.itemsize * cnt
    if stride and stride != elem_bytes:
        raw = np.frombuffer(bin_blob, dtype=np.uint8, count=stride * count, offset=offset).reshape(count, stride)
        arr = np.frombuffer(np.ascontiguousarray(raw[:, :elem_bytes]).tobytes(), dtype=dtype)
    else:
        arr = np.frombuffer(bin_blob, dtype=dtype, count=count * cnt, offset=offset)
    arr = arr.reshape(count, cnt) if cnt > 1 else arr.reshape(count)
    if acc.get("normalized") and dtype.kind in "iu":
        # KHR_mesh_quantization / normalized colours and UVs: integers stand for 0..1 (unsigned) or -1..1 (signed)
        return np.maximum(arr.astype(np.float64) / float(np.iinfo(dtype).max), -1.0)
    return arr.copy()


def _node_matrix(node: dict) -> np.ndarray:
    if "matrix" in node:
        return np.array(node["matrix"], dtype=np.float64).reshape(4, 4).T
    t = np.array(node.get("translation", [0.0, 0.0, 0.0]), dtype=np.float64)
    q = np.array(node.get("rotation", [0.0, 0.0, 0.0, 1.0]), dtype=np.float64)  # x, y, z, w
    s = np.array(node.get("scale", [1.0, 1.0, 1.0]), dtype=np.float64)
    x, y, z, w = q
    R = np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ], dtype=np.float64)
    M = np.eye(4, dtype=np.float64)
    M[:3, :3] = R * s[None, :]
    M[:3, 3] = t
    return M


def _load_obj(path: str) -> dict[str, Any]:
    verts, uvs, faces, face_uvs = [], [], [], []
    with open(path, "r", encoding="utf-8", errors="ignore") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            parts = line.split()
            if parts[0] == "v" and len(parts) >= 4:
                verts.append([float(parts[1]), float(parts[2]), float(parts[3])])
            elif parts[0] == "vt" and len(parts) >= 3:
                uvs.append([float(parts[1]), 1.0 - float(parts[2])])
            elif parts[0] == "f" and len(parts) >= 4:
                idx, uidx = [], []
                for tok in parts[1:]:
                    sp = tok.split("/")
                    vi = int(sp[0])
                    idx.append(vi - 1 if vi > 0 else len(verts) + vi)
                    if len(sp) > 1 and sp[1]:
                        ti = int(sp[1])
                        uidx.append(ti - 1 if ti > 0 else len(uvs) + ti)
                    else:
                        uidx.append(-1)
                for k in range(1, len(idx) - 1):
                    faces.append([idx[0], idx[k], idx[k + 1]])
                    face_uvs.append([uidx[0], uidx[k], uidx[k + 1]])
    V = np.asarray(verts, dtype=np.float64)
    F = np.asarray(faces, dtype=np.int32)
    UV = None
    if uvs and len(face_uvs) == len(faces):
        uv_arr = np.asarray(uvs, dtype=np.float64)
        out_uv = np.zeros((len(V), 2), dtype=np.float64)
        for f_i, fu in zip(faces, face_uvs):
            for vi, ti in zip(f_i, fu):
                if 0 <= ti < len(uv_arr):
                    out_uv[vi] = uv_arr[ti]
        UV = out_uv
    return {"V": V, "F": F, "UV": UV, "N": None, "COLOR": None, "FM": np.full(len(F), -1, dtype=np.int32), "materials": [], "material": None,
            "textures": [], "images": [], "samplers": [], "extensionsUsed": []}


def load_mesh(path: str) -> dict[str, Any]:
    """Loads a .glb or .obj mesh into unified world-space (V, F, UV) plus embedded PBR material/images."""
    ext = os.path.splitext(path)[1].lower()
    if ext == ".obj":
        return _load_obj(path)
    if ext not in (".glb", ".gltf"):
        raise ValueError(f"Unsupported mesh format: {ext} (use .glb, .gltf, or .obj)")

    with open(path, "rb") as f:
        data = f.read()
    if ext == ".glb":
        magic, version, _ = struct.unpack_from("<III", data, 0)
        if magic != GLB_MAGIC or version != GLB_VERSION:
            raise ValueError("Invalid GLB header")
        off = 12
        gltf_json, bin_blob = None, b""
        while off < len(data):
            clen, ctype = struct.unpack_from("<II", data, off)
            off += 8
            chunk = data[off:off + clen]
            off += clen
            if ctype == CHUNK_JSON:
                gltf_json = json.loads(chunk.decode("utf-8"))
            elif ctype == CHUNK_BIN:
                bin_blob = chunk
        gltf = gltf_json
    else:
        gltf = json.loads(data.decode("utf-8"))
        bin_blob = b""
        if gltf.get("buffers"):
            uri = gltf["buffers"][0].get("uri", "")
            if uri and not uri.startswith("data:"):
                with open(os.path.join(os.path.dirname(path), uri), "rb") as bf:
                    bin_blob = bf.read()

    nodes = gltf.get("nodes", [])
    world_mats = {}

    def walk(ni: int, parent_m: np.ndarray):
        M = parent_m @ _node_matrix(nodes[ni])
        world_mats[ni] = M
        for ch in nodes[ni].get("children", []):
            walk(ch, M)

    scenes = gltf.get("scenes", [])
    if scenes:
        roots = scenes[gltf.get("scene", 0)].get("nodes", [])
    else:
        children_all = {c for n in nodes for c in n.get("children", [])}
        roots = [i for i in range(len(nodes)) if i not in children_all]
    for r in roots:
        walk(r, np.eye(4, dtype=np.float64))

    all_V, all_F, all_UV, all_N, all_C, all_FM = [], [], [], [], [], []
    v_off = 0
    for ni, node in enumerate(nodes):
        if "mesh" not in node:
            continue
        M = world_mats.get(ni, np.eye(4, dtype=np.float64))
        mesh = gltf["meshes"][node["mesh"]]
        for prim in mesh.get("primitives", []):
            if prim.get("mode", 4) != 4:
                continue
            if "KHR_draco_mesh_compression" in prim.get("extensions", {}):
                raise ValueError(f"{path} is Draco-compressed: decompress it first (npx gltf-transform copy in.glb out.glb, or re-export from Blender without compression)")
            attrs = prim.get("attributes", {})
            if "POSITION" not in attrs:
                continue
            P = _read_accessor(gltf, bin_blob, attrs["POSITION"]).astype(np.float64)
            Pw = (P @ M[:3, :3].T) + M[:3, 3][None, :]
            if "indices" in prim:
                I = _read_accessor(gltf, bin_blob, prim["indices"]).astype(np.int32).reshape(-1, 3)
            else:
                I = np.arange(len(P), dtype=np.int32).reshape(-1, 3)
            all_V.append(Pw)
            all_F.append(I + v_off)
            if "TEXCOORD_0" in attrs:
                all_UV.append(_read_accessor(gltf, bin_blob, attrs["TEXCOORD_0"]).astype(np.float64))
            else:
                all_UV.append(np.zeros((len(P), 2), dtype=np.float64))
            if "NORMAL" in attrs:
                Nl = _read_accessor(gltf, bin_blob, attrs["NORMAL"]).astype(np.float64) @ np.linalg.inv(M[:3, :3])  # normal matrix (row vectors)
                all_N.append(Nl / np.maximum(np.linalg.norm(Nl, axis=1, keepdims=True), 1e-12))
            else:
                all_N.append(None)
            if "COLOR_0" in attrs:
                C = _read_accessor(gltf, bin_blob, attrs["COLOR_0"]).astype(np.float64)
                all_C.append(np.hstack([C, np.ones((len(C), 1))]) if C.shape[1] == 3 else C)
            else:
                all_C.append(None)
            all_FM.append(np.full(len(I), int(prim.get("material", -1)), dtype=np.int32))
            v_off += len(P)

    if not all_V:
        raise ValueError(f"No triangle primitives found in {path}")
    V = np.vstack(all_V)
    F = np.vstack(all_F)
    UV = np.vstack(all_UV) if any(np.any(u != 0) for u in all_UV) else None
    N = np.vstack(all_N) if all(n is not None for n in all_N) else None
    COL = np.vstack([c if c is not None else np.ones((len(v), 4)) for c, v in zip(all_C, all_V)]) if any(c is not None for c in all_C) else None
    FM = np.concatenate(all_FM)

    # Extract embedded images so textured meshes keep their PBR appearance after rigging
    images_out = []
    for img in gltf.get("images", []):
        if "bufferView" in img:
            bv = gltf["bufferViews"][img["bufferView"]]
            off = int(bv.get("byteOffset", 0))
            length = int(bv["byteLength"])
            images_out.append({"bytes": bin_blob[off:off + length], "mimeType": img.get("mimeType", "image/png")})
        else:
            images_out.append(None)  # external file / data URI: not carried; its textures are dropped on write

    return {
        "V": V,
        "F": F,
        "UV": UV,
        "N": N,
        "COLOR": COL,
        "FM": FM,  # per-face index into "materials" (-1: none)
        "materials": gltf.get("materials", []),
        "material": next((gltf["materials"][m] for m in FM if m >= 0), None) if gltf.get("materials") else None,
        "textures": gltf.get("textures", []),
        "samplers": gltf.get("samplers", []),
        "images": images_out,
        "extensionsUsed": gltf.get("extensionsUsed", []),
    }


def weld(V: np.ndarray, F: np.ndarray, tol: float = 1e-6) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Merges vertices that share a position (UV / normal / material seams split them in glTF).

    Returns (rep, Vw, Fw): rep maps every vertex to its welded index, Vw = welded positions, Fw = welded faces without
    degenerate triangles. Smoothing, normals and skinning run on the welded mesh so both sides of a seam move together."""
    span = float(np.ptp(V, axis=0).max()) or 1.0
    key = np.round((V - V.min(axis=0)) / (span * tol)).astype(np.int64)
    _, first, rep = np.unique(key, axis=0, return_index=True, return_inverse=True)
    rep = rep.ravel()
    Fw = rep[F]
    Fw = Fw[(Fw[:, 0] != Fw[:, 1]) & (Fw[:, 1] != Fw[:, 2]) & (Fw[:, 2] != Fw[:, 0])]
    return rep, V[first].astype(np.float64), Fw.astype(np.int32)


def compute_smooth_normals(V: np.ndarray, F: np.ndarray) -> np.ndarray:
    """Area-weighted smooth vertex normals (Pixar-clean shading across curved surfaces)."""
    v0 = V[F[:, 0]]
    v1 = V[F[:, 1]]
    v2 = V[F[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)  # magnitude = 2 * triangle area
    N = np.zeros_like(V, dtype=np.float64)
    np.add.at(N, F[:, 0], fn)
    np.add.at(N, F[:, 1], fn)
    np.add.at(N, F[:, 2], fn)
    lens = np.linalg.norm(N, axis=1, keepdims=True)
    N = np.where(lens > 1e-12, N / np.maximum(lens, 1e-12), np.array([[0.0, 1.0, 0.0]]))
    return N.astype(np.float32)


def normalize_mesh_pose(V: np.ndarray, height: float | None = None) -> tuple[np.ndarray, float]:
    """Centers X/Z, plants lowest vertex flush on y = 0, and optionally scales to target height (m)."""
    V = V.astype(np.float64).copy()
    cx = 0.5 * (V[:, 0].min() + V[:, 0].max())
    cz = 0.5 * (V[:, 2].min() + V[:, 2].max())
    ymin = V[:, 1].min()
    V[:, 0] -= cx
    V[:, 1] -= ymin
    V[:, 2] -= cz
    cur_h = float(V[:, 1].max())
    scale = 1.0
    if height is not None and height > 0 and cur_h > 1e-6:
        scale = float(height) / cur_h
        V *= scale
    return V, scale


def write_skinned_glb(
    out_path: str,
    V: np.ndarray,
    F: np.ndarray,
    joints: list[dict[str, Any]],
    jidx: np.ndarray,
    weights: np.ndarray,
    UV: np.ndarray | None = None,
    material: dict | None = None,
    textures: list | None = None,
    samplers: list | None = None,
    images: list | None = None,
    name: str = "HyperRiggedCharacter",
    N: np.ndarray | None = None,
    COLOR: np.ndarray | None = None,
    FM: np.ndarray | None = None,
    materials: list | None = None,
    extensions_used: list | None = None,
) -> None:
    """Writes a valid glTF 2.0 binary (.glb) with skeleton nodes, skin, IBM, JOINTS_0, and WEIGHTS_0.

    One primitive per source material (FM = per-face index into `materials`), all sharing one vertex buffer, so a
    character made of body / clothes / hair / eyes keeps every material and texture. N: normals to keep (default:
    smooth normals over the welded mesh, so UV seams do not show as lines). COLOR: COLOR_0 vertex colours (N x 4)."""
    V32 = np.ascontiguousarray(V, dtype=np.float32)
    if N is not None and len(N) == len(V):
        N32 = np.ascontiguousarray(N, dtype=np.float32)
    else:
        rep, Vw, Fw = weld(V, F)
        N32 = compute_smooth_normals(Vw, Fw)[rep] if len(Fw) else compute_smooth_normals(V, F)
    use_u32 = len(V32) > 65535
    idx_dtype = np.uint32 if use_u32 else np.uint16
    if materials is None:
        materials = [material] if material is not None else []
        FM = np.zeros(len(F), dtype=np.int32) if materials else None
    if FM is None or len(FM) != len(F):
        FM = np.full(len(F), 0 if materials else -1, dtype=np.int32)

    # Normalize top-4 skinning weights to exact partition of unity
    W32 = np.ascontiguousarray(weights, dtype=np.float32)
    W32 = np.maximum(W32, 0.0)
    wsum = W32.sum(axis=1, keepdims=True)
    bad = wsum[:, 0] < 1e-8
    if np.any(bad):
        W32[bad] = np.array([1.0, 0.0, 0.0, 0.0], dtype=np.float32)
        wsum = W32.sum(axis=1, keepdims=True)
    W32 /= wsum

    use_u16_joints = len(joints) > 255
    J_arr = np.ascontiguousarray(jidx, dtype=np.uint16 if use_u16_joints else np.uint8)

    # Inverse bind matrices: each joint sits at world pos p_j with identity rotation in rest pose
    ibm = np.zeros((len(joints), 16), dtype=np.float32)
    for i, jt in enumerate(joints):
        M = np.eye(4, dtype=np.float32)
        p = np.asarray(jt["pos"], dtype=np.float32)
        M[0, 3] = -p[0]
        M[1, 3] = -p[1]
        M[2, 3] = -p[2]
        ibm[i] = M.T.reshape(16)  # glTF MAT4 is column-major

    chunks: list[bytes] = []
    bvs: list[dict[str, Any]] = []
    accs: list[dict[str, Any]] = []

    def push_blob(raw: bytes, target: int | None = None) -> int:
        raw_p = _pad4(raw)
        off = sum(len(c) for c in chunks)
        chunks.append(raw_p)
        bv = {"buffer": 0, "byteOffset": off, "byteLength": len(raw)}
        if target is not None:
            bv["target"] = target
        bvs.append(bv)
        return len(bvs) - 1

    def push_acc(arr: np.ndarray, comp_type: int, acc_type: str, target: int | None = None, minmax: bool = False) -> int:
        bv_i = push_blob(arr.tobytes(), target=target)
        acc: dict[str, Any] = {
            "bufferView": bv_i,
            "componentType": comp_type,
            "count": int(arr.shape[0]),
            "type": acc_type,
        }
        if minmax:
            acc["min"] = [float(x) for x in arr.min(axis=0)]
            acc["max"] = [float(x) for x in arr.max(axis=0)]
        accs.append(acc)
        return len(accs) - 1

    acc_pos = push_acc(V32, 5126, "VEC3", target=34962, minmax=True)
    acc_nrm = push_acc(N32, 5126, "VEC3", target=34962)
    acc_jnt = push_acc(J_arr, 5123 if use_u16_joints else 5121, "VEC4", target=34962)
    acc_wgt = push_acc(W32, 5126, "VEC4", target=34962)
    acc_ibm = push_acc(ibm, 5126, "MAT4")

    prim_attrs = {
        "POSITION": acc_pos,
        "NORMAL": acc_nrm,
        "JOINTS_0": acc_jnt,
        "WEIGHTS_0": acc_wgt,
    }
    if UV is not None and len(UV) == len(V32):
        UV32 = np.ascontiguousarray(UV, dtype=np.float32)
        prim_attrs["TEXCOORD_0"] = push_acc(UV32, 5126, "VEC2", target=34962)
    if COLOR is not None and len(COLOR) == len(V32):
        prim_attrs["COLOR_0"] = push_acc(np.ascontiguousarray(np.clip(COLOR, 0.0, 1.0), dtype=np.float32), 5126, "VEC4", target=34962)

    # Images keep their indices (None where the source had an external file); a texture whose image is gone is dropped
    out_images, img_map = [], {}
    for i, img in enumerate(images or []):
        if img and img.get("bytes"):
            img_map[i] = len(out_images)
            out_images.append({"bufferView": push_blob(img["bytes"]), "mimeType": img.get("mimeType", "image/png")})
    out_textures, tex_map = [], {}
    for i, t in enumerate(textures or []):
        t = json.loads(json.dumps(t))
        srcs = [t] + [e for e in t.get("extensions", {}).values() if isinstance(e, dict) and "source" in e]
        if any("source" in d for d in srcs) and all(d.get("source") in img_map for d in srcs if "source" in d):
            for d in srcs:
                if "source" in d:
                    d["source"] = img_map[d["source"]]
            if "sampler" in t and not (samplers and t["sampler"] < len(samplers)):
                t.pop("sampler")
            tex_map[i] = len(out_textures)
            out_textures.append(t)

    def scrub(node: Any) -> Any:
        """Remaps texture indices in a material; drops texture slots whose texture did not survive."""
        if isinstance(node, dict):
            out = {}
            for k, v in node.items():
                if isinstance(v, dict) and "index" in v and k.lower().endswith("texture"):
                    if v["index"] in tex_map:
                        out[k] = {**scrub(v), "index": tex_map[v["index"]]}
                    continue
                out[k] = scrub(v)
            return out
        if isinstance(node, list):
            return [scrub(x) for x in node]
        return node

    used = sorted({int(m) for m in np.unique(FM) if 0 <= m < len(materials)})
    mat_map = {m: i for i, m in enumerate(used)}
    out_materials = [scrub(materials[m]) for m in used]
    if not out_materials or np.any(~np.isin(FM, used)):
        mat_map[-1] = len(out_materials)
        out_materials.append({"name": "HyperRigPBR", "pbrMetallicRoughness": {"baseColorFactor": [0.82, 0.80, 0.78, 1.0], "metallicFactor": 0.08, "roughnessFactor": 0.52}})
    primitives = []
    for m in sorted(set(int(x) if int(x) in mat_map else -1 for x in np.unique(FM)), key=lambda x: mat_map[x]):
        sel = F[(FM == m) if m != -1 else ~np.isin(FM, used)]
        if not len(sel):
            continue
        acc_idx = push_acc(np.ascontiguousarray(sel.reshape(-1), dtype=idx_dtype), 5125 if use_u32 else 5123, "SCALAR", target=34963)
        primitives.append({"attributes": prim_attrs, "indices": acc_idx, "material": mat_map[m]})

    # Nodes: [0] Root -> [1] Mesh (skin=0), [2..2+J-1] Skeleton joints
    joint_base = 2
    name_to_node = {jt["name"]: joint_base + i for i, jt in enumerate(joints)}
    joint_nodes = []
    root_joint_nodes = []
    for i, jt in enumerate(joints):
        p = np.asarray(jt["pos"], dtype=np.float64)
        par_name = jt.get("parent")
        if par_name and par_name in name_to_node:
            par_i = name_to_node[par_name] - joint_base
            p_par = np.asarray(joints[par_i]["pos"], dtype=np.float64)
            rel = p - p_par
        else:
            rel = p
            root_joint_nodes.append(joint_base + i)
        joint_nodes.append({
            "name": jt["name"],
            "translation": [float(rel[0]), float(rel[1]), float(rel[2])],
        })

    for i, jt in enumerate(joints):
        par_name = jt.get("parent")
        if par_name and par_name in name_to_node:
            par_node = joint_nodes[name_to_node[par_name] - joint_base]
            par_node.setdefault("children", []).append(joint_base + i)

    nodes = [
        {"name": name, "children": [1, *root_joint_nodes]},
        {"name": f"{name}_Mesh", "mesh": 0, "skin": 0},
        *joint_nodes,
    ]
    bin_bytes = b"".join(chunks)

    gltf: dict[str, Any] = {
        "asset": {"version": "2.0", "generator": "lens-hyperrig 1.0"},
        "scene": 0,
        "scenes": [{"name": "Scene", "nodes": [0]}],
        "nodes": nodes,
        "meshes": [{
            "name": f"{name}_Mesh",
            "primitives": primitives,
        }],
        "skins": [{
            "name": f"{name}_Skin",
            "inverseBindMatrices": acc_ibm,
            "skeleton": root_joint_nodes[0] if root_joint_nodes else joint_base,
            "joints": [joint_base + i for i in range(len(joints))],
        }],
        "materials": out_materials,
        "accessors": accs,
        "bufferViews": bvs,
        "buffers": [{"byteLength": len(bin_bytes)}],
    }
    if out_images:
        gltf["images"] = out_images
    if out_textures:
        gltf["textures"] = out_textures
        if samplers:
            gltf["samplers"] = samplers
    ext = sorted(e for e in (extensions_used or []) if e.startswith(("KHR_materials_", "KHR_texture_", "EXT_texture_")) and e in json.dumps([out_materials, out_textures]))
    if ext:
        gltf["extensionsUsed"] = ext

    json_bytes = _pad4(json.dumps(gltf, separators=(",", ":")).encode("utf-8"), b" ")
    bin_padded = _pad4(bin_bytes, b"\x00")
    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_padded)

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    with open(out_path, "wb") as f:
        f.write(struct.pack("<III", GLB_MAGIC, GLB_VERSION, total_len))
        f.write(struct.pack("<II", len(json_bytes), CHUNK_JSON))
        f.write(json_bytes)
        f.write(struct.pack("<II", len(bin_padded), CHUNK_BIN))
        f.write(bin_padded)
