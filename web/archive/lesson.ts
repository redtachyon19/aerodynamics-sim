// A physics page: a live figure with controls, then the idea in words, then the maths with the current numbers put in.
import katex from "katex";
import "katex/dist/katex.min.css";
import { css } from "./panels";

export type Val = number | string | boolean;
export type State = Record<string, Val>;
export type Control =
  | { id: string; label: string; min: number; max: number; step: number; fmt: (v: number) => string; when?: (s: State) => boolean }
  | { id: string; label: string; options: [string, string][]; when?: (s: State) => boolean }
  | { id: string; toggle: string; when?: (s: State) => boolean };
export interface Step { title: string; text: string; tex: string; now?: () => string }
export interface Spec {
  id: string; name: string; question: string; lead: string; state: State; controls: Control[]; tall?: number; caption: string;
  plots?: string[]; idea: string; steps: Step[]; race: string; limits: string[];
}
export interface Live {
  s: State; figure: HTMLCanvasElement; plots: HTMLCanvasElement[]; readout: (rows: [string, string][]) => void; verdict: (title: string, text: string) => void; hud: (html: string) => void;
  sync: () => void; live?: () => void; on: { change?: (id: string) => void; draw?: (dt: number) => void };
}
export interface Page { id: string; name: string; el: HTMLElement; frame: (dt: number) => void; refresh: () => void }

export const tex = (t: string, display = false) => katex.renderToString(t, { displayMode: display, throwOnError: false });
/** Text with $formulas$ in it. */
export const rich = (h: string) => h.replace(/\$([^$]+)\$/g, (_, t) => tex(t));
/** Number for use inside a formula. */
export const n = (v: number, d = 2) => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString("en-GB").replace(/,/g, "{,}") : v.toFixed(d));

export function pen(cv: HTMLCanvasElement) {
  const w = cv.clientWidth, h = cv.clientHeight, d = Math.min(devicePixelRatio, 2);
  if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); }
  const g = cv.getContext("2d")!;
  g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h); g.font = "13px 'Avenir Next', system-ui, sans-serif"; g.lineJoin = "round";
  return { g, w, h };
}
export function arrow(g: CanvasRenderingContext2D, x: number, y: number, dx: number, dy: number, color: string, width = 4) {
  const L = Math.hypot(dx, dy);
  if (L < 2) return;
  const ux = dx / L, uy = dy / L, hd = Math.min(12, L * 0.6);
  g.strokeStyle = g.fillStyle = color; g.lineWidth = width; g.setLineDash([]);
  g.beginPath(); g.moveTo(x, y); g.lineTo(x + dx - ux * hd * 0.8, y + dy - uy * hd * 0.8); g.stroke();
  g.beginPath(); g.moveTo(x + dx, y + dy); g.lineTo(x + dx - ux * hd - uy * hd * 0.55, y + dy - uy * hd + ux * hd * 0.55); g.lineTo(x + dx - ux * hd + uy * hd * 0.55, y + dy - uy * hd - ux * hd * 0.55); g.fill();
}
/** Blue for suction, amber for pressure above ambient. */
export function cpColor(cp: number, lo = 2): string {
  const t = Math.max(-1, Math.min(1, cp < 0 ? cp / lo : cp)), a = Math.sqrt(Math.abs(t));
  return `color-mix(in oklab, ${t < 0 ? "#2b7cff" : "#ff8a1f"} ${Math.round(a * 100)}%, ${css("--grid")})`;
}

export function lesson(spec: Spec, setup: (l: Live) => void): Page {
  const el = document.createElement("article");
  el.className = "lesson"; el.id = `page-${spec.id}`; el.hidden = true;
  const s = { ...spec.state };
  const control = (c: Control) => "min" in c
    ? `<div class="ctl" data-c="${c.id}"><label>${c.label}<output></output><input type="range" min="${c.min}" max="${c.max}" step="${c.step}"></label></div>`
    : "options" in c ? `<div class="ctl pick" data-c="${c.id}"><span>${c.label}</span><div class="seg" role="group" aria-label="${c.label}">${c.options.map(([v, t]) => `<button data-v="${v}">${t}</button>`).join("")}</div></div>`
    : `<div class="ctl pick" data-c="${c.id}"><button class="tog">${c.toggle}</button></div>`;
  el.innerHTML = `<header><h2>${spec.question}</h2><p>${rich(spec.lead)}</p></header>
    <div class="lab"><div class="fig"><div class="view"><p class="hud"></p><canvas class="main" style="height:${spec.tall ?? 340}px"></canvas><p class="cap">${rich(spec.caption)}</p></div><div class="plots">${(spec.plots ?? []).map((t) => `<figure><figcaption>${t}</figcaption><canvas></canvas></figure>`).join("")}</div></div>
    <div class="side"><div class="verdict" role="status"></div><div class="knobs">${spec.controls.map(control).join("")}</div><dl class="read"></dl></div></div>
    <div class="read-on"><section class="idea"><h3>The idea</h3>${rich(spec.idea)}</section>
    <section class="maths"><h3>The maths</h3><p class="note">Each step gives the general equation. Under it is the same equation with the numbers from your settings above.</p><ol>${spec.steps.map((q) => `<li><h4>${q.title}</h4><p>${rich(q.text)}</p><div class="eq">${tex(q.tex, true)}</div>${q.now ? `<div class="eq now"></div>` : ""}</li>`).join("")}</ol></section>
    <section class="race"><h3>On the race track</h3>${rich(spec.race)}</section>
    <section class="limits"><h3>What this model leaves out</h3><ul>${spec.limits.map((t) => `<li>${rich(t)}</li>`).join("")}</ul></section></div>`;
  const q = <T extends HTMLElement = HTMLElement>(sel: string) => el.querySelector<T>(sel)!;
  const nows = [...el.querySelectorAll<HTMLElement>("li")].filter((li) => li.querySelector(".eq")).map((li) => li.querySelector<HTMLElement>(".now"));
  let stale = true, changed = "";
  const sync = () => {
    for (const c of spec.controls) {
      const b = q(`[data-c="${c.id}"]`);
      b.hidden = !!c.when && !c.when(s);
      if ("min" in c) { const i = b.querySelector("input")!; i.value = `${s[c.id]}`; b.querySelector("output")!.textContent = c.fmt(s[c.id] as number); }
      else if ("options" in c) b.querySelectorAll<HTMLElement>("button").forEach((x) => x.setAttribute("aria-pressed", `${x.dataset.v === s[c.id]}`));
      else b.querySelector("button")!.setAttribute("aria-pressed", `${s[c.id]}`);
    }
    stale = true;
  };
  const live: Live = {
    s, figure: q<HTMLCanvasElement>("canvas.main"), plots: [...el.querySelectorAll<HTMLCanvasElement>("figure canvas")], sync, on: {},
    readout: (rows) => { q(".read").innerHTML = rows.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join(""); },
    hud: (h) => { if (q(".hud").innerHTML !== h) q(".hud").innerHTML = h; },
    verdict: (a, b) => { const h = `<b>${a}</b><span>${b}</span>`; if (q(".verdict").innerHTML !== h) q(".verdict").innerHTML = h; },
  };
  for (const c of spec.controls) {
    const b = q(`[data-c="${c.id}"]`), set = (v: Val) => { s[c.id] = v; live.on.change?.(c.id); sync();  };
    if ("min" in c) b.querySelector("input")!.addEventListener("input", (e) => set(+(e.target as HTMLInputElement).value));
    else if ("options" in c) b.addEventListener("click", (e) => { const v = (e.target as HTMLElement).dataset.v; if (v) set(v); });
    else b.addEventListener("click", () => set(!s[c.id]));
  }
  setup(live); sync();
  /** Refill the formulas with current numbers, for pages whose numbers change by themselves. */
  const fill = () => spec.steps.forEach((t, i) => { if (t.now && nows[i]) nows[i]!.innerHTML = tex(t.now(), true); });
  live.live = fill;
  let built = false;
  return {
    id: spec.id, name: spec.name, el, refresh: () => { stale = true; },
    frame: (dt) => {
      if (!built) { built = true; new ResizeObserver(() => { stale = true; }).observe(live.figure); }
      if (stale) { stale = false; const id = changed; changed = ""; live.on.change?.(id); fill(); }
      live.on.draw?.(dt);
    },
  };
}
