import { $, DEFAULT, Stage, exp, get, lapTime, loop, need, side, signed, solve, type Setup, type Sol } from "./core";
interface Place { i: number; name: string; n: string; turn: boolean; R: number }
let s: Setup = { ...DEFAULT, rf: 12, wing: "fixed" }, now: Sol, std: Sol, places: Place[] = [], pick = 3, t = 0, dirty = true, built = -1, view = "";
const st = new Stage($<HTMLCanvasElement>("#view"), "#dce9ee", { ground: "#a9c287" });
function find(): Place[] {
  const { T } = now.d, k: number[] = T.k.map(Math.abs), N = k.length, out: Place[] = [], bend = k.map((v) => v > 1 / 260);
  const start = Math.max(0, bend.indexOf(false)); let c = 0;
  for (let q = 0; q < N;) { const i0 = start + q, b = bend[i0 % N]; let e = q; while (e < N && bend[(start + e) % N] === b) e++; const len = (e - q) * T.ds;
    if (b && len > 24) { let m = q; for (let z = q; z < e; z++) if (k[(start + z) % N] > k[(start + m) % N]) m = z; c++; out.push({ i: (start + m) % N, name: `Turn ${c}`, n: `${c}`, turn: true, R: 1 / k[(start + m) % N] }); }
    else if (!b && len > (T.length > 4000 ? 300 : 110)) out.push({ i: (start + Math.round(q + (e - q) * 0.7)) % N, name: "", n: "", turn: false, R: len });
    q = e; }
  const st = out.filter((p) => !p.turn).sort((a, b) => b.R - a.R); out.forEach((p) => { if (!p.turn) { const r = st.indexOf(p); p.name = r === 0 ? "Longest straight" : `Straight before turn ${out[(out.indexOf(p) + 1) % out.length].n || 1}`; p.n = "S"; } });
  return out;
}
function solveAll() {
  now = solve("lap", s); std = solve("lap", { ...DEFAULT, track: s.track });
  if (built !== s.track) { built = s.track; places = find(); pick = Math.max(0, places.findIndex((p) => p.name === "Longest straight")); const k = exp("lap").track!(side(s), now); st.sc.setTrack(k.t, true, null); view = ""; }
  const d = now.m.time - std.m.time; $("#time").textContent = lapTime(now.m.time); $("#delta").textContent = Math.abs(d) < 0.005 ? "The car as built" : `${Math.abs(d).toFixed(2)} seconds ${d < 0 ? "faster" : "slower"} than the car as built`;
  map(); panel();
}
function map() {
  const { T, L } = now.d, R = std.d.L, W = 860, x0 = Math.min(...T.x), x1 = Math.max(...T.x), y0 = Math.min(...T.y), y1 = Math.max(...T.y), k = Math.min((W - 90) / (x1 - x0), 560 / (y1 - y0)), H = (y1 - y0) * k + 90, X = (i: number) => 45 + (T.x[i] - x0) * k, Y = (i: number) => H - 45 - (T.y[i] - y0) * k, N = T.x.length;
  const path = T.x.map((_: number, i: number) => `${i ? "L" : "M"}${X(i).toFixed(1)} ${Y(i).toFixed(1)}`).join("") + "Z"; let seg = "";
  for (let i = 0; i < N; i += 3) { const j = (i + 3) % N, g = (L.v[i] / R.v[i] - 1) * 100, a = Math.min(1, Math.abs(g) / 1.2); if (a > 0.06) seg += `<path d="M${X(i)} ${Y(i)}L${X((i + 1) % N)} ${Y((i + 1) % N)}L${X((i + 2) % N)} ${Y((i + 2) % N)}L${X(j)} ${Y(j)}" stroke="var(--${g > 0 ? "up" : "dn"})" stroke-opacity="${(0.35 + 0.65 * a).toFixed(2)}" stroke-width="13" fill="none" stroke-linecap="butt"/>`; }
  const marks = places.map((p, q) => { const a = (p.i - 2 + N) % N, b = (p.i + 2) % N, dx = X(b) - X(a), dy = Y(b) - Y(a), l = Math.hypot(dx, dy) || 1, o = 31 * (T.k[p.i] >= 0 ? 1 : -1), cx = X(p.i) - (dy / l) * o, cy = Y(p.i) + (dx / l) * o; return `<g class="place" data-q="${q}" role="button" tabindex="0" aria-label="${p.name}" aria-pressed="${q === pick}"><circle cx="${cx}" cy="${cy}" r="17"/><text x="${cx}" y="${cy + 1}">${p.n}</text></g>`; }).join("");
  const v = $<SVGSVGElement>("#svg"); v.setAttribute("viewBox", `0 0 ${W} ${H}`); v.innerHTML = `<path d="${path}" fill="none" stroke="var(--paper)" stroke-width="28" stroke-linejoin="round"/><path d="${path}" fill="none" stroke="var(--road)" stroke-width="22" stroke-linejoin="round"/>${seg}${marks}<circle id="dot" r="9" fill="#ffd21f" stroke="var(--ink)" stroke-width="3"/>`;
  dot = (x: number, y: number) => { const d = $("#dot"); d.setAttribute("cx", `${45 + (x - x0) * k}`); d.setAttribute("cy", `${H - 45 - (y - y0) * k}`); };
}
let dot = (_x: number, _y: number) => {};
const CT: Record<string, [string, number, number, number, string]> = { rf: ["Rear wing angle", -20, 15, 1, "°"], ff: ["Front wing angle", -15, 15, 1, "°"], height: ["Ride height", 45, 135, 1, " mm"], power: ["Power", 300, 900, 10, " kW"] };
function panel() {
  const p = places[pick], { L } = now.d, R = std.d.L, v = L.v[p.i] * 3.6, w = R.v[p.i] * 3.6, down = (z: Sol, u: number) => (0.5 * 1.225 * (u / 3.6) ** 2 * z.d.p.closed.clA) / 9.81, row = (n: string, a: number, b: number, u: string) => { const d = signed(a - b); return `<dt>${n}</dt><dd>${a.toFixed(0)} ${u}</dd><dd class="${d === "0" ? "" : a > b ? "up" : "dn"}">${d === "0" ? "same" : d}</dd>`; };
  $("#name").textContent = p.name; $("#limit").textContent = p.turn ? `Radius ${p.R.toFixed(0)} metres. ${Math.abs(L.gLat[p.i]) > 0.9 * now.m.g || v < 0.8 * now.m.top ? "The tyres set the speed, so downforce helps." : "Fast enough that the engine matters too."}` : `${p.R.toFixed(0)} metres long. Drag sets the speed, so less wing helps.`;
  $("#facts").innerHTML = row("Speed here", v, w, "km/h") + row("Downforce here", down(now, v), down(std, w), "kg") + (p.turn ? "" : row("Top speed of the lap", now.m.top, std.m.top, "km/h"));
  const want = `${p.turn}`;
  if (view !== want) { view = want; $("#ctl").innerHTML = (p.turn ? ["rf", "ff", "height"] : ["rf", "power"]).map((k) => { const [n, a, b, c] = CT[k]; return `<label class="ctl"><b>${n}</b><output id="o-${k}"></output><input type="range" data-k="${k}" min="${a}" max="${b}" step="${c}"></label>`; }).join("") + (p.turn ? "" : `<label class="chk"><input type="checkbox" id="drs">Open the rear wing on straights</label>`); }
  document.querySelectorAll<HTMLInputElement>("#ctl input[type=range]").forEach((e) => { const k = e.dataset.k as "rf"; e.value = `${s[k]}`; $(`#o-${k}`).textContent = (CT[k][4] === "°" ? signed(s[k]) : s[k]) + CT[k][4]; });
  const c = document.querySelector<HTMLInputElement>("#drs"); if (c) c.checked = s.wing === "rear";
  if (p.turn) st.look([9, 6.2, 8], [1, 0, 0], 4.6); else st.look([11, 3.0, 4.6], [1.6, 0.4, 0], 3.3);
}
const choose = (e: Event) => { const q = (e.target as Element).closest<SVGElement>(".place")?.dataset.q; if (q) { pick = +q; t = now.d.L.t[places[pick].i] - 1.2; map(); panel(); } };
$("#svg").addEventListener("click", choose); $("#svg").addEventListener("keydown", (e) => { if ((e as KeyboardEvent).key === "Enter") choose(e); });
$("#ctl").addEventListener("input", (e) => { const i = e.target as HTMLInputElement; s = i.id === "drs" ? { ...s, wing: i.checked ? "rear" : "fixed" } : { ...s, [i.dataset.k!]: +i.value }; dirty = true; });
$("#track").addEventListener("change", (e) => { s = { ...s, track: +(e.target as HTMLSelectElement).value }; dirty = true; }); $("#reset").addEventListener("click", () => { s = { ...DEFAULT, track: s.track }; dirty = true; });
await need("2022"); get("2022");
loop((dt) => {
  if (dirty) { dirty = false; solveAll(); }
  const c = now.d.L.t[places[pick].i], T = now.m.time; t += dt * 0.5; if (t > c + 1.2 || t < c - 1.3) t = c - 1.2;
  const f = exp("lap").frame!(now, std, ((t % T) + T) % T, side(s), side(s)).f; dot(f.spot!.x, f.spot!.y); st.draw(dt, s, f.V, { ...f, forces: [], twin: null });
});
