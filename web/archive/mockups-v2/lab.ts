// What all five designs share: one running experiment, its forces, its equations, its graphs and its explanation.
// A term of an equation, its arrow on the car and its colour all come from the same number.
import { accuracy } from "../src/accuracy";
import { CAR, G, RHO } from "../src/model/constants";
import { cornerSpeed, grip, load } from "../src/model/corner";
import { resist, thrust } from "../src/model/straight";
import { downforceLoss, pressureRatio } from "../src/model/wake";
import { PARTS, aero, type Aero } from "../src/sim/aero";
import { EXPERIMENTS, floorLine, type Experiment, type Sol } from "../src/sim/experiments";
import { rich, tex } from "../src/sim/math";
import { VAR, type NumKey } from "../src/sim/setup";
import { LAW, balance, topics, type Kind, type Live, type Row, type Term } from "../src/sim/theory";
import { FF, FR, UF, UR, VZ } from "../src/vehicle";
import { $, CARS, DEFAULT, Stage, get, loop, need, side, solve, type Setup } from "./core";
export { $, CARS, EXPERIMENTS, LAW, VAR, rich, tex };

export const INFO: Record<string, { ask: string; change: string; read: string }> = {
  tunnel: { ask: "Where does the downforce come from, and what does it cost in drag?", change: "Speed, ride height, rake, flap angles", read: "Force on each part, balance, drag" },
  ride: { ask: "Why do some cars start to bounce at high speed?", change: "Speed, springs, damping, ride height", read: "Ride height over time, growth of a bump" },
  straight: { ask: "What sets top speed, and what is an open wing worth?", change: "Power, wing angle, wings open or shut", read: "Speed, time, drive and drag" },
  corner: { ask: "How does downforce raise the speed through a corner?", change: "Corner radius, tyre grip, mass, flaps", read: "Corner speed, grip used and available" },
  follow: { ask: "Why is a car easy to catch but hard to follow?", change: "Gap, corner radius, length of the straight", read: "Drag saved, downforce lost, gap" },
  lap: { ask: "How much wing makes the fastest lap?", change: "Everything, on two circuits", read: "Lap time, speed trace, grip in use" },
};
export const KNOBS: Record<string, NumKey[]> = { tunnel: ["speed", "height", "rake", "ff", "rf"], ride: ["speed", "height", "stiff", "damp", "corr"], straight: ["power", "rf", "mass", "length"], corner: ["radius", "mu", "mass", "rf", "corr"], follow: ["gap", "radius", "length", "corr"], lap: ["ff", "rf", "power"] };
export const fmtN = (v: number) => (v < -0.5 ? "−" : "") + Math.abs(Math.round(v)).toLocaleString("en-GB");
const DT = 1 / 2000;                                                    // s, time step of the bounce
const Q = (V: number) => 0.5 * RHO * V * V;
export interface Vec { id: string; sym: string; N: number; kind: Kind; at: [number, number, number]; dir: [number, number, number]; limit?: boolean }
export interface Curve { x: number[]; y: number[]; kind: Kind | "ref" | "main"; label?: string; dash?: boolean }
export interface Graph { id: string; title: string; xlab: string; ylab: string; x: [number, number]; y?: [number, number]; curves: Curve[]; dots?: { x: number; y: number; kind: Curve["kind"] }[]; car?: boolean; square?: boolean; law?: boolean }

export class Lab {
  s: Setup = { ...DEFAULT }; ref: Setup = { ...DEFAULT }; exp!: Experiment; now!: Sol; t = 0; playing = true; y = new Float64Array(10) as Float64Array; trail: { t: number; hf: number; hr: number; F: number }[] = []; private acc = 0;
  private subs: ((why: "exp" | "set") => void)[] = []; private cache = new Map<string, any>();
  on(f: (why: "exp" | "set") => void) { this.subs.push(f); }
  pick(id: string) {
    this.exp = EXPERIMENTS.find((e) => e.id === id)!; this.t = 0; this.playing = true; this.trail = [];
    this.s = { ...DEFAULT, car: this.s.car, ...(id === "straight" || id === "lap" ? { wing: "both" as const } : {}), ...(id === "ride" ? { height: 60, rake: 10, stiff: 1.5, damp: 0.2, corr: 3.5, speed: 300 } : {}) }; this.ref = { ...DEFAULT };
    this.update("exp"); history.replaceState(null, "", `#${id}`);
  }
  set<K extends keyof Setup>(k: K, v: Setup[K]) { this.s[k] = v; this.update("set"); }
  async car(k: string) { await need(k); this.set("car", k); }
  private update(why: "exp" | "set") {
    this.now = solve(this.exp.id, this.s, this.ref); this.cache.clear();
    if (this.exp.id === "ride" && this.now.d.y && (why === "exp" || !Number.isFinite(this.y[0]))) { this.y = Float64Array.from(this.now.d.y); if (why === "exp") this.kick(); }
    this.subs.forEach((f) => f(why));
  }
  kick() { this.y[VZ] -= 0.22; }
  /** Seconds one run lasts; 0 when there is nothing to play. */
  get length() { return this.exp.duration ? this.exp.duration(this.now, this.now) : 0; }
  step(dt: number) {
    if (!this.playing) return;
    if (this.exp.id === "ride") {
      const veh = this.now.d.veh, V = this.s.speed / 3.6; if (!this.now.d.y) return;
      this.acc += dt * 0.5;                                              // half speed: a 5 Hz bounce is hard to follow
      while (this.acc >= DT) { veh.step(V, this.y, DT); this.acc -= DT; this.t += DT; if (Math.round(this.t / DT) % 6 === 0) { const [hf, hr] = veh.heights(this.y); this.trail.push({ t: this.t, hf, hr, F: this.y[FF] + this.y[FR] }); } }
      while (this.trail.length && this.trail[0].t < this.t - 2) this.trail.shift();
      if (!Number.isFinite(this.y[0])) { this.y = Float64Array.from(this.now.d.y); this.trail = []; }
    } else if (this.length) { this.t += dt * (this.exp.id === "lap" ? 1 : 0.6); if (this.t > this.length + 0.6) this.t = 0; }
  }
  frame() { return this.exp.frame ? this.exp.frame(this.now, this.now, Math.min(this.t, this.length), side(this.s), side(this.ref)).f : { V: this.s.speed / 3.6 }; }
  live(): Live {
    const { s, now, exp } = this, M = get(s.car), id = exp.id, f = this.frame() as any, V: number = f.V, W = s.mass * G, wb = M.car.info.wheelbase;
    const l: Live = { s, M, now, V, a: now.d.a ?? now.d.p?.a, open: "none", ax: 0, Fx: 0, Fy: 0, tow: 0, dirty: 0, gap: 0, az: 0, Fair: 0, hit: 0, hf: (s.height - s.rake / 2) / 1e3, hr: (s.height + s.rake / 2) / 1e3 };
    if (id === "tunnel") l.open = s.wing === "fixed" ? "none" : s.wing;
    else if (id === "ride") {
      const v = now.d.veh, [hf, hr] = v.heights(this.y), p = v.p; l.hf = hf; l.hr = hr; l.Fair = this.y[FF] + this.y[FR]; l.a = aero(M, { ...s, height: (hf + hr) * 500, rake: (hr - hf) * 1e3 });
      const bump = p.front.k_bump * Math.max(p.front.h_bump - hf, 0) + p.rear.k_bump * Math.max(p.rear.h_bump - hr, 0);
      l.hit = bump; l.az = (-p.front.k_t * this.y[UF] - p.rear.k_t * this.y[UR] + bump - l.Fair) / s.mass;             // all of the car: tyres and floor push up, air pulls down
    } else {
      if (f.flaps && (f.flaps.rearOpen || f.flaps.frontOpen)) l.open = s.wing as "rear" | "both";
      l.a = l.open === "none" ? aero(M, s) : aero(M, s, l.open);
      if (id === "follow") { const gap = f.twin ? f.spot.x - f.twin.spot.x : 0; l.gap = -gap - 5.5; if (l.gap > 0) { l.tow = 1 - pressureRatio(l.gap, now.d.it.closed.cdA); l.dirty = downforceLoss(l.gap, now.d.it && this.ref.car === "2021" ? "2021" : "2022"); } }
      const D = Q(V) * l.a.cdA * (1 - l.tow), F = Q(V) * l.a.clA * (1 - l.dirty), R = CAR.crr * (W + F);
      if (id === "corner") { l.Fy = (s.mass * V * V) / s.radius; l.Fx = D + R; }
      else if (id === "lap") { const L = now.d.L, i = this.lapIndex(); l.ax = L.gLong[i] * G; l.Fx = s.mass * l.ax + D + R; l.Fy = L.gLat[i] * s.mass * G; }
      else { const c = now.d.p?.closed ?? { mass: s.mass, power: s.power * 1e3, mu: s.mu, cdA: 0, clA: 0 }; l.Fx = thrust({ ...c, clA: l.a.clA * (1 - l.dirty) }, V); l.ax = (l.Fx - D - R) / s.mass; }
    }
    void wb; return l;
  }
  lapIndex() { const t: number[] = this.now.d.L.t, T = this.t % this.now.d.L.time; let a = 0, b = t.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (t[m] <= T) a = m; else b = m; } return a % this.now.d.T.x.length; }
  /** The arrows. Ids match the terms of balance(). */
  vectors(l: Live): Vec[] {
    const id = this.exp.id, wb = l.M.car.info.wheelbase, q = Q(l.V), W = l.s.mass * G, a: Aero = l.a, cg = l.M.car.info.vehicle.a;
    const D: Vec = { id: "D", sym: "D", N: q * a.cdA * (1 - l.tow), kind: "drag", at: [wb + 0.85, 0, 0.62], dir: [1, 0, 0] };
    if (id === "tunnel") {
      const X: Record<string, [number, number]> = { "Front wing": [-0.87, 0.34], Wheels: [0, 0.74], Body: [1.25, 0.72], Floor: [2.35, 0.98], "Rear wing": [wb + 0.5, 1.02] }, S: Record<string, string> = { "Front wing": "F_fw", Wheels: "F_wh", Body: "F_b", Floor: "F_fl", "Rear wing": "F_rw" };
      return [...PARTS.map((p): Vec => ({ id: p, sym: S[p], N: q * a.L[p], kind: "down", at: [X[p][0], 0, X[p][1]], dir: [0, 0, -1] })), D];
    }
    const F = id === "ride" ? l.Fair : q * a.clA * (1 - l.dirty), front = Math.min(1, Math.max(0, a.front)), N = W + F + (id === "ride" ? l.s.mass * l.az - l.hit : 0), Nf = (W * (wb - cg)) / wb + F * front + (id === "ride" ? ((l.s.mass * l.az - l.hit) * (wb - cg)) / wb : 0);
    const base: Vec[] = [{ id: "F", sym: "F", N: F, kind: "down", at: [Math.max(0.9, (1 - front) * wb), 0, 1.0], dir: [0, 0, -1] }];
    const v: Vec[] = [{ id: "W", sym: "mg", N: W, kind: "weight", at: [cg, 0, 0.3], dir: [0, 0, 1] }, { id: "N", sym: "N_f", N: Nf, kind: "tyre", at: [0, 0, 0], dir: [0, 0, 1] }, { id: "N", sym: "N_r", N: N - Nf, kind: "tyre", at: [wb, 0, 0], dir: [0, 0, 1] }];
    if (id === "ride") return [...base, ...v, ...(l.hit > 20 ? [{ id: "B", sym: "B", N: l.hit, kind: "drive" as Kind, at: [0.95, 0, 0] as [number, number, number], dir: [0, 0, 1] as [number, number, number] }] : [])];
    const T: Vec = { id: "T", sym: l.Fx < 0 ? "F_x" : id === "lap" ? "F_x" : "T", N: Math.abs(l.Fx), kind: "drive", at: l.Fx < 0 ? [wb + 0.45, 0, 0.12] : [wb - 0.42, 0, 0.12], dir: [l.Fx < 0 ? 1 : -1, 0, 0] };
    if (id === "straight") return [...base, D, T, ...v];
    if (id === "follow") return [...base, D, T];
    const sgn = -(Math.sign(l.Fy) || 1), lim = grip(W + F, l.s.mass, CAR.muLoad, l.s.mu), lat: Vec = { id: "Fy", sym: "F_y", N: Math.abs(l.Fy), kind: "tyre", at: [cg, sgn * 0.8, 0.1], dir: [0, sgn, 0] };
    if (Math.abs(l.Fy) < 0.02 * lim) return [...base, D, T];
    return [...base, D, ...(id === "lap" ? [T] : []), lat, { ...lat, id: "grip", sym: "μN", N: lim, at: [cg + 0.75, sgn * 0.8, 0.1], limit: true }];
  }
  private memo<T>(k: string, f: () => T): T { if (!this.cache.has(k)) this.cache.set(k, f()); return this.cache.get(k); }
  graphs(l: Live): Graph[] {
    const { s, now } = this, a = l.a, span = (x0: number, x1: number, n = 60) => Array.from({ length: n + 1 }, (_, i) => x0 + ((x1 - x0) * i) / n), M = l.M;
    switch (this.exp.id) {
      case "tunnel": {
        const fl = this.memo("fl", () => floorLine(M, s)), V = span(0, 350), H = this.memo("h", () => { const x = span(45, 135, 30); return { x, y: x.map((h) => aero(M, { ...s, height: h }, l.open).clA) }; }), kN = (A: number) => V.map((v) => (Q(v / 3.6) * A) / 1e3);
        return [{ id: "v2", law: true, title: "Force against speed", xlab: "speed, km/h", ylab: "kN", x: [0, 350], curves: [{ x: V, y: kN(a.clA), kind: "down", label: "downforce F" }, { x: V, y: kN(a.cdA), kind: "drag", label: "drag D" }], dots: [{ x: s.speed, y: (Q(l.V) * a.clA) / 1e3, kind: "down" }, { x: s.speed, y: (Q(l.V) * a.cdA) / 1e3, kind: "drag" }] },
          { id: "cp", car: true, title: "Pressure on the road under the centre line", xlab: "metres behind the front axle", ylab: "Cp", x: [fl.x[0], fl.x[fl.x.length - 1]], curves: [{ ...fl, kind: "main", label: "Cp" }] },
          { id: "h", title: "Downforce against ride height", xlab: "ride height, mm", ylab: "F, kN", x: [45, 135], curves: [{ x: H.x, y: H.y.map((A) => (A * Q(l.V)) / 1e3), kind: "down" }], dots: [{ x: s.height, y: (Q(l.V) * a.clA) / 1e3, kind: "down" }] }];
      }
      case "ride": {
        const v = now.d.veh, V = s.speed / 3.6, C = this.memo("F", () => { const x = span(5, 90, 50); return { x, y: x.map((h) => { const [f, r] = v.loads(V, (h - now.m.hr / 2 + now.m.hf / 2) / 1e3, (h + now.m.hr / 2 - now.m.hf / 2) / 1e3); return (f + r) / 1e3; }) }; }), T = this.trail, tt = T.map((p) => p.t - this.t), hm = (p: { hf: number; hr: number }) => (p.hf + p.hr) * 500;
        return [{ id: "loop", law: true, title: "Downforce, and the path the car takes", xlab: "ride height, mm", ylab: "kN", x: [5, 90], y: [0.55 * Math.min(...C.y), 1.12 * Math.max(...C.y, ...T.map((p) => p.F / 1e3))], curves: [{ ...C, kind: "down", label: "steady F(h)" }, { x: T.slice(-70).map(hm), y: T.slice(-70).map((p) => p.F / 1e3), kind: "main" }], dots: [{ x: (l.hf + l.hr) * 500, y: l.Fair / 1e3, kind: "main" }] },
          { id: "ht", title: "Ride height over the last two seconds", xlab: "seconds", ylab: "mm", x: [-2, 0], y: [0, Math.max(80, ...T.map((p) => p.hr * 1e3))], curves: [{ x: tt, y: T.map((p) => p.hf * 1e3), kind: "main", label: "front" }, { x: tt, y: T.map((p) => p.hr * 1e3), kind: "ref", label: "rear" }] }];
      }
      case "straight": {
        const p = now.d.p, V = span(60, 380), c = l.open === "none" ? p.closed : p.open, x = this.distance(now.d.r);
        return [{ id: "td", law: true, title: "Drive against resistance", xlab: "speed, km/h", ylab: "kN", x: [60, 380], y: [0, 20], curves: [{ x: V, y: V.map((v) => thrust(p.closed, v / 3.6) / 1e3), kind: "drive", label: "drive T" }, { x: V, y: V.map((v) => resist(p.closed, v / 3.6) / 1e3), kind: "drag", label: "D + R, wings shut" }, { x: V, y: V.map((v) => resist(p.open, v / 3.6) / 1e3), kind: "drag", dash: true, label: "wings open" }], dots: [{ x: l.V * 3.6, y: l.Fx / 1e3, kind: "drive" }, { x: l.V * 3.6, y: resist(c, l.V) / 1e3, kind: "drag" }] },
          { id: "vx", title: "Speed down the straight", xlab: "distance, m", ylab: "km/h", x: [0, s.length], curves: [{ x: now.d.r.x, y: now.d.r.v.map((v: number) => v * 3.6), kind: "main" }], dots: [{ x, y: l.V * 3.6, kind: "main" }] }];
      }
      case "corner": {
        const V = span(0, 360), g = V.map((v) => grip(load(v / 3.6, a.clA, s.mass), s.mass, CAR.muLoad, s.mu) / 1e3), R = this.memo("R", () => { const x = span(15, 250, 47); const f = (A: number) => x.map((r) => Math.min(360, 3.6 * cornerSpeed(r, A, s.mass, CAR.muLoad, s.mu))); return { x, a: f(a.clA), b: f(0) }; });
        return [{ id: "grip", law: true, title: "Grip needed and grip available", xlab: "speed, km/h", ylab: "kN", x: [0, 360], y: [0, Math.max(...g) * 1.35], curves: [{ x: V, y: V.map((v) => (s.mass * (v / 3.6) ** 2) / s.radius / 1e3), kind: "main", label: "needed mv²/R" }, { x: V, y: g, kind: "tyre", label: "available μN" }, { x: V, y: V.map(() => (s.mu * s.mass * G) / 1e3), kind: "ref", dash: true, label: "without downforce" }], dots: [{ x: l.V * 3.6, y: l.Fy / 1e3, kind: "main" }] },
          { id: "vR", title: "Corner speed against radius", xlab: "radius, m", ylab: "km/h", x: [15, 250], curves: [{ x: R.x, y: R.a, kind: "main", label: "this car" }, { x: R.x, y: R.b, kind: "ref", dash: true, label: "no downforce" }], dots: [{ x: s.radius, y: now.m.v, kind: "main" }] }];
      }
      case "follow": {
        const d = now.d.d, X = span(1, 60), c = now.d.it.closed.cdA, xi = this.distance({ t: d.t, x: d.x }), r = this.ref.car === "2021" ? "2021" : "2022";
        return [{ id: "wake", law: true, title: "What is left behind another car", xlab: "gap, m", ylab: "% of clean air", x: [0, 60], y: [40, 104], curves: [{ x: X, y: X.map((g) => 100 * pressureRatio(g, c)), kind: "drag", label: "drag" }, { x: X, y: X.map((g) => 100 * (1 - downforceLoss(g, r))), kind: "down", label: "downforce" }], dots: l.gap > 0 && l.gap < 60 ? [{ x: l.gap, y: 100 * (1 - l.tow), kind: "drag" }, { x: l.gap, y: 100 * (1 - l.dirty), kind: "down" }] : [] },
          { id: "gap", title: "Gap to the car ahead", xlab: "distance, m", ylab: "m", x: [d.x[0], d.x[d.x.length - 1]], curves: [{ x: d.x, y: d.gap, kind: "main" }], dots: [{ x: xi, y: l.gap, kind: "main" }] }];
      }
      default: {
        const L = now.d.L, T = now.d.T, i = this.lapIndex(), x = this.memo("x", () => T.x.map((_: number, k: number) => k * T.ds));
        return [{ id: "gg", law: true, square: true, title: "Friction circle, whole lap", xlab: "sideways, g", ylab: "forwards, g", x: [-4, 4], y: [-4, 2.5], curves: [{ x: L.gLat, y: L.gLong, kind: "ref" }], dots: [{ x: L.gLat[i], y: L.gLong[i], kind: "tyre" }] },
          { id: "vs", title: "Speed round the lap", xlab: "distance, m", ylab: "km/h", x: [0, T.length], y: [0, 380], curves: [{ x, y: L.v.map((v: number) => v * 3.6), kind: "main" }], dots: [{ x: x[i], y: L.v[i] * 3.6, kind: "main" }] }];
      }
    }
  }
  private distance(r: { t: number[]; x: number[] }) { const i = Math.min(r.t.length - 1, Math.max(0, r.t.findIndex((q) => q >= this.t))); return this.t > r.t[r.t.length - 1] ? r.x[r.x.length - 1] : r.x[i]; }
}

/* ---------- the figure: 3D car, arrows with readings, dimensions ---------- */
export interface Look { bg: string; ink: string; soft: string; dark: boolean; flow?: boolean; colors: Record<Kind, string>; ground?: string; livery?: boolean; size?: number }
const NICE = [0.5, 1, 2, 5, 10, 15, 20, 25, 30, 40, 50, 100].map((k) => k * 1e3), sub = (s: string) => { const [a, b] = s.split("_"); return `<tspan font-style="italic">${a}</tspan>${b ? `<tspan dx="1" dy="4" font-size=".78em">${b}</tspan><tspan dy="-4">&#8203;</tspan>` : ""}`; };
export class Figure {
  st: Stage; private roll = 0; private drawn = ""; svg: SVGSVGElement; hot = ""; half = 3.2; full = 5e3; heads = new Map<string, [number, number]>(); private was = "";
  constructor(private lab: Lab, public box: HTMLElement, public look: Look) {
    box.insertAdjacentHTML("afterbegin", `<canvas></canvas><svg class="vec" aria-hidden="true"></svg>`);
    this.st = new Stage($<HTMLCanvasElement>("canvas", box), look.bg, { dark: look.dark, shadow: look.dark ? 0.5 : 0.22 }); this.st.fov = 9; this.svg = $<SVGSVGElement>("svg", box);
    this.st.sc.showFlow = !!look.flow; (this.st.sc as any).flowMat.uniforms.fade.value = 0.42; lab.on((w) => { if (w === "exp") this.was = ""; this.scale(); }); new ResizeObserver(() => { this.was = ""; }).observe(box); this.scale();
  }
  private scale() { const l = this.lab.live(), V = { tunnel: this.lab.s.speed, ride: this.lab.s.speed }[this.lab.exp.id as "tunnel"]; void V; let m = Math.max(...this.lab.vectors(l).map((v) => Math.abs(v.N))); if (this.lab.exp.id === "straight") m = Math.max(m, 13e3); if (this.lab.exp.id === "lap") m = 45e3; if (this.lab.exp.id === "follow") m = 12e3; this.full = NICE.find((k) => k >= m * 0.98) ?? 1e5; }
  /** Pointing at a total lights every arrow in it; pointing at something with no arrow changes nothing. */
  private lit(id: string, k?: Kind) { const h = this.hot; return !h || !this.ids.has(h) && h !== "F" || (h === "F" && !this.ids.has("F") ? k === "down" : h === id); }
  private ids = new Set<string>();
  private aim() {
    const id = this.lab.exp.id, A = this.box.clientWidth / Math.max(1, this.box.clientHeight), sd = this.lab.now, key = id + this.lab.s.gap;
    if (this.was === key || !this.box.clientWidth) return; this.was = key;
    const side = (x: number, z: number, half: number, up = 0.012) => { this.half = half; this.st.look([x, z + up * 10, 10], [x, z, 0], half); };
    if (id === "corner" || id === "lap") { this.half = Math.max(3.2, 1.75 * A); this.st.look([-7, 4.6, 5.2], [1.7, 0.45, 0.6], this.half); }
    else if (id === "follow") { const g = Math.max(sd.m.startGap, 6), G5 = g + 5.5, h = Math.max(G5 * 0.33 + 4, (G5 * 0.13 + 1.5) * A), c = 2.9 - G5 * 0.5; this.half = h; this.st.look([c + 7, 3.4, 7], [c, 0.55, 0], h); }
    else side(2.0, 0.72, Math.max(3.7, 1.42 * A));
    this.st.sc.showFlow = id === "follow" || (!!this.look.flow && id === "tunnel");
    this.st.sc.setTwin(id === "follow" ? get(this.lab.ref.car).car : null, "solid"); this.st.sc.setPressure(!this.look.livery && (id === "tunnel" || id === "ride"));
  }
  draw(dt: number, l: Live) {
    this.aim(); const f = this.lab.frame() as any, { st, look: L, half } = this, s = this.lab.s, id = this.lab.exp.id;
    st.draw(this.lab.playing ? dt : 0, s, l.V, { ...f, forces: [], hf: l.hf, hr: l.hr, flowMean: (l.hf + l.hr) / 2, flowRake: l.hr - l.hf, ...(id === "follow" ? {} : { twin: null }) }, l.open !== "none");
    const w = this.box.clientWidth, h = this.box.clientHeight, fs = L.size ?? 15, side = id === "tunnel" || id === "ride" || id === "straight", o: string[] = [], lab: { x: number; y: number; h: number; a: string; t: string; c: string; id: string; k?: Kind; up: boolean; ax: number; ay: number }[] = [];
    this.svg.setAttribute("viewBox", `0 0 ${w} ${h}`); this.heads.clear();
    const P = (x: number, y: number, z: number) => st.at(x, y, z), wb = l.M.car.info.wheelbase;
    if (side) {
      const y0 = P(0, 0, 0)[1]; o.push(`<defs><pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V8" stroke="${L.soft}" stroke-width="1" opacity=".55"/></pattern></defs><rect x="0" y="${y0}" width="${w}" height="12" fill="url(#hatch)"/><path d="M0 ${y0}H${w}" stroke="${L.ink}" stroke-width="1.3"/>`);
      if (id !== "straight") for (const [x, hh, n, d] of [[-1.42, l.hf, "f", -1], [wb + (id === "ride" ? 1.15 : 0.38), l.hr, "r", 1]] as const) { const [X, Y] = P(x, 0, hh); if (id === "ride" || n === "f" || true) o.push(`<path d="M${X - 9} ${Y}h18M${X} ${Y}V${y0}M${X} ${Y - 14}v10M${X} ${y0 + 4}v10" stroke="${L.ink}" stroke-width="1.1" fill="none"/>`); lab.push({ x: X + d * 12, y: y0 + 30, h: 16, a: d < 0 ? "middle" : "middle", t: `${sub("h_" + n)}<tspan> = ${(hh * 1e3).toFixed(id === "ride" ? 1 : 0)} mm</tspan>`, c: L.ink, id: "", up: false, ax: 0, ay: 0 }); }
      if (id === "tunnel") { const [a] = P(0, 0, 0), [b] = P(wb, 0, 0), y = y0 + 27, m = (a + b) / 2; o.push(`<path d="M${a} ${y0 + 14}V${y + 7}M${b} ${y0 + 14}V${y + 7}M${a} ${y}H${m - 82}M${m + 82} ${y}H${b}M${a + 9} ${y - 3}l-9 3 9 3M${b - 9} ${y - 3}l9 3 -9 3" stroke="${L.soft}" stroke-width="1.1" fill="none"/><text x="${m}" y="${y + 5}" text-anchor="middle" fill="${L.soft}" font-size="${fs - 1}">wheelbase ${wb.toFixed(2)} m</text>`); }
    }
    if (id === "corner" || id === "lap" || id === "follow") {              // the path of the car, 1.9 m either side of it
      const k = id === "follow" ? 0 : l.Fy / (l.s.mass * Math.max(l.V, 1) ** 2), pt = (d: number, off: number): [number, number] => { const s = -d, y = off + (-k * s * s) / 2; return P(1.8 + d, y, 0); };
      this.roll = (this.roll + (this.lab.playing ? dt : 0) * l.V * 0.055) % 2; const [c0, c1] = id === "follow" ? [-60, 25] : [-14, 14];
      for (const off of [-1.9, 1.9]) { let d = ""; for (let q = c0; q <= c1; q += 0.5) { const p = pt(q, off); d += `${d ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`; } o.push(`<path d="${d}" fill="none" stroke="${L.soft}" stroke-width="1.3"/>`); for (let q = c0 + this.roll; q <= c1; q += 2) { const a = pt(q, off), b = pt(q, off * 1.12); o.push(`<path d="M${a[0].toFixed(1)} ${a[1].toFixed(1)}L${b[0].toFixed(1)} ${b[1].toFixed(1)}" stroke="${L.soft}" stroke-width="1.3"/>`); } }
      if (id !== "follow") o.push(`<text x="14" y="${h - 14}" data-c="${L.soft}" font-size="${fs}" HALO>${Math.abs(k) > 1 / 1500 ? `Corner radius R = ${Math.round(1 / Math.abs(k))} m` : "Straight"}</text>`);
    }
    const vecs = this.lab.vectors(l); this.ids = new Set(vecs.map((v) => v.id));
    for (const v of vecs) {
      const len = (half * 0.3 * v.N) / this.full, c = L.colors[v.kind], dim = this.lit(v.id, v.kind) ? 1 : 0.25, down = v.dir[2] === -1, B = v.at, E: [number, number, number] = [B[0] + v.dir[0] * len, B[1] + v.dir[1] * len, B[2] + v.dir[2] * len];
      // down arrows end on the part they press; a negative one starts there and points up. Weight and tyre loads start where they act.
      const S: [number, number, number] = [B[0], B[1], B[2] + Math.abs(len)];
      let a: [number, number], b: [number, number];
      if (down) [a, b] = v.N >= 0 ? [P(...S), P(...B)] : [P(...B), P(...S)];
      else if (v.id === "W") [a, b] = [P(...B), P(B[0], 0, B[2] - len)]; else if (v.id === "N" || v.id === "B") [a, b] = [P(B[0], 0, B[2] - len), P(...B)]; else [a, b] = [P(...B), P(...E)];
      const dx = b[0] - a[0], dy = b[1] - a[1], D = Math.hypot(dx, dy); this.heads.set(v.id, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
      const ux = dx / (D || 1), uy = dy / (D || 1), hd = Math.min(11, D * 0.6), hx = b[0] - ux * hd, hy = b[1] - uy * hd;
      if (D > 2) o.push(v.limit ? `<g opacity="${dim}"><path d="M${a[0]} ${a[1]}L${b[0]} ${b[1]}" stroke="${L.ink}" stroke-width="1.4" stroke-dasharray="5 4"/><path d="M${b[0] - uy * 9} ${b[1] + ux * 9}L${b[0] + uy * 9} ${b[1] - ux * 9}" stroke="${L.ink}" stroke-width="2"/></g>`
        : `<g opacity="${dim}"><path d="M${a[0]} ${a[1]}L${hx} ${hy}" stroke="${L.bg}" stroke-width="6"/><path d="M${a[0]} ${a[1]}L${hx} ${hy}" stroke="${c}" stroke-width="2.6"/><path d="M${b[0]} ${b[1]}L${hx - uy * 5} ${hy + ux * 5}L${hx + uy * 5} ${hy - ux * 5}Z" fill="${c}"/></g>`);
      const vert = Math.abs(uy) > 0.75 || D < 2, top = Math.min(a[1], b[1]), bot = Math.max(a[1], b[1]), under = v.id === "N" || v.id === "B" || v.id === "W", tip = v.id === "Fy" || v.limit;
      lab.push({ x: under ? a[0] + 10 : vert && !tip ? a[0] : tip ? b[0] + ux * 14 : v.id === "D" ? (side ? a[0] : b[0] + 8) : (a[0] + b[0]) / 2, y: under ? bot + (v.id === "W" ? -6 : 2) : tip ? b[1] + uy * 14 + (v.limit ? -8 : 14) : vert ? top - 10 : v.id === "D" ? (side ? a[1] - 12 : b[1] + 2) : side ? a[1] - 10 : Math.max(a[1], b[1]) + 24, h: 20, a: under || v.id === "D" ? "start" : tip ? (ux < 0 ? "end" : "start") : "middle", t: `${sub(v.sym)}<tspan font-weight="600"> ${fmtN(v.N)} N</tspan>`, c: v.limit ? L.ink : c, id: v.id, k: v.kind, up: vert && !under && !tip, ax: a[0], ay: top });
    }
    // labels that would touch are lifted, and keep a thin line to their arrow
    const up = lab.filter((q) => q.up).sort((a, b) => b.y - a.y), put: typeof lab = [];
    for (const q of up) { let go = true; while (go) { go = false; for (const p of put) if (Math.abs(p.x - q.x) < fs * 7.6 && Math.abs(p.y - q.y) < 21) { q.y = p.y - 21; go = true; } } put.push(q); if (q.ay - q.y > 24) o.push(`<path d="M${q.ax} ${q.ay - 3}V${q.y + 5}" stroke="${q.c}" stroke-width="1" opacity=".6"/>`); }
    for (const q of lab) o.push(`<text x="${Math.min(w - (q.a === "start" ? fs * 6.4 : 4), Math.max(q.a === "middle" ? fs * 3.5 : 6, q.x))}" y="${Math.max(16, Math.min(h - 6, q.y))}" text-anchor="${q.a}" data-c="${q.c}" font-size="${fs}" opacity="${q.id === "" || this.lit(q.id, q.k) ? 1 : 0.3}" HALO>${q.t}</text>`);
    const px = (0.3 * w) / 2; o.push(`<g transform="translate(${w - px - 16} 18)"><path d="M0 -5v10M0 0H${px}M${px} -5v10" stroke="${L.soft}" stroke-width="1.2"/><text x="${px / 2}" y="18" text-anchor="middle" fill="${L.soft}" font-size="${fs - 2}">${this.full / 1e3} kN</text></g>`);
    const all = o.join("").replace(/<text ([^>]*) HALO>(.*?)<\/text>/g, (_, a, t) => { const c = a.match(/data-c="([^"]*)"/)[1]; return `<text ${a} fill="${L.bg}" stroke="${L.bg}" stroke-width="6" stroke-linejoin="round">${t}</text><text ${a} fill="${c}">${t}</text>`; });
    if (all !== this.drawn) { this.drawn = all; this.svg.innerHTML = all; }
  }
}

/* ---------- live equations ---------- */
export function equations(lab: Lab, el: HTMLElement, fig?: Figure) {
  let shape = ""; const cells = new Map<string, HTMLElement>();
  const key = (r: number, t: Term) => `${r}${t.id}`;
  const term = (r: number, t: Term) => `${t.sign ? `<span class="op">${t.sign}</span>` : ""}<button class="term" data-k="${key(r, t)}" data-t="${t.id.replace(/^D(?=[A-Z])/, "")}" data-kind="${t.kind}" title="Show on the car"><span class="sym">${tex(t.sym)}</span><span class="val"></span><span class="nm">${t.name}</span></button>`;
  const hot = (e: Event) => { if (fig) fig.hot = (e.target as HTMLElement).closest<HTMLElement>(".term")?.dataset.t ?? ""; };
  el.addEventListener("pointerover", hot); el.addEventListener("focusin", hot); el.addEventListener("pointerleave", () => { if (fig) fig.hot = ""; }); el.addEventListener("focusout", () => { if (fig) fig.hot = ""; });
  return (l: Live) => {
    const rows: Row[] = balance(lab.exp.id, l), sh = rows.map((r, i) => [r.left, ...r.right].map((t) => i + t.id + t.sign + t.sym + t.name).join()).join("|");
    if (sh !== shape) { shape = sh; el.innerHTML = rows.map((r, i) => `<div class="row">${term(i, r.left)}<span class="op">${r.note ?? "="}</span>${r.right.map((t) => term(i, t)).join("")}</div>`).join(""); cells.clear(); el.querySelectorAll<HTMLElement>(".term").forEach((c) => cells.set(c.dataset.k!, c.querySelector(".val")!)); }
    rows.forEach((r, i) => [r.left, ...r.right].forEach((t) => { const v = `${t.dp ? t.N.toFixed(t.dp).replace("-", "−") : fmtN(t.N)} ${t.unit ?? "N"}`, c = cells.get(key(i, t))!; if (c.textContent !== v) c.textContent = v; }));
  };
}

/* ---------- graphs ---------- */
export function graph(el: HTMLElement, g: Graph, o: { color: (k: Curve["kind"]) => string; ink: string; soft: string; grid: string; fig?: Figure; size?: number; bg: string }) {
  let svg = el.querySelector<SVGSVGElement>("svg.g"); if (!svg) { el.insertAdjacentHTML("beforeend", `<svg class="g"></svg>`); svg = el.querySelector<SVGSVGElement>("svg.g")!; }
  const r = svg.getBoundingClientRect(), w = r.width, h = r.height, fs = o.size ?? 13; if (w < 40 || h < 40) return;
  const L = 44, R = 14, T = 10, B = fs + 26, all = g.curves.flatMap((c) => c.y).filter(Number.isFinite); let [y0, y1] = g.y ?? [Math.min(0, ...all), Math.max(0, ...all)]; if (!g.y) { const p = (y1 - y0 || 1) * 0.08; y0 -= y0 < 0 ? p : 0; y1 += p; }
  let X = (x: number) => L + ((x - g.x[0]) / (g.x[1] - g.x[0])) * (w - L - R);
  if (g.car && o.fig && Math.abs(o.fig.box.getBoundingClientRect().left - r.left) < 20) { const off = o.fig.box.getBoundingClientRect().left - r.left; X = (x) => o.fig!.st.at(x, 0, 0)[0] + off; }
  if (g.square) { const k = Math.min((w - L - R) / (g.x[1] - g.x[0]), (h - T - B) / (y1 - y0)), m = L + (w - L - R) / 2; X = (x) => m + (x - (g.x[0] + g.x[1]) / 2) * k; }
  const Y = (y: number) => h - B - ((y - y0) / (y1 - y0)) * (h - T - B), tick = (a: number, b: number, n: number) => { const q = (b - a) / n, p = 10 ** Math.floor(Math.log10(q)), s = [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= q)!, z: number[] = []; for (let v = Math.ceil(a / s) * s; v <= b + 1e-9; v += s) z.push(+v.toPrecision(4)); return z; }, num = (v: number) => (Math.abs(v) < 1e-9 ? "0" : `${v}`.replace("-", "−"));
  const out: string[] = [];
  for (const v of tick(y0, y1, h < 170 ? 3 : 5)) out.push(`<path d="M${L} ${Y(v)}H${w - R}" stroke="${Math.abs(v) < 1e-9 ? o.soft : o.grid}"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end" fill="${o.soft}" font-size="${fs}">${num(v)}</text>`);
  for (const v of tick(g.x[0], g.x[1], w < 360 ? 4 : 6)) if (X(v) >= L - 1 && X(v) < w - R - fs * 1) out.push(`<path d="M${X(v)} ${h - B}v5" stroke="${o.soft}"/><text x="${X(v)}" y="${h - B + fs + 5}" text-anchor="middle" fill="${o.soft}" font-size="${fs}">${num(v)}</text>`);
  out.push(`<text x="${w - R}" y="${h - 3}" text-anchor="end" fill="${o.soft}" font-size="${fs}">${g.xlab}</text>`);
  const used: [number, number][] = [];
  g.curves.forEach((c, ci) => {
    let d = "", pen = false; const st = Math.max(1, Math.floor(c.x.length / 500)), pts: [number, number][] = [];
    for (let i = 0; i < c.x.length; i += st) { const x = X(c.x[i]), y = Y(c.y[i]); if (!Number.isFinite(y) || y < T - 2 || y > h - B + 2 || x < L - 1 || x > w - R + 1) { pen = false; continue; } d += `${pen ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`; pen = true; pts.push([x, y]); }
    out.push(`<path d="${d}" fill="none" stroke="${o.color(c.kind)}" stroke-width="${c.kind === "ref" ? 1.6 : 2.2}" stroke-linejoin="round" ${c.dash ? `stroke-dasharray="6 4"` : ""}/>`);
    if (c.label && pts.length) { const tw = c.label.length * fs * 0.52; let best: [number, number] | null = null; for (const q of [0.86, 0.72, 0.58, 0.45, 0.3, 0.16, 0.05]) { const p = pts[Math.floor(q * (pts.length - 1))]; for (const off of [-9, fs + 8]) { const x = Math.min(w - R - tw, Math.max(L + 4, p[0] - tw / 2)), y = p[1] + off; if (y < T + fs || y > h - B - 4) continue; if (used.some((u) => Math.abs(u[1] - y) < fs + 4 && Math.abs(u[0] - x) < tw + 20)) continue; const hit = g.curves.some((k, j) => { for (let m = 0; m < k.x.length; m += Math.max(1, Math.floor(k.x.length / 60))) { const kx = X(k.x[m]), ky = Y(k.y[m]); if (kx > x - 3 && kx < x + tw + 3 && ky > y - fs - (j === ci ? 0 : 2) && ky < y + 4) return true; } return false; }); if (!hit) { best = [x, y]; break; } } if (best) break; } if (!best) { const p = pts[Math.floor(0.8 * (pts.length - 1))], x = Math.max(L + 4, p[0] - tw - 10), y = Math.max(T + fs, p[1] - 6); if (!used.some((u) => Math.abs(u[1] - y) < fs + 4 && Math.abs(u[0] - x) < tw + 20)) best = [x, y]; } if (best) { used.push(best); out.push(`<text x="${best[0]}" y="${best[1]}" fill="${o.color(c.kind)}" font-size="${fs}" stroke="${o.bg}" stroke-width="4" paint-order="stroke">${c.label}</text>`); } }
  });
  for (const d of g.dots ?? []) if (Y(d.y) > T - 6) out.push(`<path d="M${X(d.x)} ${Y(d.y)}V${h - B}" stroke="${o.soft}" stroke-dasharray="2 3"/><circle cx="${X(d.x)}" cy="${Y(d.y)}" r="5" fill="${o.color(d.kind)}" stroke="${o.bg}" stroke-width="2"/>`);
  const html = out.join(""); if ((svg as any).was !== html) { (svg as any).was = html; svg.setAttribute("viewBox", `0 0 ${w} ${h}`); svg.innerHTML = html; }
}

/* ---------- controls ---------- */
export const show = (k: NumKey, v: number) => `${v < 0 ? "−" : ""}${Math.abs(v).toFixed(VAR[k].step < 0.1 ? 2 : VAR[k].step < 1 ? 1 : 0)}`;
export function knobs(lab: Lab, el: HTMLElement) {
  const fill = () => { el.innerHTML = KNOBS[lab.exp.id].map((k) => { const v = VAR[k]; return `<label class="knob" title="${v.tip}"><span>${v.label}</span><output data-o="${k}"></output><input type="range" data-n="${k}" min="${v.min}" max="${v.max}" step="${v.step}"></label>`; }).join("") + (lab.exp.id === "lap" ? pickBox("track", "Circuit", [["0", "Fast"], ["1", "Tight"]]) : "") + (["straight", "follow", "lap"].includes(lab.exp.id) ? pickBox("wing", "Movable wings", [["fixed", "None"], ["rear", "Rear"], ["both", "Both"]]) : ""); };
  const pickBox = (k: string, name: string, o: string[][]) => `<label class="knob box"><span>${name}</span><select data-p="${k}">${o.map(([a, b]) => `<option value="${a}">${b}</option>`).join("")}</select></label>`;
  el.addEventListener("change", (e) => { const i = e.target as HTMLSelectElement; if (i.dataset.p === "track") { lab.t = 0; lab.set("track", +i.value); } else if (i.dataset.p === "wing") lab.set("wing", i.value as Setup["wing"]); });
  const sync = () => { el.querySelectorAll<HTMLSelectElement>("select").forEach((x) => { x.value = `${lab.s[x.dataset.p as "wing"]}`; }); el.querySelectorAll<HTMLInputElement>("input").forEach((i) => { const k = i.dataset.n as NumKey, v = VAR[k]; i.value = `${lab.s[k]}`; i.style.setProperty("--f", `${((lab.s[k] - v.min) / (v.max - v.min)) * 100}%`); $(`[data-o=${k}]`, el).innerHTML = `${show(k, lab.s[k])}<i> ${v.unit}</i>`; }); };
  el.addEventListener("input", (e) => { const i = e.target as HTMLInputElement; if (!i.dataset.n) return; lab.set(i.dataset.n as NumKey, +i.value); }); lab.on((w) => { if (w === "exp") fill(); sync(); });
}
export function cars(lab: Lab, el: HTMLSelectElement) { el.innerHTML = CARS.map(([a, b]) => `<option value="${a}">${b}</option>`).join(""); el.value = lab.s.car; el.addEventListener("change", () => void lab.car(el.value)); }
export function transport(lab: Lab, el: HTMLElement) {
  el.innerHTML = `<button class="play"></button><button class="kick">Hit a bump</button>`; const p = $(".play", el), k = $(".kick", el);
  p.addEventListener("click", () => { lab.playing = !lab.playing; }); k.addEventListener("click", () => lab.kick());
  return () => { const v = lab.playing ? "Pause" : "Run"; if (p.textContent !== v) p.textContent = v; k.hidden = lab.exp.id !== "ride"; };
}
export function trust(b: HTMLElement) { const d = document.createElement("dialog"); d.className = "trust"; d.innerHTML = accuracy(); document.body.append(d); b.addEventListener("click", () => d.showModal()); }
/** The headline result of the experiment, in words and numbers. */
export function results(lab: Lab, n = 4) { return lab.exp.metrics.slice(0, n).map((m) => { const v = lab.now.m[m.k]; return { label: m.label, value: Number.isFinite(v) ? v.toFixed(m.dp).replace("-", "−") : m.none ?? "–", unit: Number.isFinite(v) ? m.unit : "" }; }); }

/* ---------- the explanation ---------- */
export function theory(lab: Lab, el: HTMLElement) {
  let topic = 0, list: ReturnType<typeof topics> = [], last = 0;
  const fill = () => {
    list = topics(lab.exp, lab.live()); topic = Math.min(topic, list.length - 1); const t = list[topic];
    el.innerHTML = `${list.length > 1 ? `<div class="topics" role="tablist" aria-label="Part of the car">${list.map((x, i) => `<button role="tab" aria-selected="${i === topic}" data-i="${i}">${x.name}</button>`).join("")}</div>` : ""}
      <section class="idea"><h3>The idea</h3>${rich(t.idea)}</section><section class="deriv"><h3>The derivation</h3><ol>${t.steps.map((s, i) => `<li><h4><span class="no">${i + 1}</span>${s.title}</h4><p>${rich(s.text)}</p><div class="eq">${tex(s.tex, true)}</div><div class="eq now" data-s="${i}"></div></li>`).join("")}</ol></section>
      <section class="race"><h3>On the race track</h3>${rich(t.race)}</section><section class="limits"><h3>What this model leaves out</h3><ul>${t.limits.map((x) => `<li>${rich(x)}</li>`).join("")}</ul></section>`;
    last = 0;
  };
  el.addEventListener("click", (e) => { const i = (e.target as HTMLElement).closest<HTMLElement>("[data-i]")?.dataset.i; if (i) { topic = +i; fill(); } });
  lab.on((w) => { if (w === "exp") { topic = 0; fill(); } else last = 0; });
  return (l: Live) => {
    const n = performance.now(); if (n - last < 350) return; last = n;
    const H = innerHeight; el.querySelectorAll<HTMLElement>(".now").forEach((x) => { const r = x.getBoundingClientRect(); if (r.width && r.top < H + 200 && r.bottom > -200) { const t = list[topic].steps[+x.dataset.s!].now(l), h = t ? tex(t, true) : ""; if (x.dataset.h !== t) { x.dataset.h = t; x.innerHTML = h; } } });
  };
}

/** Load the cars, open the experiment named in the address, and run everything each frame. */
export async function start(setup: (lab: Lab) => ((l: Live, dt: number, slow: boolean) => void)) {
  await need("2022"); const lab = new Lab(); lab.exp = EXPERIMENTS[0]; lab.now = solve("tunnel", lab.s); const f = setup(lab);
  lab.pick(EXPERIMENTS.some((e) => e.id === location.hash.slice(1)) ? location.hash.slice(1) : "tunnel"); (window as any).lab = lab; let c = 1; lab.on(() => { c = 1; });                                  // a change shows at once, not at the next tenth of a second
  loop((dt) => { lab.step(dt); c += dt; const slow = c > 0.09; if (slow) c = 0; f(lab.live(), dt, slow); });
}
