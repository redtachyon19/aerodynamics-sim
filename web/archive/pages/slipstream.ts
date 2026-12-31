import { CAR } from "../model/constants";
import { SIGMA0, SPREAD, depth, downforceLoss, duel, pressureRatio, sigma, type Rules } from "../model/wake";
import { lesson, n, pen } from "../lesson";
import { css, plot } from "../panels";
import { drawCar } from "./drag";

let d: ReturnType<typeof duel>, gap = 15, R = 80, rules: Rules = "2022";
const free = { cdA: CAR.cdA, clA: CAR.clA };
export const slipstream = lesson({
  id: "slipstream", name: "Slipstream", question: "Why is it easy to catch a car, but hard to stay behind it?", tall: 270, caption: "Seen from above. Blue: air that the front car has slowed down. The deeper the blue, the slower the air.",
  lead: "Every car drags a hole of slow, swirling air behind it. On a straight the hole helps you: that is the <b>slipstream</b>. In a corner it robs you of grip: that is <b>dirty air</b>.",
  state: { gap: 15, radius: 80, straight: 900, rules: "2022", tow: true, drs: false },
  controls: [
    { id: "gap", label: "Gap in the corner", min: 5, max: 60, step: 1, fmt: (v) => `${v} m` },
    { id: "radius", label: "Corner radius", min: 20, max: 200, step: 5, fmt: (v) => `${v} m` },
    { id: "straight", label: "Straight after the corner", min: 300, max: 1800, step: 50, fmt: (v) => `${v} m` },
    { id: "rules", label: "How dirty the air is", options: [["2021", "2021-style"], ["2022", "2022-style"]] },
    { id: "tow", toggle: "Slipstream" }, { id: "drs", toggle: "DRS for the car behind" },
  ],
  plots: ["Gap to the car ahead, along the straight", "What the car behind feels"],
  idea: `<p>A car pulls the air near it along for the ride. Behind it, the air is already moving in the car's direction, so a car that follows meets a <b>weaker headwind</b>. On a straight that means less drag and more speed. Cyclists and geese use the same trick.</p>
    <p>But downforce needs a strong headwind too. The same weak, swirling air makes the following car's wings and floor work badly. In a corner it slides, so its driver has to back off. The gap grows just before the straight, where a small gap matters most.</p>
    <p>Overtaking is the fight between these two effects: lose a little in the corner, win it back on the straight.</p>`,
  steps: [
    { title: "The wake carries the drag", text: "Drag on the car in front is momentum taken from the air. That missing momentum has to be found in the wake, however far back you look. We use a smooth, bell-shaped dip in speed of depth $\\Delta$ and width $\\sigma$, cut in half by the road.",
      tex: String.raw`u = U\left(1-\Delta\,e^{-r^2/2\sigma^2}\right),\qquad \int\rho u(U-u)\,dA = \tfrac12\rho U^2 C_dA`, now: () => String.raw`C_dA = ${n(free.cdA)}\ \text{m}^2\ \Rightarrow\ \text{missing momentum the same at every distance}` },
    { title: "How deep is the hole?", text: "Doing the integral for the bell shape gives an equation for the depth. A wider wake must be shallower, because the total is fixed.",
      tex: String.raw`\pi\sigma^2\left(\Delta-\tfrac12\Delta^2\right) = \tfrac12 C_dA\quad\Rightarrow\quad \Delta = 1-\sqrt{1-\frac{C_dA}{\pi\sigma^2}}`, now: () => String.raw`\text{at } ${n(gap, 0)}\ \text{m}:\ \sigma = ${n(sigma(gap, free.cdA))}\ \text{m},\quad \Delta = ${n(depth(gap, free.cdA), 3)}\quad\text{(air slowed by up to }${n(depth(gap, free.cdA) * 100, 0)}\%)` },
    { title: "How fast it fades", text: "Turbulence spreads the wake in proportion to how strong it still is, $d\\sigma/dx\\propto\\Delta$. Far back $\\Delta\\propto 1/\\sigma^2$, so $\\sigma^2\\,d\\sigma/dx$ is constant and the width grows with the cube root of distance.",
      tex: String.raw`\sigma^3 = \sigma_0^3 + \beta\,C_dA\,x`, now: () => String.raw`\sigma = \left(${n(SIGMA0)}^3 + ${n(SPREAD, 1)}\times${n(free.cdA)}\times${n(gap, 0)}\right)^{1/3} = ${n(sigma(gap, free.cdA))}\ \text{m}` },
    { title: "Less drag on the straight", text: "Average the dynamic pressure $u^2$ over the front of the following car. Its drag drops by the same factor.",
      tex: String.raw`\frac{D_{\text{behind}}}{D_{\text{alone}}} = \frac1A\int\left(1-\Delta e^{-r^2/2\sigma^2}\right)^2 dA`, now: () => { const p = pressureRatio(gap, free.cdA); return String.raw`\text{at } ${n(gap, 0)}\ \text{m}:\ ${n(p)}\quad\text{so } ${n((1 - p) * 100, 0)}\%\ \text{less drag}`; } },
    { title: "Less grip in the corner", text: "The loss $\\lambda$ of downforce fades with distance. It is larger than the slow air alone would cause, because the air is also swirling and arrives at the wrong angle. The corner speed then follows from the grip equation on the Cornering page.",
      tex: String.raw`\frac{m v^2}{R} = \mu\left(mg+\tfrac12\rho\,(1-\lambda)\,C_LA\,v^2\right),\qquad \lambda(x)=\lambda_{10}\left(\frac{\lambda_{20}}{\lambda_{10}}\right)^{(x-10)/10}`, now: () => String.raw`\lambda = ${n(d.loss * 100, 0)}\%\ \Rightarrow\ ${n(d.vFollow * 3.6, 0)}\ \text{km/h behind, against } ${n(d.vLead * 3.6, 0)}\ \text{km/h in front}` },
    { title: "Put it together", text: "Both cars then race down the straight with the equation from the Drag page. The one behind has its drag reduced by the slipstream, which gets stronger as it closes in.",
      tex: String.raw`\frac{d(\text{gap})}{dt} = v_{\text{front}}-v_{\text{behind}}`, now: () => String.raw`\text{gap: } ${n(d.startGap, 0)}\ \text{m leaving the corner},\quad ${n(d.endGap, 0)}\ \text{m at the end}${d.pass > 0 ? String.raw`\ (\text{negative: in front})` : ""}` },
  ],
  race: `<p><b>Slipstreaming.</b> Drivers tuck in behind on the straight, then pull out at the last moment. Pull out too early and the headwind is back. Switch the slipstream off to see how much it was worth.</p>
    <p><b>Dirty air.</b> Flip between the two rule styles. The 2021-style car loses around 45% of its downforce at 10 m, the 2022-style car around 18%. The 2022 rules moved downforce from the wings to the floor and threw the wake up and over the car behind. Teams have since found performance that makes the wake dirtier again.</p>
    <p><b>Tyres.</b> A car sliding in dirty air also overheats its tyres. That is why drivers often drop back two seconds and then attack, instead of sitting right behind.</p>
    <p><b>DRS</b> was introduced to make up for the grip lost in the corner. Try a big dirty-air loss with DRS off, then on.</p>`,
  limits: ["The width and spreading rate of the wake are assumed, so treat the size of the slipstream as a trend.", "The downforce loss follows approximate published values for 10 m and 20 m. Between and beyond them it is a smooth guess.", "The cars never move sideways, defend or brake, so a pass here means the car behind has enough speed to pull alongside.", "DRS is only allowed when the gap leaving the corner is under one second, and removes 12% of drag."],
}, (l) => {
  const { s } = l;
  let t = 0;
  l.on.change = () => {
    gap = s.gap as number; R = s.radius as number; rules = s.rules as Rules;
    d = duel({ gap, radius: R, straight: s.straight as number, rules, tow: s.tow as boolean, drs: s.drs ? 0.12 : 0, ...free });
    const amber = css("--accent"), blue = css("--blue"), xs = Array.from({ length: 60 }, (_, i) => 5 + i * 1.5);
    l.verdict(d.pass > 0 ? `Passes after ${Math.round(d.pass)} m` : `Still ${d.endGap.toFixed(0)} m behind`, d.pass > 0 ? `It arrives ${(d.dv * 3.6).toFixed(0)} km/h faster than the car it passed.` : s.drs && !d.canOpen ? "The gap was over one second, so DRS stayed shut." : d.endGap < d.startGap ? "It gained on the straight, but not enough to pass." : "It gained nothing on this straight.");
    l.readout([["Downforce lost in the corner", `${Math.round(d.loss * 100)}%`], ["Corner speed, front / behind", `${(d.vLead * 3.6).toFixed(0)} / ${(d.vFollow * 3.6).toFixed(0)} km/h`], ["Drag saved at this gap", `${Math.round((1 - pressureRatio(gap, free.cdA)) * 100)}%`], ["Gap leaving the corner", `${d.startGap.toFixed(0)} m`]]);
    plot(l.plots[0], { xlab: "distance down the straight (m)", ylab: "metres", zero: true, series: [{ x: d.x, y: d.gap, color: amber, width: 2.5 }, { x: [0, s.straight as number], y: [0, 0], color: css("--muted"), width: 1 }], vline: d.pass > 0 ? [{ x: d.pass, label: "level", color: css("--good") }] : [] });
    plot(l.plots[1], { xlab: "gap (m)", ylab: "% of clean air", y: [40, 102], series: [{ x: xs, y: xs.map((x) => 100 * pressureRatio(x, free.cdA)), color: blue }, ...(["2021", "2022"] as Rules[]).map((r) => ({ x: xs, y: xs.map((x) => 100 * (1 - downforceLoss(x, r))), color: amber, width: r === rules ? 2.5 : 1.2, dash: r === rules ? [] : [4, 4] }))], dots: [{ x: gap, y: 100 * (1 - d.loss), color: css("--fg") }] });
    t = Math.min(t, d.x.length * 0.02);
  };
  l.on.draw = (dt) => {
    t += dt; if (t > d.x.length * 0.02 + 1) t = 0;
    const i = Math.min(Math.floor(t / 0.02), d.x.length - 1), { g, w, h } = pen(l.figure), y = h / 2, view = Math.max(45, d.startGap + 16), k = w / view, x1 = w - 8 * k * 0.12 - 10, g0 = d.gap[i], x2 = x1 - (g0 + 5.5) * k;
    g.fillStyle = css("--road"); g.fillRect(0, 0, w, h);
    const step = 6; // slow air behind the front car, coloured by how much speed is missing
    for (let px = 0; px < x1 - 5.5 * k; px += step) for (let py = 0; py < h; py += step) {
      const x = (x1 - px) / k - 5.5, r = (py - y) / k, e = depth(x, free.cdA) * Math.exp((-r * r) / (2 * sigma(x, free.cdA) ** 2)), wob = 0.75 + 0.25 * Math.sin(px * 0.09 + py * 0.13 + t * 9) * Math.sin(px * 0.05 - py * 0.07 + t * 6);
      g.globalAlpha = Math.min(0.85, e * 4.5 * wob); g.fillStyle = css("--blue"); g.fillRect(px, py, step, step);
    }
    g.globalAlpha = 1;
    const side = g0 < 3 ? Math.min(1, (3 - g0) / 6) * 2.3 * k : 0;         // pulls out to pass
    drawCar(g, x1, y, 5.5 * k, css("--muted")); drawCar(g, x2 + 5.5 * k, y + side, 5.5 * k, css("--accent"), !!s.drs && d.canOpen && d.x[i] > 120);
    l.hud(`<span><b>Front</b> ${(d.v1[i] * 3.6).toFixed(0)} km/h</span><span><b style="color:var(--accent)">Behind</b> ${(d.v2[i] * 3.6).toFixed(0)} km/h</span><span><b>Gap</b> ${g0.toFixed(0)} m</span>`);
  };
});
