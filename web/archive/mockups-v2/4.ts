// Design 4. Laid out like simulation software: test matrix, setup, view, force table, plots.
import { $, EXPERIMENTS, INFO, LAW, results, run, tex } from "./wire";
run({ graphs: ["#g0", "#g1"], look: { bg: "#171a1c", flow: true },
  picker: (lab) => {
    const el = $("#runs"), row = (h: string, f: (id: string) => string) => `<tr><th>${h}</th>${EXPERIMENTS.map((e) => `<td data-e="${e.id}">${f(e.id)}</td>`).join("")}</tr>`, name = (id: string) => EXPERIMENTS.find((e) => e.id === id)!.name;
    el.innerHTML = `<table><thead>${row("Experiment", (id) => `<button>${name(id)}</button>`)}</thead><tbody>${row("Solves", (id) => tex(LAW[id]))}${row("You change", (id) => INFO[id].change)}${row("You measure", (id) => INFO[id].read)}</tbody></table>`;
    el.addEventListener("click", (e) => { const c = (e.target as HTMLElement).closest<HTMLElement>("[data-e]"); if (c) lab.pick(c.dataset.e!); });
    return () => el.querySelectorAll<HTMLElement>("[data-e]").forEach((c) => c.classList.toggle("on", c.dataset.e === lab.exp.id));
  },
  more: (lab) => { $("#res").innerHTML = results(lab, 5).map((r) => `<tr><td>${r.label}</td><td>${r.value} ${r.unit}</td></tr>`).join(""); } });
