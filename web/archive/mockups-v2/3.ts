// Design 3. The governing equation is the headline, and every term in it is an arrow on the car.
import { $, INFO, LAW, run, tabs, tex } from "./wire";
run({ graphs: ["#g0", "#g1"], look: { dark: false, livery: true, size: 16 }, picker: tabs($("#picker"), (id, n) => `<b>${n}</b>${tex(LAW[id])}`), more: (lab) => { $("#ask").textContent = INFO[lab.exp.id].ask; } });
