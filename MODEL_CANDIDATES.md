# Car models: final picks for the prototype

One Ferrari and one Mercedes per era. All are on Sketchfab, free, and need a login to
download. All are game-derived or of unclear origin, so they are for the **local prototype
only**: the files stay out of the repository (the models folder is git-ignored) and out of
anything public.

Chosen 2026-12-01 from public 3D-viewer inspection. Nothing has been downloaded yet.

| Era | Download first | Second car |
|---|---|---|
| 2021 | [Ferrari SF21](https://sketchfab.com/3d-models/gp-2021-sf21-d2d2c5faf70e4b44be06b4da5d33e2cf) · 494 k triangles | [Mercedes W11](https://sketchfab.com/3d-models/mercedesamg-f1-w11-eq-performance-asetto-corsa-ffbfb2d017294ed4b5601ce7c21649cb) · 185 k triangles |
| 2022 | [Ferrari F1-75](https://sketchfab.com/3d-models/2022-ferrari-f1-75-ce53f6bd404c41ceaebb29813e87cfb9) · 270 k triangles | [Mercedes W13](https://sketchfab.com/3d-models/2022-mercedes-w13-3bfe6eb0eaeb454d858fd26f42c8fc28) · 294 k triangles |
| 2023–2025 | [Ferrari SF-23](https://sketchfab.com/3d-models/scuderia-ferrari-f1-sf23-2023-ecb0f812bc454331bbe721655b0780ec) · 713 k triangles | [Mercedes W15](https://sketchfab.com/3d-models/mercedes-w15-c5f63bf44aec4461b6e3f36703aeed9e) · 423 k triangles |
| 2026 | [Mercedes W17](https://sketchfab.com/3d-models/2026-mercedes-w17-b806f1e70aa343219e7158169549b97b) · 268 k triangles | [Ferrari SF-26](https://sketchfab.com/3d-models/f1-ferrari-sf26-019a291542eb4a91a01772429fbb847d) · 272 k triangles |

## What was seen underneath

| Car | Underside in the viewer | Note |
|---|---|---|
| Ferrari SF21 | Closed; plank, bargeboards, diffuser strakes | |
| Mercedes W11 | Closed; plank, step, slotted floor edge, many-strake diffuser | A 2020 car: no detailed 2021 Mercedes was found. Same flat-floor generation, before the 2021 floor cut |
| Ferrari F1-75 | Closed; fences, tunnels, plank with skid detail, floor-edge wing | Finest floor detail seen for 2022; textured |
| Mercedes W13 | Detailed inlet fences and tunnels | Same uploader as the F1-75; textured |
| Ferrari SF-23 | Closed; inlet fences, tunnels, keel | Most triangles in its era; textured |
| Mercedes W15 | Closed; fences, tunnels, plank, floor-edge detail, upswept diffuser | Page says it is from F1 24. No textures listed, so the livery may be missing |
| Mercedes W17 | Closed; plank, stepped floor, vaned floor boards, floor-edge slots | Textured |
| Ferrari SF-26 | **Not checked** | Textured. Unknown floor, which is why it is the second car |

## How to add them

1. Download the GLB if Sketchfab offers it (otherwise FBX or OBJ, with textures).
2. Save as `web/public/models/<era>/<car>.glb`, for example `web/public/models/2022/ferrari_f1-75.glb`.
   Era folders: `2021`, `2022`, `2023-2025`, `2026`.
3. Tell me they are there. The first job of Phase 3 is to open each file and report what is
   really in it: whether the floor is closed, whether the wheels are separate, and the scale.

## Still unknown until a file is on disk

Whether each mesh is watertight, whether wheels and suspension are separate objects, and
which formats and textures the download includes.

---

The full research (about 70 candidates, licences, paid options, and the models that were
ruled out) is kept in [geometry/model_research_archive.md](geometry/model_research_archive.md).

---

## Tyler_Dave's uploads, checked 2026-12-28

From <https://sketchfab.com/Tyler_Dave/models> (about 434 models). Undersides were looked at in the
public viewer; nothing was downloaded. Links are `https://sketchfab.com/models/<id>`.

| Car | Underside seen | Triangles | Verdict | id |
|---|---|---|---|---|
| 2024 Red Bull RB20 | Inlet fences, tunnels, plank, diffuser | 365 k | **Get** | 4315ff70ec694ef0b7ebfb84145ef48c |
| 2026 Ferrari SF-26 | Plank, fences, stepped floor, diffuser | 272 k | **Get** | e5ca6cecdc42449283f4bed27360f2a7 |
| 2021 Red Bull RB16B | Plank, stepped flat floor, bargeboards | 241 k | **Get** | 81f071aa2dd04403b0b408c1b0d7b813 |
| Porsche 962C | Flat floor into two diffuser tunnels | 181 k | **Get** | 01f3b16009ce41ce91fe1b535500c1ba |
| 1979 Williams FW07 | Side skirts; panel between them looks flat from below; open at the engine | 423 k | Maybe | db7dece06d8b410d8ac923cff93eca28 |
| 1978 Brabham BT46B | Shaped side pods; needs a fan the tunnel does not model | 126 k | Maybe | 18e99a321aca4670a56659b498a2236d |
| 1999 Mercedes CLR | Plain flat plate | 218 k | Maybe | 8093f2ec022d476fb4b195666766a76c |
| 1991 Toyota Eagle MkIII | Plain flat plate, no tunnels modelled | 315 k | Skip | 628e46af3aeb42f2b3af1bb7af3babce |
| McMurtry Spéirling | Plain flat plate; also needs a fan | 211 k | Skip | 24a39a15bde049acbb3ede571cee0c8b |

The uploads are tagged CC Attribution, but the descriptions name no original author and some file names
look like game assets, so treat the licence as unproven: fine to try locally, not to publish.
