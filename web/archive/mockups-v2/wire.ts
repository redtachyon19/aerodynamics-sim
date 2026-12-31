// Joins a page's empty places to the running experiment. Each design supplies its colours and its own experiment picker.
import "katex/dist/katex.min.css";
import { $, Figure, INFO, LAW, EXPERIMENTS, VAR, KNOBS, cars, equations, graph, knobs, results, rich, start, tex, theory, transport, trust, type Curve, type Lab, type Look } from "./lab";
export { $, EXPERIMENTS, INFO, KNOBS, LAW, VAR, graph, results, rich, tex };
export type { Lab };
const v = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
export const look = (o: Partial<Look> = {}): Look => ({ bg: v("--bg"), ink: v("--ink"), soft: v("--soft"), dark: true, colors: { down: v("--down"), drag: v("--drag"), drive: v("--drive"), weight: v("--weight"), tyre: v("--tyre"), sum: v("--ink") }, ...o });
export const paint = (bg = v("--bg")) => { const c = look().colors; return { color: (k: Curve["kind"]) => (k === "main" ? v("--ink") : k === "ref" ? v("--soft") : c[k]), ink: v("--ink"), soft: v("--soft"), grid: v("--grid"), bg }; };
/** order: which graph goes in which place. picker: draw the experiment picker once, return what marks the chosen one. */
export function run(o: { look?: Partial<Look>; order?: (n: number) => number[]; graphs: string[]; size?: number; picker: (lab: Lab) => () => void; more?: (lab: Lab) => void }) {
  void start((lab) => {
    const fig = new Figure(lab, $("#fig"), look(o.look)), eq = equations(lab, $("#eq"), fig), th = theory(lab, $("#theory")), go = transport(lab, $("#go")), P = paint();
    knobs(lab, $("#knobs")); cars(lab, $<HTMLSelectElement>("#car")); trust($("#trust")); const mark = o.picker(lab); lab.on(() => { mark(); $("#eq").classList.toggle("tun", lab.exp.id === "tunnel"); o.more?.(lab); });
    return (l, dt, slow) => {
      fig.draw(dt, l); go(); if (!slow) return; eq(l); th(l);
      const g = lab.graphs(l), ord = o.order?.(g.length) ?? o.graphs.map((_, i) => i);
      o.graphs.forEach((sel, i) => { const el = $(sel), q = g[ord[i]]; el.hidden = !q; if (!q) return; const h = $("h3", el), t = `${q.title}`; if (h.textContent !== t) h.textContent = t; graph(el, q, { ...P, fig, size: o.size }); });
    };
  });
}
/** A row of buttons, one for each experiment, showing whatever `inside` returns. */
export const tabs = (el: HTMLElement, inside: (id: string, name: string) => string) => (lab: Lab) => {
  el.innerHTML = EXPERIMENTS.map((e) => `<button role="tab" data-e="${e.id}">${inside(e.id, e.name)}</button>`).join("");
  el.addEventListener("click", (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>("[data-e]"); if (b) lab.pick(b.dataset.e!); });
  return () => el.querySelectorAll("[data-e]").forEach((b) => b.setAttribute("aria-selected", `${(b as HTMLElement).dataset.e === lab.exp.id}`));
};
