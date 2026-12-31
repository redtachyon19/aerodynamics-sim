// Slipstream and dirty air behind a car.
// Wake: a half-round Gaussian dip in speed, u = U (1 - d exp(-r^2 / 2 sigma^2)). Its depth d is fixed by momentum:
//   integral of rho u (U - u) dA = drag    =>    pi sigma^2 (d - d^2/2) = CdA / 2
// Its width grows as distance^(1/3), the similarity law for the wake of a three-dimensional body.
import { CAR } from "./constants.ts";
import { accel, topSpeed, type StraightCar } from "./straight.ts";
import { cornerSpeed } from "./corner.ts";

export const SIGMA0 = 0.95, SPREAD = 0.3;                              // m and -: assumed; the wake starts about as wide as the car
export const sigma = (x: number, cdA: number) => Math.cbrt(SIGMA0 ** 3 + SPREAD * cdA * Math.max(x, 0));
export function depth(x: number, cdA: number): number {
  const a = cdA / (Math.PI * sigma(x, cdA) ** 2);
  return 1 - Math.sqrt(Math.max(0, 1 - a));
}
/** Mean dynamic pressure over the following car's frontal area, compared with clean air. */
export function pressureRatio(x: number, cdA: number, frontal = CAR.frontal): number {
  const s2 = sigma(x, cdA) ** 2, d = depth(x, cdA), R2 = (2 * frontal) / Math.PI;
  const m1 = ((2 * s2) / R2) * (1 - Math.exp(-R2 / (2 * s2))), m2 = (s2 / R2) * (1 - Math.exp(-R2 / s2));
  return 1 - 2 * d * m1 + d * d * m2;
}
/** Share of downforce lost behind another car. Fitted to two published points per rule set (see Methods). */
export const DIRTY = { "2021": { at10: 0.46, at20: 0.35 }, "2022": { at10: 0.18, at20: 0.04 } };
export type Rules = keyof typeof DIRTY;
export function downforceLoss(x: number, r: Rules): number {
  const { at10, at20 } = DIRTY[r];
  return Math.min(0.6, at10 * (at20 / at10) ** ((Math.max(x, 5) - 10) / 10));
}

export interface Duel { gap: number; radius: number; straight: number; lead: StraightCar; chase: StraightCar; leadCut: number; chaseCut: number; rule: "behind" | "all"; openAt: number; rules: Rules; tow: boolean }
export const CAR_L = 5.5;
/** Two cars leave a corner and race down a straight. gap: metres between them in the corner before (nose to tail).
 *  Cut: share of drag shed with the wings open. rule "behind": only the chasing car may open, and only within one second (DRS). */
export function duel(d: Duel) {
  const { lead, chase } = d, corner = (c: StraightCar, clA: number) => Math.min(cornerSpeed(d.radius, clA, c.mass, CAR.muLoad, c.mu), topSpeed(c));
  const vLead = corner(lead, lead.clA), loss = downforceLoss(d.gap, d.rules), vAlone = corner(chase, chase.clA), vFollow = Math.min(corner(chase, chase.clA * (1 - loss)), vLead);
  // The dirty air costs the follower time through the corner; a quarter circle is used as its length.
  const arc = (Math.PI / 2) * d.radius, dt = arc / vFollow - arc / vLead;
  let x1 = d.gap + CAR_L + dt * vLead, x2 = 0, v1 = vLead, v2 = vFollow, t = 0;
  const startGap = x1 - x2 - CAR_L, canOpen = d.rule === "all" || (startGap + CAR_L) / v2 <= 1, out = { t: [] as number[], x: [] as number[], gap: [] as number[], v1: [] as number[], v2: [] as number[] };
  let pass = -1;
  const h = 0.02, L = d.straight + x1;
  while (x1 < L && t < 60) {
    const g = x1 - x2 - CAR_L, inTow = g > 0 && d.tow, q = inTow ? pressureRatio(g, lead.cdA) : 1, cut = canOpen && x2 > d.openAt ? 1 - d.chaseCut : 1, cut1 = d.rule === "all" && x1 > d.openAt ? 1 - d.leadCut : 1;
    out.t.push(t); out.x.push(x1); out.gap.push(g); out.v1.push(v1); out.v2.push(v2);
    v1 += accel({ ...lead, cdA: lead.cdA * cut1 }, v1) * h; v2 += accel({ ...chase, cdA: chase.cdA * q * cut, clA: chase.clA * (inTow ? 1 - downforceLoss(g, d.rules) : 1) }, v2) * h; x1 += v1 * h; x2 += v2 * h; t += h;
    if (pass < 0 && x2 > x1) pass = x2;
  }
  return { ...out, vLead, vFollow, vAlone, loss, startGap, canOpen, pass, endGap: x1 - x2 - CAR_L, dv: v2 - v1 };
}
