// The running experiment: one car setup, one ghost to compare it with, the clock, and the forces at this instant.
// A term of an equation, its arrow on the car and its colour all come from the same number.
import { loadCar, loadIndex } from "./data";
import { CAR, G, RHO } from "./model/constants";
import { cornerSpeed, grip, load } from "./model/corner";
import { resist, thrust } from "./model/straight";
import { downforceLoss, pressureRatio } from "./model/wake";
import { aero, model, partsOf, type Aero, type Model } from "./sim/aero";
import { EXPERIMENTS, floorLine, rules, type Experiment, type Side, type Sol } from "./sim/experiments";
import { CAR_VARS, CHASSIS, DEFAULT, VAR, asBuilt, isF1, movable, range, type NumKey, type Setup } from "./sim/setup";
import type { Kind, Live } from "./sim/theory";
import { FF, FR, UF, UR, VZ } from "./vehicle";

export const $ = <T extends Element = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector<T>(s)!;
export const CARS: Record<string, string> = {};
const models = new Map<string, Model>();
export async function need(k: string) { if (!models.has(k)) models.set(k, model(k, await loadCar(k))); }
export const get = (k: string) => models.get(k)!;
export async function listCars() { for (const c of await loadIndex()) CARS[c.key] = c.label; }

export const fmtN = (v: number) => (v < -0.5 ? "−" : "") + Math.abs(Math.round(v)).toLocaleString("en-GB");
const DT = 1 / 2000;                                                    // s, time step of the bounce
const Q = (V: number) => 0.5 * RHO * V * V;
export interface Vec { id: string; sym: string; N: number; kind: Kind; at: [number, number, number]; dir: [number, number, number]; limit?: boolean }
export interface Curve { x: number[]; y: number[]; kind: Kind | "ref" | "main"; label?: string; dash?: boolean }
export interface Graph { id: string; title: string; xlab: string; ylab: string; x: [number, number]; y?: [number, number]; curves: Curve[]; dots?: { x: number; y: number; kind: Curve["kind"]; label?: string }[]; square?: boolean; law?: boolean; bare?: boolean }

/** Belongs to the test, not to the car: always the same for the ghost. */
export const COND: NumKey[] = ["speed", "radius", "gap", "length", "v0", "openAt", "track"];
/** What an experiment starts from, where that differs from the car as built. The bouncing car is its own setup; the rest share one. GT and road cars always start as built. */
const BOUNCES = "w17";                                                   // the car whose Porpoising page starts with a bounce that grows
const OWN: Record<string, Partial<Setup>> = { ride: { height: 50, rake: 0, stiff: 1.5, damp: 0.2, corr: 3.5, speed: 300 }, straight: { wing: "both" }, lap: { wing: "both" } };
export type GhostKind = "saved" | "bare";
export const show = (k: NumKey, v: number) => `${v < 0 ? "−" : ""}${Math.abs(v).toFixed(VAR[k].step < 0.1 ? 2 : VAR[k].step < 1 ? 1 : 0)}`;
/** A setup in words: the car, then whatever differs from the car as built. */
export function describe(q: Setup): string {
  const d = [...CAR_VARS, ...CHASSIS, "corr" as const].filter((k) => q[k] !== asBuilt(q.car)[k]).map((k) => `${VAR[k].label.toLowerCase()} ${show(k, q[k])}${VAR[k].unit === "°" ? "°" : ` ${VAR[k].unit}`}`);
  if (q.wing !== "fixed") d.push(q.wing === "rear" ? "rear wing opens" : "both wings open");
  return `${CARS[q.car] ?? q.car}, ${d.length ? d.slice(0, 2).join(", ") + (d.length > 2 ? ` and ${d.length - 2} more` : "") : "as built"}`;
}

/** What changed: the experiment, the car, or any other control. */
export type Why = "exp" | "car" | "set";
export class Lab {
  s: Setup = { ...DEFAULT }; saved: Setup = { ...DEFAULT }; exp!: Experiment; now!: Sol; was!: Sol; hud: [string, string][] = [];
  t = 0; playing = true; rate = 1; y = new Float64Array(10) as Float64Array; trail: { t: number; hf: number; hr: number; F: number }[] = []; private acc = 0;
  private subs: ((why: Why) => void)[] = []; private cache = new Map<string, any>();
  private slots: { ride?: Setup; main?: Setup } = {}; private wings: Record<string, Setup["wing"]> = {}; private kinds: Record<string, GhostKind> = { corner: "bare", lap: "bare" };
  on(f: (why: Why) => void) { this.subs.push(f); }
  private slot(id: string): "ride" | "main" { return id === "ride" ? "ride" : "main"; }
  start(id: string, car = this.s.car): Setup { const b = asBuilt(car), f1 = isF1(car); return { ...b, ...((id === "ride" ? car === BOUNCES : f1) ? OWN[id] : {}), wing: f1 ? movable(car, OWN[id]?.wing ?? "fixed") : "fixed" }; }
  /** The same setup on another car: what was never touched takes the new car's value, the rest is kept within its range. */
  private fit(q: Setup, id: string, car: string): Setup {
    const a = this.start(id, q.car), b = this.start(id, car), r: Setup = { ...q, car, wing: q.wing === a.wing ? b.wing : movable(car, q.wing) };
    for (const k of [...CAR_VARS, ...CHASSIS, "corr", "speed"] as NumKey[]) { const v = range(car, k); r[k] = q[k] === a[k] ? b[k] : Math.min(v.max, Math.max(v.min, q[k])); }
    return r;
  }
  pick(id: string) {
    if (this.exp) { this.slots[this.slot(this.exp.id)] = this.s; this.wings[this.exp.id] = this.s.wing; }
    const car = this.s.car, q = this.slots[this.slot(id)];
    this.s = { ...(q ? this.fit(q, id, car) : this.start(id)), wing: movable(car, this.wings[id] ?? this.start(id).wing) };
    this.exp = EXPERIMENTS.find((e) => e.id === id)!; this.rate = id === "ride" ? 0.5 : 1; this.update("exp"); this.restart();
  }
  set<K extends keyof Setup>(k: K, v: Setup[K]) { this.s = { ...this.s, [k]: v }; this.update("set"); }
  private wanted = "";
  async car(k: string) { this.wanted = k; await need(k); if (this.wanted !== k || this.s.car === k) return; this.s = this.fit(this.s, this.exp.id, k); this.wings = {}; this.update("car"); if (this.exp.id === "ride") this.restart(); }         // another car may have been picked while this one loaded
  /** Back to the setup this experiment starts from. The choice of car stays. */
  reset() { this.s = this.start(this.exp.id); this.update("set"); this.restart(); }
  restart() { this.t = 0; this.acc = 0; this.playing = true; this.trail = []; if (this.exp.id === "ride" && this.now.d.y) { this.y = Float64Array.from(this.now.d.y); this.kick(); } }
  kick() { this.y[VZ] -= 0.22; this.playing = true; }
  /* the ghost */
  get kind(): GhostKind { return this.kinds[this.exp.id] ?? "saved"; }
  /** What the other setup is called here. */
  get other() { return this.exp.id === "follow" ? "car ahead" : this.exp.twin ? "ghost" : "comparison"; }
  get kindFree() { return this.exp.twin === "ghost"; }                      // only a ghost on the track can lose its downforce
  setKind(k: GhostKind) { this.kinds[this.exp.id] = k; this.update("set"); }
  saveGhost() { this.saved = { ...this.s }; if (this.kindFree) this.kinds[this.exp.id] = "saved"; this.update("set"); }
  get ghost(): Setup { return this.kind === "bare" ? { ...this.s, corr: 0 } : ({ ...this.saved, ...Object.fromEntries(COND.map((k) => [k, this.s[k]])) } as Setup); }
  get sides(): [Side, Side] { const g = this.ghost; return [{ s: this.s, M: get(this.s.car) }, { s: g, M: get(g.car) }]; }
  private update(why: Why) {
    const [A, B] = this.sides; this.now = this.exp.solve(A, B); this.was = this.exp.solve(B, B); this.cache.clear();
    if (this.exp.id === "ride" && this.now.d.y && !Number.isFinite(this.y[0])) this.y = Float64Array.from(this.now.d.y);
    this.subs.forEach((f) => f(why));
  }
  /** Seconds one run lasts; 0 when there is nothing to play. */
  get length(): number { return this.exp.duration ? this.exp.duration(this.now, this.was) : 0; }
  step(dt: number) {
    if (!this.playing) return;
    if (this.exp.id === "ride") {
      const veh = this.now.d.veh, V = this.s.speed / 3.6; if (!this.now.d.y) return;
      this.acc += dt * Math.min(this.rate, 1);
      while (this.acc >= DT) { veh.step(V, this.y, DT); this.acc -= DT; this.t += DT; if (Math.round(this.t / DT) % 6 === 0) { const [hf, hr] = veh.heights(this.y); this.trail.push({ t: this.t, hf, hr, F: this.y[FF] + this.y[FR] }); } }
      while (this.trail.length && this.trail[0].t < this.t - 2) this.trail.shift();
      if (!Number.isFinite(this.y[0])) { this.y = Float64Array.from(this.now.d.y); this.trail = []; }
    } else if (this.length) { this.t += dt * this.rate; if (this.t > this.length + (this.exp.id === "lap" || this.exp.id === "corner" ? 0 : 1)) this.t = 0; }
  }
  frame() { if (!this.exp.frame) { this.hud = []; return { V: this.s.speed / 3.6 }; } const r = this.exp.frame(this.now, this.was, Math.min(this.t, this.length), ...this.sides); this.hud = r.hud; return r.f; }
  live(): Live {
    const { s, now, exp } = this, M = get(s.car), id = exp.id, f = this.frame() as any, V: number = f.V, W = s.mass * G;
    const l: Live = { s, M, now, V, a: now.d.a ?? now.d.p?.a, open: "none", ax: 0, Fx: 0, Fy: 0, tow: 0, dirty: 0, gap: 0, az: 0, Fair: 0, hit: 0, hf: (s.height - s.rake / 2) / 1e3, hr: (s.height + s.rake / 2) / 1e3 };
    if (id === "tunnel") l.open = s.wing === "fixed" ? "none" : s.wing;
    else if (id === "ride") {
      const v = now.d.veh, [hf, hr] = v.heights(this.y), p = v.p; l.hf = hf; l.hr = hr; l.Fair = this.y[FF] + this.y[FR]; l.a = aero(M, { ...s, height: (hf + hr) * 500, rake: (hr - hf) * 1e3 });
      const bump = p.front.k_bump * Math.max(p.front.h_bump - hf, 0) + p.rear.k_bump * Math.max(p.rear.h_bump - hr, 0);
      l.hit = bump; l.az = (-p.front.k_t * this.y[UF] - p.rear.k_t * this.y[UR] + bump - l.Fair) / s.mass;             // all of the car: tyres and floor push up, air pulls down
    } else {
      if (f.flaps && (f.flaps.rearOpen || f.flaps.frontOpen)) l.open = s.wing as "rear" | "both";
      l.a = l.open === "none" ? aero(M, s) : aero(M, s, l.open);
      if (id === "follow") { const gap = f.twin ? f.spot.x - f.twin.spot.x : 0; l.gap = -gap - 5.5; if (l.gap > 0) { l.tow = 1 - pressureRatio(l.gap, now.d.it.closed.cdA); l.dirty = downforceLoss(l.gap, rules(this.ghost.car)); } }
      const D = Q(V) * l.a.cdA * (1 - l.tow), F = Q(V) * l.a.clA * (1 - l.dirty), R = CAR.crr * (W + F);
      if (id === "corner") { l.Fy = (s.mass * V * V) / s.radius; l.Fx = D + R; }
      else if (id === "lap") { const L = now.d.L, i = this.lapIndex(); l.ax = L.gLong[i] * G; l.Fx = s.mass * l.ax + D + R; l.Fy = L.gLat[i] * s.mass * G; }
      else { const c = now.d.p?.closed ?? { mass: s.mass, power: s.power * 1e3, mu: s.mu, cdA: 0, clA: 0 }; l.Fx = thrust({ ...c, clA: l.a.clA * (1 - l.dirty) }, V); l.ax = (l.Fx - D - R) / s.mass; }
    }
    return l;
  }
  lapIndex(z = this.now) { const t: number[] = z.d.L.t, T = this.t % z.d.L.time; let a = 0, b = t.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (t[m] <= T) a = m; else b = m; } return a % z.d.T.x.length; }
  /** The arrows. Ids match the terms of balance(). */
  vectors(l: Live): Vec[] {
    const id = this.exp.id, wb = l.M.car.info.wheelbase, q = Q(l.V), W = l.s.mass * G, a: Aero = l.a, info = l.M.car.info, cg = info.vehicle.a, roof = Math.max(1, (info.tall ?? 0) + 0.04), closed = !isF1(l.M.key);
    const D: Vec = { id: "D", sym: "D", N: q * a.cdA * (1 - l.tow), kind: "drag", at: [info.tail ? info.tail + 0.08 : wb + 0.85, 0, 0.62], dir: [1, 0, 0] };
    if (id === "tunnel") {
      const X: Record<string, [number, number]> = { "Front wing": [-0.87, 0.34], Wheels: [0, closed ? roof * 0.8 : 0.74], Body: [closed ? 0.95 : 1.25, closed ? roof : 0.72], Floor: [closed ? 2.0 : 2.35, closed ? roof : 0.98], "Rear wing": [wb + (info.rear_wing_x ?? 0.5), Math.max(1.02, closed ? roof : 0)] }, S: Record<string, string> = { "Front wing": "F_fw", Wheels: "F_wh", Body: "F_b", Floor: "F_fl", "Rear wing": "F_rw" };
      return [...partsOf(l.M.key).map((p): Vec => ({ id: p, sym: S[p], N: q * a.L[p], kind: "down", at: [X[p][0], 0, X[p][1]], dir: [0, 0, -1] })), D];
    }
    const F = id === "ride" ? l.Fair : q * a.clA * (1 - l.dirty), front = Number.isFinite(a.front) ? a.front : 0.5, N = W + F + (id === "ride" ? l.s.mass * l.az - l.hit : 0), Nf = (W * (wb - cg)) / wb + F * front + (id === "ride" ? ((l.s.mass * l.az - l.hit) * (wb - cg)) / wb : 0);
    const base: Vec[] = [{ id: "F", sym: "F", N: F, kind: "down", at: [Math.min(wb, Math.max(0.9, (1 - front) * wb)), 0, roof], dir: [0, 0, -1] }];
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
        const fl = this.memo("fl", () => floorLine(M, s)), V = span(0, 350), H = this.memo("h", () => { const v = range(s.car, "height"), x = span(v.min, v.max, 30); return { x, y: x.map((h) => aero(M, { ...s, height: h }, l.open).clA) }; }), kN = (A: number) => V.map((v) => (Q(v / 3.6) * A) / 1e3);
        return [{ id: "v2", law: true, title: "Force against speed", xlab: "speed, km/h", ylab: "kN", x: [0, 350], curves: [{ x: V, y: kN(a.clA), kind: "down", label: "downforce F" }, { x: V, y: kN(a.cdA), kind: "drag", label: "drag D" }], dots: [{ x: s.speed, y: (Q(l.V) * a.clA) / 1e3, kind: "down" }, { x: s.speed, y: (Q(l.V) * a.cdA) / 1e3, kind: "drag" }] },
          { id: "cp", title: "Pressure on the road under the centre line", xlab: "metres behind the front axle", ylab: "Cp", x: [fl.x[0], fl.x[fl.x.length - 1]], curves: [{ ...fl, kind: "main", label: "Cp" }] },
          { id: "h", title: "Downforce against ride height", xlab: "ride height, mm", ylab: "F, kN", x: [H.x[0], H.x[H.x.length - 1]], curves: [{ x: H.x, y: H.y.map((A) => (A * Q(l.V)) / 1e3), kind: "down" }], dots: [{ x: s.height, y: (Q(l.V) * a.clA) / 1e3, kind: "down" }] }];
      }
      case "ride": {
        const v = now.d.veh, V = s.speed / 3.6, top = Math.max(90, Math.ceil((s.height * 1.3) / 10) * 10), C = this.memo("F", () => { const x = span(top / 18, top, 50); return { x, y: x.map((h) => { const [f, r] = v.loads(V, (h - now.m.hr / 2 + now.m.hf / 2) / 1e3, (h + now.m.hr / 2 - now.m.hf / 2) / 1e3); return (f + r) / 1e3; }) }; }), T = this.trail, tt = T.map((p) => p.t - this.t), hm = (p: { hf: number; hr: number }) => (p.hf + p.hr) * 500;
        return [{ id: "loop", law: true, title: "Downforce, and the path the car takes", xlab: "ride height, mm", ylab: "kN", x: [top / 18, top], y: [0.55 * Math.min(...C.y), 1.12 * Math.max(...C.y, ...T.map((p) => p.F / 1e3))], curves: [{ ...C, kind: "down", label: "steady F(h)" }, { x: T.slice(-70).map(hm), y: T.slice(-70).map((p) => p.F / 1e3), kind: "main" }], dots: [{ x: (l.hf + l.hr) * 500, y: l.Fair / 1e3, kind: "main" }] },
          { id: "ht", title: "Ride height over the last two seconds", xlab: "seconds", ylab: "mm", x: [-2, 0], y: [0, Math.max(80, ...T.map((p) => p.hr * 1e3))], curves: [{ x: tt, y: T.map((p) => p.hf * 1e3), kind: "main", label: "front" }, { x: tt, y: T.map((p) => p.hr * 1e3), kind: "ref", label: "rear" }] }];
      }
      case "straight": {
        const p = now.d.p, V = span(60, 380), c = l.open === "none" ? p.closed : p.open, x = this.distance(now.d.r);
        return [{ id: "td", law: true, title: "Drive against resistance", xlab: "speed, km/h", ylab: "kN", x: [60, 380], y: [0, 20], curves: [{ x: V, y: V.map((v) => thrust(p.closed, v / 3.6) / 1e3), kind: "drive", label: "drive T" }, { x: V, y: V.map((v) => resist(p.closed, v / 3.6) / 1e3), kind: "drag", label: p.cut ? "D + R, wings shut" : "D + R" }, ...(p.cut ? [{ x: V, y: V.map((v) => resist(p.open, v / 3.6) / 1e3), kind: "drag" as const, dash: true, label: "wings open" }] : [])], dots: [{ x: l.V * 3.6, y: l.Fx / 1e3, kind: "drive" }, { x: l.V * 3.6, y: resist(c, l.V) / 1e3, kind: "drag" }] },
          { id: "vx", title: "Speed down the straight", xlab: "distance, m", ylab: "km/h", x: [0, s.length], curves: [{ x: this.was.d.r.x, y: this.was.d.r.v.map((v: number) => v * 3.6), kind: "ref", dash: true, label: "ghost" }, { x: now.d.r.x, y: now.d.r.v.map((v: number) => v * 3.6), kind: "main", label: "your car" }], dots: [{ x, y: l.V * 3.6, kind: "main" }] }];
      }
      case "corner": {
        const V = span(0, 360), g = V.map((v) => grip(load(v / 3.6, a.clA, s.mass), s.mass, CAR.muLoad, s.mu) / 1e3), R = this.memo("R", () => { const x = span(15, 250, 47); const f = (A: number) => x.map((r) => Math.min(360, 3.6 * cornerSpeed(r, A, s.mass, CAR.muLoad, s.mu))); return { x, a: f(a.clA), b: f(0) }; });
        return [{ id: "grip", law: true, title: "Grip needed and grip available", xlab: "speed, km/h", ylab: "kN", x: [0, 360], y: [0, Math.max(...g) * 1.35], curves: [{ x: V, y: V.map((v) => (s.mass * (v / 3.6) ** 2) / s.radius / 1e3), kind: "main", label: "needed mv²/R" }, { x: V, y: g, kind: "tyre", label: "available μN" }, { x: V, y: V.map(() => (s.mu * s.mass * G) / 1e3), kind: "ref", dash: true, label: "without downforce" }], dots: [{ x: l.V * 3.6, y: l.Fy / 1e3, kind: "main" }] },
          { id: "vR", title: "Corner speed against radius", xlab: "radius, m", ylab: "km/h", x: [15, 250], curves: [{ x: R.x, y: R.a, kind: "main", label: "this car" }, { x: R.x, y: R.b, kind: "ref", dash: true, label: "no downforce" }], dots: [{ x: s.radius, y: now.m.v, kind: "main" }] }];
      }
      case "follow": {
        const d = now.d.d, X = span(1, 60), c = now.d.it.closed.cdA, xi = this.distance({ t: d.t, x: d.x }), r = rules(this.ghost.car);
        return [{ id: "wake", law: true, title: "What is left behind another car", xlab: "gap, m", ylab: "% of clean air", x: [0, 60], y: [40, 104], curves: [{ x: X, y: X.map((g) => 100 * pressureRatio(g, c)), kind: "drag", label: "drag" }, { x: X, y: X.map((g) => 100 * (1 - downforceLoss(g, r))), kind: "down", label: "downforce" }], dots: l.gap > 0 && l.gap < 60 ? [{ x: l.gap, y: 100 * (1 - l.tow), kind: "drag" }, { x: l.gap, y: 100 * (1 - l.dirty), kind: "down" }] : [] },
          { id: "gap", title: "Gap to the car ahead", xlab: "distance, m", ylab: "m", x: [d.x[0], d.x[d.x.length - 1]], curves: [{ x: d.x, y: d.gap, kind: "main" }], dots: [{ x: xi, y: l.gap, kind: "main" }] }];
      }
      default: {
        const L = now.d.L, T = now.d.T, i = this.lapIndex(), gx = Math.max(4, now.m.g * 1.08), gy = Math.max(4, now.m.brake * 1.08), x = this.memo("x", () => T.x.map((_: number, k: number) => k * T.ds));
        return [{ id: "gg", law: true, square: true, title: "Friction circle, whole lap", xlab: "sideways, g", ylab: "forwards, g", x: [-gx, gx], y: [-gy, 2.5], curves: [{ x: L.gLat, y: L.gLong, kind: "ref" }], dots: [{ x: L.gLat[i], y: L.gLong[i], kind: "tyre" }] },
          { id: "vs", title: "Speed round the lap", xlab: "distance, m", ylab: "km/h", x: [0, T.length], y: [0, 380], curves: [{ x, y: this.was.d.L.v.map((v: number) => v * 3.6), kind: "ref", dash: true, label: "ghost" }, { x, y: L.v.map((v: number) => v * 3.6), kind: "main", label: "your car" }], dots: [{ x: x[i], y: L.v[i] * 3.6, kind: "main" }] },
          this.map(T, i)];
      }
    }
  }
  /** The circuit from above, with both cars on it. */
  private map(T: any, i: number): Graph {
    const g = this.memo("map", () => { const p = 40; return { x: [...T.x, T.x[0]], y: [...T.y, T.y[0]], X: [Math.min(...T.x) - p, Math.max(...T.x) + p] as [number, number], Y: [Math.min(...T.y) - p, Math.max(...T.y) + p] as [number, number] }; }), j = this.lapIndex(this.was);
    return { id: "map", square: true, bare: true, title: "Where the cars are", xlab: "", ylab: "", x: g.X, y: g.Y, curves: [{ x: g.x, y: g.y, kind: "main" }], dots: [{ x: T.x[j], y: T.y[j], kind: "ref", label: Math.hypot(T.x[i] - T.x[j], T.y[i] - T.y[j]) > 260 ? "ghost" : "" }, { x: T.x[i], y: T.y[i], kind: "tyre", label: "you" }] };
  }
  private distance(r: { t: number[]; x: number[] }) { const i = Math.min(r.t.length - 1, Math.max(0, r.t.findIndex((q) => q >= this.t))); return this.t > r.t[r.t.length - 1] ? r.x[r.x.length - 1] : r.x[i]; }
}
