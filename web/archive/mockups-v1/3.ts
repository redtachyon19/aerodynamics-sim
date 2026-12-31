import { $, CARS, DEFAULT, Stage, lapTime, loop, need, options, solve, type Setup } from "./core";
const PICK: [string, [string, Partial<Setup>][]][] = [["Wings", [["Flat", { ff: -10, rf: -14 }], ["Standard", { ff: 0, rf: 0 }], ["Steep", { ff: 10, rf: 14 }]]], ["On straights", [["Wings fixed", { wing: "fixed" }], ["Rear opens", { wing: "rear" }], ["Both open", { wing: "both" }]]], ["Ride height", [["Low", { height: 45 }], ["Standard", { height: 60 }], ["High", { height: 100 }]]]];
const P = [{ el: "#A", lane: "#la", name: "Yellow", bg: "#f6c915", s: { ...DEFAULT, height: 60 } as Setup, c: [0, 0, 1], cam: -1 }, { el: "#B", lane: "#lb", name: "Green", bg: "#0d4a4e", s: { ...DEFAULT, height: 60 } as Setup, c: [2, 0, 1], cam: 1 }];
let ev = "straight", t = -1, res: { T: number; L: number; x: (t: number) => number }[] = [];
P.forEach((p, j) => PICK.forEach(([, o], i) => Object.assign(p.s, o[p.c[i]][1], j ? {} : {})));
const stages = P.map((p) => { $(p.el).innerHTML = `<h2><select aria-label="${p.name} car">${options(CARS, p.s.car)}</select></h2><canvas></canvas><div class="opts">${PICK.map(([n, o], i) => `<span>${n}</span><div>${o.map(([l], j) => `<button data-i="${i}" data-j="${j}">${l}</button>`).join("")}</div>`).join("")}</div>`; const s = new Stage($<HTMLCanvasElement>(`${p.el} canvas`), p.bg, { shadow: 0.35 }); s.look(p.cam < 0 ? [-4.9, 1.7, 5.2] : [-4.9, 1.7, -5.2], [1.15, 0.35, 0], 3.15); return s; });
const interp = (T: number[], X: number[]) => (q: number) => { let a = 0, b = T.length - 1; if (q >= T[b]) return X[b]; while (b - a > 1) { const m = (a + b) >> 1; if (T[m] <= q) a = m; else b = m; } return X[a] + ((X[b] - X[a]) * (q - T[a])) / (T[b] - T[a] || 1); };
function calc() {
  res = P.map(({ s }) => { const q = solve(ev, { ...s, radius: 80 }); if (ev === "corner") { const v = q.m.v / 3.6, L = Math.PI * 80; return { T: L / v, L, x: (z) => v * z }; } if (ev === "straight") return { T: q.m.time, L: s.length, x: interp(q.d.r.t, q.d.r.x) }; const L = q.d.T.length; return { T: q.m.time, L, x: interp(q.d.L.t, q.d.L.t.map((_: number, i: number) => i * q.d.T.ds)) }; });
}
function show() {
  P.forEach((p) => document.querySelectorAll<HTMLElement>(`${p.el} button`).forEach((b) => b.setAttribute("aria-pressed", `${p.c[+b.dataset.i!] === +b.dataset.j!}`)));
  document.querySelectorAll<HTMLElement>("#ev button").forEach((b) => b.setAttribute("aria-pressed", `${b.dataset.e === ev}`));
}
const change = () => { t = -1; calc(); show(); $("#go").textContent = "Race"; $("#say").innerHTML = `Ready<small>Change either car, then race them.</small>`; };
P.forEach((p) => {
  $(p.el).addEventListener("click", (e) => { const b = (e.target as HTMLElement).closest("button"); if (!b) return; const i = +b.dataset.i!, j = +b.dataset.j!; p.c[i] = j; Object.assign(p.s, PICK[i][1][j][1]); change(); });
  $(`${p.el} select`).addEventListener("change", async (e) => { const k = (e.target as HTMLSelectElement).value; await need(k); p.s.car = k; change(); });
});
$("#ev").addEventListener("click", (e) => { const v = (e.target as HTMLElement).dataset.e; if (v) { ev = v; change(); } });
$("#go").addEventListener("click", () => { t = 0; $("#go").textContent = "Again"; $("#say").innerHTML = "Racing"; });
await need("2022"); change();
loop((dt) => {
  const end = Math.max(...res.map((r) => r.T)), was = t; if (t >= 0 && t < end) t = Math.min(end, t + (dt * end) / Math.min(end, 9));
  P.forEach((p, i) => { const r = res[i], x = t < 0 ? 0 : Math.min(1, t >= r.T ? 1 : r.x(t) / r.L); $(`${p.lane} i`).style.transform = `scaleX(${x})`; $(`${p.lane} b`).textContent = t >= r.T ? `${p.name} ${ev === "lap" ? lapTime(r.T) : `${r.T.toFixed(2)} s`}` : t < 0 ? "" : p.name; $(`${p.lane} b`).style.color = i || t < 0 ? "" : x > 0.1 ? "#101312" : "#fff"; stages[i].draw(dt, p.s, t >= 0 && t < end ? 75 : 0, {}, p.s.wing !== "fixed" && ev === "straight" && t >= 0 && t < end && r.x(t) > 150); });
  if (was < end && t >= end) { const d = res[0].T - res[1].T; $("#say").innerHTML = Math.abs(d) < 0.005 ? "Dead heat" : `${P[d < 0 ? 0 : 1].name} wins<small>by ${Math.abs(d).toFixed(2)} seconds</small>`; }
});
