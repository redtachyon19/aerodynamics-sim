# Project brief: Ground-effect porpoising simulator with a 3D virtual wind tunnel

> This is the brief as given at the start of the project, kept verbatim as the reference
> for scope. The plan that answers it is in [PLAN.md](PLAN.md).

You are helping me build a physics portfolio project. Read this whole brief before writing any code. We will build the project in phases. At the end of each phase, stop and report back with what you built, the key numbers and plots, what passed, what failed, and anything you had to assume. Do not start the next phase until I say so. I care far more about correct, honest physics than about getting a lot of code written quickly.

## 1. What this project is

An interactive simulator that explains porpoising: the self-excited bouncing of ground-effect Formula 1 cars at high speed. The project works through the full chain:

1. 3D virtual wind tunnel (a GPU lattice Boltzmann solver I write myself) → runs real 3D airflow over F1 car models I download online (different liveries/seasons). It measures how downforce and its center of pressure depend on front and rear ride height (the aero map), including any loss of downforce at very low ride heights, and how far the force lags behind ride-height motion (the aero lag).
2. Vehicle model → heave-and-pitch dynamics with nonlinear springs, dampers, tire stiffness and bump stops, driven by the aero map and lag from step 1.
3. Stability analysis → solve for the equilibrium at each speed, linearize, track eigenvalues, and predict the speed where porpoising starts (a Hopf bifurcation).
4. Nonlinear simulation → confirm the prediction: below onset a disturbance decays; above it the disturbance grows into a limit cycle.
5. Interactive visual simulator (web) → the 3D car in its livery bouncing, the tunnel flow around it, and synced panels that show why it bounces.

The goal is to demonstrate understanding of the physics, not just a working solver. Every visual should help explain a mechanism.

### The core physics insight the project must get right and show clearly

* The floor's downforce against ride-height curve typically has a peak. Above the peak (normal side), downforce rises as the car gets lower. Below it (stall side), the flow under the floor chokes or separates and downforce drops as the car gets lower.
* Without aero lag, the normal side acts as a negative stiffness and can cause static divergence (the car sucks down), while the stall side acts as a positive (restoring) stiffness.
* With aero lag, the effect depends on the side. On the normal side, a lagged negative stiffness actually removes energy (adds damping). On the stall side, a lagged restoring force does positive work every cycle, and that is what drives the oscillation. So porpoising needs both conditions: speed pushes the equilibrium onto the stall side, and the lag pumps energy in.
* Derive this properly (the energy-per-cycle argument, and the Routh–Hurwitz condition for the linearized 1-DOF heave-plus-lag system) and show it in the write-up and in the simulator.

### Honesty constraints (read these twice)

* Downloaded hobby models are not the real cars. Real floor geometry is secret, and online models often have a crude, flat, or missing underside. Any aero map from them reflects the modeller's guess at the floor. The project must say this clearly.
* We cannot match real Reynolds numbers or resolve real boundary layers on consumer hardware. The tunnel is a large-eddy simulation at reduced resolution. Its results are qualitative and trend-level. The sensitivity study (Phase 5) exists to show how much the conclusions depend on the aero map.
* Never present simulated or illustrative numbers as real team data.

## 2. Tech stack and repo structure

* CFD: a lattice Boltzmann method (LBM) solver written by me, running on the GPU from Python. Use Taichi (runs on CUDA, Vulkan and Apple Metal) or NVIDIA Warp (CUDA only); pick based on my hardware in Phase 0. No commercial CFD, and no existing CFD package doing the solving. (FluidX3D, OpenFOAM etc. may be used only as an optional external cross-check, clearly labelled as such.)
* Geometry pipeline: Python with `trimesh` (plus `pymeshfix` or `manifold3d` for repair) to import, clean, scale, align, split into parts, and voxelize the downloaded models.
* Vehicle model and analysis: NumPy, SciPy, Matplotlib.
* Interactive simulator: Vite + TypeScript + three.js. Use plain canvas or a lightweight plotting library for the 2D panels.
* Data handoff: Python precomputes tunnel results (aero maps, lag fits, surface pressure per vertex, streamlines, vortex isosurfaces, underfloor pressure maps) and exports them in compact formats (JSON + binary buffers / GLB) to `web/public/data/`. The web app runs the vehicle model live in TypeScript so sliders respond instantly.
* Cross-check: write a test that runs the same vehicle simulation in Python and TypeScript (same parameters and initial conditions) and asserts the trajectories match to a tight tolerance.

Suggested layout (adjust if you have a good reason, and tell me why):

```
porpoising/
  README.md                 # overview, how to run, results summary
  PROJECT_BRIEF.md          # this file
  CREDITS.md                # 3D model sources, authors, licenses
  lbm/                      # GPU LBM core, D2Q9 + D3Q19/D3Q27 (reusable, see section 9)
    lattice.py  collision.py  boundaries.py  forces.py  turbulence.py  io.py
    tests/
  geometry/                 # mesh import, repair, scaling, part tagging, voxelization
  validation/               # 2D cylinder, 3D sphere, Ahmed body, convergence studies
  tunnel/                   # ride-height sweeps, dynamic tests, flow-field export
  vehicle/                  # heave/pitch model, equilibrium, linearization, sim
    tests/
  analysis/                 # onset prediction, sensitivity studies, figures
  web/                      # Vite + TS + three.js simulator
    public/data/  public/models/
    src/
  writeup/                  # final technical write-up (markdown + figures)
```

General rules:

* Use SI units internally everywhere (and document the lattice ↔ physical unit conversion explicitly). Convert only for display (km/h, mm).
* Every physical parameter lives in one config file per era (see section 7), with a comment saying where the value came from: a cited source, a derived value, a measurement from the model, or "illustrative assumption".
* Write unit tests for the physics, not just the plumbing.
* Never hard-code a plot or result. Never quietly tune parameters until a result looks "right". If you tune something, say so explicitly and explain why.
* If a validation fails, tell me. Don't paper over it.

## 3. Phase 0: Plan, hardware and resolution budget (no physics code yet)

* Ask me what hardware I have (GPU model and memory, or Apple Silicon and unified memory) and choose Taichi or Warp accordingly.
* Resolution budget: using my GPU memory, estimate the maximum number of lattice cells (state the bytes per cell for your chosen lattice and precision). Then compute, for (a) a full-car domain and (b) a floor-focused domain (section 6), the cell size and the number of cells across the smallest ride-height gap we want to study. Target at least about 8–10 cells across the gap for the floor-focused runs. If that's not achievable, say so plainly and propose options (smaller domain, local grid refinement, exaggerated ride heights, a symmetry plane, a scaled-down speed). Also estimate run time per simulation.
* Set up the repo skeleton, Python environment, and an empty Vite app that builds.
* Write a short `PLAN.md`: your understanding of each phase, the equations and numerical methods, the risks, and any questions for me.
* Stop and report.

## 4. Phase 1: Vehicle model and stability analysis (with an assumed aero map)

Build this first with a parameterized, assumed aero map so the dynamics are working before the tunnel exists.

### 1a. One-degree-of-freedom heave model

* State: ride height `h`, vertical velocity `h_dot`, aero force `F_a`.
* `m h'' = -k (h - h0) - c h' + F_bump(h) - F_a`
* First-order aero lag: `tau dF_a/dt = F_qs(h, V) - F_a`, where `F_qs = q(V) * S * C(h)`, `q = 0.5 rho V^2`, and `C(h)` has a peak (start with a smooth parameterized shape).
* Bump stop / plank contact: a stiff one-sided spring below a threshold ride height.
* Equilibrium solver at each speed. Be careful about multiple equilibria; detect and report folds.
* Linearize around the equilibrium, giving the characteristic polynomial `(m s^2 + c s + K)(tau s + 1) + dF_qs/dh = 0`, and compute the eigenvalues.
* Tests: with `tau = 0` and no aero, the natural frequency matches `sqrt(k/m)`; the Routh–Hurwitz boundary matches the speed where the eigenvalues numerically cross the axis; energy is conserved with damping and aero off.

### 1b. Two-degree-of-freedom heave and pitch model

* States: heave `z`, pitch `theta`, their rates, plus lagged aero states.
* Front and rear ride heights from heave and pitch; separate front/rear suspension springs and dampers, tire vertical stiffness in series, and front/rear bump stops.
* Aero as a function of both front and rear ride height: total downforce `F(h_f, h_r)` and center of pressure `x_cp(h_f, h_r)` (or equivalently front and rear axle loads). The tunnel will later supply exactly this 2D map.
* Equilibrium, numerical Jacobian (also check it against an analytical one where feasible), eigenvalues against speed, onset detection, and classification: divergence (a real eigenvalue crosses zero) or Hopf (a complex pair crosses).

### 1c. Nonlinear time simulation

* RK4 or `scipy.integrate.solve_ivp` (justify the choice; watch the stiffness from bump stops and a small `tau`).
* Experiment: at speeds just below and just above the predicted onset, apply a small disturbance; show it decays below and grows into a limit cycle above. Report the measured onset against the predicted onset.
* Energy diagnostics: cycle-averaged work done by the aero force against energy dissipated by the dampers.

Figures: eigenvalue locus against speed, onset against `tau`, phase portraits below and above onset, energy-balance plot.

Stop and report.

## 5. Phase 2: GPU lattice Boltzmann solver and validation

This solver must be generic and reusable (see section 9): 2D and 3D, arbitrary voxelized bodies, optionally moving.

* Lattices: D2Q9 for 2D; D3Q19 or D3Q27 for 3D (justify).
* Collision operator stable at high Reynolds number: e.g. BGK + Smagorinsky LES as a baseline, plus a more robust option (regularized, cumulant, or KBC) if BGK is unstable at the Re we need. Document the choice.
* Keep the lattice Mach number low (inflow velocity in lattice units ≲ 0.1) and document the compressibility error this implies.
* Boundary conditions: velocity inflow, pressure/zero-gradient outflow, slip side and top walls, moving-wall bounce-back for the ground (moving at freestream speed, like a rolling-road tunnel), and optionally moving-wall bounce-back on wheel surfaces to model rotating wheels.
* Solid boundaries: simple bounce-back first, then interpolated (Bouzidi-type) bounce-back for better wall accuracy if time allows.
* Forces: momentum exchange method, with forces summed per tagged part (floor, diffuser, front wing, rear wing, body, wheels) so we can see which part's downforce changes with ride height. Also compute center of pressure.
* Performance: report cells updated per second (MLUPS) on my hardware.

Validation (STOP GATE: do not continue to Phase 3 until this passes):

* 2D: flow past a circular cylinder at Re = 100: Strouhal number, mean drag, lift amplitude against published references (cite them). Grid convergence over at least three resolutions.
* 3D: flow past a sphere at low Re (e.g. Re = 100–300): drag coefficient and wake regime against published references.
* Automotive benchmark: the Ahmed body (the standard simplified car-body test case) at one or two slant angles near the ground. Compare drag and qualitative wake structure against the published experiments (e.g. Ahmed et al. 1984; Lienhart & Becker 2003). Expect imperfect agreement at our resolution; report it honestly.
* Resolution study on the Ahmed body: how the drag changes with grid spacing.

Stop and report with validation tables and plots.

## 6. Phase 3: Geometry pipeline and the virtual wind tunnel

### 3a. Geometry pipeline for downloaded models

* Import GLB/GLTF/OBJ/STL. Report triangle count, bounding box, units, up-axis, whether the mesh is watertight, and how many separate parts it has.
* Clean up: merge parts, remove interior/invisible geometry (cockpit interior, driver, engine), fix normals, fill holes, or use a robust inside/outside test (generalized winding number or flood fill from outside) so imperfect meshes still voxelize sensibly.
* Scale to real dimensions using a known reference (e.g. the regulation wheelbase or overall length for that season, cited), and align axes (x downstream, z up, ground at z = 0).
* Separate the wheels from the sprung body if possible, so ride height and pitch can change while the wheels stay on the ground. If the model's wheels aren't separate parts, try to split them by geometry; if that fails, report it and propose a workaround.
* Inspect the underside and report on it, with renders of the floor from below. Does the model actually have floor tunnels/diffuser detail matching its era, or is it flat or missing? This decides how meaningful its aero map is.
* Floor-swap option: build a parameterized floor generator per era (tunnel inlets, throat height, diffuser expansion, edge geometry) that can replace the model's floor. That gives a car that looks like the downloaded livery but has a floor we control and can vary in the sensitivity study. Run both versions (original floor and parameterized floor) where feasible and compare.
* Tag each voxel by part (floor, diffuser, wings, body, wheels) for per-part force output.
* Handle the wheel–ground contact patch sensibly (e.g. a small flattened contact region or a tiny gap, documented), since a tangent contact causes voxel artefacts.

### 3b. Two kinds of tunnel runs

* Full-car runs (for visuals and overall forces): the whole car in the domain at the resolution budget allows. Use these for the 3D flow visualization (surface pressure on the livery, streamlines, vortex structures) and total downforce and drag.
* Floor-focused runs (for the aero map): a tighter domain around the floor, diffuser and wheels (optionally with a symmetry plane), at much finer resolution, because the ride-height gap is only tens of millimetres. These produce the numbers the vehicle model uses.
* Show agreement (or not) between the two on overlapping quantities.

### 3c. Static ride-height sweep → aero map

* Sweep a grid of front and rear ride heights (dense where the floor force changes fastest). For each, run to a statistically steady state; record time-averaged total downforce, per-part forces, drag, and center of pressure, with error bars from the time averaging.
* Run the most important points at two or three resolutions and report how the curve moves. If the low-ride-height behavior (the peak/stall) changes a lot with resolution, say so. That tells us how much to trust it.
* Compare the trend qualitatively with published experiments on inverted wings and diffusers in ground effect (e.g. Zerihan & Zhang on wings in ground effect; Ruhrmann & Zhang on diffusers in ground effect). Cite what you use.
* Export: the 2D aero map `F(h_f, h_r)`, `x_cp(h_f, h_r)`, plus flow data for visualization at selected ride heights: surface pressure per vertex on the car mesh, streamline polylines, a vortex isosurface (Q-criterion) mesh, and an underfloor pressure map.

### 3d. Dynamic test → aero lag

* Dynamic 3D runs are expensive. First estimate the lag from the convective time scale (floor length / freestream speed) and from the time the force takes to settle after a sudden ride-height step in the tunnel.
* If the budget allows, run a few forced-oscillation cases (moving the sprung body up and down sinusoidally at several reduced frequencies `k = omega L / (2U)`, on both sides of the peak), extract gain and phase, and fit a first-order lag `tau`. Report whether one `tau` fits, or a richer transfer function is needed.

Stop and report, with renders of the flow.

## 7. Phase 4: Eras, coupling and onset prediction

Era presets. I will choose specific cars/liveries from different seasons. Each era gets a model (from me) and a parameter set:

* 2021-style: flat-floor era, low ride-height sensitivity, little underfloor ground effect.
* 2022-style: first year of Venturi-tunnel floors, the year porpoising was worst.
* 2023–2025-style: matured tunnel floors after the regulators' anti-porpoising changes. Research what actually changed (e.g. floor-edge and diffuser-throat height changes, oscillation metrics) and cite sources.
* 2026-style: Venturi tunnels removed in favor of a flatter floor and larger diffuser, plus active aero with a low-drag straight-line mode. Research and cite the details. If feasible, run the tunnel in both wing modes and show how the mode switch changes the onset.

For each era: mass, suspension stiffness ranges and ride heights (cited where public, otherwise labelled illustrative), the tunnel-derived aero map, and the lag.

Coupling: replace the assumed aero map and lag from Phase 1 with the tunnel results (document any scaling, e.g. from simulated Re to full speed). Then:

* Predict the onset speed per era from the eigenvalue analysis.
* Confirm it with nonlinear simulations.
* Sensitivity study: how the predicted onset moves when you vary the aero-map peak location and steepness (via the parameterized floor), `tau`, damping and spring stiffness. Show which parameters matter most.

Stop and report.

## 8. Phase 5: The interactive web simulator

One page, everything synced, running smoothly in a modern browser.

Main 3D view (three.js):

* Load the car model for the selected era from `web/public/models/`, with the same scale/alignment/part split as the geometry pipeline (export a cleaned GLB from Python so the web and the tunnel use identical geometry).
* Pivot hierarchy so the sprung body heaves and pitches while the wheels stay on the ground. Show the ride-height motion with a visible exaggeration factor (labelled in the UI).
* Underfloor suction shown as a colored glow under the car that tracks the current floor force.
* Force arrows for front and rear downforce and suspension forces, scaled live.
* Moving road texture or ground markers that scroll with speed. Orbit camera plus preset views (side, low rear three-quarter, underside).
* If no model file is present, fall back to a simple procedural placeholder car, so the app always works.

3D wind tunnel view:

* The same car with surface pressure painted onto it (toggle between livery and pressure).
* Streamlines (animated particles moving along them), vortex isosurfaces, and an underfloor pressure map viewed from below.
* A ride-height slider (front and rear, or heave and pitch) that scrubs through the precomputed tunnel runs, with the aero map filling in as you scrub.
* If dynamic runs were done: play the oscillating test with ride-height and force traces showing the phase lag.

Synced panels:

1. Aero map: downforce against ride height (a slice through the 2D map along the current pitch, or a heatmap of `F(h_f, h_r)` with the current state as a dot), the suspension load line, the equilibrium marked, the stall and normal regions shaded, a ring for the no-lag force, and a dot for the actual lagged force.
2. Phase portrait of ride height against vertical velocity, with a fading trail.
3. Eigenvalue plot with the current poles, the full locus over the speed range in the background, and the unstable half-plane shaded.
4. Energy balance: cycle-averaged aero work in against damper dissipation.
5. Time traces: front and rear ride height, and aero force.

Controls: speed slider, era/livery selector, toggles for each physical effect (aero lag on/off, bump stops on/off, tire stiffness on/off, pitch coupling on/off, original vs parameterized floor, active-aero mode for 2026), damping and stiffness sliders, "kick the car" button, reset, play/pause, playback speed.

Readouts: equilibrium front/rear ride height, predicted onset speed and type (divergence / Hopf), simulated oscillation amplitude and frequency, and state (settled / porpoising / on bump stop).

"Try this" guide panel: short guided experiments, e.g. "Set lag to 0 and push the speed to max: why doesn't it porpoise?", "Switch from 2022 to 2026 and compare onset speeds", "Scrub the tunnel ride height down and watch the underfloor pressure: where does the suction collapse?"

Design: clean, readable, works in light and dark mode, sensible on a laptop screen. Plots must be legible, with labelled axes and units. Keep large tunnel data lazy-loaded so the page opens fast.

Stop and report, with screenshots.

## 9. Reuse requirement: the same solver will drive a second project

I'm also building a swimming dolphin-kick project: a 2D pitching and heaving foil (modelling a swimmer's feet) in open water, mapping thrust and power against kick frequency and pitch phase. It will use this same LBM core in 2D (D2Q9). So:

* Keep `lbm/` independent of anything F1-specific. Bodies, prescribed motions, boundary conditions and force outputs are all configured from outside.
* Support moving bodies with prescribed heave + pitch (e.g. moving-boundary bounce-back with refilling of newly uncovered fluid cells, or an immersed-boundary LBM; justify the choice), and open (non-wall) top/bottom boundaries.
* Document the API in `lbm/README.md`.

## 10. 3D models and liveries (assets I provide)

* I will download car models of specific liveries from different seasons and place them in `web/public/models/<era>/`. Write a short guide in the README on what makes a model usable for the tunnel (not just visuals): a modelled underside/floor, separate wheels, reasonable triangle count, few overlapping or loose parts. Also explain how to convert other formats to GLB (e.g. via Blender).
* The models are used both for visuals and as tunnel geometry. Report each model's fitness for the tunnel in Phase 3a.
* Create `CREDITS.md` listing each model's source URL, author, and license, plus a manifest file per era with that information, and show the credits in the app.
* Check each license allows what we're doing. We modify the geometry (cleanup, floor swap) and export derived meshes. Licenses with "no derivatives" terms may forbid that, and some forbid redistribution. Flag any model whose license doesn't allow our use. Keep non-redistributable files out of the public repo (`.gitignore`), and make the app work without them (placeholder fallback).
* Add a short disclaimer in the README and app footer: personal educational project, not affiliated with or endorsed by any team or by Formula 1; car models by their credited authors; geometry is approximate and the aero results do not represent the real cars.

## 11. Phase 6: Write-up

A technical write-up in `writeup/` (markdown with figures) that I can put in my portfolio:

1. The problem and why it matters (porpoising in the 2022 cars, the regulatory response, the 2026 floor change).
2. The physics: the aero map with a peak, negative/positive aero stiffness, the lag, the energy argument, the Hopf bifurcation.
3. Methods: LBM solver, validation results, geometry pipeline, tunnel experiments, vehicle model, stability analysis.
4. Results: aero maps per era, lag estimates, predicted against simulated onset, sensitivity study, the best flow renders.
5. Limitations, stated plainly: hobby-model geometry, resolution and Reynolds number, LES modelling, Mach-number error, illustrative parameters, and what would change with real geometry and higher-fidelity CFD.
6. What I'd do next.

Also a short, punchy README summary with 3–4 headline figures and a GIF of the simulator.

## 12. How to work with me

* Explain your reasoning for physics and numerical choices in plain language as well as equations; I want to learn from this, not just receive code.
* Before long computations, estimate the run time and memory, and tell me. Prefer small fast runs first, then scale up.
* When you're unsure about a physics choice, give me the options and the trade-offs rather than silently picking one.
* *(The brief as received ended with an empty bullet here; it may have been cut off.)*
