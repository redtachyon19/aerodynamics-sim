// The experiments. Each takes the same car setup, returns numbers that can be compared or swept, and says how to draw itself.
import { CAR, G, RHO } from "../model/constants";
import { circle, cornerSpeed, grip, lap, load, type Lap, type Track } from "../model/corner";
import { run, thrust, topSpeed } from "../model/straight";
import { TRACKS } from "../model/tracks";
import { CAR_L, depth, duel, pressureRatio, sigma, type Rules } from "../model/wake";
import { css, plot } from "../panels";
import type { Flaps, Force, Frame, Spot, View } from "../scene";
import type { Vehicle } from "../vehicle";
import { OPEN, PARTS, aero, point, vehicle, wingFlow, type Aero, type Model } from "./aero";
import { n } from "./math";
import type { NumKey, Setup } from "./setup";

export interface Metric { k: string; label: string; unit: string; dp: number; good: 1 | -1 | 0; none?: string }
export interface Sol { m: Record<string, number>; d: any }                 // m: the numbers; d: whatever the experiment needs to draw
export interface Side { s: Setup; M: Model }
export interface Trace { title: string; draw: (cv: HTMLCanvasElement, now: Sol, ref: Sol, t: number, a: Side, b: Side) => void; tall?: boolean }
export interface Block { title: string; text: string; tex: string; now: string }
export interface Experiment {
  id: string; name: string; aim: string; vars: NumKey[]; metrics: Metric[]; x: NumKey; y: string; view: View; views: View[];
  twin: "ghost" | "solid" | null; wings?: string; traces: Trace[]; assume: string[];
  solve: (a: Side, b: Side) => Sol;
  track?: (a: Side, now: Sol) => { t: Track; closed: boolean; speed?: number[] };
  duration?: (now: Sol, ref: Sol) => number;
  frame?: (now: Sol, ref: Sol, t: number, a: Side, b: Side) => { f: Partial<Frame> & { V: number }; hud: [string, string][] };
  physics: (now: Sol, a: Side, part: string) => Block[];
}
const q = (V: number) => 0.5 * RHO * V * V, kmh = (v: number) => `${(v * 3.6).toFixed(0)} km/h`, kgf = (N: number) => `${Math.round(N / G).toLocaleString("en-GB")} kg`;
const clock = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, "0")}`;
export const flapsOf = (s: Setup, open = false): Flaps => ({ front: s.ff, rear: s.rf, frontOpen: open && s.wing === "both" ? OPEN.front : 0, rearOpen: open && s.wing !== "fixed" ? OPEN.rear : 0 });
/** Arrows for the forces on the car. */
export function forces(M: Model, a: Aero, V: number, s: Setup): Force[] {
  const wb = M.car.info.wheelbase, h = s.height / 1e3;
  return [{ name: "Front wing", at: [-0.92, 0, 0.3 + h], dir: [0, 0, -1], newtons: q(V) * a.L["Front wing"] }, { name: "Floor and body", at: [wb * 0.52, 0, 0.98 + h], dir: [0, 0, -1], newtons: q(V) * (a.L.Floor + a.L.Body) },
    { name: "Rear wing", at: [wb + 0.5, 0, 0.95 + h], dir: [0, 0, -1], newtons: q(V) * a.L["Rear wing"] }, { name: "Drag", at: [wb + 0.75, 0, 0.55], dir: [1, 0, 0], newtons: q(V) * a.cdA, from: true, color: "#ff7463" }];
}
const line = (x: number[], y: number[], color: string, dash?: number[]) => ({ x, y, color, width: dash ? 1.5 : 2, dash });
const now_ = () => css("--accent"), ref_ = () => css("--blue");
/** Index and fraction of time t in a rising list. */
function find(ts: number[], t: number): [number, number] {
  let a = 0, b = ts.length - 1;
  while (b - a > 1) { const m = (a + b) >> 1; if (ts[m] <= t) a = m; else b = m; }
  return [a, Math.min(1, Math.max(0, (t - ts[a]) / (ts[b] - ts[a] || 1)))];
}
const at = (ys: number[], [i, f]: [number, number]) => ys[i] + f * (ys[Math.min(i + 1, ys.length - 1)] - ys[i]);
function straightTrack(length: number): Track {
  const ds = 5, N = Math.round((length + 700) / ds), x = Array.from({ length: N }, (_, i) => -200 + i * ds);
  return { name: "straight", x, y: x.map(() => 0), k: x.map(() => 0), ds, length: N * ds };
}

/* ---------- 1. wind tunnel ---------- */
const tunnel: Experiment = {
  id: "tunnel", name: "Wind tunnel", aim: "Hold the car still and measure the forces on it", vars: ["speed"], x: "height", y: "down", view: "front", views: ["front", "side", "rear", "under", "top"], twin: null, wings: "Open the wings in the tunnel",
  metrics: [{ k: "down", label: "Downforce", unit: "kg", dp: 0, good: 1 }, { k: "drag", label: "Drag", unit: "kg", dp: 0, good: -1 }, { k: "ld", label: "Downforce per drag", unit: "", dp: 2, good: 1 }, { k: "front", label: "On the front axle", unit: "%", dp: 0, good: 0 }, { k: "clA", label: "Downforce area", unit: "m²", dp: 2, good: 1 }, { k: "cdA", label: "Drag area", unit: "m²", dp: 2, good: -1 }, { k: "pow", label: "Power to push the air", unit: "kW", dp: 0, good: -1 }],
  solve: ({ s, M }) => { const a = aero(M, s, s.wing === "fixed" ? "none" : s.wing), V = s.speed / 3.6; return { m: { down: (q(V) * a.clA) / G, drag: (q(V) * a.cdA) / G, ld: a.clA / a.cdA, front: a.front * 100, clA: a.clA, cdA: a.cdA, pow: (q(V) * a.cdA * V) / 1e3 }, d: { a, V } }; },
  traces: [],
  assume: ["The base forces, the pressure colours and the airflow lines come from saved 3D simulations of this car at ten ride heights and rakes. Between them the app interpolates.", "Wing angles are calculated live: the wing's own section is solved, and the change scales the 3D result. The airflow lines keep showing the wing as built, and the effect of the front flap on the floor is left out.", "The 3D grid is coarse. Downforce reads several times too low, and small steps in the curves can come from the grid."],
  physics: ({ d, m }, { s, M }, part) => {
    const a: Aero = d.a, V: number = d.V;
    if (part === "Front wing" || part === "Rear wing") {
      const w = part === "Front wing" ? "front" as const : "rear" as const, open = s.wing === "both" || (w === "rear" && s.wing === "rear"), W = wingFlow(M.key, w, w === "front" ? s.ff : s.rf, open, V), u = Math.max(...W.f.vt.map(Math.abs)), g = Math.abs(W.f.circ), worst = W.v.sep.indexOf(Math.min(...W.v.sep));
      return [
        { title: "Fast air is low-pressure air", text: "Air squeezed under the wing speeds up. Something must push it to speed up, and that push is a drop in pressure. The low pressure underneath pulls the wing down.", tex: String.raw`C_p = \frac{p-p_\infty}{\tfrac12\rho V^2} = 1-\left(\frac{u}{V}\right)^2`, now: String.raw`\left(\frac{u}{V}\right)_{\max} = ${n(u)}\ \Rightarrow\ C_{p,\min} = ${n(1 - u * u, 1)}` },
        { title: "Downforce is circulation", text: "Add up the air speed all the way round the section. The total, $\\Gamma$, is not zero because the air below is faster than the air above. Force is proportional to it. The flow is solved by finding the $\\Gamma$ that lets air leave the sharp back edge smoothly.", tex: String.raw`\Gamma=\oint\mathbf u\cdot d\mathbf s,\qquad c_l=\frac{2\Gamma}{Vc}`, now: String.raw`c_l = ${n(2 * g)}\ \text{(ideal)},\quad ${n(W.cl)}\ \text{after friction}` },
        { title: "Why too much angle stalls", text: "Friction leaves a thin layer of slow air on the surface. Where the outer flow slows down, that layer thickens. If its shape factor $H$ reaches 2.4, the air stops at the wall and breaks away.", tex: String.raw`\frac{d\theta}{ds}=\frac{C_f}{2}-(H+2)\frac{\theta}{u}\frac{du}{ds}`, now: String.raw`\text{air stays attached for } ${n(W.v.sep[worst] * 100, 0)}\%\ \text{of element }${worst + 1}` },
        { title: "The price is drag", text: "At the wing tips, high-pressure air curls round to the low-pressure side and leaves two spinning vortices behind. Making them costs energy. This drag grows with the square of downforce, which is why flattening a wing on a straight saves so much.", tex: String.raw`C_{D,i}=\frac{C_L^2}{\pi\,e\,AR}`, now: String.raw`\frac{${n(W.CL)}^2}{\pi\times${n(W.arE)}}=${n(W.CDi)},\quad\text{surface friction adds }${n(W.v.cd)}` },
        { title: "Back to this car", text: "The section result says how much the wing changes compared with the angle it was built with. That ratio scales the force measured in the 3D tunnel.", tex: String.raw`F = \tfrac12\rho V^2\,(C_LA)_{3D}\,\frac{C_L(\text{angle})}{C_L(\text{as built})}`, now: String.raw`F = ${n(q(V) * a.L[part], 0)}\ \text{N} = ${n((q(V) * a.L[part]) / G, 0)}\ \text{kg}` }];
    }
    if (part === "Floor") {
      const c = floorLine(M, s), cp = Math.min(...c.y), u = Math.sqrt(1 - cp);
      return [
        { title: "The same air must get through", text: "Air under the car is squeezed between the floor and the road. The same amount must pass every point, so where the gap is small the air has to go faster.", tex: String.raw`u\,h\,w = \text{constant}`, now: String.raw`\text{fastest under the centre line: } u = ${n(u)}\,V = ${n(u * V * 3.6, 0)}\ \text{km/h}` },
        { title: "Fast air pulls the floor down", text: "Faster air has lower pressure. The floor is the largest flat area on the car, so even a small drop in pressure makes a large force, and with little drag.", tex: String.raw`C_p = 1-\left(\frac{u}{V}\right)^2,\qquad F=\tfrac12\rho V^2\!\int(-C_p)\,dA`, now: String.raw`C_{p,\min}=${n(cp)},\qquad F_{\text{floor}} = ${n((q(V) * a.L.Floor) / G, 0)}\ \text{kg}` },
        { title: "What the diffuser does", text: "Behind the narrowest point the floor rises. The air slows back down to meet the air behind the car. A bigger exit lets more air through, so the narrow part runs faster and at lower pressure.", tex: String.raw`C_{p,\text{throat}} \approx 1-(1-C_{p,\text{exit}})\left(\frac{h_{\text{exit}}}{h_{\text{throat}}}\right)^2`, now: "" },
        { title: "Why lower is better, until it isn't", text: "A smaller gap means faster air. But the slow layers on the floor and the road also take up part of the gap. When they meet, the flow chokes and downforce collapses. That loss is what makes a car bounce.", tex: String.raw`h_{\text{useful}} = h-\delta^*_{\text{floor}}-\delta^*_{\text{road}}`, now: String.raw`h = ${n(s.height, 0)}\ \text{mm}\quad(\text{the lowest height simulated is }45\ \text{mm})` }];
    }
    return [
      { title: "From pressure to force", text: "Air pushes on every bit of the car. Adding up all those pushes gives one force down and one force backwards. Both grow with the square of speed.", tex: String.raw`F=\tfrac12\rho V^2\,C_LA,\qquad D=\tfrac12\rho V^2\,C_DA`, now: String.raw`F=\tfrac12\times1.225\times${n(V, 1)}^2\times${n(a.clA)}=${n(q(V) * a.clA, 0)}\ \text{N}=${n(m.down, 0)}\ \text{kg}` },
      { title: "The parts add up", text: "The tunnel measures each part on its own. Wheels and bodywork usually lift the car; the wings and floor have to overcome that.", tex: String.raw`C_LA=\sum_{\text{parts}}(C_LA)_i`, now: String.raw`${PARTS.map((p) => n(a.L[p])).join(" + ").replace(/\+ -/g, "- ")} = ${n(a.clA)}\ \text{m}^2` },
      { title: "Balance", text: "Where the downforce acts matters as much as how much there is. Too much at the front and the rear slides first; too much at the rear and the car will not turn in. Add front flap and take off rear flap to move it forwards.", tex: String.raw`\text{front share}=\frac{F_{\text{front axle}}}{F_{\text{front axle}}+F_{\text{rear axle}}}`, now: String.raw`${n(m.front, 0)}\%\ \text{of the downforce is on the front axle}` },
      { title: "The power it costs", text: "Power is force times speed, so the power lost to drag grows with the cube of speed. Going 10% faster takes 33% more power.", tex: String.raw`P=D\,V=\tfrac12\rho\,C_DA\,V^3`, now: String.raw`P=${n(q(V) * a.cdA, 0)}\times${n(V, 1)}=${n(m.pow, 0)}\ \text{kW}` }];
  },
};
/** Pressure on the road under the centre line of the car, from the 3D runs. */
export function floorLine(M: Model, s: Setup): { x: number[]; y: number[] } {
  const { info, runs } = M.car, { nx, ny, x0, x1 } = info.map, { mean, rake } = info.grid, y = new Array<number>(nx).fill(0);
  const w = (g: number[], v: number) => { let i = 0; while (i < g.length - 2 && v >= g[i + 1]) i++; const t = Math.min(1, Math.max(0, (v - g[i]) / (g[i + 1] - g[i]))); return [[i, 1 - t], [i + 1, t]]; };
  for (const [i, a] of w(mean, s.height / 1e3)) for (const [j, b] of w(rake, s.rake / 1e3)) { const k = info.runs.findIndex((r) => r.i === i && r.j === j); for (let p = 0; p < nx; p++) y[p] += (a * b * (runs[k].road[p * ny] + runs[k].road[p * ny + 1])) / 64; }
  return { x: y.map((_, p) => x0 + ((x1 - x0) * (p + 0.5)) / nx), y };
}

/* ---------- 2. ride and bounce ---------- */
export interface Ride { veh: Vehicle; scan: { V: number; hf: number; hr: number; growth: number }[] }
const SPEEDS = Array.from({ length: 36 }, (_, i) => (10 + i * 10) / 3.6);
export function steady(veh: Vehicle, V: number) {
  let g: [number, number] = [0, 0], y = null;
  for (let i = 1; i <= 10; i++) { y = veh.equilibrium((V * i) / 10, g); if (!y) return null; const [a, b] = veh.heights(y); g = [a - veh.p.front.h_static, b - veh.p.rear.h_static]; }
  return y;
}
const ride: Experiment = {
  id: "ride", name: "Ride and bounce", aim: "Let the car move on its springs and see if the air makes it bounce", vars: ["speed"], x: "speed", y: "grow", view: "side", views: ["side", "front", "rear", "top"], twin: null,
  metrics: [{ k: "down", label: "Downforce", unit: "kg", dp: 0, good: 1 }, { k: "hf", label: "Front ride height", unit: "mm", dp: 1, good: 0 }, { k: "hr", label: "Rear ride height", unit: "mm", dp: 1, good: 0 }, { k: "grow", label: "Growth of a bump", unit: "/s", dp: 1, good: -1 }, { k: "onset", label: "Starts to bounce at", unit: "km/h", dp: 0, good: 1, none: "never" }],
  solve: ({ s, M }) => {
    const veh = vehicle(M, s), V = s.speed / 3.6, y = steady(veh, V);
    if (!y) return { m: { down: NaN, hf: NaN, hr: NaN, grow: NaN, onset: NaN }, d: { veh, V, y } };
    const [hf, hr] = veh.heights(y), [a, b] = veh.loads(V, hf, hr);
    let onset: number | undefined;
    const d = { veh, V, y, get onset() { if (onset === undefined) { onset = NaN; const c = veh.scan(SPEEDS); for (let i = 1; i < c.length; i++) if (c[i - 1].growth <= 0 && c[i].growth > 0) { onset = 3.6 * (c[i - 1].V + ((c[i].V - c[i - 1].V) * -c[i - 1].growth) / (c[i].growth - c[i - 1].growth)); break; } } return onset; } };
    return { m: { down: (a + b) / G, hf: hf * 1e3, hr: hr * 1e3, grow: veh.growthRate(V, y), get onset() { return d.onset; } } as Record<string, number>, d };
  },
  traces: [],
  assume: ["Ride height and rake here are those of the parked car. The air then pulls it lower.", "Below 45 mm the tunnel has no data, so the loss of downforce close to the road is an assumed curve. The time the air takes to react is assumed too.", "The car only moves up and down and pitches. It runs on a flat road with wings closed."],
  physics: ({ d, m }, { s }) => {
    const veh: Vehicle = d.veh, p = veh.p, V: number = d.V, h = (m.hf + m.hr) / 2e3, r = (m.hr - m.hf) / 1e3, F = (x: number) => q(V) * (veh.front.at(x, r) + veh.rear.at(x, r)), kA = (F(h + 0.002) - F(h - 0.002)) / 0.004, kS = 1 / (1 / p.front.k_s + 1 / p.front.k_t) + 1 / (1 / p.rear.k_s + 1 / p.rear.k_t), tau = veh.tau(V), f = Math.sqrt(kS / s.mass) / 2 / Math.PI;
    return [
      { title: "The air pulls the car down", text: "Springs push up, and downforce and weight push down. The car settles where they balance. Faster means more downforce, so the car rides lower.", tex: String.raw`k\,\Delta h = \tfrac12\rho V^2\,C_LA(h)`, now: String.raw`${n(s.height, 0)}\ \text{mm parked}\ \to\ ${n(h * 1e3, 1)}\ \text{mm at }${n(s.speed, 0)}\ \text{km/h}` },
      { title: "Air acts like a spring", text: "Downforce changes with height, just as a spring's force does. If downforce grows as the car drops, the air pulls it further down: a spring that pushes the wrong way.", tex: String.raw`k_{\text{air}}=\frac{dF}{dh}`, now: String.raw`k_{\text{air}}=${n(kA / 1e6, 3)}\ \text{MN/m},\qquad k_{\text{springs}}=${n(kS / 1e6, 2)}\ \text{MN/m}` },
      { title: "The air reacts late", text: "Air needs time to travel under the floor, so the force belongs to where the car was a moment ago. On the way up it then pushes in the direction of motion. If downforce falls as the car drops, this feeds energy into the bounce.", tex: String.raw`\tau\,\dot F+F=F_{\text{steady}}(h),\qquad \tau=\frac{\kappa L}{V}`, now: String.raw`\tau=\frac{${n(p.kappa, 1)}\times${n(p.length, 1)}}{${n(V, 1)}}=${n(tau * 1e3, 0)}\ \text{ms}` },
      { title: "Does a bump grow or fade?", text: "For small movements every solution is a wave whose size changes as $e^{\\lambda t}$. The app linearises all ten equations of motion and finds the largest $\\lambda$. Positive means the bounce grows: porpoising.", tex: String.raw`\dot{\mathbf y}=\mathbf J\,\mathbf y,\qquad \lambda=\max\,\mathrm{Re}\,\mathrm{eig}(\mathbf J)`, now: String.raw`\lambda=${n(m.grow, 1)}\ \text{per second}\ \Rightarrow\ \text{a bump }${m.grow > 0 ? String.raw`\textbf{grows}` : "\\text{fades}"},\quad\text{natural frequency about }${n(f, 1)}\ \text{Hz}` }];
  },
};

/* ---------- 3. straight ---------- */
const straight: Experiment = {
  id: "straight", name: "Straight line", aim: "Race the reference car down a straight and open the wings", vars: ["v0", "length", "openAt"], x: "rf", y: "time", view: "duo", views: ["duo", "front", "side", "wide", "top"], twin: "ghost", wings: "Movable wings",
  metrics: [{ k: "time", label: "Time", unit: "s", dp: 3, good: -1 }, { k: "vEnd", label: "Speed at the end", unit: "km/h", dp: 1, good: 1 }, { k: "top", label: "Top speed, wings closed", unit: "km/h", dp: 1, good: 1 }, { k: "topOpen", label: "Top speed, wings open", unit: "km/h", dp: 1, good: 1 }, { k: "cut", label: "Drag removed by opening", unit: "%", dp: 1, good: 0 }],
  solve: ({ s, M }) => { const p = point(M, s), r = run(s.v0 / 3.6, s.length, (x) => (x > s.openAt ? p.open : p.closed)); return { m: { time: r.time, vEnd: r.vEnd * 3.6, top: topSpeed(p.closed) * 3.6, topOpen: topSpeed(p.open) * 3.6, cut: p.cut * 100 }, d: { r, p } }; },
  track: ({ s }) => ({ t: straightTrack(s.length), closed: false }),
  duration: (a, b) => Math.max(a.m.time, b.m.time),
  frame: ({ d, m }, ref, t, { s, M }, b) => {
    const go = (r: any, vEnd: number, T: number) => { const i = find(r.t, t), v = t > T ? vEnd : at(r.v, i); return { v, x: t > T ? r.x[r.x.length - 1] + (t - T) * vEnd : at(r.x, i) }; }, A = go(d.r, m.vEnd / 3.6, m.time), B = go(ref.d.r, ref.m.vEnd / 3.6, ref.m.time), open = A.x > s.openAt && s.wing !== "fixed", a = aero(M, s, open ? s.wing as "rear" | "both" : "none");
    return { f: { V: A.v, forces: [...forces(M, a, A.v, s), { name: "Thrust", at: [1.8, 0, 0.1], dir: [-1, 0, 0], newtons: thrust(d.p.closed, A.v), from: true, color: "#54c98a" }], flaps: flapsOf(s, open), spot: { x: A.x, y: -1.6, psi: 0 }, twin: { spot: { x: B.x, y: 1.6, psi: 0 }, hf: (b.s.height - b.s.rake / 2) / 1e3, hr: (b.s.height + b.s.rake / 2) / 1e3, flaps: flapsOf(b.s, B.x > b.s.openAt) } },
      hud: [["Speed", kmh(A.v)], ["Drag", kgf(q(A.v) * a.cdA)], ["Ahead of reference", `${(A.x - B.x).toFixed(1)} m`], ...(s.wing === "fixed" ? [] : [["Wings", open ? "open" : "closed"] as [string, string]])] };
  },
  traces: [{ title: "Speed down the straight", draw: (cv, a, b, t, A) => { const x = Math.min(A.s.length, at(a.d.r.x, find(a.d.r.t, t))); plot(cv, { xlab: "distance (m)", ylab: "km/h", x: [0, A.s.length], series: [line(b.d.r.x, b.d.r.v.map((v: number) => v * 3.6), ref_(), [4, 3]), line(a.d.r.x, a.d.r.v.map((v: number) => v * 3.6), now_())], vline: [{ x, label: "", color: css("--muted") }, ...(A.s.wing !== "fixed" && A.s.openAt > 0 ? [{ x: A.s.openAt, label: "wings open", color: css("--line") }] : [])] }); } }],
  assume: ["Ride height stays as set, although a real car sinks at speed.", "No gears, no wind, and the car always makes full power once the tyres can take it.", "Opening the wings is instant."],
  physics: ({ d, m }, { s }) => {
    const c = d.p.closed, v = s.v0 / 3.6, V = m.top / 3.6;
    return [
      { title: "Thrust against drag", text: "Power divided by speed is the push at the wheels, so the push fades as the car goes faster. Drag grows with speed squared. What is left over accelerates the car.", tex: String.raw`m\,\frac{dv}{dt}=\min\!\left(\mu N_{\text{rear}},\frac{P}{v}\right)-\tfrac12\rho\,C_DA\,v^2-C_{rr}N`, now: String.raw`\text{at }${n(s.v0, 0)}\ \text{km/h: push }${n(thrust(c, v), 0)}\ \text{N, drag }${n(q(v) * c.cdA, 0)}\ \text{N}` },
      { title: "Top speed", text: "When push and drag are equal the car stops accelerating. Because power grows with the cube of speed, extra power buys little. Double the power and top speed rises by only a quarter.", tex: String.raw`P=\tfrac12\rho\,C_DA\,v^3\ \Rightarrow\ v_{\max}\approx\left(\frac{2P}{\rho\,C_DA}\right)^{1/3}`, now: String.raw`\left(\frac{2\times${n(c.power, 0)}}{1.225\times${n(c.cdA)}}\right)^{1/3}=${n(Math.cbrt((2 * c.power) / RHO / c.cdA) * 3.6, 0)}\ \text{km/h, or }${n(V * 3.6, 0)}\ \text{with rolling resistance}` },
      { title: "What opening the wings is worth", text: "A flat flap makes little downforce, so it sheds most of its tip-vortex drag. On a straight that downforce was useless anyway. The gain in top speed is about a third of the drag removed.", tex: String.raw`\frac{\Delta v_{\max}}{v_{\max}}\approx-\frac13\,\frac{\Delta C_DA}{C_DA}`, now: d.p.cut > 0.001 ? String.raw`\tfrac13\times${n(m.cut, 1)}\%=${n(m.cut / 3, 1)}\%\ \text{predicted},\quad ${n((m.topOpen / m.top - 1) * 100, 1)}\%\ \text{solved}` : String.raw`\text{set Movable wings to Rear or Both to see this}` }];
  },
};

/* ---------- 4. corner ---------- */
const corner: Experiment = {
  id: "corner", name: "Corner", aim: "Find the fastest the tyres can hold the car round a bend", vars: ["radius"], x: "radius", y: "v", view: "wide", views: ["wide", "chase", "front", "top"], twin: "ghost",
  metrics: [{ k: "v", label: "Corner speed", unit: "km/h", dp: 1, good: 1 }, { k: "g", label: "Sideways force", unit: "g", dp: 2, good: 1 }, { k: "down", label: "Downforce", unit: "kg", dp: 0, good: 1 }, { k: "bare", label: "Speed without downforce", unit: "km/h", dp: 1, good: 0 }, { k: "time", label: "Time for a hairpin", unit: "s", dp: 2, good: -1 }],
  solve: ({ s, M }) => { const { closed: c, a } = point(M, s), top = topSpeed(c), v = Math.min(top, cornerSpeed(s.radius, c.clA, c.mass, CAR.muLoad, c.mu)), bare = Math.min(top, cornerSpeed(s.radius, 0, c.mass, CAR.muLoad, c.mu)); return { m: { v: v * 3.6, g: (v * v) / s.radius / G, down: (q(v) * c.clA) / G, bare: bare * 3.6, time: (Math.PI * s.radius) / v }, d: { v, a, c, flat: v >= top } }; },
  track: ({ s }) => ({ t: circle(s.radius, Math.max(60, Math.round((2 * Math.PI * s.radius) / 4))), closed: true }),
  duration: (a, _b) => 2 * a.m.time,
  frame: ({ d }, ref, t, { s, M }, b) => {
    const R = s.radius, spot = (v: number, wb: number): Spot => { const a = (v * t) / R; return { x: R * Math.cos(a), y: R * Math.sin(a), psi: a + Math.PI / 2, steer: Math.atan(wb / R) }; }, F = grip(load(d.v, d.c.clA, s.mass), s.mass, CAR.muLoad, s.mu);
    return { f: { V: d.v, forces: [...forces(M, d.a, d.v, s).slice(0, 3), { name: "Tyre grip", at: [1.8, -0.9, 0.12], dir: [0, -1, 0], newtons: d.flat ? (s.mass * d.v ** 2) / R : F, from: true, color: "#54c98a" }], flaps: flapsOf(s), spot: spot(d.v, M.car.info.wheelbase), twin: { spot: spot(ref.d.v, b.M.car.info.wheelbase), hf: (b.s.height - b.s.rake / 2) / 1e3, hr: (b.s.height + b.s.rake / 2) / 1e3, flaps: flapsOf(b.s) } },
      hud: [["Speed", kmh(d.v)], ["Sideways", `${((d.v * d.v) / R / G).toFixed(2)} g`], ["Downforce", kgf(q(d.v) * d.c.clA)], ["Limit", d.flat ? "engine" : "tyres"]] };
  },
  traces: [{ title: "Grip the tyres have, and grip the corner needs", draw: (cv, a, b, _t, A, B) => {
    const V = Array.from({ length: 60 }, (_, i) => i * 1.7), g = (z: Sol, s: Setup) => V.map((v) => grip(load(v, z.d.c.clA, s.mass), s.mass, CAR.muLoad, s.mu) / s.mass / G), y = g(a, A.s);
    plot(cv, { xlab: "speed (km/h)", ylab: "g", x: [0, 360], y: [0, Math.max(3, ...y) * 1.1], series: [line(V.map((v) => v * 3.6), g(b, B.s), ref_(), [4, 3]), line(V.map((v) => v * 3.6), y, now_()), line(V.map((v) => v * 3.6), V.map((v) => (v * v) / A.s.radius / G), css("--fg"), [2, 3])], dots: [{ x: a.m.v, y: a.m.g, color: css("--fg"), r: 4 }] }); } }],
  assume: ["The car is a single point at a steady speed. Weight moving to the outer tyres is left out.", "Balance is not used: a real car with too much downforce at one end would slide sooner.", "Tyre grip per kilogram falls slowly as load rises, using a typical exponent of 0.12."],
  physics: ({ d, m }, { s }) => {
    const c = d.c, v: number = d.v, N = load(v, c.clA, s.mass), k = (s.mu * RHO * c.clA) / 2 / s.mass;
    return [
      { title: "What the corner asks for", text: "Turning means being pushed towards the inside of the bend all the time. The push needed grows with speed squared, and only the tyres can give it.", tex: String.raw`F_{\text{needed}}=\frac{m v^2}{R}`, now: String.raw`\frac{${n(s.mass, 0)}\times${n(v, 1)}^2}{${n(s.radius, 0)}}=${n((s.mass * v * v) / s.radius, 0)}\ \text{N}` },
      { title: "What the tyres can give", text: "Grip depends on how hard the tyres are pressed into the road. Rubber gives a little less for each extra kilogram, which is the exponent.", tex: String.raw`F_{\text{grip}}=\mu_0\left(\frac{N}{mg}\right)^{-0.12}\!N,\qquad N=mg+\tfrac12\rho\,C_LA\,v^2`, now: String.raw`N=${n(s.mass * G, 0)}+${n(q(v) * c.clA, 0)}=${n(N, 0)}\ \text{N}\ \Rightarrow\ F_{\text{grip}}=${n(grip(N, s.mass, CAR.muLoad, s.mu), 0)}\ \text{N}` },
      { title: "Why weight does not help but downforce does", text: "A heavier car presses harder on its tyres, but is also harder to turn. The two cancel. Downforce presses the tyres without adding any mass, so all of it is gain.", tex: String.raw`C_LA=0:\quad \frac{mv^2}{R}=\mu mg\ \Rightarrow\ v=\sqrt{\mu g R}`, now: String.raw`\sqrt{${n(s.mu)}\times9.81\times${n(s.radius, 0)}}=${n(m.bare, 0)}\ \text{km/h},\quad\text{with downforce }${n(m.v, 0)}\ \text{km/h}` },
      { title: "The corner with no limit", text: "Downforce grows with speed squared, and so does the grip a corner needs. In a wide enough corner grip always wins, and only the engine limits the speed. The simple formula with constant $\\mu$ gives that radius.", tex: String.raw`v=\sqrt{\frac{\mu g}{1/R-\mu\rho C_LA/2m}}\ \Rightarrow\ R_{\text{flat}}=\frac{2m}{\mu\rho\,C_LA}`, now: c.clA > 0 ? String.raw`R_{\text{flat}}=${n(1 / k, 0)}\ \text{m, against }${n(s.radius, 0)}\ \text{m here}` : String.raw`\text{no downforce, so never}` }];
  },
};

/* ---------- 5. following ---------- */
const rules = (key: string): Rules => (key === "2021" ? "2021" : "2022");
const follow: Experiment = {
  id: "follow", name: "Following a car", aim: "Chase the reference car out of a corner and down a straight", vars: ["gap", "radius", "length", "openAt"], x: "gap", y: "endGap", view: "pair", views: ["pair", "chase", "front", "side", "top"], twin: "solid", wings: "Movable wings",
  metrics: [{ k: "loss", label: "Downforce lost in the corner", unit: "%", dp: 0, good: -1 }, { k: "vc", label: "Corner speed behind", unit: "km/h", dp: 1, good: 1 }, { k: "tow", label: "Drag saved at this gap", unit: "%", dp: 0, good: 1 }, { k: "startGap", label: "Gap at the start of the straight", unit: "m", dp: 1, good: -1 }, { k: "endGap", label: "Gap at the end", unit: "m", dp: 1, good: -1 }, { k: "dv", label: "Closing speed at the end", unit: "km/h", dp: 1, good: 1 }, { k: "pass", label: "Draws level after", unit: "m", dp: 0, good: -1, none: "never" }],
  solve: ({ s, M }, b) => {
    const me = point(M, s), it = point(b.M, b.s), d = duel({ gap: s.gap, radius: s.radius, straight: s.length, lead: it.closed, chase: me.closed, leadCut: it.cut, chaseCut: me.cut, rule: s.wing === "both" ? "all" : "behind", openAt: s.openAt, rules: rules(b.M.key), tow: true });
    return { m: { loss: d.loss * 100, vc: d.vFollow * 3.6, tow: (1 - pressureRatio(s.gap, it.closed.cdA)) * 100, startGap: d.startGap, endGap: d.endGap, dv: d.dv * 3.6, pass: d.pass > 0 ? d.pass : NaN }, d: { d, it } };
  },
  track: ({ s }) => ({ t: straightTrack(s.length + 100), closed: false }),
  duration: (a) => a.d.d.t[a.d.d.t.length - 1],
  frame: ({ d: { d, it } }, _r, t, { s, M }, b) => {
    const i = find(d.t, t), g = at(d.gap, i), v = at(d.v2, i), x1 = at(d.x, i), x2 = x1 - g - CAR_L, side = 2.6 * Math.min(1, Math.max(0, (9 - g) / 8)), open = d.canOpen && x2 > s.openAt && s.wing !== "fixed", tow = g > 0 ? 1 - pressureRatio(g, it.closed.cdA) : 0, a = aero(M, s, open ? s.wing as "rear" | "both" : "none"), wb = b.M.car.info.wheelbase;
    return { f: { V: v, forces: forces(M, a, v * Math.sqrt(1 - tow), s), flaps: flapsOf(s, open), spot: { x: x2, y: -side, psi: 0 }, twin: { spot: { x: x1, y: 0, psi: 0 }, hf: (b.s.height - b.s.rake / 2) / 1e3, hr: (b.s.height + b.s.rake / 2) / 1e3, flaps: flapsOf(b.s, b.s.wing === "both" && s.wing === "both" && x1 > s.openAt) }, wake: { x: 1.8 - (g + CAR_L) + wb / 2 + 0.6, y: -side, cdA: it.closed.cdA } },
      hud: [["Speed", kmh(v)], ["Car ahead", kmh(at(d.v1, i))], [g >= 0 ? "Gap" : "Ahead by", `${Math.abs(g).toFixed(1)} m`], ["Drag saved", `${(tow * 100).toFixed(0)}%`], ...(s.wing === "fixed" ? [] : [["Wings", open ? "open" : d.canOpen ? "closed" : "not allowed: over 1 s"] as [string, string]])] };
  },
  traces: [{ title: "Gap to the car ahead", draw: (cv, a, _b, t, A) => { const d = a.d.d; plot(cv, { xlab: "distance (m)", ylab: "m", zero: true, x: [0, A.s.length], series: [line(d.x, d.gap, now_())], vline: [{ x: at(d.x, find(d.t, t)), label: "", color: css("--muted") }, ...(a.m.pass > 0 ? [{ x: a.m.pass, label: "level", color: css("--good") }] : [])] }); } }],
  assume: ["The car ahead always runs the reference setup. Yours is the one behind.", "The share of downforce lost follows published values for 2021 and 2022 cars at 10 and 20 m. Newer cars use the 2022 values.", "The width of the wake is assumed, so treat the size of the slipstream as a trend. Both cars go straight and nobody defends.", "With only the rear flap movable, it may open within one second of the car ahead. With both wings movable, both cars open theirs."],
  physics: ({ d: { d, it }, m }, { s }) => {
    const c = it.closed.cdA, x = s.gap, D = depth(x, c);
    return [
      { title: "The hole in the air", text: "The car ahead drags air along with it. All the momentum it loses to drag must be found in the slow air behind it, at any distance. As that hole spreads out it has to get shallower.", tex: String.raw`\pi\sigma^2\left(\Delta-\tfrac12\Delta^2\right)=\tfrac12\,C_DA,\qquad \sigma^3=\sigma_0^3+\beta\,C_DA\,x`, now: String.raw`\text{at }${n(x, 0)}\ \text{m: width }\sigma=${n(sigma(x, c))}\ \text{m},\ \text{air slowed by up to }${n(D * 100, 0)}\%` },
      { title: "Slipstream: good on a straight", text: "Your car meets a weaker headwind. Drag depends on the square of that wind, averaged over the front of the car.", tex: String.raw`\frac{D_{\text{behind}}}{D_{\text{alone}}}=\frac1A\int\left(1-\Delta e^{-r^2/2\sigma^2}\right)^2dA`, now: String.raw`${n(1 - m.tow / 100)}\ \Rightarrow\ ${n(m.tow, 0)}\%\ \text{less drag at }${n(x, 0)}\ \text{m}` },
      { title: "Dirty air: bad in a corner", text: "Wings and floor need that headwind too. The wake is also swirling, so it meets them at the wrong angle, and the loss $\\lambda$ is larger than the slow air alone explains. Less downforce means less grip and a lower corner speed.", tex: String.raw`\frac{mv^2}{R}=\mu\left(mg+\tfrac12\rho\,(1-\lambda)\,C_LA\,v^2\right)`, now: String.raw`\lambda=${n(m.loss, 0)}\%:\quad ${n(d.vAlone * 3.6, 0)}\ \text{km/h alone},\ ${n(d.vFollow * 3.6, 0)}\ \text{km/h behind}` },
      { title: "The fight between the two", text: "Time lost in the corner opens the gap just before the straight. The slipstream then closes it. Whether you get past depends on which is bigger. Raise the downforce correction and dirty air matters more.", tex: String.raw`\frac{d(\text{gap})}{dt}=v_{\text{ahead}}-v_{\text{you}}`, now: String.raw`${n(s.gap, 0)}\ \text{m in the corner}\to${n(m.startGap, 1)}\ \text{m}\to${n(m.endGap, 1)}\ \text{m at the end}` }];
  },
};

/* ---------- 6. lap ---------- */
const lapSpot = (T: Track, L: Lap, t: number): { spot: Spot; i: number; v: number } => {
  const N = T.x.length, [i, f] = find(L.t, t % L.time), j = (i + 1) % N, P = (k: number) => Math.atan2(T.y[(k + 1) % N] - T.y[(k - 1 + N) % N], T.x[(k + 1) % N] - T.x[(k - 1 + N) % N]);
  const a = P(i % N); let b = P(j) - a; b = Math.atan2(Math.sin(b), Math.cos(b));
  const k = T.k[i % N] + f * (T.k[j] - T.k[i % N]);
  return { spot: { x: T.x[i % N] + f * (T.x[j] - T.x[i % N]), y: T.y[i % N] + f * (T.y[j] - T.y[i % N]), psi: a + f * b, steer: Math.atan(3.6 * k) }, i: i % N, v: L.v[i % N] + f * (L.v[j] - L.v[i % N]) };
};
const circuit: Experiment = {
  id: "lap", name: "Full lap", aim: "Drive a whole circuit at the limit, against the reference car", vars: [], x: "rf", y: "time", view: "chase", views: ["chase", "front", "side", "wide", "top"], twin: "ghost", wings: "Movable wings",
  metrics: [{ k: "time", label: "Lap time", unit: "s", dp: 3, good: -1 }, { k: "top", label: "Fastest point", unit: "km/h", dp: 1, good: 1 }, { k: "slow", label: "Slowest corner", unit: "km/h", dp: 1, good: 1 }, { k: "g", label: "Most sideways force", unit: "g", dp: 2, good: 1 }, { k: "brake", label: "Hardest braking", unit: "g", dp: 2, good: 1 }],
  solve: ({ s, M }) => { const p = point(M, s), T = TRACKS[s.track], L = lap(T, p.closed, p.cut); return { m: { time: L.time, top: L.top * 3.6, slow: Math.min(...L.v) * 3.6, g: Math.max(...L.gLat.map(Math.abs)), brake: -Math.min(...L.gLong) }, d: { L, T, p } }; },
  track: (_a, now) => ({ t: now.d.T, closed: true, speed: now.d.L.v }),
  duration: (a) => a.m.time,
  frame: ({ d }, ref, t, { s, M }, b) => {
    const A = lapSpot(d.T, d.L, t), B = lapSpot(d.T, ref.d.L, t), open = d.L.low[A.i] === 1 && s.wing !== "fixed", a = aero(M, s, open ? s.wing as "rear" | "both" : "none"), gl = d.L.gLat[A.i], side = Math.sign(gl) || 1;
    const same = d.L.t[A.i] - ref.d.L.t[A.i];
    return { f: { V: A.v, forces: [...forces(M, a, A.v, s).slice(0, 4), { name: "Cornering force", at: [1.8, -0.9 * side, 0.12], dir: [0, -side, 0], newtons: Math.abs(gl) > 0.3 ? Math.abs(gl) * s.mass * G : 0, from: true, color: "#54c98a" }], flaps: flapsOf(s, open), spot: A.spot, twin: { spot: B.spot, hf: (b.s.height - b.s.rake / 2) / 1e3, hr: (b.s.height + b.s.rake / 2) / 1e3, flaps: flapsOf(b.s, ref.d.L.low[B.i] === 1) } },
      hud: [["Lap", clock(t)], ["Speed", kmh(A.v)], ["Sideways", `${Math.abs(gl).toFixed(1)} g`], [same <= 0 ? "Ahead of reference" : "Behind reference", `${Math.abs(same).toFixed(2)} s`], ...(s.wing === "fixed" ? [] : [["Wings", open ? "open" : "closed"] as [string, string]])] };
  },
  traces: [
    { title: "Track map: blue is slow, amber is fast", tall: true, draw: (cv, a, b, t) => {
      const w = cv.clientWidth, h = cv.clientHeight, D = Math.min(devicePixelRatio, 2); if (!w) return;
      if (cv.width !== Math.round(w * D) || cv.height !== Math.round(h * D)) { cv.width = Math.round(w * D); cv.height = Math.round(h * D); }
      const g = cv.getContext("2d")!, T: Track = a.d.T, L: Lap = a.d.L, x0 = Math.min(...T.x), x1 = Math.max(...T.x), y0 = Math.min(...T.y), y1 = Math.max(...T.y), k = Math.min((w - 24) / (x1 - x0), (h - 24) / (y1 - y0)), X = (x: number) => (w - (x1 - x0) * k) / 2 + (x - x0) * k, Y = (y: number) => (h + (y1 - y0) * k) / 2 - (y - y0) * k, lo = Math.min(...L.v), N = T.x.length;
      g.setTransform(D, 0, 0, D, 0, 0); g.clearRect(0, 0, w, h); g.lineWidth = 3; g.lineCap = "round";
      for (let i = 0; i < N; i += 4) { const j = (i + 4) % N; g.strokeStyle = `color-mix(in oklab, ${now_()} ${Math.round((100 * (L.v[i] - lo)) / (L.top - lo))}%, ${ref_()})`; g.beginPath(); g.moveTo(X(T.x[i]), Y(T.y[i])); g.lineTo(X(T.x[j]), Y(T.y[j])); g.stroke(); }
      for (const [z, c, r] of [[b, ref_(), 4], [a, css("--fg"), 5]] as const) { const p = lapSpot(T, z.d.L, t).spot; g.beginPath(); g.arc(X(p.x), Y(p.y), r, 0, 7); g.fillStyle = c; g.fill(); g.strokeStyle = css("--card"); g.lineWidth = 1.5; g.stroke(); } } },
    { title: "Speed round the lap", draw: (cv, a, b, t) => { const T: Track = a.d.T, x = T.x.map((_, i) => i * T.ds); plot(cv, { xlab: "distance (m)", ylab: "km/h", x: [0, T.length], series: [line(x, b.d.L.v.map((v: number) => v * 3.6), ref_(), [4, 3]), line(x, a.d.L.v.map((v: number) => v * 3.6), now_())], vline: [{ x: lapSpot(T, a.d.L, t).i * T.ds, label: "", color: css("--muted") }] }); } },
    { title: "Time gained (below zero) or lost against the reference", draw: (cv, a, b) => { const T: Track = a.d.T, x = T.x.map((_, i) => i * T.ds); plot(cv, { xlab: "distance (m)", ylab: "s", zero: true, x: [0, T.length], series: [line([0, T.length], [0, 0], css("--line")), line(x, x.map((_, i) => a.d.L.t[i] - b.d.L.t[i]), now_())] }); } }],
  assume: ["The car follows the middle of the track instead of the racing line. Both circuits are made up and flat.", "The driver is perfect and switches instantly from power to brakes.", "Movable wings open only where the track is nearly straight. Ride height stays as set, and tyre wear and fuel use are left out."],
  physics: ({ d, m }, { s }) => {
    const L: Lap = d.L, T: Track = d.T, c = d.p.closed, v = m.top / 3.6;
    return [
      { title: "First limit: the corners", text: "At each point the track bends by $\\kappa=1/R$. The grip equation from the Corner experiment gives the highest possible speed there.", tex: String.raw`m\,\kappa\,v_{\text{corner}}^2=\mu(N)\,N`, now: String.raw`\text{tightest: }R=${n(1 / Math.max(...T.k.map(Math.abs)), 0)}\ \text{m}\ \Rightarrow\ ${n(m.slow, 0)}\ \text{km/h}` },
      { title: "One tyre, two jobs", text: "Grip spent on turning is not there for braking or accelerating. The two share it like the sides of a right-angled triangle.", tex: String.raw`a_x^2+a_y^2\le a_{\max}^2`, now: String.raw`\text{this lap: }${n(m.g, 1)}\,g\ \text{sideways},\ ${n(m.brake, 1)}\,g\ \text{braking}` },
      { title: "Second and third limits: engine and brakes", text: "Work forwards from the slowest corner to see how fast the car can get. Work backwards from each corner to see how late it can brake. The real speed is the lowest of the three.", tex: String.raw`v_{i\pm1}^2=v_i^2+2\,\Delta s\,\frac{F_x}{m}`, now: String.raw`\text{drag alone brakes at }${n((q(v) * c.cdA) / s.mass / G, 1)}\,g\ \text{at }${n(m.top, 0)}\ \text{km/h}` },
      { title: "The compromise", text: "More wing makes every corner faster and every straight slower. The best angle is where a small change makes no difference to the lap. Sweep the rear flap in Results to find it, then switch circuit.", tex: String.raw`T=\sum_i\frac{\Delta s}{\tfrac12(v_i+v_{i+1})},\qquad\frac{\partial T}{\partial(\text{flap})}=0`, now: String.raw`T=${n(L.time, 3)}\ \text{s for }${n(T.length, 0)}\ \text{m}` }];
  },
};

export const EXPERIMENTS: Experiment[] = [tunnel, ride, straight, corner, follow, circuit];
