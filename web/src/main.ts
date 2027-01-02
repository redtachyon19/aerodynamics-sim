// The page: one running experiment, drawn as a figure and explained underneath.
import "katex/dist/katex.min.css";
import "./style.css";
import { Figure, PAPER, camsOf } from "./figure";
import { $, Lab, get, listCars, need, type Curve } from "./lab";
import { CP_STOPS } from "./palette";
import type { View } from "./scene";
import { G, RHO } from "./model/constants";
import { EXPERIMENTS } from "./sim/experiments";
import { tex } from "./sim/math";
import { DEFAULT } from "./sim/setup";
import { LAW } from "./sim/theory";
import { equations, fail, graph, results, setupPanel, theory, trust } from "./ui";

const css = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
async function main() {
  await Promise.all([listCars(), need(DEFAULT.car)]);
  const lab = new Lab(), fig = new Figure(lab, $("#fig")), eq = equations(lab, $("#eq"), fig), panel = setupPanel(lab, $("#setup"), $("#go")), C = PAPER.colors;
  const paint = { color: (k: Curve["kind"]) => (k === "main" ? css("--ink") : k === "ref" ? css("--soft") : C[k]), ink: css("--ink"), soft: css("--soft"), grid: css("--grid"), bg: css("--bg"), size: 14 };
  const table = results(lab, $("#results"), paint), words = theory(lab, $("#theory")); trust($("#trust"));

  /* the experiment bar */
  const bar = $("#picker"); bar.innerHTML = EXPERIMENTS.map((e) => `<a href="#/${e.id}" data-e="${e.id}"><b>${e.name}</b>${tex(LAW[e.id])}</a>`).join("");
  const route = () => { const id = location.hash.replace(/^#\/?/, ""); lab.pick(EXPERIMENTS.some((e) => e.id === id) ? id : "tunnel"); };

  /* what the figure shows */
  const cams = $("#cams"), press = (b: Element, on: boolean) => b.setAttribute("aria-pressed", `${on}`);
  const marks = () => {
    cams.querySelectorAll<HTMLElement>("button").forEach((b) => press(b, b.dataset.c === fig.cam)); document.querySelectorAll<HTMLElement>("#skin button").forEach((b) => press(b, (b.dataset.s === "cp") === fig.pressure));
    for (const k of ["air", "arrows", "twin"] as const) $<HTMLInputElement>(`#t-${k}`).checked = fig[k];
    $("#legend").hidden = !fig.pressure; document.querySelectorAll<HTMLElement>("#rate button").forEach((b) => press(b, +b.dataset.r! === lab.rate));
  };
  cams.addEventListener("click", (e) => { const c = (e.target as HTMLElement).closest<HTMLElement>("button")?.dataset.c; if (c) { fig.view(c as View); marks(); } });
  $("#skin").addEventListener("click", (e) => { const s = (e.target as HTMLElement).closest<HTMLElement>("button")?.dataset.s; if (s) { fig.pressure = s === "cp"; marks(); } });
  $("#rate").addEventListener("click", (e) => { const r = (e.target as HTMLElement).closest<HTMLElement>("button")?.dataset.r; if (r) { lab.rate = +r; marks(); } });
  for (const k of ["air", "arrows", "twin"] as const) $<HTMLInputElement>(`#t-${k}`).addEventListener("change", (e) => { fig[k] = (e.target as HTMLInputElement).checked; });
  document.addEventListener("fullscreenchange", () => { const b = $("#full"); b.title = document.fullscreenElement ? "Exit full screen" : "Full screen"; b.setAttribute("aria-label", b.title); });
  $("#full").addEventListener("click", () => { if (document.fullscreenElement) void document.exitFullscreen(); else $("#fig").requestFullscreen().catch(fail); });
  const lo = CP_STOPS[0][0], hi = CP_STOPS[CP_STOPS.length - 1][0]; $("#legend i").style.background = `linear-gradient(90deg,${CP_STOPS.map(([v, c]) => `${c} ${((v - lo) / (hi - lo)) * 100}%`).join(",")})`;

  /* playback */
  const scrub = $<HTMLInputElement>("#scrub"), clock = $("#clock");
  scrub.addEventListener("input", () => { lab.playing = false; lab.t = (+scrub.value / 1000) * lab.length; slow = 1; });

  let slow = 1;
  lab.on((why) => {
    slow = 1; if (why === "set") return;
    const id = lab.exp.id; cams.innerHTML = camsOf(id, lab.s.car).map(([c, n]) => `<button data-c="${c}">${n}</button>`).join(""); if (why === "car") { marks(); return; }
    document.title = `${lab.exp.name}, Aerodynamics Sim`;
    bar.querySelectorAll<HTMLElement>("a").forEach((a) => (a.dataset.e === id ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
    $("#title").textContent = lab.exp.name; $("#eq").classList.toggle("pairs", id === "tunnel");
    $("#airName").textContent = id === "follow" ? "Wake" : "Airflow"; $("#twinBox").hidden = lab.exp.twin !== "ghost"; $("#play").classList.toggle("still", !lab.exp.duration); $("#rate [data-r='3']").hidden = id === "ride"; marks();
  });
  route(); addEventListener("hashchange", route);
  if (import.meta.env.DEV) Object.assign(window, { lab, fig, get });

  let last = 0;
  const frame = (ms: number) => {
    requestAnimationFrame(frame); const dt = Math.min(0.05, (ms - last) / 1000); last = ms;
    lab.step(dt); const l = lab.live(); fig.draw(dt, l); panel(); table();
    slow += dt; if (slow < 0.09) return; slow = 0;                          // numbers and graphs ten times a second; a change shows at once
    eq(l); words(l);
    const T = lab.length; if (T) { scrub.value = `${(1000 * Math.min(lab.t, T)) / T}`; scrub.style.setProperty("--f", `${(100 * Math.min(lab.t, T)) / T}%`); } clock.textContent = lab.exp.id === "tunnel" ? "" : T ? `${Math.min(lab.t, T).toFixed(1)} of ${T.toFixed(1)} s` : `${lab.t.toFixed(1)} s`;
    const kg = (N: number) => `${Math.round(N / G).toLocaleString("en-GB")} kg`, q = 0.5 * RHO * l.V ** 2, fixed: [string, string][] = lab.exp.id === "ride" ? [["Front gap", `${(l.hf * 1e3).toFixed(1)} mm`], ["Rear gap", `${(l.hr * 1e3).toFixed(1)} mm`], ["Downforce", kg(l.Fair)]] : [["Speed", `${lab.s.speed} km/h`], ["Downforce", kg(q * l.a.clA)], ["Drag", kg(q * l.a.cdA)]];
    const h = (lab.exp.frame ? lab.hud : fixed).map(([a, b]) => `<span>${a} <b>${b}</b></span>`).join(""), hud = $("#hud"); if (hud.innerHTML !== h) hud.innerHTML = h;
    const g = lab.graphs(l); ["#g0", "#g1", "#g2"].forEach((q, i) => { const el = $(q), d = g[i]; el.hidden = !d; el.parentElement!.classList.toggle("three", g.length > 2); if (!d) return; const t = $("h3", el); if (t.textContent !== d.title) t.textContent = d.title; graph(el, d, paint); });
  };
  requestAnimationFrame(frame); $("#msg").hidden = true;
}
main().catch(fail);
