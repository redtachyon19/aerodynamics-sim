// Everything on the page that is not 3D: live equations, graphs, the explanation, the setup panel and the results.
import { accuracy } from "./accuracy";
import "./dropdown";
import type { DropDown } from "./dropdown";
import type { Figure } from "./figure";
import { $, CARS, COND, describe, fmtN, show, type Curve, type GhostKind, type Graph, type Lab } from "./lab";
import { TRACKS } from "./model/tracks";
import { drawSection } from "./section";
import { wingFlow } from "./sim/aero";
import type { Sol } from "./sim/experiments";
import { rich, tex } from "./sim/math";
import { VAR, hasWing, isF1, range, type NumKey, type Setup } from "./sim/setup";
import { balance, topics, type Live, type Row, type Term } from "./sim/theory";

/* ---------- live equations ---------- */
export function equations(lab: Lab, el: HTMLElement, fig?: Figure) {
  let shape = ""; const cells = new Map<string, HTMLElement>();
  const key = (r: number, t: Term) => `${r}${t.id}`;
  const term = (r: number, t: Term) => `${t.sign ? `<span class="op">${t.sign}</span>` : ""}<button class="term" data-k="${key(r, t)}" data-t="${t.id.replace(/^D(?=[A-Z])/, "")}" data-kind="${t.kind}" title="Show on the car"><span class="sym">${tex(t.sym)}</span><span class="val"></span><span class="nm">${t.name}</span></button>`;
  const hot = (e: Event) => { if (fig) fig.hot = (e.target as HTMLElement).closest<HTMLElement>(".term")?.dataset.t ?? ""; };
  el.addEventListener("pointerover", hot); el.addEventListener("focusin", hot); el.addEventListener("pointerleave", () => { if (fig) fig.hot = ""; }); el.addEventListener("focusout", () => { if (fig) fig.hot = ""; });
  return (l: Live) => {
    const rows: Row[] = balance(lab.exp.id, l), sh = rows.map((r, i) => [r.left, ...r.right].map((t) => i + t.id + t.sign + t.sym + t.name).join() + (r.note ?? "=")).join("|");
    if (sh !== shape) { shape = sh; el.innerHTML = rows.map((r, i) => `<div class="row">${term(i, r.left)}<span class="op">${r.note ?? "="}</span>${r.right.map((t) => term(i, t)).join("")}</div>`).join(""); cells.clear(); el.querySelectorAll<HTMLElement>(".term").forEach((c) => cells.set(c.dataset.k!, c.querySelector(".val")!)); }
    rows.forEach((r, i) => [r.left, ...r.right].forEach((t) => { const v = `${t.dp ? t.N.toFixed(t.dp).replace("-", "−") : fmtN(t.N)} ${t.unit ?? "N"}`, c = cells.get(key(i, t))!; if (c.textContent !== v) c.textContent = v; }));
  };
}

/* ---------- graphs ---------- */
export function graph(el: HTMLElement, g: Graph, o: { color: (k: Curve["kind"]) => string; ink: string; soft: string; grid: string; size?: number; bg: string }) {
  let svg = el.querySelector<SVGSVGElement>("svg.g"); if (!svg) { el.insertAdjacentHTML("beforeend", `<svg class="g"></svg>`); svg = el.querySelector<SVGSVGElement>("svg.g")!; }
  const r = svg.getBoundingClientRect(), w = r.width, h = r.height, fs = o.size ?? 13; if (w < 40 || h < 40) return;
  const L = g.bare ? 4 : 46, R = g.bare ? 4 : 14, T = 10, B = g.bare ? 6 : fs + 26, all = g.curves.flatMap((c) => c.y).filter(Number.isFinite); let [y0, y1] = g.y ?? [Math.min(0, ...all), Math.max(0, ...all)]; if (!g.y) { const p = (y1 - y0 || 1) * 0.08; y0 -= y0 < 0 ? p : 0; y1 += p; }
  let X = (x: number) => L + ((x - g.x[0]) / (g.x[1] - g.x[0])) * (w - L - R);
  if (g.square) { const k = Math.min((w - L - R) / (g.x[1] - g.x[0]), (h - T - B) / (y1 - y0)), m = L + (w - L - R) / 2; X = (x) => m + (x - (g.x[0] + g.x[1]) / 2) * k; }
  const Y = (y: number) => h - B - ((y - y0) / (y1 - y0)) * (h - T - B), tick = (a: number, b: number, n: number) => { const q = (b - a) / n, p = 10 ** Math.floor(Math.log10(q)), s = [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= q)!, z: number[] = []; for (let v = Math.ceil(a / s) * s; v <= b + 1e-9; v += s) z.push(+v.toPrecision(4)); return z; }, num = (v: number) => (Math.abs(v) < 1e-9 ? "0" : `${v}`.replace("-", "−"));
  const out: string[] = [];
  if (!g.bare) {
  for (const v of tick(y0, y1, h < 170 ? 3 : 5)) out.push(`<path d="M${L} ${Y(v)}H${w - R}" stroke="${Math.abs(v) < 1e-9 ? o.soft : o.grid}"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end" fill="${o.soft}" font-size="${fs}">${num(v)}</text>`);
  for (const v of tick(g.x[0], g.x[1], w < 360 ? 4 : 6)) if (X(v) >= L - 1 && X(v) < w - R - fs * 1) out.push(`<path d="M${X(v)} ${h - B}v5" stroke="${o.soft}"/><text x="${X(v)}" y="${h - B + fs + 5}" text-anchor="middle" fill="${o.soft}" font-size="${fs}">${num(v)}</text>`);
  out.push(`<text x="${w - R}" y="${h - 3}" text-anchor="end" fill="${o.soft}" font-size="${fs}">${g.xlab}</text>`);
  }
  const used: [number, number][] = [];
  g.curves.forEach((c, ci) => {
    let d = "", pen = false; const st = Math.max(1, Math.floor(c.x.length / 500)), pts: [number, number][] = [];
    for (let i = 0; i < c.x.length; i += st) { const x = X(c.x[i]), y = Y(c.y[i]); if (!Number.isFinite(y) || y < T - 2 || y > h - B + 2 || x < L - 1 || x > w - R + 1) { pen = false; continue; } d += `${pen ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`; pen = true; pts.push([x, y]); }
    out.push(`<path d="${d}" fill="none" stroke="${o.color(c.kind)}" stroke-width="${c.kind === "ref" ? 1.6 : 2.2}" stroke-linejoin="round" ${c.dash ? `stroke-dasharray="6 4"` : ""}/>`);
    if (c.label && pts.length) { const tw = c.label.length * fs * 0.52; let best: [number, number] | null = null; for (const q of [0.86, 0.72, 0.58, 0.45, 0.3, 0.16, 0.05]) { const p = pts[Math.floor(q * (pts.length - 1))]; for (const off of [-9, fs + 8]) { const x = Math.min(w - R - tw, Math.max(L + 4, p[0] - tw / 2)), y = p[1] + off; if (y < T + fs || y > h - B - 4) continue; if (used.some((u) => Math.abs(u[1] - y) < fs + 4 && Math.abs(u[0] - x) < tw + 20)) continue; const hit = g.curves.some((k, j) => { for (let m = 0; m < k.x.length; m += Math.max(1, Math.floor(k.x.length / 60))) { const kx = X(k.x[m]), ky = Y(k.y[m]); if (kx > x - 3 && kx < x + tw + 3 && ky > y - fs - (j === ci ? 0 : 2) && ky < y + 4) return true; } return false; }); if (!hit) { best = [x, y]; break; } } if (best) break; } if (!best) { const p = pts[Math.floor(0.8 * (pts.length - 1))], x = Math.max(L + 4, p[0] - tw - 10), y = Math.max(T + fs, p[1] - 6); if (!used.some((u) => Math.abs(u[1] - y) < fs + 4 && Math.abs(u[0] - x) < tw + 20)) best = [x, y]; } if (best) { used.push(best); out.push(`<text x="${best[0]}" y="${best[1]}" fill="${o.color(c.kind)}" font-size="${fs}" stroke="${o.bg}" stroke-width="4" paint-order="stroke">${c.label}</text>`); } }
  });
  for (const d of g.dots ?? []) if (Y(d.y) > T - 6) out.push(`${g.bare ? "" : `<path d="M${X(d.x)} ${Y(d.y)}V${h - B}" stroke="${o.soft}" stroke-dasharray="2 3"/>`}<circle cx="${X(d.x)}" cy="${Y(d.y)}" r="5" fill="${o.color(d.kind)}" stroke="${o.bg}" stroke-width="2"/>${d.label ? `<text x="${X(d.x)}" y="${Y(d.y) + (Y(d.y) > h / 2 ? -11 : fs + 9)}" text-anchor="middle" fill="${o.color(d.kind)}" font-size="${fs}">${d.label}</text>` : ""}`);
  const html = out.join(""); if ((svg as any).was !== html) { (svg as any).was = html; svg.setAttribute("viewBox", `0 0 ${w} ${h}`); svg.innerHTML = html; }
}

/* ---------- the setup panel ---------- */
type Group = [string, NumKey[], ("wing" | "track")?];
const TEST: Record<string, Group> = { tunnel: ["Test", ["speed"]], ride: ["Test", ["speed"]], straight: ["Test", ["v0", "length", "openAt"]], corner: ["Test", ["radius"]], follow: ["Test", ["gap", "radius", "length", "openAt"]], lap: ["Test", [], "track"] };
/** The controls of one experiment, grouped by what they belong to. */
const groups = (id: string, car: string): Group[] => [hasWing(car, "rear") ? TEST[id] : [TEST[id][0], TEST[id][1].filter((k) => k !== "openAt"), TEST[id][2]], ...(hasWing(car, "rear") ? [["Wings", hasWing(car, "front") ? ["ff", "rf"] : ["rf"], ["ride", "corner"].includes(id) ? undefined : "wing"] as Group] : []), ["Body", id === "tunnel" ? ["height", "rake"] : ["height", "rake", "mass"]],
  ...(id === "ride" ? [["Springs", ["stiff", "damp"]] as Group] : id === "tunnel" ? [] : [["Engine and tyres", ["power", "mu"]] as Group]), ["Downforce", ["corr"]]];
export function setupPanel(lab: Lab, el: HTMLElement, go: HTMLElement) {
  const pick = (p: string, name: string) => `<div class="pick"><span>${name}</span><drop-down data-p="${p}" label="${name}"></drop-down></div>`;
  const choices = (p: string): string[][] => p === "car" ? Object.entries(CARS) : p === "ghost" ? [["saved", "Saved setup"], ["bare", "Yours, no downforce"]] : p === "track" ? TRACKS.map((t, i) => [`${i}`, t.name])
    : (lab.exp.id === "tunnel" ? [["fixed", "Closed"], ["rear", "Rear open"], ["both", "Both open"]] : [["fixed", "None"], ["rear", "Rear (DRS)"], ["both", "Front and rear (active)"]]).filter(([k]) => k !== "both" || hasWing(lab.s.car, "front"));
  const slider = (k: NumKey) => { const v = range(lab.s.car, k), name = k === "corr" ? "Correction" : k === "rf" && !isF1(lab.s.car) ? "Rear wing angle" : v.label; return `<div class="knob" title="${v.tip}"><label for="k-${k}">${name}</label><span><input type="number" data-n="${k}" min="${v.min}" max="${v.max}" step="${v.step}" aria-label="${v.label}, value"><i>${v.unit}</i></span><input type="range" id="k-${k}" data-n="${k}" min="${v.min}" max="${v.max}" step="${v.step}"></div>`; };
  const fill = () => {
    const id = lab.exp.id;
    el.innerHTML = `<section class="car"><h2>Car</h2>${pick("car", "Your car")}
      ${lab.kindFree ? pick("ghost", "Ghost car") : ""}
      <p class="saved"><span></span><button class="save">Use my setup as the ${lab.other}</button></p></section>`
      + groups(id, lab.s.car).map(([name, ks, extra]) => `<section><h2>${name}</h2>${extra ? pick(extra, extra === "track" ? "Circuit" : "Movable wings") : ""}${ks.map(slider).join("")}</section>`).join("");
    el.querySelectorAll<DropDown>("drop-down").forEach((d) => { d.options = choices(d.dataset.p!); });
  };
  const sync = () => {
    const from = lab.start(lab.exp.id);
    el.querySelectorAll<DropDown>("drop-down").forEach((x) => { const p = x.dataset.p!; x.value = p === "ghost" ? lab.kind : `${lab.s[p as "wing"]}`; });
    el.querySelectorAll<HTMLInputElement>("input").forEach((i) => { const k = i.dataset.n as NumKey, v = range(lab.s.car, k); if (i.type === "number") { if (document.activeElement !== i) i.value = show(k, lab.s[k]).replace("−", "-"); i.classList.toggle("changed", lab.s[k] !== from[k]); } else { i.value = `${lab.s[k]}`; i.style.setProperty("--f", `${((lab.s[k] - v.min) / (v.max - v.min)) * 100}%`); } });
    $(".saved span", el).textContent = lab.kind === "bare" ? "The same car with its downforce switched off." : `${lab.exp.id === "follow" ? "Car ahead" : lab.kindFree ? "Saved" : "Compared with"}: ${describe(lab.saved)}.`;
  };
  go.innerHTML = `<button class="play"></button><button class="again">Restart</button><button class="reset" title="Put every control back to where this experiment starts">Reset</button><button class="kick">Hit a bump</button>`;
  const play = $(".play", go), kick = $(".kick", go);
  play.addEventListener("click", () => { lab.playing = !lab.playing; }); $(".again", go).addEventListener("click", () => lab.restart()); $(".reset", go).addEventListener("click", () => lab.reset()); kick.addEventListener("click", () => lab.kick());
  el.addEventListener("click", (e) => { if ((e.target as HTMLElement).closest(".save")) lab.saveGhost(); });
  el.addEventListener("input", (e) => { const i = e.target as HTMLInputElement, k = i.dataset.n as NumKey | undefined; if (!k || i.value === "" || !Number.isFinite(+i.value)) return; const v = range(lab.s.car, k); lab.set(k, Math.min(v.max, Math.max(v.min, +i.value))); });
  el.addEventListener("focusout", (e) => { if ((e.target as HTMLElement).matches("[type=number]")) sync(); });
  el.addEventListener("change", (e) => { const i = e.target as DropDown, p = i.dataset.p; if (p === "track") { lab.set("track", +i.value); lab.restart(); } else if (p === "wing") lab.set("wing", i.value as Setup["wing"]); else if (p === "ghost") lab.setKind(i.value as GhostKind); else if (p === "car") lab.car(i.value).catch(fail); });
  lab.on((w) => { if (w !== "set") { const typing = el.contains(document.activeElement) && !!document.activeElement!.closest("[data-p=car]"); fill(); if (typing) $("[data-p=car] button", el).focus({ preventScroll: true }); } sync(); });
  return () => { const v = lab.playing ? "Pause" : "Run"; if (play.textContent !== v) play.textContent = v; kick.hidden = lab.exp.id !== "ride"; };
}
export function fail(e: unknown) { const m = $("#msg"); m.hidden = false; m.textContent = e instanceof Error ? e.message : String(e); }
export function trust(b: HTMLElement) { const d = document.createElement("dialog"); d.className = "trust"; d.innerHTML = accuracy(); document.body.append(d); b.addEventListener("click", () => d.showModal()); }

/* ---------- results against the ghost, and any result against any variable ---------- */
export function results(lab: Lab, el: HTMLElement, colors: Parameters<typeof graph>[2]) {
  const axis: Record<string, { x: NumKey; y: string }> = {}; let job: Generator<void> | null = null, wait = 0, curve: { x: number[]; a: number[]; b: number[] } | null = null, dirty = true;
  el.innerHTML = `<div><h2>Results</h2><table><thead><tr><th></th><th>Your car</th><th class="g"></th><th>Difference</th></tr></thead><tbody></tbody></table></div><div class="sweep"><h2><drop-down label="Result to plot"></drop-down> against <drop-down label="Variable to change"></drop-down></h2><div class="graph"></div></div>`;
  const [sy, sx] = el.querySelectorAll<DropDown>("drop-down"), ax = () => (axis[lab.exp.id] ??= { x: lab.exp.x, y: lab.exp.y }), name = () => lab.other;
  const begin = () => { job = sweep(); wait = performance.now() + 150; };
  function* sweep(): Generator<void> {
    const { x: k, y } = ax(), v = range(lab.s.car, k), [P, Q] = lab.sides, w = range(Q.s.car, k), e = lab.exp, step = Math.min(v.step, 1), xs = [...new Set(Array.from({ length: 25 }, (_, i) => Math.round((v.min + ((v.max - v.min) * i) / 24) / step) * step))], a: number[] = [], b: number[] = [], bare = lab.kind === "bare" && lab.kindFree;
    for (const x of xs) {
      const own = bare && k !== "corr" || COND.includes(k), G = own ? { ...Q, s: { ...Q.s, [k]: x } } : Q;
      a.push(e.solve({ ...P, s: { ...P.s, [k]: x } }, COND.includes(k) ? G : Q).m[y]); yield;
      b.push(x < w.min || x > w.max ? NaN : e.solve(k === "corr" && bare ? Q : { ...Q, s: { ...Q.s, [k]: x } }, G).m[y]); yield;                     // no line where the other car was never tested
    }
    curve = { x: xs, a, b }; dirty = true;
  }
  sx.addEventListener("change", () => { ax().x = sx.value as NumKey; curve = null; begin(); }); sy.addEventListener("change", () => { ax().y = sy.value; curve = null; begin(); });
  const f = (v: number, m: Sol["m"] extends never ? never : { dp: number; none?: string }) => (Number.isFinite(v) ? v.toLocaleString("en-GB", { minimumFractionDigits: m.dp, maximumFractionDigits: m.dp }).replace("-", "−") : m.none ?? "none");
  lab.on((why) => {
    const xs = [...new Set(groups(lab.exp.id, lab.s.car).flatMap((g) => g[1]))]; if (why !== "set" && !xs.includes(ax().x)) ax().x = "height";
    if (why !== "set") { curve = null; sy.options = lab.exp.metrics.map((m) => [m.k, m.label]); sx.options = xs.map((k) => [k, VAR[k].label.toLowerCase()]); sy.value = ax().y; sx.value = ax().x; }
    $(".g", el).textContent = name()[0].toUpperCase() + name().slice(1);
    $("tbody", el).innerHTML = lab.exp.metrics.map((m) => { const a = lab.now.m[m.k], b = lab.was.m[m.k], d = a - b, small = !(Math.abs(d) >= 0.5 * 10 ** -m.dp); return `<tr><th scope="row">${m.label}</th><td>${f(a, m)} <i>${Number.isFinite(a) ? m.unit : ""}</i></td><td>${f(b, m)} <i>${Number.isFinite(b) ? m.unit : ""}</i></td><td class="${small || !m.good ? "" : d * m.good > 0 ? "up" : "dn"}">${small ? "same" : `${d > 0 ? "+" : "−"}${f(Math.abs(d), m)}`}</td></tr>`; }).join("");
    begin();
  });
  new ResizeObserver(() => { dirty = true; }).observe(el);
  return () => {
    if (job && performance.now() > wait) { const end = performance.now() + 7; while (job && performance.now() < end) if (job.next().done) job = null; }        // a little at a time, so that sliders stay smooth
    if (!dirty || !curve) return; dirty = false;
    const { x: k, y } = ax(), m = lab.exp.metrics.find((q) => q.k === y)!, v = range(lab.s.car, k), ok = (l: number[]) => { const i = l.map((_, j) => j).filter((j) => Number.isFinite(l[j])); return { x: i.map((j) => curve!.x[j]), y: i.map((j) => l[j]) }; }, a = ok(curve.a), b = ok(curve.b), all = [...a.y, ...b.y], lo = Math.min(...all), hi = Math.max(...all), p = (hi - lo || 1) * 0.1;
    graph($(".graph", el), { id: "sweep", title: "", xlab: all.length ? `${v.label.toLowerCase()}, ${v.unit}` : `never happens for any ${v.label.toLowerCase()} in this range`, ylab: m.unit, x: [v.min, v.max], y: all.length ? [lo - p, hi + p] : [0, 1], curves: [...(a.y.join() === b.y.join() ? [] : [{ ...b, kind: "ref" as const, dash: true, label: name() }]), { ...a, kind: "main", label: "your car" }], dots: Number.isFinite(lab.now.m[y]) ? [{ x: lab.s[k], y: lab.now.m[y], kind: "down" }] : [] }, colors);
  };
}

/* ---------- the explanation ---------- */
export function theory(lab: Lab, el: HTMLElement) {
  let wingWas = "", topic = 0, list: ReturnType<typeof topics> = [], last = 0;
  const fill = () => {
    list = topics(lab.exp, lab.live()); topic = Math.min(topic, list.length - 1); const t = list[topic];
    el.innerHTML = `${list.length > 1 ? `<div class="topics" role="tablist" aria-label="Part of the car">${list.map((x, i) => `<button role="tab" aria-selected="${i === topic}" data-i="${i}">${x.name}</button>`).join("")}</div>` : ""}
      <section class="idea"><h3>The idea</h3>${rich(t.idea)}${t.id === "front" || t.id === "rear" ? `<figure><canvas class="wing"></canvas><figcaption>The wing in section, solved live. Each line on the surface is the pressure there: purple pulls, red pushes.</figcaption></figure>` : ""}</section><section class="deriv"><h3>The derivation</h3><ol>${t.steps.map((s, i) => `<li><h4><span class="no">${i + 1}</span>${s.title}</h4><p>${rich(s.text)}</p><div class="eq">${tex(s.tex, true)}</div><div class="eq now" data-s="${i}"></div></li>`).join("")}</ol></section>
      <section class="race"><h3>On the race track</h3>${rich(t.race)}</section><section class="limits"><h3>What this model leaves out</h3><ul>${t.limits.map((x) => `<li>${rich(x)}</li>`).join("")}</ul></section>`;
    last = 0; wingWas = "";
  };
  el.addEventListener("click", (e) => { const i = (e.target as HTMLElement).closest<HTMLElement>("[data-i]")?.dataset.i; if (i) { topic = +i; fill(); } });
  lab.on((w) => { if (w === "exp") { topic = 0; fill(); } else if (w === "car") { const was = list[topic]?.id; topic = Math.max(0, topics(lab.exp, lab.live()).findIndex((t) => t.id === was)); fill(); } else last = 0; });
  return (l: Live) => {
    const n = performance.now(); if (n - last < 350) return; last = n;
    const cv = el.querySelector<HTMLCanvasElement>(".wing"), id = list[topic].id;
    if (cv) { const w = id as "front" | "rear", trim = w === "front" ? l.s.ff : l.s.rf, open = l.open === "both" || (w === "rear" && l.open === "rear"), k = [l.M.key, trim, open, cv.clientWidth].join(); if (k !== wingWas) { wingWas = k; drawSection(cv, wingFlow(l.M.key, w, trim, open, 70)); } }
    const H = innerHeight; el.querySelectorAll<HTMLElement>(".now").forEach((x) => { const r = x.getBoundingClientRect(); if (r.width && r.top < H + 200 && r.bottom > -200) { const t = list[topic].steps[+x.dataset.s!].now(l), h = t ? tex(t, true) : ""; if (x.dataset.h !== t) { x.dataset.h = t; x.innerHTML = h; } } });
  };
}
