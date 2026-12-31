// One setup describes the car and the test. Every experiment reads the same one.
import type { CarInfo } from "../data.ts";
export interface Setup {
  car: string; height: number; rake: number; ff: number; rf: number; wing: "fixed" | "rear" | "both";
  mass: number; power: number; mu: number; stiff: number; damp: number; corr: number;
  speed: number; radius: number; gap: number; length: number; v0: number; openAt: number; track: number;
}
export const DEFAULT: Setup = {
  car: "2022", height: 50, rake: 30, ff: 0, rf: 0, wing: "fixed", mass: 800, power: 740, mu: 1.75, stiff: 1, damp: 1, corr: 1,
  speed: 250, radius: 80, gap: 15, length: 1000, v0: 120, openAt: 150, track: 0,
};
export type NumKey = { [K in keyof Setup]: Setup[K] extends number ? K : never }[keyof Setup];
export interface Var { id: NumKey; label: string; unit: string; min: number; max: number; step: number; tip: string }
const v = (id: NumKey, label: string, unit: string, min: number, max: number, step: number, tip: string): Var => ({ id, label, unit, min, max, step, tip });
export const VARS: Var[] = [
  v("height", "Ride height", "mm", 45, 135, 1, "Average gap between the floor and the road"),
  v("rake", "Rake", "mm", 0, 30, 1, "How much higher the rear sits than the front"),
  v("ff", "Front flap", "°", -15, 15, 1, "Angle of the last front wing element, compared with the car as built"),
  v("rf", "Rear flap", "°", -20, 15, 1, "Angle of the rear wing flap, compared with the car as built"),
  v("mass", "Mass", "kg", 600, 1100, 5, "Car, driver and fuel"),
  v("power", "Power", "kW", 300, 900, 10, "Engine and electric motor together"),
  v("mu", "Tyre grip", "μ", 0.8, 2.2, 0.05, "Friction coefficient at the car's own weight. About 0.9 in the wet"),
  v("stiff", "Spring stiffness", "×", 0.4, 2, 0.05, "Compared with the standard springs"),
  v("damp", "Damping", "×", 0.2, 2.5, 0.05, "Compared with the standard dampers"),
  v("corr", "Downforce correction", "×", 1, 4, 0.1, "The coarse tunnel reads far too low. Multiplies all downforce; 1 is the raw result"),
  v("speed", "Speed", "km/h", 50, 350, 5, "Speed of the air and the road"),
  v("radius", "Corner radius", "m", 15, 250, 5, "Radius of the corner"),
  v("gap", "Gap in the corner", "m", 5, 60, 1, "Nose to tail, in the corner before the straight"),
  v("length", "Straight length", "m", 300, 1800, 50, "Length of the straight"),
  v("v0", "Entry speed", "km/h", 60, 250, 5, "Speed at the start of the straight"),
  v("openAt", "Wings open after", "m", 0, 800, 10, "Distance down the straight where movable wings open"),
];
export const VAR = Object.fromEntries(VARS.map((x) => [x.id, x])) as Record<NumKey, Var>;
export const CAR_VARS: NumKey[] = ["height", "rake", "ff", "rf"], CHASSIS: NumKey[] = ["mass", "power", "mu", "stiff", "damp"];

/* ---------- what each car starts from, and how far its controls go ---------- */
interface Own { base: Partial<Setup>; ends: Partial<Record<NumKey, [number, number]>>; front: boolean; rear: boolean; f1: boolean }
const cars = new Map<string, Own>(), F1: Own = { base: {}, ends: {}, front: true, rear: true, f1: true };
const own = (car: string) => cars.get(car) ?? F1;
/** Take a car's own numbers from its data file. Heights stop where the wind tunnel stopped. */
export function adopt(i: CarInfo) {
  const g = i.grid.mean, ends: Own["ends"] = { height: [Math.round(g[0] * 1e3), Math.round(g[g.length - 1] * 1e3)] }, near = (x: number) => Math.round(x / 50) * 50, f1 = !i.kind || i.kind === "f1";
  if (i.spec) { ends.mass = [near(i.spec.mass * 0.8), near(i.spec.mass * 1.35)]; ends.power = [near(i.spec.power * 0.5), near(i.spec.power * 1.25)]; }
  if (!f1) ends.rf = [-10, 8];                                            // one element, which stalls sooner than a wing with a flap
  cars.set(i.key, { base: i.spec ?? {}, ends, front: i.wings?.front ?? true, rear: i.wings?.rear ?? true, f1 });
}
/** The car as built. */
export const asBuilt = (car: string): Setup => ({ ...DEFAULT, ...own(car).base, car });
export const range = (car: string, k: NumKey): Var => { const e = own(car).ends[k]; return e ? { ...VAR[k], min: e[0], max: e[1] } : VAR[k]; };
export const hasWing = (car: string, w: "front" | "rear") => own(car)[w];
export const isF1 = (car: string) => own(car).f1;
/** The nearest thing this car can do: no wing, nothing to open. */
export const movable = (car: string, w: Setup["wing"]): Setup["wing"] => (!own(car).rear ? "fixed" : w === "both" && !own(car).front ? "rear" : w);
