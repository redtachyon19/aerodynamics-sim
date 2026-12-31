// One setup describes the car and the test. Every experiment reads the same one.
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
