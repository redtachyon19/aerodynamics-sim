// The car's aerodynamics, shared by every experiment.
//   Base forces: the saved 3D wind tunnel runs, interpolated on ride height and rake, part by part.
//   Wing angles: the car's own wing sections solved by the panel method. The ratio to the as-built angle scales the tunnel's wing force.
//   The sections are solved in free air: the tunnel force already holds the effect of the road. The front wing's slots are
//   opened to about 10 mm, because on the 3D car its elements almost touch, which a panel method cannot handle.
import { finite, naca, solve, viscous, type Element, type Flow, type Viscous } from "../model/airfoil.ts";
import { NU } from "../model/constants.ts";
import { Table, Vehicle, type Params } from "../vehicle.ts";
import type { Car, CarInfo } from "../data.ts";
import type { StraightCar } from "../model/straight.ts";
import { adopt, hasWing, isF1, type Setup } from "./setup.ts";

export interface Model { key: string; car: Car; lift: Table[]; drag: Table[]; front: Table; rear: Table }
export function model(key: string, car: Car): Model {
  const { info } = car, { mean, rake } = info.grid; adopt(info); const run = (i: number, j: number) => info.runs.find((r) => r.i === i && r.j === j)!;
  const tab = (f: (r: CarInfo["runs"][0]) => number) => new Table(mean, rake, mean.map((_, i) => rake.map((_, j) => f(run(i, j)))));
  return { key, car, lift: [0, 1, 2, 3, 4, 5].map((t) => tab((r) => r.CzS_tag[t])), drag: [0, 1, 2, 3, 4, 5].map((t) => tab((r) => r.CxS_tag[t])), front: tab((r) => r.CzS_front), rear: tab((r) => r.CzS_rear) };
}

/* ---------- wing sections, as built in geometry/f1car.py ---------- */
export type Wing = "front" | "rear";
export const OPEN = { front: -18, rear: -34, single: -12 };                          // degrees the last element moves when the wings open
const ELEMENTS: Record<string, number> = { "2021": 4, "2026": 2, w17: 2 };
const DIM = { front: { c: 0.3, span: 1.94, plate: 0.2 }, rear: { c: 0.25, span: 1.04, plate: 0.4 } };
const GT = { c: 0.3, span: 1.8, plate: 0.2 }, dim = (key: string, w: Wing) => (w === "rear" && !isF1(key) ? GT : DIM[w]);      // GT and road cars: one element, a typical section
const rad = Math.PI / 180;
export const chord = (w: Wing) => DIM[w].c;
export function section(key: string, w: Wing, trim: number, open: boolean, extra = 0): Element[] {
  const { c } = dim(key, w), z = w === "front" ? 0.085 : 0.8, at = (dx: number, dz: number): [number, number] => [dx / c, (z + dz) / c];
  if (w === "rear" && !isF1(key)) return [naca(0.09, 0.45, 0.13, 120, 1, 8 + trim + (open ? OPEN.single : 0) + extra, at(0, 0))];
  if (w === "rear") {
    const a = 38 + trim, b = a + (open ? OPEN.rear : 0), q = 0.13;       // the flap opens about its trailing edge
    const x = 0.215 + q * (Math.cos(a * rad) - Math.cos(b * rad)), y = 0.062 + q * (Math.sin(a * rad) - Math.sin(b * rad));
    return [naca(0.11, 0.5, 0.13, 80, 1, 10 + extra, at(0, 0)), naca(0.08, 0.5, 0.13, 70, q / c, b + extra, at(x, y))];
  }
  const n = ELEMENTS[key] ?? 3;
  return Array.from({ length: n }, (_, k) => (k === 0 ? naca(0.09, 0.5, 0.13, 70, 1, 3 + extra, at(0, 0))
    : naca(0.09, 0.5, 0.13, 56, 0.14 / c, 3 + 10.2 * k + (k === n - 1 ? trim + (open ? OPEN.front : 0) : 0) + extra, at(0.255 + 0.13 * (k - 1), 0.046 + 0.062 * (k - 1)))));
}
export interface WingFlow { f: Flow; v: Viscous; cl: number; CL: number; CDi: number; CD: number; arE: number; slope: number }
export function wingFlow(key: string, w: Wing, trim: number, open: boolean, V = 70): WingFlow {
  const { c, span, plate } = dim(key, w), re = (V * c) / NU;
  const f = solve(section(key, w, trim, open), false), v = viscous(f, re), cl = f.clEl.reduce((a, q, i) => a + q * v.keep[i], 0);
  const slope = Math.max(2, (solve(section(key, w, trim, open, 1), false).cl - f.cl) / rad), F = finite(cl, slope, span / c, plate / span, null);
  return { f, v, cl, CL: F.CL, CDi: F.CDi, CD: F.CDi + v.cd, arE: F.arE, slope };
}
const memo = new Map<string, { L: number; D: number }>();
/** Lift and drag of a wing compared with the same wing as built. */
export function ratio(key: string, w: Wing, trim: number, open: boolean): { L: number; D: number } {
  const lo = Math.floor(trim), t = trim - lo;
  if (t > 1e-9) { const a = ratio(key, w, lo, open), b = ratio(key, w, lo + 1, open); return { L: a.L + t * (b.L - a.L), D: a.D + t * (b.D - a.D) }; }
  if (lo === 0 && !open) return { L: 1, D: 1 };
  const k = `${key}${w}${lo}${open}`;
  let r = memo.get(k);
  if (!r) { const b0 = base(key, w), x = wingFlow(key, w, lo, open); r = { L: x.CL / b0.CL, D: x.CD / b0.CD }; memo.set(k, r); }
  return r;
}
const bases = new Map<string, WingFlow>();
const base = (key: string, w: Wing) => { const k = key + w; if (!bases.has(k)) bases.set(k, wingFlow(key, w, 0, false)); return bases.get(k)!; };

/* ---------- the whole car ---------- */
export const PARTS = ["Front wing", "Floor", "Body", "Rear wing", "Wheels"] as const;
export type Part = (typeof PARTS)[number];
/** The parts this car really has. */
export const partsOf = (car: string): Part[] => PARTS.filter((p) => (p !== "Front wing" || hasWing(car, "front")) && (p !== "Rear wing" || hasWing(car, "rear")));
/** Change in a wing's force from its angle. Scaled by the size of the tunnel's force: where the grid is too coarse to
 *  show a small wing working, that force can have the wrong sign, and more angle must still mean more downforce. */
const turn = (tunnel: number, r: { L: number }) => Math.abs(tunnel) * (r.L - 1);
export interface Aero { L: Record<Part, number>; D: Record<Part, number>; clA: number; cdA: number; front: number }   // areas in m2; front: share of downforce on the front axle
const FW_X = -0.87, RW_X = 0.5;                                          // where the wing forces act, metres behind the front / rear axle
export function aero(m: Model, s: Setup, open: "none" | "rear" | "both" = "none"): Aero {
  const h = s.height / 1e3, r = s.rake / 1e3, wb = m.car.info.wheelbase, RW = m.car.info.rear_wing_x ?? RW_X, l = m.lift.map((t) => t.at(h, r)), d = m.drag.map((t) => t.at(h, r));
  const a = ratio(m.key, "front", s.ff, open === "both"), b = ratio(m.key, "rear", s.rf, open !== "none"), k = s.corr;
  const L = { "Front wing": (l[2] + turn(l[2], a)) * k, Floor: l[1] * k, Body: l[0] * k, "Rear wing": (l[3] + turn(l[3], b)) * k, Wheels: (l[4] + l[5]) * k };
  const D = { "Front wing": d[2] * a.D, Floor: d[1], Body: d[0], "Rear wing": d[3] * b.D, Wheels: d[4] + d[5] };
  const sum = (o: Record<Part, number>) => PARTS.reduce((q, p) => q + o[p], 0), clA = sum(L);
  const f = (m.front.at(h, r) + turn(l[2], a) * (1 - FW_X / wb) - (turn(l[3], b) * RW) / wb) * k;
  return { L, D, clA, cdA: sum(D), front: f / clA };
}
/** The same car as the point mass used on track, and how much drag it sheds with its wings open. */
export function point(m: Model, s: Setup): { closed: StraightCar; open: StraightCar; cut: number; a: Aero } {
  const a = aero(m, s), o = s.wing === "fixed" ? a : aero(m, s, s.wing), c = { mass: s.mass, power: s.power * 1e3, mu: s.mu };
  return { closed: { ...c, clA: a.clA, cdA: a.cdA }, open: { ...c, clA: o.clA, cdA: o.cdA }, cut: 1 - o.cdA / a.cdA, a };
}
/** Suspension model of the car. Ride height and rake are those of the parked car. */
export function vehicle(m: Model, s: Setup): Vehicle {
  const { info } = m.car, v = info.vehicle, t = info.aero, wb = info.wheelbase, RW = info.rear_wing_x ?? RW_X, a = ratio(m.key, "front", s.ff, false), b = ratio(m.key, "rear", s.rf, false);
  const dF = (h: number, r: number) => turn(m.lift[2].at(h, r), a), dR = (h: number, r: number) => turn(m.lift[3].at(h, r), b);
  const front = t.front.map((row, i) => row.map((q, j) => (q + dF(t.mean[i], t.rake[j]) * (1 - FW_X / wb) - (dR(t.mean[i], t.rake[j]) * RW) / wb) * s.corr));
  const rear = t.rear.map((row, i) => row.map((q, j) => (q + (dF(t.mean[i], t.rake[j]) * FW_X) / wb + dR(t.mean[i], t.rake[j]) * (1 + RW / wb)) * s.corr));
  const ax = (x: typeof v.front, h: number) => ({ ...x, k_s: x.k_s * s.stiff, c_s: x.c_s * s.damp, h_static: h / 1e3 });
  const p: Params = { ...v, m_s: s.mass - v.front.m_u - v.rear.m_u, front: ax(v.front, s.height - s.rake / 2), rear: ax(v.rear, s.height + s.rake / 2), aero: { ...t, front, rear }, kappa: info.lag.kappa, length: info.lag.length, lagOn: true, bumpOn: true };
  return new Vehicle(p);
}
