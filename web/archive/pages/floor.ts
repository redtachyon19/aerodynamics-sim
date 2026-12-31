import { G, RHO } from "../model/constants";
import { FLOOR, floorFlow, type Floor, type FloorFlow } from "../model/venturi";
import { arrow, cpColor, lesson, n, pen } from "../lesson";
import { css, plot } from "../panels";

let f: Floor = FLOOR, r: FloorFlow, slope = 0, V = 70, cAero = 0, tau = 0.03;
const WN = 2 * Math.PI * 5;                                       // rad/s: a 5 Hz bounce, a typical order for a stiff race car
export const floor = lesson({
  id: "floor", name: "Underbody", question: "How can a flat floor suck a car down?", tall: 360, caption: "Side view of the floor, with the front on the left. The height is stretched. Blue: suction. Longer arrows: harder pull.",
  lead: "The floor and the road form a tunnel that narrows, then widens. Air rushing through it drops in pressure and pulls the car down, with far less drag than a wing.",
  state: { h: 45, roof: 30, angle: 7, leak: 50, speed: 250 },
  controls: [
    { id: "h", label: "Ride height", min: 10, max: 150, step: 1, fmt: (v) => `${v} mm` },
    { id: "roof", label: "Floor tunnel depth", min: 0, max: 80, step: 5, fmt: (v) => (v ? `${v} mm` : "flat floor") },
    { id: "angle", label: "Diffuser angle", min: 0, max: 14, step: 0.5, fmt: (v) => `${v}°` },
    { id: "leak", label: "Air leaking in at the edges", min: 0, max: 100, step: 5, fmt: (v) => `${v}%` },
    { id: "speed", label: "Speed", min: 50, max: 350, step: 5, fmt: (v) => `${v} km/h` },
  ],
  plots: ["Pressure under the car", "Downforce against ride height"],
  idea: `<p>Put your thumb over the end of a hose and the water speeds up. The same amount has to get through a smaller gap. Air under a car does the same: the floor is close to the road, so the air must hurry, and <b>faster air has lower pressure</b>. Normal air pressure above the car then presses it onto the road.</p>
    <p>The upward ramp at the back, the <b>diffuser</b>, is what drives it all. It lets the air slow down gently and return to normal pressure as it leaves. The lowest pressure is therefore not at the diffuser but just ahead of it, under the middle of the car. A bigger ramp pulls more air through the whole floor.</p>
    <p>Lowering the car makes the gap tighter and the suction stronger, up to a point. Too low, and the slow layer of air stuck to the floor can no longer follow the ramp. It breaks away, the diffuser stops working and <b>downforce drops just as the car gets closest to the road</b>.</p>`,
  steps: [
    { title: "The same air must get through", text: "Mass is conserved. The flow $Q$ through any slice is speed times width times gap. The slow layer on the floor blocks a thickness $\\delta^*$ of the gap. Air also leaks in at the edges because the pressure inside is lower.",
      tex: String.raw`Q = u\,w\,(h-\delta^*),\qquad \frac{dQ}{dx} = 2\,C_d\,h_{\text{edge}}\,U\sqrt{-C_p}`,
      now: () => { const i = tight(); return String.raw`Q = ${n(r.u[i] * V, 1)}\times${n(f.width)}\times(${n(r.h[i], 3)}-${n(r.disp[i], 3)}) = ${n(r.mass[i] / RHO)}\ \text{m}^3/\text{s at the throat}`; } },
    { title: "Fast air, low pressure", text: "Bernoulli's equation again. The pressure where the air leaves is set by the air behind the car, $C_{p,b}$. Going backwards from the exit to the throat, the area ratio alone tells you how strong the suction is.",
      tex: String.raw`C_p = 1-\left(\frac{u}{U}\right)^2,\qquad \text{without friction or leaks: } C_{p,\text{throat}} = 1-(1-C_{p,b})\left(\frac{h_{\text{exit}}}{h_{\text{throat}}}\right)^2`,
      now: () => { const i = tight(), e = r.h[r.h.length - 1], id = 1 - (1 - f.base) * (e / (f.h + f.roof)) ** 2; return String.raw`C_{p,\text{throat}}:\ \text{ideal } ${n(id)},\quad\text{with friction and leaks } ${n(r.cp[i])}`; } },
    { title: "Add up the suction", text: "Downforce is the missing pressure times the floor area, added up from front to back.",
      tex: String.raw`F = \tfrac12\rho U^2\,w\int_0^L (-C_p)\,dx`,
      now: () => String.raw`F = \tfrac12\times1.225\times${n(V, 1)}^2\times${n(r.clA)}\ \text{m}^2 = ${n(r.force, 0)}\ \text{N} = ${n(r.force / G, 0)}\ \text{kg}` },
    { title: "When the diffuser stalls", text: "In the diffuser the air slows, so the slow layer thickens. The app solves the layer and the channel together, because a thicker layer also narrows the channel. When the shape factor $H$ reaches 2.4, the flow leaves the floor.",
      tex: String.raw`\frac{1}{u}\frac{du}{dx} = \frac{1}{Q}\frac{dQ}{dx} - \frac{1}{h-\delta^*}\left(\frac{dh}{dx}-\frac{d\delta^*}{dx}\right),\qquad \delta^* = H\theta`,
      now: () => (r.sep < 0 ? String.raw`\text{attached all the way: the ramp opens the gap } ${n(r.h[r.h.length - 1] / (f.h + f.roof))}\ \text{times}` : String.raw`\text{breaks away } ${n(r.x[r.sep])}\ \text{m from the front, of } ${n(f.length, 1)}\ \text{m}`) },
    { title: "Downforce acts like a spring", text: "Move the car down slightly and downforce changes. The slope of the curve is a stiffness. If downforce rises as the car drops, it fights the springs. If it falls as the car drops, it helps them.",
      tex: String.raw`k_{\text{air}} = \frac{dF}{dh}`,
      now: () => String.raw`\frac{dF}{dh} = ${n(slope / 1e6, 2)}\ \text{MN/m}\quad(${slope < 0 ? String.raw`\text{lower means more downforce}` : String.raw`\text{lower means less downforce}`})` },
    { title: "Why some cars bounce: porpoising", text: "Air under the car takes a moment $\\tau$ to react, about the time it needs to travel along the floor. A force that arrives late does work on a bouncing car. For a bounce of angular frequency $\\omega$ it acts like a damper of strength $c_{\\text{air}}$. Below the stall height $dF/dh>0$, so $c_{\\text{air}}$ is <b>negative</b>. The air then feeds energy into every bounce.",
      tex: String.raw`\tau\dot F + F = F(h)\quad\Rightarrow\quad c_{\text{air}} = -\frac{dF}{dh}\,\frac{\tau}{1+\omega^2\tau^2}`,
      now: () => String.raw`c_{\text{air}} = ${n(cAero / 1000, 1)}\ \text{kN s/m}\quad\text{for a 5 Hz bounce, }\tau = ${n(tau * 1000, 0)}\ \text{ms}\quad(${cAero < 0 ? String.raw`\text{feeds the bounce}` : String.raw`\text{calms the bounce}`})` },
  ],
  race: `<p><b>Ground-effect cars.</b> From 2022 to 2025, F1 floors had deep tunnels shaped like this one. Set the tunnel depth to zero for the flat floor used before that. Floors are popular because they give downforce for little drag, and because they are less upset by the messy air behind another car than wings are.</p>
    <p><b>Sealing the edges.</b> Drag the leak slider down to zero. Early ground-effect cars did this with sliding skirts that touched the road. Modern cars roll up vortices along the floor edge that act as a curtain of air.</p>
    <p><b>Rake.</b> Running the rear of the car higher than the front turns the entire floor into one long diffuser.</p>
    <p><b>Porpoising.</b> At high speed downforce pushes the car down until the floor stalls. Downforce vanishes, the springs lift the car, the flow reattaches, and it is sucked down again. Lower the ride height past the peak of the curve and watch the last equation change sign. You can feel the same balance with a full car model under <b>Car → On track</b>.</p>`,
  limits: ["The flow only varies from front to back. Real floors have strong sideways flow and edge vortices.", "Downforce here is an optimistic upper value. The full 3D tunnel on the Car page gives much less, partly because its grid is too coarse for the floor.", "Friction on the road is ignored, and the air behind the car is given a fixed pressure of $C_{p,b}=-0.15$.", "The bounce frequency (5 Hz) and the delay (0.6 of the floor's length) are assumed."],
}, (l) => {
  const { s } = l;
  let t = 0, hs: number[] = [], curve: number[] = [], key = "";
  l.on.change = () => {
    V = (s.speed as number) / 3.6;
    f = { ...FLOOR, h: (s.h as number) / 1e3, roof: (s.roof as number) / 1e3, angle: s.angle as number, leak: (s.leak as number) / 100, speed: V };
    r = floorFlow(f); tau = (0.6 * f.length) / V;
    slope = (floorFlow({ ...f, h: f.h + 0.002 }).force - floorFlow({ ...f, h: Math.max(0.005, f.h - 0.002) }).force) / 0.004;
    cAero = (-slope * tau) / (1 + (WN * tau) ** 2);
    const k = [s.roof, s.angle, s.leak, s.speed].join();
    if (k !== key) { key = k; hs = [10, 14, 18, 22, 26, 30, 34, 38, 42, 47, 53, 60, 70, 82, 98, 120, 150]; curve = hs.map((h) => floorFlow({ ...f, h: h / 1e3 }, true, 161).force / G); }
    const best = curve.indexOf(Math.max(...curve)), low = (s.h as number) < hs[best] - 2;
    l.verdict(r.sep >= 0 ? "The diffuser has stalled" : "The floor is working", r.sep >= 0 ? (low ? `The car is too low. Raising it to about ${hs[best]} mm would give more downforce.` : "The ramp is too steep for this gap. Air breaks away before the exit.") : `Best ride height for this floor: about ${hs[best]} mm.`);
    l.readout([["Downforce", `${Math.round(r.force / G)} kg`], ["Fastest air under the floor", `${(Math.max(...r.u) * V * 3.6).toFixed(0)} km/h`], ["Lowest pressure", `Cp ${Math.min(...r.cp).toFixed(1)}`], ["Air through the floor", `${(r.mass[r.mass.length - 1]).toFixed(1)} kg/s`]]);
    const amber = css("--accent");
    plot(l.plots[0], { xlab: "distance from the front of the floor (m)", ylab: "Cp (down = suction)", zero: true, series: [{ x: r.x, y: r.cp, color: amber, width: 2.5 }], vline: r.sep >= 0 ? [{ x: r.x[r.sep], label: "breaks away", color: css("--bad") }] : [] });
    plot(l.plots[1], { xlab: "ride height (mm)", ylab: "kg", zero: true, series: [{ x: hs, y: curve, color: amber, width: 2.5 }], dots: [{ x: s.h as number, y: r.force / G, color: css("--fg") }] });
  };
  l.on.draw = (dt) => {
    t += dt;
    const { g, w, h } = pen(l.figure), L = f.length, k = (w - 60) / L, ky = Math.min(h * 0.5 / Math.max(...r.h), k * 6), base = h - 34, X = (x: number) => 30 + x * k, Y = (y: number) => base - y * ky, m = r.x.length;
    for (let i = 0; i < m - 1; i += 2) { g.fillStyle = cpColor(r.cp[i], 6); g.fillRect(X(r.x[i]), Y(r.h[i]), 2 * k * r.x[1] + 1, r.h[i] * ky); }
    if (r.sep >= 0) { // dead air above the detached jet
      const y0 = r.h[r.sep] - r.disp[r.sep];
      g.fillStyle = css("--dead"); g.beginPath(); g.moveTo(X(r.x[r.sep]), Y(r.h[r.sep])); for (let i = r.sep; i < m; i++) g.lineTo(X(r.x[i]), Y(r.h[i])); g.lineTo(X(L), Y(y0)); g.lineTo(X(r.x[r.sep]), Y(y0)); g.fill();
      g.fillStyle = css("--fg"); g.textAlign = "right"; g.fillText("stalled air", X(L) - 8, Y((r.h[m - 1] + y0) / 2) + 4);
    }
    g.fillStyle = css("--fg");
    for (let q = 0; q < 9; q++) { // tracers: position follows the integral of dx/u
      const T = [0]; for (let i = 1; i < m; i += 1) T.push(T[i - 1] + r.x[1] / r.u[i]);
      for (let z = (t * 0.7 + q * 0.13) % 0.42; z < T[m - 1]; z += 0.42) { let i = 1; while (T[i] < z) i++; const top = (r.sep >= 0 && i > r.sep ? r.h[r.sep] : r.h[i]) - r.disp[i]; g.beginPath(); g.arc(X(r.x[i]), Y((top * (q + 0.5)) / 9), 1.8, 0, 7); g.fill(); }
    }
    g.fillStyle = css("--road"); g.fillRect(0, base, w, h);
    g.beginPath(); g.moveTo(X(0), Y(r.h[0])); r.x.forEach((x, i) => g.lineTo(X(x), Y(r.h[i]))); g.lineTo(X(L), 34); g.lineTo(X(0) + 30, 34); g.closePath(); g.fillStyle = css("--card"); g.fill(); g.strokeStyle = css("--line"); g.lineWidth = 1.5; g.stroke();
    for (let i = 20; i < m; i += 45) { const a = Math.min(Y(r.h[i]) - 60, Math.max(0, -r.cp[i] * 16)); arrow(g, X(r.x[i]), Y(r.h[i]) - 6 - a, 0, a, css("--accent"), 4); }
  };
});
function tight() { return r.cp.indexOf(Math.min(...r.cp)); }
