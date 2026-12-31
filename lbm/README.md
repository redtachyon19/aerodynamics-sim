# lbm

A lattice Boltzmann solver in Taichi (2D and 3D, single precision, Metal or any other Taichi GPU backend).
It knows nothing about cars.

| File | What it holds |
|---|---|
| `lattice.py` | D2Q9, D3Q19 and D3Q27 velocity sets |
| `solver.py` | `Solver`: streaming, collision, walls, forces, averages, moving bodies |
| `sdf.py` | `MeshSDF`: triangles to signed distance and part tag on the grid |

What the solver does:

- **Collision:** recursive regularized (`rr3`, default); `bgk`, `trt` and `rlb` are kept for comparison
  (`validation/stability.py` shows why they are not used).
- **Turbulence:** Smagorinsky eddy viscosity, `cs = 0.12` for the cars.
- **Curved walls:** Bouzidi bounce-back with the wall distance from the signed-distance field.
- **Wall model:** `wall_cf` sets the turbulent skin friction, Cf / 2. Near-wall air slips almost freely, because
  a no-slip wall on a coarse grid grows a boundary layer many times too thick. The price: separation from
  smooth curves comes late, and boundary layers that merge under a very low floor are not represented.
- **Moving road:** the `"road"` lower face reflects the flow like a mirror and adds friction towards the road
  speed. The older moving bounce-back amplified small disturbances next to the wall.
- **Forces:** momentum exchange, per body tag and per x-slab, averaged over two consecutive steps.
- **Speed limiter:** extra viscosity above 2.2 times the inflow speed and a hard cap at 4 times. It is there for
  gaps one or two cells tall. `Solver.limited()` counts the cells it is acting on.

Known weakness: forces on thin wings change with their position inside a cell (about 0.2 m² on the car's rear
wing at 20 mm cells). Compare runs only when the parts sit at the same position within a cell.

```bash
uv run pytest lbm/tests
```
