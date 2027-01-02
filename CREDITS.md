# Credits

## 3D car models

The five cars in the app are downloaded models, simplified for the app and sealed for the tunnel by
`geometry/imported.py`. The derived files are in `web/public/data/<key>/`. "Not in the file" means the download carries no author or
license, so nothing may be assumed: look it up on the page it came from before sharing those files.

| Key | Model | Author | Source | License | Changes allowed? | Sharing allowed? |
|---|---|---|---|---|---|---|
| `w17` | 2026 Mercedes W17 | Not in the file | Not in the file | Not in the file | Unknown | Unknown |
| `f2004` | 2004 Ferrari F2004 | Not in the file | Not in the file | Not in the file | Unknown | Unknown |
| `gt3` | Ferrari 296 GT3 | [MattDoesBlender](https://sketchfab.com/MattDoesBlender) | [Sketchfab](https://sketchfab.com/3d-models/ferrari-296-gt3-20-lives-nd-verstappencom-1fe4983aa1e648f39436d09e6af9ec23) | CC BY-NC-SA 4.0 | Yes, same license | Yes, not commercially |
| `svj` | Lamborghini Aventador SVJ Roadster | Not in the file | Not in the file | Not in the file | Unknown | Unknown |
| `urus` | 2025 Lamborghini Urus SE | [Ddiaz Design](https://sketchfab.com/ddiaz-design) | [Sketchfab](https://sketchfab.com/3d-models/2025-lamborghini-urus-se-cc113385b7e34481af5e50a2fb8b6b2e) | CC BY 4.0 | Yes | Yes, with credit |

Rules this project follows:

- A model's license is checked **before** it is used as tunnel geometry. The pipeline cleans the
  mesh, may swap its floor, and exports derived meshes, so "no derivatives" terms rule a model out
  for the tunnel, and "no redistribution" terms keep its files out of the repository.
- Model files are not git-ignored; a model is only committed once its license is recorded here as
  allowing redistribution.

## Disclaimer

Personal educational project. Not affiliated with or endorsed by any team or by Formula 1.
Car models are by their credited authors. Geometry is approximate, and the aero results do not
represent the real cars.

## Software

Taichi (GPU kernels), NumPy, SciPy, Matplotlib, trimesh, manifold3d, pymeshfix, three.js, Vite,
TypeScript. The lattice Boltzmann solver itself is written for this project; no CFD package does
the solving.
