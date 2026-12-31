import { $, DEFAULT, Stage, lapTime, loop, need, options, signed, solve, type Setup } from "./core";
type K = "rf" | "ff" | "height" | "rake" | "power" | "mass";
const X: Record<K, [string, string, number, number, number]> = { rf: ["Rear wing angle", "°", -20, 15, 5], ff: ["Front wing angle", "°", -15, 15, 5], height: ["Ride height", " mm", 45, 135, 5], rake: ["Rear higher by", " mm", 0, 30, 5], power: ["Power", " kW", 300, 900, 20], mass: ["Mass", " kg", 600, 1100, 20] };
const Y: Record<string, [string, string, string, 1 | -1, string, number]> = { lap: ["Lap time, fast circuit", "lap", "time", -1, "", 2], top: ["Top speed", "straight", "top", 1, " km/h", 0], v: ["Speed through an 80 m corner", "corner", "v", 1, " km/h", 1], down: ["Downforce at 250 km/h", "tunnel", "down", 1, " kg", 0], drag: ["Drag at 250 km/h", "tunnel", "drag", -1, " kg", 0] };
let s: Setup = { ...DEFAULT, rf: -6 }, x: K = "rf", y = "lap", cur: [number, number][] = [], kept: { p: [number, number][]; l: string }[] = [], dirty = true, moved = true;
const val = (q: Setup) => solve(Y[y][1], q).m[Y[y][2]], fy = (v: number, dp = Y[y][5]) => (y === "lap" ? lapTime(v, dp) : `${v.toFixed(dp)}${Y[y][4]}`), fx = (k: K, v: number) => `${X[k][1] === "°" ? signed(v) : v}${X[k][1]}`;
const st = new Stage($<HTMLCanvasElement>("#view"), "#182a3a", { dark: true, shadow: 0.4 }); st.look([1.7, 1.3, 9], [0.9, 0.62, 0], 5.6); st.sc.showFlow = true;
const sweep = () => { const [, , a, b] = X[x], N = 24; cur = Array.from({ length: N + 1 }, (_, i) => { const v = a + ((b - a) * i) / N; return [v, val({ ...s, [x]: v })]; }); };
const ticks = (a: number, b: number, n: number) => { const r = (b - a) / n, p = 10 ** Math.floor(Math.log10(r)), q = [1, 2, 5, 10].map((k) => k * p).find((k) => k >= r)!, o = []; for (let v = Math.ceil(a / q) * q; v <= b + 1e-9; v += q) o.push(Math.abs(v) < 1e-9 ? 0 : v); return o; };
let inv = (_: number) => 0;
function draw() {
  const e = $("#svg"), W = e.clientWidth, H = e.clientHeight, all = [cur, ...kept.map((k) => k.p)].flat().map((p) => p[1]), L = 84, R = 150, T = 24, B = 28, [, , a, b] = X[x]; let lo = Math.min(...all), hi = Math.max(...all); const pad = (hi - lo || 1) * 0.12; lo -= pad; hi += pad;
  const px = (v: number) => L + ((v - a) / (b - a)) * (W - L - R), py = (v: number) => H - B - ((v - lo) / (hi - lo)) * (H - T - B), path = (p: [number, number][]) => p.map(([u, v], i) => `${i ? "L" : "M"}${px(u).toFixed(1)} ${py(v).toFixed(1)}`).join("");
  inv = (q) => Math.min(b, Math.max(a, Math.round(a + ((q - L) / (W - L - R)) * (b - a))));
  const g = Y[y][3], best = cur.reduce((m, p) => (p[1] * g > m[1] * g ? p : m)), cx = px(s[x]), cy = py(val(s)), dps = ticks(lo, hi, 4), dp = dps.length > 1 && dps[1] - dps[0] < 1 ? (dps[1] - dps[0] < 0.1 ? 2 : 1) : 0;
  let ends: number[] = []; const lab = (v: number) => { let q = py(v); while (ends.some((o) => Math.abs(o - q) < 19)) q += 19; ends.push(q); return q + 5; };
  e.innerHTML = dps.map((v) => `<path d="M${L} ${py(v)}H${W - R}" stroke="var(--rule)"/><text x="${L - 12}" y="${py(v) + 5}" text-anchor="end">${y === "lap" ? lapTime(v, Math.max(1, dp)) : v.toFixed(dp)}</text>`).join("") + ticks(a, b, 7).map((v) => `<text x="${px(v)}" y="${H - 4}" text-anchor="middle">${fx(x, v)}</text>`).join("")
    + `<path d="${path(cur)}" fill="none" stroke="var(--c)" stroke-width="4" stroke-linejoin="round"/><text class="lab" x="${W - R + 12}" y="${lab(cur[cur.length - 1][1])}">Now</text>` + kept.map((k, i) => `<path d="${path(k.p)}" fill="none" stroke="var(--k${i + 1})" stroke-width="2.5"/><text class="lab" x="${W - R + 12}" y="${lab(k.p[k.p.length - 1][1])}">${k.l}</text>`).join("")
    + `<path d="M${px(best[0])} ${py(best[1])}v${g > 0 ? -12 : 12}" stroke="var(--ink)" stroke-width="2"/><text class="lab" x="${Math.min(W - R - 100, Math.max(L + 104, px(best[0])))}" y="${py(best[1]) + (g > 0 ? -17 : 27)}" text-anchor="middle">${best[0] === a || best[0] === b ? "Still improving at the limit" : `Best at ${fx(x, Math.round(best[0]))}`}</text>`
    + `<path d="M${cx} ${T - 14}V${H - B}" stroke="var(--c)" stroke-width="1.5"/><circle cx="${cx}" cy="${cy}" r="13" fill="var(--c)" stroke="var(--bg)" stroke-width="4"/>`;
  $("#now").innerHTML = `${Y[y][0]}<b>${fy(val(s))}</b>${X[x][0]} ${fx(x, s[x])}`;
  $("#steps").innerHTML = (Object.keys(X) as K[]).filter((k) => k !== x).map((k) => `<div class="st"><span>${X[k][0]}</span><button data-k="${k}" data-d="-1" aria-label="${X[k][0]}, less">−</button><output>${fx(k, s[k])}</output><button data-k="${k}" data-d="1" aria-label="${X[k][0]}, more">+</button></div>`).join("");
  $("#clear").hidden = !kept.length; $<HTMLButtonElement>("#keep").disabled = kept.length > 2;
}
const put = (v: number) => { s = { ...s, [x]: Math.min(X[x][3], Math.max(X[x][2], v)) }; moved = true; };
$("#x").innerHTML = options(Object.entries(X).map(([k, v]) => [k, v[0]]), x); $("#y").innerHTML = options(Object.entries(Y).map(([k, v]) => [k, v[0]]), y);
$("#x").addEventListener("change", (e) => { x = (e.target as HTMLSelectElement).value as K; kept = []; dirty = true; }); $("#y").addEventListener("change", (e) => { y = (e.target as HTMLSelectElement).value; kept = []; dirty = true; });
const sv = $("#svg"); sv.addEventListener("pointerdown", (e) => { sv.setPointerCapture(e.pointerId); const m = (q: PointerEvent) => put(inv(q.clientX - sv.getBoundingClientRect().left)); m(e); sv.onpointermove = m; }); sv.addEventListener("pointerup", () => (sv.onpointermove = null));
sv.addEventListener("keydown", (e) => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); put(s[x] + d); } });
$("#steps").addEventListener("click", (e) => { const b = (e.target as HTMLElement).closest("button"); if (!b) return; const k = b.dataset.k as K, r = X[k]; s = { ...s, [k]: Math.min(r[3], Math.max(r[2], s[k] + +b.dataset.d! * r[4])) }; last = `${r[0]} ${fx(k, s[k])}`; dirty = true; });
let last = "As built"; $("#keep").addEventListener("click", () => { kept.push({ p: cur, l: last.replace("Everything", "") }); moved = true; }); $("#clear").addEventListener("click", () => { kept = []; moved = true; });
new ResizeObserver(() => (moved = true)).observe(sv);
await need("2022"); loop((dt) => { if (dirty) { dirty = false; moved = true; sweep(); } if (moved) { moved = false; draw(); } st.draw(dt, s, 60); });
