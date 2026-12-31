import { existsSync, readFileSync } from "node:fs";
import type { Car } from "../src/data.ts";
import { aero, model, point, vehicle } from "../src/sim/aero.ts";
import { DEFAULT, asBuilt, hasWing, movable, range } from "../src/sim/setup.ts";
// Every model against an exact answer, a conservation law or a published value. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { finite, naca, solve, velocity, viscous } from "../src/model/airfoil.ts";
import { kt } from "./kt.ts";
import { BG, INK, PURPLE, RED, SOFT } from "../src/palette.ts";
import { march } from "../src/model/boundary.ts";
import { CAR, G, RHO } from "../src/model/constants.ts";
import { circle, cornerSpeed, lap, makeTrack, setup } from "../src/model/corner.ts";
import { TRACKS } from "../src/model/tracks.ts";
import { BASE, resist, run, topSpeed } from "../src/model/straight.ts";
import { depth, downforceLoss, duel, pressureRatio, sigma } from "../src/model/wake.ts";

const near = (a: number, b: number, rel: number, what = "") => { console.log(`  ${what}: ${a.toPrecision(5)} against ${b.toPrecision(5)} (${(100 * (a / b - 1)).toFixed(2)}%)`); assert.ok(Math.abs(a - b) <= rel * Math.abs(b), `${what} ${a} vs ${b}`); };

test("panel method against an exact conformal-map wing: error halves when panels double", () => {
  for (const a of [0, 5, 10]) {
    const al = (a * Math.PI) / 180, e = [80, 160, 320].map((n) => { const { el, cl } = kt(n, al); return solve([el], false, al).cl / el.chord / cl - 1; });
    console.log(`   lift error at ${a} deg with 80, 160, 320 panels: ${e.map((q) => (100 * q).toFixed(2) + "%").join(" ")}`);
    assert.ok(Math.abs(e[2]) < 0.01); assert.ok(e[0] / e[1] > 1.8 && e[1] / e[2] > 1.8);
    const { el, V } = kt(320, al), f = solve([el], false, al), err = Math.max(...V.map((v, i) => (i < 8 || i > 311 ? 0 : Math.abs(Math.abs(f.vt[i]) - v))));
    console.log("   largest speed error on the surface", err.toFixed(4)); assert.ok(err < 0.03);
  }
});
test("panel method: zero drag, circulation gives the same lift, road is a streamline", () => {
  const f = solve([naca(0.04, 0.4, 0.12, 140, 1, 5, [0, 1])], false);
  assert.ok(Math.abs(f.cdp) < 0.01); near(Math.abs(2 * f.circ), f.cl, 0.01, "Kutta-Joukowski");
  const g = solve([naca(0.04, 0.4, 0.12, 100, 1, 5, [0, 0.3])], true);
  for (const x of [-1, 0.3, 0.8, 2]) assert.ok(Math.abs(velocity(g, x, 0)[1]) < 1e-12);
  assert.ok(g.cl > f.cl, "an inverted wing gains downforce near the road");
});
test("a flap adds downforce to the whole wing", () => {
  const wing = (fl: number) => { const m = naca(0.05, 0.4, 0.12, 80, 1, 6, [0, 2]), t = m.pts[0]; return solve([m, naca(0.04, 0.4, 0.1, 70, 0.45, fl, [t[0] - 0.01, t[1] + 0.05])], false); };
  console.log("   flap 0, 10, 20, 30, 40 deg: downforce", [0, 10, 20, 30, 40].map((a) => wing(a).cl.toFixed(2)).join(" "), "main element alone", [0, 40].map((a) => wing(a).clEl[0].toFixed(2)).join(" "), "drag check", wing(30).cdp.toFixed(4), "attached", [0,20,30,40].map((a) => viscous(wing(a), 1.2e6).sep.map((q) => q.toFixed(2)).join("/")).join(" "));
  assert.ok(wing(30).cl > wing(0).cl + 0.5 && wing(30).clEl[0] > wing(0).clEl[0]);
});
test("thin wing theory: slope near 2 pi", () => {
  const cl = (a: number) => solve([naca(0, 0.4, 0.01, 200, 1, a)], false).cl;
  near(((cl(2) - cl(-2)) / 4) * (180 / Math.PI), 2 * Math.PI, 0.02, "slope per radian");
  const e = finite(1, 2 * Math.PI, 8, 0, null); near(e.CL, 1 / (1 + 2 / 8), 1e-9, "elliptic wing");
});
test("boundary layer: flat plate friction and a published wing drag", () => {
  const n = 200, U = 60, nu = 1.5e-5, s = Array.from({ length: n }, (_, i) => 0.01 + (2 * i) / n), L = march(s, s.map(() => U), nu, 3e-5), re = (U * s[n - 1]) / nu;
  near(L.cf[n - 1], 0.0592 * re ** -0.2, 0.06, "flat plate Cf against 0.0592 Re^-1/5"); assert.equal(L.sep, -1);
  near(viscous(solve([naca(0, 0.4, 0.12, 140)], false), 6e6).cd, 0.0081, 0.05, "NACA 0012 drag, tripped, Re 6e6 (about 0.0081)");
  const up = (a: number) => viscous(solve([naca(0, 0.4, 0.12, 140, 1, a)], false), 3e6).sep[0];
  console.log("   0012 attached fraction at 4, 10, 14, 18, 22 deg:", [4, 10, 14, 18, 22].map((a) => up(a).toFixed(2)).join(" "));
  assert.ok(up(4) === 1 && up(22) < 0.6);
  const d = [80, 300].map((n) => viscous(solve([naca(0, 0.4, 0.12, n)], false), 6e6).cd); near(d[0], d[1], 0.01, "same drag on 80 and 300 panels");
});
test("straight: closed forms", () => {
  const c = { ...BASE, clA: 0 }, v = topSpeed(c); near(c.power / v, resist(c, v), 1e-9, "power balance");
  const d = run(80, 1000, () => ({ mass: 880, power: 0, cdA: 1.35, clA: 0 })), k = (0.5 * RHO * 1.35) / 880, r = CAR.crr * G;
  near(d.vEnd, Math.sqrt((80 ** 2 + r / k) * Math.exp(-2 * k * 1000) - r / k), 1e-5, "coasting speed");
});
test("wake: momentum is conserved and the slipstream fades", () => {
  for (const x of [5, 20, 80]) { const s = sigma(x, 1.35), d = depth(x, 1.35); let m = 0; for (let r = 0; r < 12 * s; r += s / 500) { const u = 1 - d * Math.exp((-r * r) / (2 * s * s)); m += u * (1 - u) * Math.PI * r * (s / 500); } near(m, 1.35 / 2, 1e-4, `momentum deficit at ${x} m`); }
  console.log("   drag share at 5, 10, 20, 50, 100 m:", [5, 10, 20, 50, 100].map((x) => pressureRatio(x, 1.35).toFixed(2)).join(" "));
  assert.ok(pressureRatio(10, 1.35) < pressureRatio(50, 1.35)); near(downforceLoss(20, "2021"), 0.35, 1e-9);
  const car = { mass: 800, power: 740e3, cdA: 1.33, clA: 4.2 }, same = { gap: 15, radius: 60, straight: 900, lead: car, chase: car, leadCut: 0.16, openAt: 120, rules: "2022" as const, rule: "behind" as const };
  const a = duel({ ...same, tow: false, chaseCut: 0 }), b = duel({ ...same, tow: true, chaseCut: 0 }), e = duel({ ...same, tow: true, chaseCut: 0.16 }), w = duel({ ...same, tow: true, chaseCut: 0, rules: "2021" });
  console.log("   gap at the end, no tow / tow / tow and DRS:", [a, b, e].map((q) => q.endGap.toFixed(1)).join(" ")); assert.ok(a.endGap > b.endGap && b.endGap > e.endGap && w.vFollow < b.vFollow);
});
test("cornering and lap: closed forms", () => {
  near(cornerSpeed(50, 0, 880, 0), Math.sqrt(CAR.mu0 * G * 50), 1e-9, "no downforce: v = sqrt(mu g R)");
  const B = (0.5 * RHO * 4) / 880; near(cornerSpeed(50, 4, 880, 0), Math.sqrt((CAR.mu0 * G) / (1 / 50 - CAR.mu0 * B)), 1e-9, "with downforce");
  const R = 60, c = setup(4), v = cornerSpeed(R, 4); near(lap(circle(R), c).time, (2 * Math.PI * R) / v, 0.02, "lap of a circle");
  for (const t of TRACKS) {
    const a = lap(t, setup(4.2)).time, b = lap(makeTrack(t.name, t.points, 2), setup(4.2)).time; near(a, b, 0.004, `${t.name}, step 4 m against 2 m`);
    const w = Array.from({ length: 25 }, (_, i) => 1 + i * 0.25), T = w.map((q) => lap(t, setup(q))), i = T.reduce((m, q, j) => (q.time < T[m].time ? j : m), 0);
    console.log(`   ${t.name}: ${Math.round(t.length)} m, best ClA ${w[i]}, lap ${T[i].time.toFixed(2)} s, top ${(T[i].top * 3.6).toFixed(0)} km/h, slowest ${(Math.min(...T[i].v) * 3.6).toFixed(0)}, ends ${T[0].time.toFixed(2)} ${T[24].time.toFixed(2)}, tightest ${(1 / Math.max(...t.k.map(Math.abs))).toFixed(0)} m, active ${lap(t, T[i] && setup(w[i]), 0.35).time.toFixed(2)}`);
  }
});

const load = (k: string) => model(k, { info: JSON.parse(readFileSync(new URL(`../public/data/${k}/car.json`, import.meta.url), "utf8")) } as Car);
test("shared car: parts add up, and the wings act the right way", () => {
  for (const k of ["2021", "2022", "2023", "2026"]) {
    const m = load(k), s = { ...DEFAULT, car: k }, r = m.car.info.runs.find((q) => q.i === 0 && q.j === 1)!, at = aero(m, { ...s, height: 45, rake: 30 }), axle = (q: object) => { const a = aero(m, { ...s, ...q }); return a.front * a.clA; };
    near(at.clA, r.CzS, 1e-4, `${k}: sum of parts against the tunnel total`); near(at.cdA, r.CxS, 1e-4, `${k}: drag`); near(at.front, r.CzS_front / r.CzS, 1e-4, `${k}: balance`);
    const v = vehicle(m, { ...s, ff: 5, rf: -5 }), h = 0.06; near(v.front.at(h, 0.03) + v.rear.at(h, 0.03), aero(m, { ...s, height: 60, ff: 5, rf: -5 }).clA, 0.02, `${k}: suspension model uses the same downforce`);
    const f = [-15, -10, -5, 0, 5, 10, 15].map((x) => aero(m, { ...s, ff: x, rf: x }));
    for (let i = 1; i < f.length; i++) assert.ok(f[i].clA > f[i - 1].clA && f[i].cdA > f[i - 1].cdA, `${k}: more flap, more downforce and drag`);
    assert.ok(axle({ ff: 5 }) > axle({}) && axle({ rf: 5 }) < axle({}), "front flap loads the front axle, rear flap unloads it");
    const c = point(m, { ...s, wing: "rear" }).cut, d = point(m, { ...s, wing: "both" }).cut; console.log(`   ${k}: opening removes ${(c * 100).toFixed(0)}% (rear) or ${(d * 100).toFixed(0)}% (both) of drag`); assert.ok(c > 0.05 && c < 0.25 && d > c);
  }
});

test("cars from downloaded models: parts add up, controls stay inside the tunnel's heights, and only real wings do anything", () => {
  for (const k of ["w17", "f2004", "gt3", "svj", "urus"].filter((k) => existsSync(new URL(`../public/data/${k}/car.json`, import.meta.url)))) {
    const m = load(k), { info } = m.car, s = asBuilt(k), g = info.grid, h = range(k, "height");
    for (const r of info.runs) { const a = aero(m, { ...s, height: g.mean[r.i] * 1e3, rake: g.rake[r.j] * 1e3 }); assert.ok(Math.abs(a.clA - r.CzS) < 1e-3 && Math.abs(a.cdA - r.CxS) < 1e-3 && Math.abs(a.front * a.clA - r.CzS_front) < 1e-3, k); }
    assert.ok(h.min >= g.mean[0] * 1e3 - 0.51 && h.max <= g.mean[g.mean.length - 1] * 1e3 + 0.51);
    for (const x of ["height", "rake", "mass", "power", "mu"] as const) { const v = range(k, x); assert.ok(s[x] >= v.min && s[x] <= v.max, `${k} ${x}`); }
    const L = (q: object) => aero(m, { ...s, ...q }).L, up = range(k, "rf");
    for (const [w, c, name] of [["front", "ff", "Front wing"], ["rear", "rf", "Rear wing"]] as const) {
      if (!hasWing(k, w)) { assert.equal(L({})[name], 0); assert.equal(L({ [c]: 5 })[name], 0); continue; }
      const was = L({})[name]; for (const x of [up.min, -5, 5, up.max]) assert.ok((L({ [c]: x })[name] - was) * x > 0, `${k}: ${name} at ${x} degrees`);
    }
    if (!hasWing(k, "rear")) assert.equal(movable(k, "both"), "fixed"); else assert.ok(point(m, { ...s, wing: "rear" }).cut > 0, `${k}: opening the wing saves drag`);
    console.log(`   ${k}: downforce ${aero(m, s).clA.toFixed(2)} m2, drag ${aero(m, s).cdA.toFixed(2)} m2 as built`);
  }
});

test("underbody channel: mass is conserved, and the ideal throat pressure matches the area ratio", async () => {
  const { FLOOR, floorFlow } = await import("../src/model/venturi.ts"), f = { ...FLOOR, leak: 0 }, r = floorFlow(f, false);
  assert.ok(Math.max(...r.mass) / Math.min(...r.mass) - 1 < 0.005);
  const i = r.cp.indexOf(Math.min(...r.cp)), exact = 1 - (1 - f.base) * (r.h[r.h.length - 1] / r.h[i]) ** 2;
  assert.ok(Math.abs(r.cp[i] / exact - 1) < 0.01, `${r.cp[i]} against ${exact}`);
});

test("every governing equation shown on the page adds up", async () => {
  const { EXPERIMENTS } = await import("../src/sim/experiments.ts"), { balance } = await import("../src/sim/theory.ts"), { CAR, G, RHO } = await import("../src/model/constants.ts");
  const info = JSON.parse(readFileSync(new URL("../public/data/2022/car.json", import.meta.url), "utf8")), M = model("2022", { info } as Car);
  for (const e of EXPERIMENTS) for (const speed of [80, 250, 340]) for (const radius of [30, 250]) {
    const s = { ...DEFAULT, speed, radius }, V = speed / 3.6, a = aero(M, s), Q = 0.5 * RHO * V * V, W = s.mass * G, az = 1.5, hit = 400, Fair = Q * a.clA, D = Q * a.cdA, Fx = s.mass * 2 + D + CAR.crr * (W + Fair);
    const rows = balance(e.id, { s, M, now: { m: {}, d: {} }, V, a, open: "none", ax: 2, Fx, Fy: (s.mass * V * V) / radius, tow: 0, dirty: 0, gap: 0, az, Fair, hit, hf: 0.03, hr: 0.06 });
    for (const r of rows) {
      if (r.note || (e.id === "corner" && r.left.id === "Fy")) continue;        // a limit, not a balance
      const sum = r.right[1]?.sign === "×" ? r.right.reduce((p, t) => p * t.N, 1) : r.right.reduce((p, t) => p + (t.sign === "−" ? -1 : 1) * t.N, 0);
      assert.ok(Math.abs(sum - r.left.N) < 1e-6 * Math.max(1, Math.abs(r.left.N)), `${e.id} ${r.left.id}: ${sum} against ${r.left.N}`);
    }
  }
});

test("the style sheet and the 3D view use the same palette", () => {
  const css = readFileSync(new URL("../src/style.css", import.meta.url), "utf8"), v = (n: string) => css.match(new RegExp(`--${n}:(#[0-9a-f]+)`))![1].replace(/^#(.)(.)(.)$/, "#$1$1$2$2$3$3");
  assert.deepEqual(["bg", "ink", "soft", "accent", "down", "drive", "drag", "weight", "tyre"].map(v), [BG, INK, SOFT, PURPLE, PURPLE, PURPLE, RED, SOFT, SOFT]);
});
