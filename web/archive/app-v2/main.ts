// The workspace: one car setup, one 3D scene, and a choice of experiments that all use both.
import "./style.css";
import { accuracy } from "./accuracy";
import { loadCar, loadIndex } from "./data";
import { css, plot } from "./panels";
import { CP_STOPS, Scene, type Frame, type View } from "./scene";
import { PARTS, aero, chord, model, wingFlow, type Model, type Part } from "./sim/aero";
import { EXPERIMENTS, flapsOf, floorLine, forces, steady, type Experiment, type Side, type Sol } from "./sim/experiments";
import { rich, tex } from "./sim/math";
import { CAR_VARS, CHASSIS, DEFAULT, VAR, type NumKey, type Setup } from "./sim/setup";
import { drawSection } from "./section";
import { TRACKS } from "./model/tracks";
import { G, RHO } from "./model/constants";
import { FF, FR, VZ } from "./vehicle";

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const DT = 5e-4, VIEW: Record<string, string> = { front: "Front", side: "Side", rear: "Rear", under: "Under", top: "Top", chase: "Chase", wide: "Wide", pair: "Both cars", duo: "Chase" };
const COND: (keyof Setup)[] = ["speed", "radius", "gap", "length", "v0", "openAt", "track"];        // the test, not the car: always the same for both cars

let s: Setup = { ...DEFAULT }, ref: Setup = { ...DEFAULT }, exp: Experiment = EXPERIMENTS[0];
let part: Part | "Whole car" = "Whole car", tab: "results" | "physics" = "results", labels: Record<string, string> = {};
const models = new Map<string, Model>();
let now: Sol | null = null, was: Sol | null = null, A: Side, B: Side;
let scene: Scene, t = 0, playing = true, rate = 1, dirty = true, drawPlots = true, twinKey = "", trackKey = "", tick = 0;
let ride = { y: new Float64Array(10) as Float64Array, t: 0, acc: 0, trace: [] as { t: number; hf: number; hr: number }[] };
const axis: Record<string, { x: NumKey; y: string }> = Object.fromEntries(EXPERIMENTS.map((e) => [e.id, { x: e.x, y: e.y }]));

/* ---------- setup panel ---------- */
const fix = (id: NumKey, v: number) => { const st = VAR[id].step, d = st < 0.1 ? 2 : st < 1 ? 1 : 0; return v.toFixed(d); };
const row = (id: NumKey) => { const v = VAR[id]; return `<div class="var" data-v="${id}" title="${v.tip}"><label for="v-${id}">${v.label}</label><span><input type="number" id="n-${id}" min="${v.min}" max="${v.max}" step="${v.step}" aria-label="${v.label} value"><em>${v.unit}</em></span><input type="range" id="v-${id}" min="${v.min}" max="${v.max}" step="${v.step}"></div>`; };
const group = (name: string, body: string, open = true) => `<details ${open ? "open" : ""}><summary>${name}</summary>${body}</details>`;
const pick = (id: string, label: string, opts: [string, string][]) => `<div class="pick" data-p="${id}"><span>${label}</span><div class="seg">${opts.map(([v, n]) => `<button data-o="${v}">${n}</button>`).join("")}</div></div>`;
function buildSetup() {
  const wings = pick("wing", exp.wings ?? "Movable wings", exp.id === "tunnel" ? [["fixed", "Closed"], ["rear", "Rear"], ["both", "Both"]] : [["fixed", "None"], ["rear", "Rear (DRS)"], ["both", "Both (active)"]]);
  const test = exp.vars.map(row).join("") + (exp.id === "lap" ? pick("track", "Circuit", TRACKS.map((q, i) => [`${i}`, q.name.replace(" circuit", "")])) : "");
  $("#setup").innerHTML = group("Test", test) + group("Aerodynamics", CAR_VARS.map(row).join("") + (exp.wings ? wings : "")) + group("Chassis and tyres", CHASSIS.filter((k) => exp.id === "ride" ? k !== "power" && k !== "mu" : k !== "stiff" && k !== "damp").map(row).join(""), exp.id !== "tunnel") + group("Model", row("corr"));
  if (exp.id === "tunnel") $("#setup").children[2].remove();                 // mass, power and tyres play no part in the tunnel
}
function syncSetup() {
  document.querySelectorAll<HTMLElement>("#setup .var").forEach((e) => {
    const id = e.dataset.v as NumKey, v = s[id], [n, r] = [$<HTMLInputElement>(`#n-${id}`), $<HTMLInputElement>(`#v-${id}`)];
    if (document.activeElement !== n) n.value = fix(id, v);
    r.value = `${v}`; r.style.setProperty("--p", `${(100 * (v - VAR[id].min)) / (VAR[id].max - VAR[id].min)}%`);
    e.classList.toggle("changed", !COND.includes(id) && Math.abs(v - ref[id]) > 1e-9);
  });
  document.querySelectorAll<HTMLElement>("#setup .pick").forEach((e) => e.querySelectorAll<HTMLElement>("button").forEach((b) => b.setAttribute("aria-pressed", `${b.dataset.o === `${s[e.dataset.p as keyof Setup]}`}`)));
  document.querySelectorAll<HTMLElement>("#cars button").forEach((b) => b.setAttribute("aria-pressed", `${b.dataset.k === s.car}`));
  $("#refName").textContent = describe(ref);
}
/** Short name for a setup: the car, then whatever differs from the default. */
function describe(q: Setup): string {
  const d = [...CAR_VARS, ...CHASSIS, "corr" as const].filter((k) => q[k] !== DEFAULT[k]).map((k) => `${VAR[k].label.toLowerCase()} ${fix(k, q[k])}${VAR[k].unit === "°" ? "°" : ""}`);
  if (q.wing !== "fixed") d.push(q.wing === "rear" ? "rear wing opens" : "both wings open");
  return (labels[q.car] ?? q.car) + (d.length ? `, ${d.slice(0, 2).join(", ")}${d.length > 2 ? ` +${d.length - 2}` : ""}` : ", as built");
}
function set<K extends keyof Setup>(k: K, v: Setup[K]) { s = { ...s, [k]: v }; dirty = true; }

/* ---------- solving ---------- */
const cache = new Map<string, Promise<Model>>();
function load(key: string) {
  if (!cache.has(key)) cache.set(key, loadCar(key).then((c) => { const m = model(key, c); models.set(key, m); return m; }).catch((e) => { cache.delete(key); throw e; }));
  return cache.get(key)!;
}
let wanted = "";
async function choose(key: string) {
  wanted = key; $("#msg").hidden = models.has(key); $("#msg").textContent = "Loading wind tunnel data…";
  await load(key);
  if (wanted === key) { set("car", key); $("#msg").hidden = true; }                 // another car may have been picked while this one loaded
}
const withTest = (q: Setup): Setup => ({ ...q, ...Object.fromEntries(COND.map((k) => [k, s[k]])) } as Setup);
function solveAll() {
  A = { s, M: models.get(s.car)! }; const r = withTest(ref); B = { s: r, M: models.get(r.car)! };
  now = exp.solve(A, B); was = exp.solve(B, B);
  if (sceneCar !== s.car) { scene.setCar(A.M.car); sceneCar = s.car; }
  const tk = exp.twin ? `${exp.twin}${r.car}` : "";
  if (tk !== twinKey) { scene.setTwin(exp.twin ? B.M.car : null, exp.twin ?? "ghost"); twinKey = tk; }
  const k = exp.track ? `${exp.id}${exp.id === "straight" || exp.id === "follow" ? s.length : exp.id === "corner" ? s.radius : JSON.stringify(s)}` : "";
  if (k !== trackKey) { const T = exp.track?.(A, now); scene.setTrack(T?.t ?? null, T?.closed, T?.speed ?? null); trackKey = k; }
  if (exp.id === "ride") resettle(false);
  syncSetup(); results(); if (tab === "physics") physics();
  startSweep(); drawPlots = true;
}
let sceneCar = "", kicked = 0;

/* ---------- results ---------- */
function results() {
  if (!now || !was) return;
  $("#rows").innerHTML = exp.metrics.map((m) => {
    const a = now!.m[m.k], b = was!.m[m.k], d = a - b, f = (v: number) => (Number.isFinite(v) ? v.toLocaleString("en-GB", { minimumFractionDigits: m.dp, maximumFractionDigits: m.dp }) : m.none ?? "none"), tiny = !(Math.abs(d) >= 0.5 * 10 ** -m.dp);
    return `<tr><th scope="row">${m.label} <small>${m.unit}</small></th><td>${f(a)}</td><td class="r">${f(b)}</td><td class="${tiny || !m.good ? "" : d * m.good > 0 ? "up" : "dn"}">${tiny ? "" : (d > 0 ? "+" : "−") + f(Math.abs(d))}</td></tr>`;
  }).join("");
  if (exp.id === "tunnel") {
    const open = (q: Setup) => (q.wing === "fixed" ? "none" : q.wing) as "none" | "rear" | "both", a = aero(A.M, A.s, open(A.s)), b = aero(B.M, B.s, open(B.s)), q = (0.5 * RHO * (s.speed / 3.6) ** 2) / G, top = Math.max(...PARTS.map((p) => Math.abs(a.L[p])));
    const cell = (v: number) => Math.round(v * q).toLocaleString("en-GB");
    $("#parts").innerHTML = PARTS.map((p) => { const w = (46 * Math.abs(a.L[p])) / top, d = Math.round(a.L[p] * q) - Math.round(b.L[p] * q); return `<tr data-part="${p}" class="${part === p ? "sel" : ""}" tabindex="0"><th scope="row">${p}</th><td class="bar"><i style="width:${w}%;${a.L[p] < 0 ? "right:50%" : "left:50%"}" class="${a.L[p] < 0 ? "neg" : ""}"></i></td><td>${cell(a.L[p])}</td><td class="${d > 0 ? "up" : d < 0 ? "dn" : ""}">${d ? (d > 0 ? "+" : "−") + Math.abs(d) : ""}</td><td>${cell(a.D[p])}</td></tr>`; }).join("");
  }
}
function buildResults() {
  const inspect = exp.id === "tunnel", xs = [...exp.vars, ...CAR_VARS, ...(inspect ? [] : exp.id === "ride" ? (["mass", "stiff", "damp"] as NumKey[]) : (["mass", "power", "mu"] as NumKey[])), "corr" as const].filter((k, i, l) => l.indexOf(k) === i);
  const sel = (id: string, opts: [string, string][], v: string, label: string) => `<select id="${id}" aria-label="${label}">${opts.map(([a, b]) => `<option value="${a}" ${a === v ? "selected" : ""}>${b}</option>`).join("")}</select>`;
  $("#results").innerHTML = `<table class="nums"><thead><tr><th></th><th><i class="key now"></i>Yours</th><th><i class="key ref"></i>Reference</th><th>Change</th></tr></thead><tbody id="rows"></tbody></table>`
    + (inspect ? `<h2>By part <small>pick a row to look closer</small></h2><table class="parts"><thead><tr><th></th><th></th><th>Down, kg</th><th>Change</th><th>Drag, kg</th></tr></thead><tbody id="parts"></tbody></table><div id="closer"></div>` : "")
    + `<h2 class="sweep">${sel("sy", exp.metrics.map((m) => [m.k, m.label]), axis[exp.id].y, "Result to plot")}<span>against</span>${sel("sx", xs.map((k) => [k, VAR[k].label]), axis[exp.id].x, "Variable to sweep")}</h2><canvas class="plot" id="sweep"></canvas>`
    + (exp.id === "ride" ? `<h2>Ride height, live <small>front amber, rear blue</small></h2><canvas class="plot" id="strip"></canvas>` : "")
    + exp.traces.map((q, i) => `<h2>${q.title}</h2><canvas class="plot ${q.tall ? "tall" : ""}" id="tr${i}"></canvas>`).join("");
  $("#sx").addEventListener("change", (e) => { axis[exp.id].x = (e.target as HTMLSelectElement).value as NumKey; startSweep(); });
  $("#sy").addEventListener("change", (e) => { axis[exp.id].y = (e.target as HTMLSelectElement).value; startSweep(); });
  if (inspect) { const go = (e: Event) => { const p = (e.target as HTMLElement).closest("tr")?.dataset.part as Part | undefined; if (p) look(p === part ? "Whole car" : p); }; $("#parts").addEventListener("click", go); $("#parts").addEventListener("keydown", (e) => { if (e.key === "Enter") go(e); }); }
}
function look(p: Part | "Whole car") {
  part = p; dirty = true;
  scene.setView(p === "Front wing" ? "frontWing" : p === "Rear wing" ? "rearWing" : p === "Floor" ? "floor" : "front");
  $("#closer").innerHTML = p === "Front wing" || p === "Rear wing" ? `<h2>${p} section <small>length of each arrow: pressure at that point</small></h2><canvas class="plot tall" id="sec"></canvas><h2>Pressure along the section</h2><canvas class="plot" id="cp"></canvas>` : p === "Floor" ? `<h2>Pressure under the centre of the car</h2><canvas class="plot" id="cp"></canvas>` : "";
  if (tab === "physics") physics();
}
const wingOpen = (q: Setup, w: "front" | "rear") => q.wing === "both" || (w === "rear" && q.wing === "rear");
function closer() {
  if (exp.id !== "tunnel" || !$("#cp")) return;
  if (part === "Floor") {
    const a = floorLine(A.M, A.s), b = floorLine(B.M, B.s);
    return plot($<HTMLCanvasElement>("#cp"), { xlab: "distance behind the front axle (m)", ylab: "Cp", zero: true, series: [{ ...b, color: css("--blue"), width: 1.5, dash: [4, 3] }, { ...a, color: css("--accent") }] });
  }
  const w = part === "Front wing" ? "front" as const : "rear" as const, of = (z: Side) => wingFlow(z.M.key, w, w === "front" ? z.s.ff : z.s.rf, wingOpen(z.s, w), s.speed / 3.6), a = of(A), b = of(B), c = chord(w) * 1e3;
  drawSection($<HTMLCanvasElement>("#sec"), a);
  const ser = (f: typeof a, color: string, dash?: number[]) => f.f.els.map((_, k) => { const i = f.f.start[k], j = f.f.start[k + 1]; return { x: f.f.xm.slice(i, j).map((x) => x * c), y: f.f.cp.slice(i, j), color, width: dash ? 1.2 : 2, dash }; });
  plot($<HTMLCanvasElement>("#cp"), { xlab: "distance from the front of the wing (mm)", ylab: "Cp", zero: true, series: [...ser(b, css("--blue"), [4, 3]), ...ser(a, css("--accent"))] });
}

/* ---------- sweep: worked out a little at a time so that sliders stay smooth ---------- */
let job: Generator<void> | null = null, wait = 0, curve: { x: number[]; a: number[]; b: number[] } | null = null;
function startSweep() { job = sweep(); wait = performance.now() + 120; }
function* sweep(): Generator<void> {
  const { x: k, y } = axis[exp.id], v = VAR[k], N = 27, step = v.step >= 1 ? 1 : v.step, xs = [...new Set(Array.from({ length: N }, (_, i) => Math.round((v.min + ((v.max - v.min) * i) / (N - 1)) / step) * step))], a: number[] = [], b: number[] = [], [P, Q, e] = [A, B, exp];
  for (const x of xs) {
    const Qs = { ...Q, s: { ...Q.s, [k]: x } }, lead = COND.includes(k) ? Qs : Q;
    a.push(e.solve({ ...P, s: { ...P.s, [k]: x } }, lead).m[y]); yield;
    b.push(e.solve(Qs, lead).m[y]); yield;
  }
  curve = { x: xs, a, b }; drawPlots = true;
}
function drawSweep() {
  if (!curve || !now) return;
  const { x: k, y } = axis[exp.id], m = exp.metrics.find((q) => q.k === y)!, ok = (l: number[]) => { const i = l.map((_, j) => j).filter((j) => Number.isFinite(l[j])); return { x: i.map((j) => curve!.x[j]), y: i.map((j) => l[j]) }; }, a = ok(curve.a), b = ok(curve.b), v = now.m[y];
  if (!a.x.length && !b.x.length) { const cv = $<HTMLCanvasElement>("#sweep"), g = cv.getContext("2d")!; g.clearRect(0, 0, cv.width, cv.height); plot(cv, { xlab: `Never happens anywhere in this range`, ylab: "", x: [VAR[k].min, VAR[k].max], y: [0, 1], series: [] }); return; }
  plot($<HTMLCanvasElement>("#sweep"), { xlab: `${VAR[k].label.toLowerCase()} (${VAR[k].unit})`, ylab: m.unit, x: [VAR[k].min, VAR[k].max], series: [{ ...b, color: css("--blue"), width: 1.5, dash: [4, 3] }, { ...a, color: css("--accent"), width: 2.2 }, ...(y === "grow" ? [{ x: [VAR[k].min, VAR[k].max], y: [0, 0], color: css("--muted"), width: 1 }] : [])], dots: Number.isFinite(v) ? [{ x: s[k], y: v, color: css("--fg"), r: 4 }] : [] });
}

/* ---------- physics ---------- */
function physics() {
  if (!now) return;
  const title = exp.id === "tunnel" && part !== "Whole car" ? part : exp.name;
  $("#physics").innerHTML = `<p class="lead">${title}: the equations the app is solving, with your numbers filled in.</p>` + exp.physics(now, A, part).map((b) => `<section><h3>${b.title}</h3><p>${rich(b.text)}</p><div class="eq">${tex(b.tex, true)}</div>${b.now ? `<div class="eq now">${tex(b.now, true)}</div>` : ""}</section>`).join("") + `<section><h3>What is left out</h3><ul>${exp.assume.map((q) => `<li>${q}</li>`).join("")}</ul></section>`;
}
function setTab(q: typeof tab) { tab = q; document.querySelectorAll<HTMLElement>(".tabs button").forEach((b) => b.setAttribute("aria-selected", `${b.dataset.t === q}`)); $("#results").hidden = q !== "results"; $("#physics").hidden = q !== "physics"; if (q === "physics") physics(); drawPlots = true; }

/* ---------- experiments ---------- */
function route() {
  exp = EXPERIMENTS.find((e) => e.id === location.hash.replace(/^#\/?/, "")) ?? EXPERIMENTS[0];
  document.querySelectorAll<HTMLElement>("#exps a").forEach((a) => (a.dataset.e === exp.id ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  document.title = `${exp.name} · Aerodynamics Sim`;
  part = "Whole car"; t = 0; playing = true; curve = null; ride.trace = [];
  $("#time").hidden = !exp.duration; $("#live").hidden = exp.id !== "ride";
  $("#views").innerHTML = exp.views.map((v) => `<button data-v="${v}">${VIEW[v]}</button>`).join("");
  scene.showFlow = !["straight", "corner", "lap"].includes(exp.id); $("#tFlow").setAttribute("aria-pressed", `${scene.showFlow}`); $("#tFlow").textContent = exp.id === "follow" ? "Wake" : "Airflow";
  buildSetup(); buildResults(); scene.setView(exp.view); $("#right").scrollTop = 0; dirty = true;
}
function resettle(clear = true) {
  const y = now && steady(now.d.veh, now.d.V);
  if (y && (clear || !ride.trace.length || !Number.isFinite(ride.y[0]))) { ride.y = y; if (clear) ride.trace = []; }
}
function base(V: number): Frame { const [hf, hr] = [(s.height - s.rake / 2) / 1e3, (s.height + s.rake / 2) / 1e3]; return { V, hf, hr, flowMean: s.height / 1e3, flowRake: s.rake / 1e3, forces: [], flaps: flapsOf(s, exp.id === "tunnel") }; }

/* ---------- main loop ---------- */
let last = 0;
function loop(ms: number) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, (ms - last) / 1000); last = ms;
  if (!models.has(s.car) || !models.has(ref.car)) return;
  if (dirty) { dirty = false; solveAll(); }
  if (job && ms > wait) { const end = performance.now() + 9; while (job && performance.now() < end) if (job.next().done) job = null; }
  let hud: [string, string][], f: Frame;
  if (exp.frame && now && was) {
    const T = exp.duration!(now, was);
    if (playing) { t += dt * rate; if (t > T + (exp.id === "lap" || exp.id === "corner" ? 0 : 1)) t = 0; }
    const r = exp.frame(now, was, Math.min(t, T), A, B); f = { ...base(r.f.V), ...r.f }; hud = r.hud;
    $<HTMLInputElement>("#scrub").value = `${(1000 * Math.min(t, T)) / T}`; $("#clock").textContent = `${Math.min(t, T).toFixed(2)} / ${T.toFixed(2)} s`;
  } else if (exp.id === "ride" && now) {
    const { veh, V } = now.d;
    ride.acc += dt;
    while (ride.acc >= DT) { veh.step(V, ride.y, DT); ride.acc -= DT; ride.t += DT; if (Math.round(ride.t / DT) % 8 === 0) { const [a, b] = veh.heights(ride.y); ride.trace.push({ t: ride.t, hf: a, hr: b }); } }
    while (ride.trace.length && ride.trace[0].t < ride.t - 3) ride.trace.shift();
    if (!Number.isFinite(ride.y[0])) resettle(true);
    const [hf, hr] = veh.heights(ride.y), a = aero(A.M, { ...s, height: ((hf + hr) / 2) * 1e3, rake: (hr - hf) * 1e3 }), F = ride.y[FF] + ride.y[FR], fs = forces(A.M, a, V, s).slice(0, 3), q = 0.5 * RHO * V * V;
    fs[1].newtons = F - q * (a.L["Front wing"] + a.L["Rear wing"] + a.L.Wheels);                    // near the road the floor takes whatever the total says is left
    f = { ...base(V), hf, hr, flowMean: (hf + hr) / 2, flowRake: hr - hf, forces: fs };
    const late = ride.trace.filter((p) => p.t > ride.t - 0.7).map((p) => p.hr), amp = late.length ? (Math.max(...late) - Math.min(...late)) * 500 : 0, low = Math.min(hf, hr) < veh.p.front.h_bump;
    hud = [["Downforce", `${Math.round(F / G)} kg`], ["Front", `${(hf * 1e3).toFixed(0)} mm`], ["Rear", `${(hr * 1e3).toFixed(0)} mm`], ["Bounce", `±${amp.toFixed(1)} mm`]];
    $("#liveNote").textContent = low ? `The floor is hitting the road${amp > 3 ? " as the car bounces" : ""}.` : now.m.grow > 0 ? "Unstable: any bump grows into porpoising." : ride.t - kicked > 2 && amp > 3 ? "Small bumps die away, but this one was big enough to keep the car bouncing." : "Small bumps die away.";
  } else {
    f = base(s.speed / 3.6); if (!now) return;
    f.forces = forces(A.M, now.d.a, f.V, s); hud = [["Downforce", `${Math.round(now.m.down).toLocaleString("en-GB")} kg`], ["Drag", `${Math.round(now.m.drag)} kg`], ["Speed", `${s.speed} km/h`]];
  }
  scene.frame(dt, f);
  const h = hud.map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join("");
  if ($("#hud").innerHTML !== h) $("#hud").innerHTML = h;
  placeLabels(f);
  if (drawPlots || (tick++ % 6 === 0 && (exp.id === "ride" || (exp.duration && playing)))) {
    if (tab === "results" && now && was) {
      if (drawPlots) { drawSweep(); closer(); }
      exp.traces.forEach((q, i) => q.draw($<HTMLCanvasElement>(`#tr${i}`), now!, was!, Math.min(t, exp.duration!(now!, was!)), A, B));
      if (exp.id === "ride" && ride.trace.length > 2) { const x = ride.trace.map((p) => p.t - ride.t); plot($<HTMLCanvasElement>("#strip"), { xlab: "seconds", ylab: "mm", x: [-3, 0], zero: true, series: [{ x, y: ride.trace.map((p) => p.hr * 1e3), color: css("--blue") }, { x, y: ride.trace.map((p) => p.hf * 1e3), color: css("--accent") }] }); }
    }
    drawPlots = false;
  }
}
function placeLabels(f: Frame) {
  const w = $("#stage").clientWidth, placed: { x: number; y: number; w: number }[] = [], box = $("#labels"), h = $("#hud"), hud = { right: h.offsetLeft + h.offsetWidth + 6, bottom: h.offsetTop + h.offsetHeight + 4 };
  scene.anchors().map((a, i) => ({ ...a, i })).sort((a, b) => b.y - a.y).forEach((a) => {
    const el = box.children[a.i] as HTMLElement, q = f.forces[a.i];
    el.style.display = a.visible && q ? "" : "none";
    if (!a.visible || !q) return;
    el.textContent = `${q.name} ${Math.round(q.newtons / G).toLocaleString("en-GB")} kg`;
    const lw = el.offsetWidth, lh = el.offsetHeight + 3, x = Math.min(w - lw / 2 - 4, Math.max(lw / 2 + 4, a.x));
    const top = x - lw / 2 < hud.right ? hud.bottom + lh : lh; let y = Math.max(top, a.y);
    for (const o of placed) if (Math.abs(o.x - x) < (o.w + lw) / 2 + 4 && Math.abs(o.y - y) < lh) y = o.y - lh >= top ? o.y - lh : o.y + lh;
    placed.push({ x, y, w: lw }); el.style.left = `${x}px`; el.style.top = `${y}px`;
  });
}

/* ---------- start ---------- */
const press = (box: string, attr: string, v: string) => document.querySelectorAll<HTMLElement>(`${box} button`).forEach((b) => b.setAttribute("aria-pressed", `${b.dataset[attr] === v}`));
const on = (box: string, attr: string, f: (v: string) => void) => $(box).addEventListener("click", (e) => { const v = (e.target as HTMLElement).closest<HTMLElement>("button")?.dataset[attr]; if (v) f(v); });
const fail = (e: unknown) => { const m = $("#msg"); m.hidden = false; m.textContent = e instanceof Error ? e.message : String(e); };
function setPlay(p: boolean) { playing = p; $("#play").textContent = p ? "Pause" : "Play"; drawPlots = true; }
async function start() {
  scene = new Scene($<HTMLCanvasElement>("#view"));
  const mq = matchMedia("(prefers-color-scheme: dark)"), theme = () => { scene.setTheme(mq.matches); drawPlots = true; };
  mq.addEventListener("change", theme); theme();
  $("#labels").innerHTML = "<div></div>".repeat(6);
  $("#exps").innerHTML = EXPERIMENTS.map((e) => `<a href="#/${e.id}" data-e="${e.id}"><b>${e.name}</b><span>${e.aim}</span></a>`).join("");
  const lo = CP_STOPS[0][0], hi = CP_STOPS[CP_STOPS.length - 1][0];
  $("#legend i").style.background = `linear-gradient(90deg,${CP_STOPS.map(([v, c]) => `${c} ${((v - lo) / (hi - lo)) * 100}%`).join(",")})`;
  $("#setup").addEventListener("input", (e) => { const el = e.target as HTMLInputElement, id = el.closest<HTMLElement>(".var")?.dataset.v as NumKey | undefined; if (!id || el.value === "") return; const v = VAR[id]; if (Number.isFinite(+el.value)) set(id, Math.min(v.max, Math.max(v.min, +el.value))); });
  $("#setup").addEventListener("focusout", () => { dirty = true; });
  $("#setup").addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-o]"), p = b?.closest<HTMLElement>(".pick")?.dataset.p;
    if (p === "wing") set("wing", b!.dataset.o as Setup["wing"]); else if (p === "track") { set("track", +b!.dataset.o!); t = 0; }
  });
  on("#cars", "k", (k) => choose(k).catch(fail)); on(".tabs", "t", (v) => setTab(v as typeof tab)); on("#views", "v", (v) => scene.setView(v as View));
  on("#skin", "s", (v) => { press("#skin", "s", v); scene.setPressure(v === "cp"); $("#legend").hidden = v !== "cp"; });
  on("#rate", "r", (v) => { rate = +v; press("#rate", "r", v); });
  for (const [id, k] of [["#tFlow", "showFlow"], ["#tArrows", "showArrows"]] as const) $(id).addEventListener("click", () => { scene[k] = !scene[k]; $(id).setAttribute("aria-pressed", `${scene[k]}`); });
  $("#play").addEventListener("click", () => setPlay(!playing));
  $("#scrub").addEventListener("input", (e) => { if (now && was && exp.duration) { t = (+(e.target as HTMLInputElement).value / 1000) * exp.duration(now, was); setPlay(false); } });
  $("#kick").addEventListener("click", () => { ride.y[VZ] -= 0.22; kicked = ride.t; }); $("#settle").addEventListener("click", () => resettle(true));
  $("#setRef").addEventListener("click", () => { ref = { ...s }; dirty = true; }); $("#toRef").addEventListener("click", () => { s = withTest(ref); dirty = true; });
  $("#accuracy").addEventListener("click", () => { const d = $<HTMLDialogElement>("#acc"); if (!d.innerHTML) d.innerHTML = accuracy(); d.showModal(); });
  press("#skin", "s", "paint"); press("#rate", "r", "1"); setPlay(true); setTab("results");
  new ResizeObserver(() => { scene.resize(); drawPlots = true; }).observe($("#stage")); new ResizeObserver(() => { drawPlots = true; }).observe($("#right"));
  const list = await loadIndex();
  labels = Object.fromEntries(list.map((c) => [c.key, c.label]));
  $("#cars").innerHTML = list.map((c) => `<button data-k="${c.key}">${c.label}</button>`).join("");
  if (!labels[s.car]) { s.car = ref.car = list[0].key; }
  addEventListener("hashchange", route); route();
  requestAnimationFrame(loop);
  await choose(s.car);
}
start().catch(fail);
