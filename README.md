# Aerodynamics Sim

A simulator for race car aerodynamics. Set up a car, pick an experiment, and compare the result with a ghost
car. Every experiment uses the same car, the same setup and the same 3D wind tunnel data.

| Experiment | What you find out | How it is solved |
|---|---|---|
| **Downforce** | Downforce, drag and balance, part by part, with the pressure on each wing section and under the floor | Saved runs of a self-written 3D lattice Boltzmann wind tunnel; wing angles solved live with a panel method |
| **Porpoising** | How far the air pushes the car down, and whether it porpoises | Heave-and-pitch model on springs, stepped live |
| **Straight Line** | Top speed, and what opening the wings (DRS, active aero) is worth | Power balance and the equation of motion |
| **Cornering** | How much speed downforce adds in a bend | Grip balance |
| **Following** | Dirty air in the corner, the slipstream on the straight, and whether you can pass | Wake with conserved momentum, two cars racing |
| **Full Lap** | How much wing is right for a circuit | Quasi-steady lap of two made-up circuits |

Each experiment is one page. The governing equation comes first, with a live value under every term. Point at a term
to light up its arrow on the car. The figure is a 3D scene you can drag at any time, with the track, a ghost car, airflow,
and livery or pressure on the surface. Graphs sit beside it and the controls underneath. Below are the results, a plot of any result against any
variable, and the full derivation with the current numbers filled in.

The ghost is either a setup you saved or your own car with its downforce switched off. All experiments share one car
setup, except **Porpoising**, where the W17 starts from a stiff, low setup that bounces and the other cars start as built.

### How the pieces fit together

1. The 3D tunnel gives the downforce and drag of each part at ten combinations of ride height and rake.
2. A 2D panel method works out how much a new flap angle changes each wing, as a ratio, and scales the 3D result.
   Opening a wing for DRS is the same calculation, so the drag it saves is calculated, not typed in.
3. Every experiment reads the resulting car from `web/src/sim/aero.ts`.

The tunnel gives far too little downforce, so the setup has a **downforce correction**. It is a plain multiplier for
exploring what a stronger car would do. It is 1 by default and does not make the tunnel more accurate.

```bash
npm --prefix web install
```

```bash
npm --prefix web run dev
```

## Can the results be trusted?

| Model | Compared with | Result |
|---|---|---|
| Panel method | Exact flow round a Karman-Trefftz wing | 0.4 to 0.9% low with 320 panels, and the error halves when panels double |
| Boundary layer | Published drag of a NACA 0012 wing | 0.6% high |
| Drag, cornering | Closed formulas | Equal to 5 or more digits |
| Slipstream | Momentum missing from the wake | Equal to 5 digits. The wake's width is assumed |
| Lap time | Lap of a perfect circle | 0.3% |
| Shared car | Sum of the parts against the tunnel totals | Equal to 4 digits for every car |

```bash
npm --prefix web test
```

This shows the equations are solved correctly, not that they describe a particular car. The dirty air loss, the width
of the wake and the time the air takes to react are assumed values.

## The 3D wind tunnel

A GPU lattice Boltzmann solver runs air over five cars, made from downloaded models (below), at ten
combinations of ride height and rake. The app shows the airflow, the pressure and where the downforce comes from.

These results are qualitative, and some of them are wrong. Downforce is given as C·S in m² for the whole car.

- **Results depend on how the car lines up with the 20 mm grid.** These checks used a generic 2022-style car from `geometry/f1car.py`, which is no longer in the app: 5 mm of ride height
  moves the rear wing between about 0.55 and 0.76, and the total by about 0.3. Heights 45, 65, 85 and
  105 mm share one alignment (total 1.85, 1.48, 1.31, 0.80); 60, 80 and 100 mm share another
  (1.21, 1.02, 0.77). The rise towards the road holds within each set; a comparison between sets does not.
  A 15 mm grid only cuts the 100 to 105 mm rear wing jump from about 0.20 to 0.14. The likely cause is the slot
  between wing and flap: it is narrower than a cell, so it is filled in, differently at each height.
- **A point may not be repeatable.** A generic 2026-style car at 80 mm, 30 mm rake gave 1.00 in the sweep and 0.26 from
  a fresh start. The bump in that car's curve is not real. The error bars only cover unsteadiness in time.
- **Downforce is far too low** (W17: about 269 kg at 250 km/h with the app's default setup).
- **The ranking of the cars is not reliable.**
- **The floor depends strongly on the road model.** The present one (`"road"` in `lbm/solver.py`) replaced a
  bounce-back road that amplified noise next to the ground and hid most of the ground effect.
- **Floor stall is assumed, not simulated.** Below the lowest tested height the vehicle model uses an
  assumed roll-off (`tunnel/couple.py`).
- **The aero lag is assumed.** The step test (`tunnel/lag.py`) only measured its own pressure pulse.
- **Only the 296 GT3 is predicted to porpoise as built**, near 290 km/h. Given the points above, that says little about real cars.
- **Validation:** the cylinder matches and sphere drag is within 5%, but the sphere's wake at Re 300 sheds at a
  third of the right rate, and Ahmed body drag is off by -18% to +54% without settling as the grid is refined.

How the solver compares with published cases is in [validation/RESULTS.md](validation/RESULTS.md).
Phase 1 (vehicle model with a fully assumed aero map) is in
[writeup/figures/phase1/](writeup/figures/phase1/); the original plan is in [PLAN.md](PLAN.md).

> **Disclaimer.** Personal educational project. Not affiliated with or endorsed by any team or by
> Formula 1. Car models are by their credited authors ([CREDITS.md](CREDITS.md)). Geometry is
> approximate and the aero results do not represent the real cars. The tunnel is a reduced-resolution
> large-eddy simulation; its results are qualitative and trend-level.

## Cars made from downloaded models

2026 Mercedes W17, 2004 Ferrari F2004, Ferrari 296 GT3, Lamborghini Aventador SVJ Roadster and Lamborghini Urus SE.
`geometry/imported.py` makes two copies of each: a simplified one with its paint, which the app draws, and a sealed
one, which the tunnel uses. Sealing is needed because these models are thin sheets with open seams.

- **Air does not flow through the car.** Radiators, brake ducts and engine bays are closed. The cockpit of the
  open Aventador stays open.
- **The shape is the artist's**, not the manufacturer's, and is scaled to the published wheelbase.
- **Mass and power are approximate published figures. Tyre grip and spring rates are assumed.**
- **Wing angles use a typical wing section**, not the real one. Flaps do not move on the drawn car.
- **Thin wings depend on the grid.** With the usual 0.42 cells of thickening, the 296's wing alone gave -1.3 to +0.6 m²
  depending only on how it lined up with the grid. The GT and road car wings are thickened by a full cell, which gives
  0.4 to 0.7. They are fatter than the real ones.
- **The Aventador's rear wing still reads slight lift** at nearly every height, and why is not known. The app keeps that
  value and only makes a change of angle act in the right direction.
- **The 296's body lift jumps** between nearby ride heights (0.4 to 2.1 m²), and **the Urus lifts** about 0.9 to 1.8 m²,
  far more than a real SUV.

Put the model at `runs/models/<key>.glb`, then:

```bash
uv run --with pillow --with scikit-image python -m geometry.imported svj
```

```bash
uv run --with pillow python -m tunnel.sweep svj
```

## Layout

| Folder | Contents | Phase |
|---|---|---|
| `lbm/` | GPU lattice Boltzmann core (2D and 3D), independent of anything F1-specific | 2 |
| `geometry/` | Generic F1-style cars used for testing the tunnel, the import of downloaded models, and mesh primitives | 3 |
| `validation/` | Cylinder, sphere, Ahmed body, convergence studies | 2 |
| `tunnel/` | Ride-height sweeps, lag test, export, coupling to the vehicle model | 3 |
| `vehicle/` | Heave/pitch model, equilibrium, linearization, simulation | 1 |
| `analysis/` | Onset prediction, sensitivity studies, figures | 1, 4 |
| `config/eras/` | One parameter file per era, every value with its source | 4 |
| `tools/` | Hardware benchmark and resolution budget | 0 |
| `web/src/model/` | The browser physics: wings, boundary layer, straight, wake, cornering, lap. No browser code | |
| `web/src/sim/` | The shared setup and car, and the six experiments with their equations | |
| `web/src/main.ts`, `scene.ts` | The workspace and the 3D view | |
| `web/` | The app itself (Vite, TypeScript, three.js, KaTeX) and its tests | 5 |
| `writeup/` | Technical write-up | 6 |

## Running

Python (3.12, managed with [uv](https://docs.astral.sh/uv/)):

```bash
uv sync --group dev --group geometry
```

```bash
uv run python tools/bench_throughput.py --n 256 --layout split
```

```bash
uv run python tools/resolution_budget.py --write
```

Tests (physics unit tests for the vehicle model):

```bash
uv run pytest
```

Phase 1 experiments and figures (about 75 s):

```bash
uv run python -m analysis.phase1
```

Wind tunnel (12 to 29 minutes per car on an M4 Pro; results go to `runs/` and `web/public/data/`):

```bash
uv run --with pillow python -m tunnel.sweep w17
```

Validation (see the top of `validation/cases.py` for the cases):

```bash
uv run python -m validation.cases ahmed 25 0.02
```

## Hardware this was planned on

Apple M4 Pro, 16-core GPU, 24 GB unified memory. Taichi on Metal, single precision. Measured
throughput about 1,400 million cell-updates per second for a bare D3Q19 kernel. What that buys,
and what it does not, is in [PLAN.md](PLAN.md) section 2.

## Choosing a car model for the tunnel

A model that looks good can still be useless as tunnel geometry. Check, roughly in this order:

1. **A modelled underside.** Turn the model over. If the floor is flat, missing, or just the
   inside of the top surface, the model has nothing to say about ground effect. Tunnels, a
   diffuser and floor edges matching the era are what make the aero map mean something.
2. **Separate wheels.** Ride height and pitch are changed by moving the body while the wheels
   stay on the ground. Wheels as separate objects make that trivial; fused wheels have to be cut
   off by geometry, which may fail.
3. **A reasonable triangle count.** Roughly 100 k to 2 M. Lower usually means a blocky floor;
   much higher slows the pipeline for no gain, since the tunnel grid is millimetres, not microns.
4. **Few loose or overlapping parts.** Hundreds of intersecting shells, floating decals as
   geometry, or a driver and engine inside the body all have to be cleaned out.
5. **A license that allows modification.** The pipeline repairs the mesh, may replace the floor,
   and exports derived meshes. "No derivatives" licenses do not allow that. Licenses that forbid
   redistribution are usable locally but the files stay out of the repository.

Record the source, author and license in `web/public/models/<era>/manifest.json` (template in
[web/public/models/README.md](web/public/models/README.md)) and in [CREDITS.md](CREDITS.md).

### Converting to GLB

The pipeline reads GLB, glTF, OBJ and STL directly. For anything else (FBX, BLEND, 3DS, DAE),
use Blender: *File → Import* the model, check the scale and that Z is up, then
*File → Export → glTF 2.0 (.glb)* with *Apply Modifiers* on. Keep objects separate (do not join
the wheels to the body) and keep the materials, which carry the livery.
