# Credits

- Image to 3D: TripoSR by Stability AI and Tripo AI (https://github.com/VAST-AI-Research/TripoSR). Code and weights MIT. Runs on this computer from ~/.cache/lens-models/image3d.
- Background removal: rembg (https://github.com/danielgatis/rembg, MIT) with the IS-Net general-use model (isnet-general-use, Apache-2.0; downloaded by rembg on first use). BRIA RMBG-2.0 cuts sharper edges but is CC BY-NC 4.0 (non-commercial unless licensed from BRIA): use it only with that licence, through LENS_IMAGE3D_REMBG=bria-rmbg. Plain backgrounds are keyed out by colour without it.
- Mesh tools: trimesh (MIT), xatlas (MIT), fast-simplification (MIT), torchmcubes (MIT), SciPy and NumPy (BSD).
- The skeleton, skinning, orientation, colliders, texture baking and the GLB writer are model3d's own code.
