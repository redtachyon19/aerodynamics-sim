// Design 1. The car is an annotated figure; the pressure graph under it shares its horizontal axis.
import { $, EXPERIMENTS, INFO, LAW, run, tex } from "./wire";
run({ graphs: ["#g0", "#g1", "#g2"], look: { flow: true },
  picker: (lab) => {
    const menu = $("#menu"), b = $("#pick"), open = (on: boolean) => { menu.hidden = !on; b.setAttribute("aria-expanded", `${on}`); };
    menu.innerHTML = `<table><thead><tr><th>Experiment</th><th>What it solves</th><th>You change</th><th>You measure</th></tr></thead><tbody>${EXPERIMENTS.map((e) => `<tr data-e="${e.id}" tabindex="0"><td><b>${e.name}</b>${INFO[e.id].ask}</td><td>${tex(LAW[e.id])}</td><td>${INFO[e.id].change}</td><td>${INFO[e.id].read}</td></tr>`).join("")}</tbody></table>`;
    const go = (e: Event) => { const r = (e.target as HTMLElement).closest<HTMLElement>("[data-e]"); if (r) { lab.pick(r.dataset.e!); open(false); } };
    b.addEventListener("click", () => open(!!menu.hidden)); menu.addEventListener("click", go); menu.addEventListener("keydown", (e) => { if (e.key === "Enter") go(e); });
    addEventListener("keydown", (e) => { if (e.key === "Escape") open(false); }); addEventListener("pointerdown", (e) => { if (!(e.target as HTMLElement).closest(".strip")) open(false); });
    return () => { $("b", b).textContent = lab.exp.name; $("span", b).textContent = INFO[lab.exp.id].ask; menu.querySelectorAll<HTMLElement>("tbody tr").forEach((r) => r.setAttribute("aria-selected", `${r.dataset.e === lab.exp.id}`)); };
  } });
