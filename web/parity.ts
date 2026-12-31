// Run by vehicle/tests/test_ts_parity.py: reads a case on stdin, prints what the web model computes.
import { readFileSync } from "node:fs";
import { Vehicle } from "./src/vehicle.ts";

const c = JSON.parse(readFileSync(0, "utf8"));
const veh = new Vehicle(c.params);
const y = Float64Array.from(c.y0), out: number[][] = [Array.from(y)];
for (let i = 1; i <= c.steps; i++) { veh.step(c.V, y, c.dt); if (i % c.every === 0) out.push(Array.from(y)); }
const eq = veh.equilibrium(c.V, [0, 0]);
console.log(JSON.stringify({ y: out, eq: eq && Array.from(eq), growth: eq && veh.growthRate(c.V, eq) }));
