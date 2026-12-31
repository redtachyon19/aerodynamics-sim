# PLAN

> Written in Phase 0 and kept as the original plan. What was built, and how well it works, is in
> [README.md](README.md).

Phase 0 deliverable. It records what was measured on the hardware, the resolution budget, my
understanding of each phase, the equations and numerical methods, the risks, and the questions
that need an answer before Phase 1 or Phase 2 starts.

Numbers in sections 1–2 are produced by `tools/bench_throughput.py` and
`tools/resolution_budget.py`; the full generated tables are in
[tools/resolution_budget.md](tools/resolution_budget.md). Nothing here is a physics result yet.

---

## 1. Hardware and framework

| | |
|---|---|
| Machine | MacBook Pro, Apple M4 Pro, 16-core GPU, 24 GB unified memory, Metal 4 |
| Framework | **Taichi 1.7.4, Metal backend** (NVIDIA Warp is CUDA-only, so it is not an option here) |
| Metal limits (measured) | recommended working set 19.1 GB; largest single buffer 14.3 GB |
| Precision | **float32 only.** Apple GPUs have no 64-bit floats, so the lattice is single precision |

Four things were measured rather than assumed:

1. **Throughput: ~1,400 MLUPS** for a bare D3Q19 BGK stream-and-collide in a periodic box, flat
   from 256³ to 416³ cells (2.6–10.9 GB). Sustained over 2.5 minutes at 384³ (8.6 GB): 1,405 MLUPS, so no throttling on that time scale
   (multi-hour behaviour is still untested).
   This is a ceiling. The real solver adds walls, LES, part tags and force sums; the budget below
   assumes it reaches **60% of that (836 MLUPS)**. That 0.6 is an assumption until Phase 2 measures it.
2. **A silent 4 GB addressing limit.** When all populations live in one Taichi field tree larger
   than 4 GB, the run does not fail: it reads back wrong values (error 0.31 on values of order
   0.03–0.3) and reports a plausible speed. Splitting the populations over several trees
   (largest buffer 1.4 GB) addresses a 10.9 GB lattice correctly at the same speed.
   *Consequence:* the solver must use a split layout, and every production run starts with an
   addressing self-check.
3. **Memory layout matters.** Struct-of-arrays is 1.8× faster than array-of-structs at 256³
   (1,395 vs 756 MLUPS).
4. **Single-precision drift.** Total mass drifted by 2.5×10⁻⁸ per step. Harmless on its own, but
   it shows the populations should be stored as deviations from their rest values (`f_i − w_i`),
   otherwise the flow signal sits in the last few digits of each number. This matters most for
   the force, which is a small difference of large sums; force accumulation will use compensated
   (Kahan) summation or per-slab sums combined in float64 on the CPU.

## 2. Resolution and run-time budget

### 2.1 Bytes per cell and maximum cell count

D3Q19, float32, plus 18 B of auxiliary data per cell (1 B wall flag, 1 B part tag, 16 B running
mean of density and velocity for flow export). Lattice budget: **12 GB** (assumption: half the
RAM; 10.9 GB was tested).

| Storage scheme | Bytes per cell | Max cells in 12 GB |
|---|---|---|
| Two lattices (read A, write B) — simple, the Phase 2 starting point | 170 | **71 M** |
| In-place streaming (AA-pattern or esoteric-pull), one copy | 94 | **128 M** |

D3Q27 would cost 234 B / 126 B instead: 30–40% fewer cells for better isotropy. Section 5.2.

### 2.2 The two scaling laws that set everything

With cell size `dx`, domain volume `V`, car length `L`, lattice inflow speed `u_lb`, and a run
lasting `n` convective times `T_c = L/U`:

- cells: `N = V / dx³`
- time steps per `T_c`: `(L/dx) / u_lb` — a fluid parcel moves `u_lb` cells per step, so finer
  cells mean proportionally more steps
- total work: `n · V · L / (u_lb · dx⁴)`

**Memory grows like `dx⁻³`, run time like `dx⁻⁴`.** Halving the cell size costs 8× the memory and
16× the time. Physical speed drops out entirely: a slower tunnel is not cheaper, it only lowers
the Reynolds number (which helps stability, not cost).

### 2.3 Finest grid that fits in memory (symmetry plane used everywhere)

| Domain | Size L × W/2 × H (m) | Blockage | Storage | Cells | dx (mm) | Cells in a 30 mm gap | Gap that gets 8 cells | Hours per run (30 T_c) |
|---|---|---|---|---|---|---|---|---|
| (a) Full car | 18 × 3 × 3 | 8% | two-lattice | 71 M | 13.2 | 2.3 | 106 mm | 3.9 |
| (a) Full car | 18 × 3 × 3 | 8% | in-place | 128 M | 10.8 | 2.8 | 87 mm | 8.6 |
| (b) Floor-focused | 9 × 1.5 × 1.4 | **36%** | two-lattice | 71 M | 6.4 | 4.7 | 52 mm | 12.0 |
| (b) Floor-focused | 9 × 1.5 × 1.4 | **36%** | in-place | 128 M | 5.3 | 5.7 | 42 mm | 26.4 |

### 2.4 What each grid spacing costs in the floor-focused domain

`u_lb = 0.05`, 15 `T_c` per point (5 to re-settle from a neighbouring ride height, 10 to average).

| dx (mm) | Cells | Fits in 12 GB? | Hours per point | 5×5 map | Cells in 30 mm gap | Gap with 8 cells |
|---|---|---|---|---|---|---|
| 10 | 19 M | yes | 1.0 | 1.1 days | 3.0 | 80 mm |
| 8 | 37 M | yes | 2.5 | 2.6 days | 3.8 | 64 mm |
| 6.4 | 72 M | in-place only | 6.2 | 6.4 days | 4.7 | 51 mm |
| 5.3 | 127 M | in-place only | 13.1 | 13.7 days | 5.7 | 42 mm |
| 4 | 295 M | no (28–50 GB) | 40 | 42 days | 7.5 | 32 mm |
| 1.25 | 9.7 G | no (910 GB+) | 4,200 | — | 24 | **10 mm** |

### 2.5 Verdict, stated plainly

**The target of 8–10 cells across the smallest ride-height gap is not achievable in 3D on this
machine for realistic gaps.**

- Real ground-effect cars run the floor tens of millimetres off the ground, and the interesting
  physics is at 10–30 mm. Eight cells across 10 mm needs `dx = 1.25 mm`: 9.7 billion cells for
  the tight box, or 1.7 billion (162 GB) even if only the underfloor region were refined. That
  is 13–75× this machine's memory, and thousands of hours.
- What fits is `dx ≈ 5–6 mm`: **about 2 cells across a 10 mm gap, 5–6 across 30 mm, and 8 cells
  only for gaps of 42–52 mm or more.**
- Run time bites before memory does. A 25-point `(h_f, h_r)` map is affordable only at
  `dx ≈ 8–10 mm` (1–2.6 days of GPU time).
- The tight box that makes 5–6 mm possible has **36% blockage**. Slip walls that close squeeze
  the flow and inflate every force coefficient; this is a second, separate problem.

### 2.6 Options

| # | Option | What it buys | What it costs |
|---|---|---|---|
| A | **Symmetry plane** (already in the tables) | 2× cells | Suppresses left–right asymmetric wake modes; fine for mean forces |
| B | **Study a resolvable range of ride heights** (the brief's "exaggerated ride heights"): sweep gaps of roughly 25–120 mm, report in non-dimensional form (`h / L_floor`, `h /` throat height), and design the parameterized floor so its downforce peak falls inside that range | An aero map whose peak is resolved by 5–15 cells. Published diffuser-body experiments put the peak at ride heights of a few percent of body length (to be checked against the papers in Phase 3), which for a 3.5 m floor is inside this range | The dimensional ride heights are not F1 ride heights. The mechanism is studied, not the real car's numbers. Must be stated in every figure |
| C | **2D high-resolution slice (D2Q9)** of the floor centreline | 10 cells across a 10 mm gap for ~4 h per point (dx = 1 mm). A cheap, direct test of how the stall changes with gap resolution. Also exercises the 2D path the dolphin-kick project needs | 2D has no edge vortices and over-predicts separation. It is a resolution probe, not an aero map |
| D | **One level of 2:1 grid refinement**: fine box around the car inside a coarse far field | Cuts blockage from 36% to 8%. With the 18 × 3 × 3 m far field at `2·dx` it roughly doubles the memory and adds ~50% run time at equal `dx` (equivalently, ~25% coarser `dx` at equal memory); a third, coarser level would trim that. Does **not** help the gap | The riskiest piece of solver work in the project (interface rescaling, sub-cycling, on a GPU). Weeks, not days |
| E | In-place streaming | 1.8× cells → 18% smaller `dx` | Trickier boundary code; no help with run time |
| F | Smaller domain still (floor-only body, no wings or bodywork) | A simple body that can be compared directly with the published diffuser-in-ground-effect experiments | The F1 wheels dominate frontal area, so blockage stays high; and it is no longer "the car" |
| G | Scaled-down speed | Nothing for resolution or cost (2.2). Lower Re is easier to keep stable and is already implied by using LES | — |

**My recommendation:** A + B + C as the baseline. Run the 2D map at `dx ≈ 8–10 mm`, re-run one
heave slice (5–6 points) at 6.4 mm and, if in-place streaming is done, 5.3 mm, and use the 2D
slice to show how the low-ride-height behaviour moves as the gap goes from 2 to 20 cells.
Measure the blockage error directly by repeating a few points in the full-car domain at equal
`dx` (the brief's 3b comparison). Treat D as a stretch goal, decided after Phase 2 validation.
This is a choice with real trade-offs, so it is question Q1 below.

### 2.7 One consequence for the solver scope

With simple (halfway) bounce-back the wall can only sit on cell faces. At `dx = 6–10 mm` a ride
height could then only change in 6–10 mm steps, and the aero map would be a staircase; a
forced oscillation of a few millimetres would be invisible. **Interpolated (Bouzidi-type)
bounce-back, which carries the sub-cell wall distance, is therefore required, not optional.**
I propose moving it from "if time allows" to the Phase 2 core (Q2).

---

## 3. Physics and equations

Conventions: SI throughout. `h` is ride height (up positive). `F_a ≥ 0` is downforce (acts
downward). `x` is downstream, `z` up, ground at `z = 0`.

### 3.1 One-DOF heave with first-order aero lag

```
m h'' = −k (h − h0) − c h' + F_bump(h) − F_a
τ F_a' = F_qs(h, V) − F_a,     F_qs = ½ ρ V² S C(h)
```

Equilibrium at speed `V`: `k (h0 − h_e) + F_bump(h_e) = F_qs(h_e, V)`. More speed, more
downforce, lower `h_e`. Because `C(h)` has a peak there can be more than one solution; the
solver will bracket all roots on a fine `h` grid and track branches with speed, reporting folds.

Linearizing about `h_e` with `G = ∂F_qs/∂h` (normal side `G < 0`, stall side `G > 0`) and
`K = k +` bump-stop stiffness:

```
(m s² + c s + K)(τ s + 1) + G = 0
m τ s³ + (m + c τ) s² + (c + K τ) s + (K + G) = 0
```

Routh–Hurwitz for a cubic (all coefficients positive, and `a₂ a₁ > a₃ a₀`) gives two boundaries:

- **Divergence** when `K + G < 0`, i.e. `G < −K`. Only possible on the normal side: the negative
  aero stiffness beats the spring and the car sucks down. Independent of `τ`.
- **Hopf (porpoising)** when `G > G_c = c (1/τ + c/m + K τ/m)`. Only possible on the stall side,
  since `G_c > 0`. As `τ → 0`, `G_c → ∞`: no lag, no porpoising. `G_c` is smallest at
  `τ = √(m/K) = 1/ω_n`, where it equals `4 ζ (1 + ζ) K`. Onset frequency:
  `ω² = (c + K τ)/(m τ)`.

Both boundaries were checked against numerically computed roots for 2,000 random parameter sets
before being written here. Phase 1 turns that check into a unit test.

### 3.2 Energy per cycle

For `h = h_e + A sin ωt`, the lagged force is `δF = G A sin(ωt − φ) / √(1 + ω²τ²)` with
`tan φ = ωτ`. Work done on the car by the aero force over one cycle:

```
W_aero = ∮ (−δF) h' dt = π G A² · ωτ / (1 + ω²τ²)
W_damper = −π c ω A²
```

`W_aero` has the sign of `G`. On the normal side the lagged force takes energy out (it adds
damping); on the stall side it puts energy in. Setting `W_aero + W_damper = 0` gives
`G = c (1 + ω²τ²)/τ`. Evaluated at the true flutter frequency `ω² = (c + K τ)/(m τ)` this is
exactly the Routh–Hurwitz threshold `G_c`, with no approximation (unit-tested in Phase 1; an
earlier draft of this plan used `ω² ≈ K/m` and so lost the `c²/m` term). Two derivations, one
answer.

Why speed matters twice: `G = ½ ρ V² S C'(h_e)` grows with `V²`, and `h_e(V)` slides down the
curve towards and past the peak. Porpoising needs both: the equilibrium on the stall side, and
`G` large enough to beat `G_c`.

### 3.3 Two-DOF heave and pitch

States `z, θ, z', θ'` plus lagged aero states. With axle distances `a` (front) and `b` (rear)
from the centre of mass, `h_f = z − a θ + …`, `h_r = z + b θ + …`; each corner has suspension
spring and damper in series with a tire spring, plus a bump stop. Aero enters as front and rear
axle loads built from `F(h_f, h_r)` and `x_cp(h_f, h_r)`.

*Decision taken in Phase 1:* the point between the suspension and the tire is given its real
(unsprung) mass, one per axle, so the model has 10 states rather than the brief's 6. A massless
point would turn the equations into an algebraic constraint whenever damping is switched off.
The alternative (a massless hub, one first-order state per axle) has fewer parameters but cannot
be run undamped. Bump stops are modelled as plank-to-ground contact, a function of ride height.

Equilibrium by Newton iteration with continuation in speed; Jacobian by central differences,
checked against an analytical one for the smooth parts; eigenvalues against speed; onset
classified as divergence (real eigenvalue through zero) or Hopf (complex pair through the axis).

### 3.4 Nonlinear simulation

`scipy.integrate.solve_ivp` with an implicit, adaptive method (Radau or LSODA) as the reference
integrator, because the bump stop and a small `τ` make the system stiff; event detection for
bump-stop contact. The TypeScript port needs a fixed-step method (RK4 with a step chosen from
the stiffest eigenvalue), and the Python–TypeScript cross-check will run both with that same
fixed-step scheme so the comparison is like-for-like. The final choice is justified in Phase 1
with a step-size convergence test.

### 3.5 Modelling choices I will not make silently (see questions)

- **`τ` constant, or `τ = κ L_floor / V`?** A convective lag shrinks with speed, which raises
  `G_c` as speed rises and changes the onset. The brief's equations use a constant `τ`; the
  tunnel will most naturally give `κ`.
- **Where the lag acts.** Lagging the force (as in the brief) and lagging an "effective ride
  height" give the same linear model but different limit cycles.
- **Whether a first-order lag is enough.** A floor moving towards the ground also squeezes air
  out, which gives a force proportional to `h'` (an aerodynamic damping term) with no lag at all.
  The forced-oscillation tests in Phase 3d will show whether gain and phase follow
  `1/(1 + iωτ)` or need this extra term.

---

## 4. Lattice Boltzmann method

### 4.1 Core

The solver tracks populations `f_i(x, t)` moving along a fixed set of velocities `c_i`. Each
step: collide (relax towards a local equilibrium), then stream (shift each population one cell
along its `c_i`). Density and momentum are sums over `f_i`; pressure is `p = ρ c_s²` with
`c_s² = 1/3`; viscosity is set by the relaxation time, `ν = c_s² (τ_lb − ½)` in lattice units.

### 4.2 Choices and reasons (to be confirmed by Phase 2 tests)

| Topic | Plan | Why |
|---|---|---|
| Lattices | D2Q9 in 2D; **D3Q19** in 3D, with the code written against a lattice table so D3Q27 is a switch | D3Q19 moves 30% less memory per cell. D3Q27 is more isotropic, which matters most for jets and round wakes; if the sphere wake shows lattice artefacts, switch |
| Collision | BGK + Smagorinsky as the baseline; a **regularized** (recursive-regularized) or **TRT** operator as the robust option; cumulant only if D3Q27 is adopted | Plain BGK goes unstable when `τ_lb → ½`, which is exactly where high Re puts it. Regularization filters the non-physical modes that cause this. Chosen by a stability test, and documented |
| Turbulence | Smagorinsky LES: eddy viscosity from the local strain rate, which LBM gets from the non-equilibrium populations without finite differences | Local, cheap, standard. The constant is a modelling parameter and will be reported, not tuned to a result |
| Walls | Halfway bounce-back first, then **Bouzidi interpolated bounce-back** using a signed-distance field of the body | See 2.7 |
| Ground | Moving-wall bounce-back at freestream speed (rolling road) | Removes the unphysical boundary layer a fixed floor would grow under the car |
| Inflow / outflow | Prescribed-velocity inflow; zero-gradient or convective outflow with a sponge if reflections appear | Pressure waves reflecting off the outlet are the usual LBM tunnel failure |
| Sides / top | Free-slip. Open (non-wall) top and bottom available for the 2D foil case | Section 9 of the brief |
| Forces | Momentum exchange on boundary links, summed per part tag, plus moments for the centre of pressure | Works directly with bounce-back; no pressure interpolation needed |
| Moving bodies | **Moving-boundary bounce-back with refill** of newly uncovered cells; the body's signed-distance field is stored in its own frame and resampled each step for heave and pitch | An immersed boundary smears the wall over 2–3 cells, which is unacceptable in a gap only a few cells high. The cost is force noise when cells switch between solid and fluid, to be handled with a Galilean-invariant momentum-exchange form and filtered in post-processing. Justified in Phase 2 with a moving-cylinder test |

### 4.3 Units

`dx` = cell size, `dt = dx · u_lb / U`, `ν_lb = ν · dt / dx²`, force scale `ρ dx⁴ / dt²`.
The tunnel reports **coefficients** (`C = F / (½ ρ U² S)`), which are what transfers to the
vehicle model. Example: `dx = 6.4 mm`, `u_lb = 0.05`, `U = 70 m/s` → `dt = 4.6 µs`, 219,000
steps per physical second.

### 4.4 Known errors, stated up front

- **Compressibility.** LBM is weakly compressible with error ~ Ma², `Ma = u_lb √3`. At
  `u_lb = 0.05`, Ma = 0.087 in the freestream (0.75%), but flow under the floor can reach about
  twice freestream, so locally Ma ≈ 0.17 (3%). This is why the floor runs use `u_lb = 0.05`
  rather than 0.1, at double the run time.
- **Reynolds number.** The real car is at `Re_L ≈ 2.6×10⁷`. Reproducing that needs
  `τ_lb − ½ ≈ 5×10⁻⁶`; the grid cannot support it. The tunnel is an LES at an effective Re
  set by the grid.
- **Boundary layers.** At `dx = 6 mm` the first cell centre sits at roughly `y⁺ ≈ 500`. The
  boundary layer is not resolved and there is no wall model in the baseline. Separation from
  sharp edges is captured; separation from smooth surfaces, such as a diffuser ramp, is not
  trustworthy. **This is the main physics risk for the stall side of the aero map.**

---

## 5. Phases: what I understand, and what "done" means

| Phase | Goal | Exit evidence |
|---|---|---|
| 0 | Hardware, budget, skeleton, this plan | This file; env and Vite app build |
| 1 | Vehicle model with an *assumed* aero map: 1-DOF, then 2-DOF, equilibrium, eigenvalues, nonlinear runs | Tests: `ω_n = √(k/m)`; Routh–Hurwitz boundary = numerical crossing; energy conserved with damping and aero off; analytical vs numerical Jacobian. Figures: eigenvalue locus, onset vs `τ`, phase portraits, energy balance. Measured vs predicted onset |
| 2 | Generic GPU LBM (2D + 3D) and validation. **Stop gate** | Cylinder Re = 100 (Strouhal, mean drag, lift amplitude, three grids); sphere Re = 100–300 (drag, wake regime); Ahmed body at 25° and 35° (drag, wake, grid study); MLUPS |
| 3 | Geometry pipeline, tunnel, aero map, lag | Model fitness report with underside renders; aero map with error bars and resolution study; lag from step and forced-oscillation tests; flow exports |
| 4 | Eras, coupling, onset prediction, sensitivity | Onset per era, confirmed by simulation; sensitivity ranking |
| 5 | Web simulator | Screenshots; Python–TypeScript trajectory test passing |
| 6 | Write-up | `writeup/` and README summary |

Reference values for Phase 2 (quoted from memory here; **each will be checked against the cited
paper before it is used as a pass/fail criterion**): cylinder Re = 100, St ≈ 0.164 (Williamson),
`C_D` ≈ 1.33–1.35, lift amplitude ≈ 0.33; the confined Schäfer–Turek cylinder benchmark as a
second, tightly specified case; sphere `C_D` ≈ 1.09 at Re = 100 and ≈ 0.66 at Re = 300, with
the wake steady and axisymmetric below about Re 210 and shedding above about 270 (Johnson &
Patel 1999); Ahmed body `C_D` ≈ 0.285 at 25° and ≈ 0.26 at 35° (Ahmed et al. 1984), flow
structure from Lienhart & Becker 2003.

---

## 6. Risks

| Risk | Likelihood | Effect | Mitigation |
|---|---|---|---|
| The stall (downforce loss at low ride height) does not appear, or is a grid artefact | High | The central mechanism would rest on the assumed map, not the tunnel | Resolution study in 3D; 2D gap-resolution probe; parameterized floor; report honestly either way. The vehicle model and sensitivity study do not depend on the tunnel producing a peak |
| Run time: an aero map is days of GPU time | Certain | Slow iteration | Coarse first, continuation between neighbouring points, checkpointing, 1D slices before 2D maps |
| Blockage in the tight domain | Certain | Inflated coefficients | Quantify against the full-car domain; refinement as stretch goal |
| High-Re instability | Medium | Runs blow up | Regularized/TRT collision; `u_lb` cap; `f − w` storage |
| float32 force noise | Medium | Noisy forces and centre of pressure | Compensated sums; long averages with error bars |
| Moving-boundary force spikes | Medium | Noisy lag fits | Sub-cell wall distances; filter at the forcing frequency; fall back to step-response estimates |
| Taichi on Metal: 4 GB tree limit, no f64, slower maintenance | Known | Silent corruption if ignored | Split layout; addressing self-check in every run |
| Laptop thermals on multi-hour runs | Medium | Throughput below benchmark | 2.5-minute sustained test showed no drop (section 1); hours are untested, so log MLUPS during runs |
| Downloaded models have flat or missing floors | High | Aero map reflects the modeller, not the era | Parameterized floor swap; say so in every result |
| Model licenses forbid derivatives or redistribution | Medium | Cannot publish derived meshes | Check before use; git-ignore by default; placeholder car |
| Reference values quoted from memory are off | Low | Wrong pass/fail bar | Verify against the papers in Phase 2 |

## 7. Assumptions made in Phase 0

- Hardware was detected from this machine rather than asked for. If runs will happen on a
  different machine, re-run the two tools there.
- Lattice memory budget 12 GB; solver derating 0.6; 30 `T_c` per standalone run and 15 per
  sweep point; frontal area ~1.5 m²; car length 5.5 m; floor length 3.5 m. All are constants
  with comments at the top of `tools/resolution_budget.py`.
- The benchmark kernel is a hardware probe. It is not the solver and is not validated physics.

## 8. Layout changes from the brief

- `tools/` added for the hardware benchmark and budget scripts.
- `config/eras/` added for the one-config-file-per-era rule (section 2 of the brief asks for
  the files but the suggested tree has no place for them).
- `web/public/models/` is git-ignored except manifests, so no model is published by accident.

## 9. Questions

- **Q1. Resolution strategy.** Accept the recommendation in 2.6 (symmetry plane + a resolvable
  range of ride heights reported non-dimensionally + a 2D gap-resolution probe, with grid
  refinement as a stretch goal)? Or would you rather invest in grid refinement up front?
- **Q2. Bouzidi bounce-back** promoted from optional to required in Phase 2 (2.7)?
- **Q3. Run-time appetite.** Are unattended runs of 6–13 hours, and sweeps of 1–3 days, fine on
  this laptop? If not, the map stays at `dx ≈ 10 mm`.
- **Q4. Lag model.** Constant `τ`, `τ = κ L / V`, or both as a toggle (3.5)?
- **Q5. Another machine?** If you have access to a CUDA GPU, Taichi runs there unchanged and
  float64 becomes available.
- **Q6. Git.** The repository is initialised with nothing committed. Do you want a commit at the
  end of each phase?
- **Q7.** The brief's last section ends with an empty bullet. Was something cut off?
