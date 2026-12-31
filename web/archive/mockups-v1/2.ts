import { $, DEFAULT, Stage, lapTime, loop, need, options, signed, solve, type Setup } from "./core";
type N = "height" | "rake" | "ff" | "rf" | "mass";
const ROWS: [N, string, string, number, number, number][] = [["height", "Ride height", "mm", 45, 135, 5], ["rake", "Rear higher by", "mm", 0, 30, 5], ["ff", "Front wing angle", "degrees", -15, 15, 1], ["rf", "Rear wing angle", "degrees", -20, 15, 1], ["mass", "Mass", "kg", 600, 1100, 10]];
const RES: [string, string, 1 | -1, number, (r: Record<string, number>) => number][] = [["Lap time", "", -1, 3, (r) => r.time], ["Top speed", "km/h", 1, 0, (r) => r.top], ["Slowest corner", "km/h", 1, 1, (r) => r.slow], ["Downforce at 250", "kg", 1, 0, (r) => r.down], ["Drag at 250", "kg", -1, 0, (r) => r.drag]];
let track = 0, sel = 2;
const runs: { name: string; s: Setup }[] = [{ name: "As built", s: { ...DEFAULT } }, { name: "More rear wing", s: { ...DEFAULT, rf: 12 } }, { name: "Rear wing, DRS", s: { ...DEFAULT, rf: 12, wing: "rear" } }, { name: "Lower car", s: { ...DEFAULT, rf: 12, wing: "rear", height: 45 } }];
const st = new Stage($<HTMLCanvasElement>("#view"), "#fbfcfd", { shadow: 0.16 }); st.look([1.7, 1.6, 9], [1.7, 0.52, 0], 7.6);
const wings: [string, string][] = [["fixed", "Stay put"], ["rear", "Rear opens"], ["both", "Both open"]];
function table() {
  const r = runs.map(({ s }) => ({ ...solve("tunnel", { ...s, wing: "fixed" }).m, ...solve("lap", { ...s, track }).m })), c = (i: number) => (i === sel ? "on" : ""), m = (i: number, same: boolean, t: string) => (i && !same ? `<mark>${t}</mark>` : `<span>${t}</span>`), b = runs[0].s;
  const cells = (f: (i: number) => string) => runs.map((_, i) => `<td class="${c(i)}" data-i="${i}">${f(i)}</td>`).join("");
  $("#t").innerHTML = `<thead><tr><th></th>${runs.map((q, i) => `<td class="${c(i)}" data-i="${i}"><input value="${q.name}" aria-label="Name of run ${i + 1}" data-n="${i}"></td>`).join("")}</tr></thead><tbody><tr class="sec"><th>Setup</th>${cells(() => "")}</tr>`
    + ROWS.map(([k, l, u, , , st]) => `<tr><th>${l}<small>${u}</small></th>${cells((i) => `<div class="v">${m(i, runs[i].s[k] === b[k], `${runs[i].s[k]}`)}${i === sel ? `<button data-k="${k}" data-d="${-st}" aria-label="Less">−</button><button data-k="${k}" data-d="${st}" aria-label="More">+</button>` : ""}</div>`)}</tr>`).join("")
    + `<tr><th>Wings on straights</th>${cells((i) => `<div class="v">${i === sel ? `<select data-w>${options(wings, runs[i].s.wing)}</select>` : m(i, runs[i].s.wing === b.wing, wings.find((w) => w[0] === runs[i].s.wing)![1])}</div>`)}</tr><tr class="sec"><th>Result</th>${cells(() => "")}</tr>`
    + RES.map(([l, u, good, dp, f]) => { const v = r.map((q) => f(q)), top = good > 0 ? Math.max(...v) : Math.min(...v); return `<tr class="res"><th>${l}<small>${u}</small></th>${cells((i) => `<span class="${v[i] === top && runs.length > 1 ? "best" : ""}">${l === "Lap time" ? lapTime(v[i], 3) : v[i].toFixed(dp)}</span>${i ? `<i>${signed(v[i] - v[0], dp)}</i>` : ""}`)}</tr>`; }).join("")
    + `<tr class="last"><th></th>${cells((i) => (i ? `<button class="del" data-del="${i}">Remove</button>` : ""))}</tr></tbody>`;
  $<HTMLButtonElement>("#add").disabled = runs.length > 4;
}
$("#t").addEventListener("click", (e) => {
  const t = e.target as HTMLElement, b = t.closest<HTMLElement>("button"), i = t.closest<HTMLElement>("td")?.dataset.i;
  if (b?.dataset.del) { runs.splice(+b.dataset.del, 1); sel = Math.min(sel, runs.length - 1); }
  else if (b?.dataset.k) { const R = ROWS.find((q) => q[0] === b.dataset.k)!, s = runs[sel].s; s[R[0]] = Math.min(R[4], Math.max(R[3], s[R[0]] + +b.dataset.d!)); }
  else if (t.tagName === "SELECT" || i === undefined || +i === sel) return; else sel = +i;
  table();
});
$("#t").addEventListener("change", (e) => { const t = e.target as HTMLInputElement; if (t.dataset.n) runs[+t.dataset.n].name = t.value; else { runs[sel].s.wing = t.value as Setup["wing"]; table(); } });
$("#track").addEventListener("change", (e) => { track = +(e.target as HTMLSelectElement).value; table(); });
$("#add").addEventListener("click", () => { runs.push({ name: `Run ${runs.length + 1}`, s: { ...runs[sel].s } }); sel = runs.length - 1; table(); });
await need("2022"); table(); loop((dt) => st.draw(dt, runs[sel].s, 0, {}, true));
