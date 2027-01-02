// The physics behind each experiment, with every step filled in from the running simulation.
//   topics(): idea, derivation, racing notes and limits.   balance(): the governing equations, term by term, in newtons.
import { floorFlow, FLOOR } from "../model/venturi.ts";
import { CAR, G, RHO } from "../model/constants.ts";
import { grip, load } from "../model/corner.ts";
import { thrust, topSpeed, type StraightCar } from "../model/straight.ts";
import { SIGMA0, SPREAD, depth, pressureRatio, sigma } from "../model/wake.ts";
import { partsOf, wingFlow, type Aero, type Model, type Part, type Wing, type WingFlow } from "./aero.ts";
import type { Experiment, Sol } from "./experiments.ts";
import { n } from "./math.ts";
import { hasWing, type Setup } from "./setup.ts";
import * as T from "./theoryText.ts";

/** What the car is doing at this moment. ax, ay in m/s2; Fx, Fy: tyre forces in N; tow: share of drag saved by the slipstream; az: vertical acceleration; hit: force of the floor striking the road. */
export interface Live { s: Setup; M: Model; now: Sol; V: number; a: Aero; open: "none" | "rear" | "both"; ax: number; Fx: number; Fy: number; tow: number; dirty: number; gap: number; az: number; Fair: number; hit: number; hf: number; hr: number }
export interface Step { title: string; text: string; tex: string; now: (l: Live) => string }
export interface Topic { id: string; name: string; idea: string; steps: Step[]; race: string; limits: string[] }
const q = (V: number) => 0.5 * RHO * V * V, kmh = (v: number) => n(v * 3.6, 0), car = (l: Live): StraightCar => l.now.d.p?.closed ?? l.now.d.c;
const join = (t: T.Text, now: ((l: Live) => string)[]): Step[] => t.steps.map((s, i) => ({ ...s, now: now[i] }));

/* solved sections and floor channels, kept so that a moving speed does not solve them again every frame */
const keep = <V>(f: (...a: any[]) => V) => { const m = new Map<string, V>(); return (...a: any[]): V => { const k = a.join(); if (!m.has(k)) { if (m.size > 400) m.clear(); m.set(k, f(...a)); } return m.get(k)!; }; };
const wing = keep((key: string, w: Wing, trim: number, open: boolean, v10: number): WingFlow => wingFlow(key, w, trim, open, Math.max(5, v10 * 10)));
const channel = keep((h: number, roof: number, v10: number) => floorFlow({ ...FLOOR, h: h / 1e3, roof, speed: Math.max(5, v10 * 10) }, true, 161));
/** Height of the tunnels in the floor, m. List a ground-effect car (2022 to 2025) here when one is added. */
const TUNNELS: Record<string, number> = {};
export const roofOf = (key: string) => TUNNELS[key] ?? 0;
const flow = (l: Live, w: Wing) => wing(l.M.key, w, w === "front" ? l.s.ff : l.s.rf, l.open === "both" || (w === "rear" && l.open === "rear"), Math.round(l.V / 10));

const wingSteps = (w: Wing, part: Part): Step[] => join(T.wings, [
  (l) => { const u = Math.max(...flow(l, w).f.vt.map(Math.abs)); return String.raw`\frac{u_{\max}}{U}=${n(u)}\ \Rightarrow\ C_{p,\min}=1-${n(u)}^2=${n(1 - u * u, 1)}`; },
  (l) => { const f = flow(l, w).f; return String.raw`${f.xm.length}\ \text{panels}+${f.els.length}\ \text{circulations}=${f.xm.length + f.els.length}\ \text{equations, solved together}`; },
  (l) => { const f = flow(l, w).f, g = Math.abs(f.circ); return String.raw`\frac{\Gamma}{Uc}=${n(g)}\ \Rightarrow\ c_l=${n(2 * g)}\quad\text{(from pressure: }${n(f.cl)})`; },
  (l) => String.raw`\text{slope of this wing}=${n(flow(l, w).slope)}\ \text{per radian}\quad(2\pi=6.28)`,
  (l) => { const v = flow(l, w).v; return v.sep.map((x, i) => String.raw`x_{s,${i + 1}}=${n(x)}\ (${Math.round(v.keep[i] * 100)}\%)`).join(String.raw`,\quad `); },
  (l) => { const W = flow(l, w); return String.raw`C_{D,i}=\frac{${n(W.CL)}^2}{\pi\times${n(W.arE)}}=${n(W.CDi)},\quad\text{friction adds }${n(W.v.cd, 3)}`; },
  (l) => String.raw`F=\tfrac12\times1.225\times${n(l.V, 1)}^2\times${n(l.a.L[part])}\ \text{m}^2=${n(q(l.V) * l.a.L[part], 0)}\ \text{N}\quad\text{(3D tunnel area)}`]);
const floorSteps: Step[] = (() => {
  const f = (l: Live) => channel(l.s.height, roofOf(l.M.key), Math.round(l.V / 10)), tight = (r: ReturnType<typeof f>) => r.cp.indexOf(Math.min(...r.cp)), V = (l: Live) => Math.max(5, Math.round(l.V / 10) * 10);
  const slope = (l: Live) => { const g = (h: number) => channel(h, roofOf(l.M.key), Math.round(l.V / 10)).force; return (g(l.s.height + 2) - g(l.s.height - 2)) / 0.004; };
  return join(T.floor, [
    (l) => { const r = f(l), i = tight(r); return String.raw`Q=${n(r.u[i] * V(l), 1)}\times${n(FLOOR.width)}\times(${n(r.h[i], 3)}-${n(r.disp[i], 3)})=${n(r.mass[i] / RHO)}\ \text{m}^3/\text{s}`; },
    (l) => { const r = f(l), i = tight(r), e = r.h[r.h.length - 1], id = 1 - (1 - FLOOR.base) * (e / (l.s.height / 1e3 + roofOf(l.M.key))) ** 2; return String.raw`C_{p,\text{throat}}:\ \text{ideal }${n(id)},\quad\text{with friction and leaks }${n(r.cp[i])}`; },
    (l) => String.raw`\text{channel: }${n(f(l).clA)}\ \text{m}^2,\qquad\text{3D tunnel: }${n(l.a.L.Floor)}\ \text{m}^2=${n(q(l.V) * l.a.L.Floor, 0)}\ \text{N}`,
    (l) => { const r = f(l); return r.sep < 0 ? String.raw`\text{attached: the ramp opens the gap }${n(r.h[r.h.length - 1] / (l.s.height / 1e3 + roofOf(l.M.key)))}\ \text{times}` : String.raw`\text{breaks away }${n(r.x[r.sep])}\ \text{m from the front, of }${n(FLOOR.length, 1)}\ \text{m}`; },
    (l) => { const k = slope(l); return String.raw`\frac{dF}{dh}=${n(k / 1e6, 2)}\ \text{MN/m}\quad(\text{lower means ${k < 0 ? "more" : "less"} downforce})`; },
    (l) => { const t = (0.6 * FLOOR.length) / V(l), w = 2 * Math.PI * 5, c = (-slope(l) * t) / (1 + (w * t) ** 2); return String.raw`c_{\text{air}}=${n(c / 1000, 1)}\ \text{kN s/m at 5 Hz},\ \tau=${n(t * 1e3, 0)}\ \text{ms}\quad(\text{${c < 0 ? "feeds" : "calms"} the bounce})`; }]);
})();
const straightSteps = join(T.straight, [
  (l) => String.raw`D=\tfrac12\times1.225\times${n(l.a.cdA)}\times${n(l.V, 1)}^2=${n(q(l.V) * l.a.cdA, 0)}\ \text{N}`,
  (l) => String.raw`P_{\text{drag}}=${n((q(l.V) * l.a.cdA * l.V) / 1e3, 0)}\ \text{kW, out of }${n(l.s.power, 0)}\ \text{kW}`,
  (l) => { const c = car(l); return String.raw`v_{\max}\approx\left(\frac{2\times${n(c.power, 0)}}{1.225\times${n(c.cdA)}}\right)^{1/3}=${n(Math.cbrt((2 * c.power) / RHO / c.cdA) * 3.6, 0)}\ \text{km/h},\ \text{exactly }${kmh(topSpeed(c))}`; },
  (l) => (l.now.m.cut > 0.1 ? String.raw`\text{opening the wing: }\tfrac13\times${n(l.now.m.cut, 1)}\%=${n(l.now.m.cut / 3, 1)}\%\ \text{predicted},\ ${n((l.now.m.topOpen / l.now.m.top - 1) * 100, 1)}\%\ \text{solved}` : String.raw`\text{wings are fixed: set them to open to see this step}`),
  (l) => String.raw`${n(l.s.mass, 0)}\times${n(l.ax, 2)}=${n(l.Fx, 0)}-${n(q(l.V) * l.a.cdA, 0)}-${n(roll(l), 0)}\ \text{N}`]);
const cornerSteps = join(T.corner, [
  (l) => String.raw`\frac{${n(l.s.mass, 0)}\times${n(l.V, 1)}^2}{${n(l.s.radius, 0)}}=${n((l.s.mass * l.V ** 2) / l.s.radius, 0)}\ \text{N}`,
  (l) => String.raw`N=${n(l.s.mass * G, 0)}+${n(q(l.V) * l.a.clA, 0)}=${n(load(l.V, l.a.clA, l.s.mass), 0)}\ \text{N}`,
  (l) => String.raw`v=\sqrt{${n(l.s.mu)}\times9.81\times${n(l.s.radius, 0)}}=${kmh(Math.sqrt(l.s.mu * G * l.s.radius))}\ \text{km/h}`,
  (l) => { const k = (l.s.mu * RHO * l.a.clA) / 2 / l.s.mass, d = 1 / l.s.radius - k; return String.raw`\frac1R=${n(1 / l.s.radius, 4)},\ \frac{\mu\rho C_LA}{2m}=${n(k, 4)}\ \Rightarrow\ v=${d > 0 ? `${kmh(Math.sqrt((l.s.mu * G) / d))}\\ \\text{km/h}` : "\\text{no limit}"}`; },
  (l) => (l.a.clA > 0 ? String.raw`R_{\text{flat}}=\frac{2\times${n(l.s.mass, 0)}}{${n(l.s.mu)}\times1.225\times${n(l.a.clA)}}=${n((2 * l.s.mass) / (l.s.mu * RHO * l.a.clA), 0)}\ \text{m}` : String.raw`\text{never: there is no downforce}`),
  (l) => { const N = load(l.V, l.a.clA, l.s.mass); return String.raw`\mu=${n(l.s.mu)}\times${n(N / l.s.mass / G)}^{-0.12}=${n(grip(N, l.s.mass, CAR.muLoad, l.s.mu) / N)}\ \Rightarrow\ v=${kmh(l.V)}\ \text{km/h}`; },
  (l) => (l.a.clA > 0 ? String.raw`v>${kmh(Math.sqrt((2 * l.s.mass * G) / RHO / l.a.clA))}\ \text{km/h}` : String.raw`\text{not without downforce}`)]);
const followSteps = join(T.follow, [
  (l) => String.raw`C_DA=${n(l.now.d.it.closed.cdA)}\ \text{m}^2\ \Rightarrow\ \text{missing momentum }${n(q(l.V) * l.now.d.it.closed.cdA, 0)}\ \text{N at every distance}`,
  (l) => { const x = Math.max(0, l.gap), c = l.now.d.it.closed.cdA; return String.raw`\text{at }${n(x, 1)}\ \text{m}:\ \sigma=${n(sigma(x, c))}\ \text{m},\ \Delta=${n(depth(x, c), 3)}`; },
  (l) => { const x = Math.max(0, l.gap), c = l.now.d.it.closed.cdA; return String.raw`\sigma=\left(${n(SIGMA0)}^3+${n(SPREAD, 1)}\times${n(c)}\times${n(x, 1)}\right)^{1/3}=${n(sigma(x, c))}\ \text{m}`; },
  (l) => { const p = l.gap > 0 ? pressureRatio(l.gap, l.now.d.it.closed.cdA) : 1; return l.gap > 0 ? String.raw`\text{at }${n(l.gap, 1)}\ \text{m}:\ ${n(p, 3)}\quad\text{so }${n((1 - p) * 100, 0)}\%\ \text{less drag}` : String.raw`\text{level or ahead: clean air, no slipstream}`; },
  (l) => String.raw`\lambda=${n(l.now.m.loss, 0)}\%\ \Rightarrow\ ${kmh(l.now.d.d.vFollow)}\ \text{km/h behind, }${kmh(l.now.d.d.vAlone)}\ \text{km/h in clean air}`,
  (l) => String.raw`\text{gap now }${n(l.gap, 1)}\ \text{m}:\quad${n(l.now.m.startGap, 1)}\to${n(l.now.m.endGap, 1)}\ \text{m over the straight}`]);
const lapSteps = join({ ...T.lap, steps: T.lap.steps.map((s, i) => (i ? s : { ...s, text: "Total drag has a fixed part, from the wheels and body, and a part that grows with downforce squared: the induced drag from the wing derivation. The 3D tunnel gives both for the car as built, and the wing sections give the change with angle.", tex: String.raw`C_DA=(C_DA)_{\text{body, floor, wheels}}+\sum_{\text{wings}}S\left(c_{d}+\frac{C_L^2}{\pi e\,AR}\right)` })) }, [
  (l) => String.raw`C_DA=${n(l.a.D.Body + l.a.D.Floor + l.a.D.Wheels)}+${n(l.a.D["Front wing"] + l.a.D["Rear wing"])}=${n(l.a.cdA)}\ \text{m}^2\ \text{for }C_LA=${n(l.a.clA)}\ \text{m}^2`,
  (l) => String.raw`\text{slowest corner: }${n(l.now.m.slow, 0)}\ \text{km/h},\ \text{tightest radius }${n(1 / Math.max(...l.now.d.T.k.map(Math.abs)), 0)}\ \text{m}`,
  (l) => { const N = load(l.V, l.a.clA, l.s.mass), g = grip(N, l.s.mass, CAR.muLoad, l.s.mu); return String.raw`\frac{\sqrt{${n(l.Fx, 0)}^2+${n(l.Fy, 0)}^2}}{${n(g, 0)}}=${n((Math.hypot(l.Fx, l.Fy) / g) * 100, 0)}\%\ \text{of the grip in use}`; },
  (l) => String.raw`\frac{F_x-D}{m}=\frac{${n(l.Fx, 0)}-${n(q(l.V) * l.a.cdA, 0)}}{${n(l.s.mass, 0)}}=${n((l.Fx - q(l.V) * l.a.cdA) / l.s.mass, 2)}\ \text{m/s}^2`,
  (l) => String.raw`\text{drag alone slows the car by }${n((q(l.V) * l.a.cdA) / l.s.mass / G, 2)}\,g\ \text{at }${kmh(l.V)}\ \text{km/h}`,
  (l) => String.raw`T=${n(l.now.m.time, 3)}\ \text{s over }${n(l.now.d.T.length, 0)}\ \text{m}`]);
export const roll = (l: Live) => CAR.crr * (l.s.mass * G + q(l.V) * l.a.clA);
export const drive = (l: Live) => thrust({ ...car(l), clA: l.a.clA }, l.V);

const IDEA = {
  car: "<p>Air pushes on every part of the car. The wings and floor are pulled down. The wheels and the curved body are lifted. The arrows on the car are those forces, measured part by part in the 3D wind tunnel.</p><p>Every one of them grows with the <b>square of speed</b>, so doubling the speed makes each arrow four times longer. What matters is the total, where it acts, and how much drag comes with it.</p>",
  ride: "<p>A car sits on springs. The faster it goes, the harder the air pulls it down, so it rides lower. Riding lower changes the downforce, which moves the car again. The two are locked in a loop.</p><p>Usually the loop settles. But the air under the floor needs a moment to react, so its force arrives late. If the timing is wrong, <b>each bounce gets a push in the direction it is already moving</b>, and the bouncing grows. This is porpoising.</p>",
  rideRace: "<p><b>Stiffer or higher.</b> Teams stop porpoising by raising the car, which costs downforce, or by stiffening the springs, which makes the car harsh over kerbs. Try both here and compare the growth rate.</p><p><b>Setting it off.</b> The raw tunnel gives too little downforce to bounce. Try the W17 with a ride height of 50 mm, no rake, stiffness 1.5, damping 0.2 and a downforce correction of 3.5, then hit a bump at 300 km/h. The front floor strikes the road at the bottom of each bounce, which is what stops the bounce growing for ever.</p>",
  carRace: "<p><b>Balance.</b> A car with too much downforce at the front turns in sharply, but its rear slides first. Too much at the rear and it refuses to turn. Teams move the balance with the front flap between runs.</p><p><b>Efficiency.</b> The floor gives downforce for much less drag than a wing, which is why designers spend most of their effort there.</p>",
};
export function topics(e: Experiment, l: Live): Topic[] {
  const own = (part = ""): Step[] => e.physics!(l.now, { s: l.s, M: l.M }, part).map((b, i) => ({ title: b.title, text: b.text, tex: b.tex, now: (z) => e.physics!(z.now, { s: z.s, M: z.M }, part)[i].now }));
  const floor: Topic = { id: "floor", name: "Floor", idea: T.floor.idea, steps: floorSteps, race: T.floor.race, limits: [T.floor.limits[0], "The derivation uses a one-dimensional channel, which is optimistic. The force on the car comes from the 3D tunnel, which reads too low because its grid is coarse.", ...T.floor.limits.slice(2)] };
  const w = (id: Wing, name: Part): Topic => ({ id, name, idea: T.wings.idea, steps: wingSteps(id, name), race: T.wings.race, limits: T.wings.limits.slice(0, 4) });
  const one = (name: string, t: T.Text, steps: Step[]): Topic => ({ id: e.id, name, idea: t.idea, steps, race: t.race, limits: e.assume });
  const has = (t: Topic) => (t.id !== "front" && t.id !== "rear") || hasWing(l.s.car, t.id as Wing);
  switch (e.id) {
    case "tunnel": return [{ id: "car", name: "Whole car", idea: IDEA.car, steps: own(), race: IDEA.carRace, limits: e.assume }, w("front", "Front wing"), floor, w("rear", "Rear wing")].filter(has);
    case "ride": return [{ id: "ride", name: "Bouncing", idea: IDEA.ride, steps: own(), race: IDEA.rideRace, limits: e.assume }, floor];
    case "straight": return [one("Drag and speed", T.straight, straightSteps), w("rear", "Rear wing")].filter(has);
    case "corner": return [one("Grip", T.corner, cornerSteps)];
    case "follow": return [one("Wake", T.follow, followSteps)];
    default: return [one("Lap", T.lap, lapSteps)];
  }
}

/* ---------- the governing equations, term by term ---------- */
export type Kind = "down" | "drag" | "drive" | "weight" | "tyre" | "sum";
export interface Term { id: string; sym: string; name: string; N: number; kind: Kind; sign?: "+" | "−" | "×"; unit?: string; dp?: number }
export interface Row { left: Term; right: Term[]; note?: string }
const SYM: Record<Part, string> = { "Front wing": "F_{fw}", Floor: "F_{fl}", Body: "F_{b}", "Rear wing": "F_{rw}", Wheels: "F_{wh}" };
export const LAW: Record<string, string> = { tunnel: String.raw`F=\tfrac12\rho V^2\sum C_LA_i`, ride: String.raw`m\ddot z=N+B-mg-F(h)`, straight: String.raw`m\dot v=T-D-R`, corner: String.raw`\frac{mv^2}{R}=\mu(mg+F)`, follow: String.raw`m\dot v=T-\eta D-R`, lap: String.raw`F_x^2+F_y^2\le(\mu N)^2` };
export function balance(id: string, l: Live): Row[] {
  const Q = q(l.V), W = l.s.mass * G, clean = 1 - l.dirty, t = (id: string, sym: string, name: string, N: number, kind: Kind, sign?: Term["sign"], unit?: string, dp?: number): Term => ({ id, sym, name, N, kind, sign, unit, dp });
  const PARTS = partsOf(l.M.key), parts = PARTS.map((p, i) => t(p, SYM[p], p, Q * l.a.L[p] * clean, "down", i ? "+" : undefined)), F = Q * l.a.clA * clean, D = Q * l.a.cdA * (1 - l.tow), R = CAR.crr * (W + F);
  if (id === "tunnel") {
    const law = (id: string, sym: string, name: string, N: number, A: number, S: string, kind: Kind): Row => ({ left: t(id, sym, name, N, kind), right: [t("q", String.raw`\tfrac12\rho V^2`, "Pressure of the moving air", Q, "sum", undefined, "Pa"), t(`${id}A`, S, `${name} area`, A, kind, "×", "m²", 2)] });
    return [law("F", "F", "Downforce", F, l.a.clA, "C_LA", "down"), { left: t("F", "F", "Downforce", F, "down"), right: parts }, law("D", "D", "Drag", D, l.a.cdA, "C_DA", "drag"), { left: t("D", "D", "Drag", D, "drag"), right: PARTS.map((p, i) => t(`D${p}`, SYM[p].replace("F", "D"), p, Q * l.a.D[p], "drag", i ? "+" : undefined)) }];
  }
  if (id === "ride") return [{ left: t("ma", String.raw`m\ddot z`, "Upward push left over", l.s.mass * l.az, "sum"), right: [t("N", "N", "Tyres", W + l.Fair + l.s.mass * l.az - l.hit, "tyre"), t("B", "B", "Floor striking road", l.hit, "drive", "+"), t("W", "mg", "Weight", W, "weight", "−"), t("F", "F(h)", "Downforce", l.Fair, "down", "−")] }];
  const N: Row = { left: t("N", "N", "Load on tyres", W + F, "tyre"), right: [t("W", "mg", "Weight", W, "weight"), t("F", id === "follow" ? String.raw`(1-\lambda)F` : "F", "Downforce", F, "down", "+")] };
  const G0 = grip(W + F, l.s.mass, CAR.muLoad, l.s.mu);
  if (id === "corner") return [{ left: t("Fy", String.raw`mv^2/R`, "Needed to turn", Math.abs(l.Fy), "tyre"), right: [t("grip", String.raw`\mu(N)\,N`, "Grip available", G0, "tyre")], note: G0 - Math.abs(l.Fy) > 1 ? "≤" : undefined }, N];
  const x: Row = { left: t("ma", String.raw`m\dot v`, l.ax < 0 ? "Slowing down" : "Speeding up", l.s.mass * l.ax, "sum"), right: [t("T", id === "lap" ? "F_x" : "T", l.Fx < 0 ? "Brakes" : "Drive", l.Fx, "drive"), t("D", id === "follow" ? String.raw`\eta D` : "D", "Drag", D, "drag", "−"), t("R", "R", "Rolling", R, "drag", "−")] };
  return id === "lap" ? [x, { left: t("use", String.raw`\sqrt{F_x^2+F_y^2}`, "Tyre force in use", Math.hypot(l.Fx, l.Fy), "tyre"), right: [t("grip", String.raw`\mu(N)\,N`, "Limit", G0, "tyre", undefined)], note: "≤" }, N] : [x, N];
}
