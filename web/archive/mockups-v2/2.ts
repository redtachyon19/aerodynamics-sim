// Design 2. Set like a paper: the derivation on the left, the experiment it describes on the right.
import { $, INFO, LAW, run, tabs, tex } from "./wire";
run({ graphs: ["#g0", "#g1"], size: 14, look: { dark: false, size: 16 }, picker: tabs($("#picker"), (id, n) => `<b>${n}</b>${tex(LAW[id])}`),
  more: (lab) => { const i = INFO[lab.exp.id]; $("#ask").textContent = i.ask; $("#vars").innerHTML = `<b>You change:</b> ${i.change.toLowerCase()}. <b>You measure:</b> ${i.read.toLowerCase()}.`; } });
