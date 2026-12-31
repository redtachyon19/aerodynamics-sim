import { CAR, G, RHO } from "../model/constants";
import { resist, run, topSpeed, type StraightCar } from "../model/straight";
import { arrow, lesson, n, pen } from "../lesson";
import { css, plot } from "../panels";

let c: StraightCar, open: StraightCar, vt = 90, vo = 95, a: ReturnType<typeof run>, b: ReturnType<typeof run>, ahead = 0;
export const drag = lesson({
  id: "drag", name: "Drag and DRS", question: "What stops a 1,000 horsepower car going faster?", tall: 250, caption: "Red arrows show drag. The cars are drawn much larger than the straight.",
  lead: "Air does. Two identical cars leave the same corner. One flattens its wings part way down the straight. Watch how much a little less drag is worth.",
  state: { power: 740, cda: 1.35, cut: 12, v0: 120, length: 1000, open: 150 },
  controls: [
    { id: "power", label: "Engine power", min: 300, max: 1000, step: 10, fmt: (v) => `${v} kW (${Math.round(v * 1.341)} hp)` },
    { id: "cda", label: "Drag area CdA, wings closed", min: 0.6, max: 2, step: 0.05, fmt: (v) => `${v.toFixed(2)} m²` },
    { id: "cut", label: "Drag removed by opening", min: 0, max: 40, step: 1, fmt: (v) => `${v}%` },
    { id: "v0", label: "Speed leaving the corner", min: 60, max: 250, step: 5, fmt: (v) => `${v} km/h` },
    { id: "length", label: "Length of the straight", min: 300, max: 2000, step: 50, fmt: (v) => `${v} m` },
    { id: "open", label: "Wing opens after", min: 0, max: 800, step: 10, fmt: (v) => `${v} m` },
  ],
  plots: ["Speed along the straight", "Power needed against speed"],
  idea: `<p>To move forwards, a car shoves air out of the way and leaves a churning wake behind it. All that stirred-up air carries energy, and the engine paid for it. That is drag.</p>
    <p>Two things stack up. Go twice as fast and you hit twice as much air each second, and you hit it twice as hard, so the <b>force</b> is four times bigger. You also push against that force twice as fast, so the <b>power</b> needed is eight times bigger.</p>
    <p>That is why top speed is so stubborn. Near the limit almost all the engine's power goes into the air. Cutting drag works far better than adding horsepower, because it shrinks the whole bill.</p>`,
  steps: [
    { title: "Drag force", text: "The air's dynamic pressure times the drag area. $C_dA$ combines the car's size $A$ and how badly shaped it is, $C_d$. An F1 car has more drag than most road cars, because it spends drag to buy downforce.",
      tex: String.raw`D = \tfrac12\rho\,C_dA\,v^2`, now: () => String.raw`\text{at 300 km/h: } D = \tfrac12\times1.225\times${n(c.cdA)}\times83.3^2 = ${n(0.5 * RHO * c.cdA * 83.333 ** 2, 0)}\ \text{N} = ${n((0.5 * RHO * c.cdA * 83.333 ** 2) / G, 0)}\ \text{kg}` },
    { title: "Power is force times speed", text: "So the power eaten by drag grows with the cube of speed. This is the steep curve in the second chart.",
      tex: String.raw`P_{\text{drag}} = D\,v = \tfrac12\rho\,C_dA\,v^3`, now: () => String.raw`\text{at 300 km/h: } ${n((0.5 * RHO * c.cdA * 83.333 ** 3) / 1000, 0)}\ \text{kW, out of } ${n(c.power / 1000, 0)}\ \text{kW}` },
    { title: "Top speed", text: "The car stops accelerating when the power needed equals the power available. Tyre rolling resistance takes a small share too, and the app includes it.",
      tex: String.raw`P = \tfrac12\rho\,C_dA\,v_{\max}^3 + C_{rr}N\,v_{\max}\quad\Rightarrow\quad v_{\max}\approx\left(\frac{2P}{\rho\,C_dA}\right)^{1/3}`, now: () => String.raw`v_{\max} \approx \left(\frac{2\times${n(c.power, 0)}}{1.225\times${n(c.cdA)}}\right)^{1/3} = ${n(Math.cbrt((2 * c.power) / RHO / c.cdA) * 3.6, 0)}\ \text{km/h},\quad\text{exactly } ${n(vt * 3.6, 0)}\ \text{km/h}` },
    { title: "What small changes are worth", text: "Because of the cube root, 10% more power gives only about 3% more speed. Ten percent less drag gives almost the same, and costs no fuel.",
      tex: String.raw`\frac{\Delta v}{v} \approx \tfrac13\left(\frac{\Delta P}{P}-\frac{\Delta C_dA}{C_dA}\right)`, now: () => { const d = 1 - open.cdA / c.cdA; return String.raw`\text{opening the wing: } \tfrac13\times${n(d)} = ${n((d / 3) * 100, 1)}\%\ \text{predicted},\quad${n((vo / vt - 1) * 100, 1)}\%\ \text{solved}`; } },
    { title: "Racing down the straight", text: "Real straights end before top speed is reached, so the app steps Newton's second law forwards every hundredth of a second. At low speed the tyres' grip $\\mu N$ limits the push. After that the engine does.",
      tex: String.raw`m\frac{dv}{dt} = \min\!\left(\mu N_{\text{rear}},\ \frac{P}{v}\right) - \tfrac12\rho\,C_dA\,v^2 - C_{rr}N`, now: () => String.raw`\text{end of straight: } ${n(a.vEnd * 3.6, 0)}\ \text{km/h closed},\ ${n(b.vEnd * 3.6, 0)}\ \text{km/h open},\ ${n(a.time - b.time, 2)}\ \text{s quicker} = ${n(ahead, 0)}\ \text{m}` },
  ],
  race: `<p><b>DRS (2011 to 2025).</b> A driver within one second of the car ahead could open a slot in the rear wing on set straights. Less drag meant extra speed and a chance to pass. The wing closed as soon as the driver braked, because the corner needs the downforce back.</p>
    <p><b>Active aero (2026 onwards).</b> Both wings now flatten, for every car, not only the one behind. This is <b>straight mode</b>. Under braking the wings return to <b>corner mode</b>. Because every car has it, it no longer helps with passing by itself. Being close behind instead unlocks extra electrical power, called overtake mode.</p>
    <p><b>Choosing wings for a circuit.</b> A track with long straights rewards small, flat wings. A twisty one rewards big wings. The <b>Lap time</b> page finds the best compromise.</p>`,
  limits: ["The car is a single mass with one gear that always gives full power.", "No wind, no hill and no battery running out.", "Opening the wing is instant, and only drag changes. The lost downforce matters little on a straight.", "The starting values are round, illustrative numbers, not any team's data."],
}, (l) => {
  const { s } = l;
  let t = 0;
  l.on.change = () => {
    c = { mass: CAR.mass, power: (s.power as number) * 1000, cdA: s.cda as number, clA: CAR.clA }; open = { ...c, cdA: c.cdA * (1 - (s.cut as number) / 100) };
    const L = s.length as number, v0 = (s.v0 as number) / 3.6, x0 = s.open as number;
    a = run(v0, L, () => c); b = run(v0, L, (x) => (x > x0 ? open : c)); vt = topSpeed(c); vo = topSpeed(open);
    const i = b.t.findIndex((q) => q >= b.time); ahead = L - a.x[Math.min(i < 0 ? a.x.length - 1 : i, a.x.length - 1)];
    l.verdict(`Opening the wing gains ${ahead.toFixed(0)} m`, `That is ${(ahead / 5.5).toFixed(1)} car lengths by the end of the straight.`);
    l.readout([["Top speed, wings closed", `${(vt * 3.6).toFixed(0)} km/h`], ["Top speed, wings open", `${(vo * 3.6).toFixed(0)} km/h`], ["Time saved", `${(a.time - b.time).toFixed(2)} s`], ["Extra speed at the end", `${((b.vEnd - a.vEnd) * 3.6).toFixed(0)} km/h`]]);
    const amber = css("--accent"), blue = css("--blue"), V = Array.from({ length: 70 }, (_, k) => k * 1.6), kw = (q: StraightCar) => V.map((v) => (v * resist(q, v)) / 1000);
    plot(l.plots[0], { xlab: "distance (m)", ylab: "km/h", series: [{ x: a.x, y: a.v.map((v) => v * 3.6), color: blue }, { x: b.x, y: b.v.map((v) => v * 3.6), color: amber, width: 2.5 }], x: [0, L], vline: [{ x: x0, label: "wing opens", color: css("--muted") }] });
    plot(l.plots[1], { xlab: "speed (km/h)", ylab: "kW", y: [0, Math.max(1100, (c.power / 1000) * 1.2)], series: [{ x: V.map((v) => v * 3.6), y: kw(c), color: blue }, { x: V.map((v) => v * 3.6), y: kw(open), color: amber, width: 2.5 }, { x: [0, 400], y: [c.power / 1000, c.power / 1000], color: css("--muted"), dash: [4, 4] }], x: [0, 400], dots: [{ x: vt * 3.6, y: c.power / 1000, color: blue }, { x: vo * 3.6, y: c.power / 1000, color: amber }] });
    t = Math.min(t, a.time);
  };
  l.on.draw = (dt) => {
    t += dt; if (t > a.time + 1.2) t = 0;
    const { g, w, h } = pen(l.figure), L = s.length as number, X = (x: number) => 24 + (Math.min(x, L) / L) * (w - 120), at = (r: typeof a) => { const i = Math.min(Math.round(t * 100), r.x.length - 1); return [r.x[i], r.v[i]]; };
    g.fillStyle = css("--road"); g.fillRect(0, 0, w, h);
    g.strokeStyle = css("--line"); g.setLineDash([14, 12]); g.lineWidth = 2; g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke(); g.setLineDash([]);
    g.fillStyle = css("--soft"); g.fillRect(X(L) + 76, 0, 6, h);
    const hud: string[] = [];
    [[a, "--blue", "Wings closed", c], [b, "--accent", "Wings open", b && at(b)[0] > (s.open as number) ? open : c]].forEach(([r, col, name, q], i) => {
      const [x, v] = at(r as typeof a), y = h * (0.27 + 0.46 * i), D = 0.5 * RHO * (q as StraightCar).cdA * v * v;
      drawCar(g, X(x) + 64, y, 64, css(col as string), (q as StraightCar) === open);
      arrow(g, X(x) - 2, y, -Math.min(X(x) - 2, D / 260), 0, css("--bad"), 4);
      hud.push(`<b style="color:var(${col})">${name}</b> ${(v * 3.6).toFixed(0)} km/h, drag ${(D / G).toFixed(0)} kg`);
    });
    l.hud(hud.map((q) => `<span>${q}</span>`).join(""));
  };
});
/** Top view of a single-seater, nose to the right at x. */
export function drawCar(g: CanvasRenderingContext2D, x: number, y: number, len: number, color: string, flat = false) {
  const k = len / 5.5, R = (a: number, b: number, c: number, d: number) => g.fillRect(x - a * k, y + b * k, c * k, d * k);
  g.fillStyle = css("--tyre"); for (const [a, b] of [[1.6, -1], [1.6, 0.65], [5.1, -1], [5.1, 0.6]]) R(a, b, 0.72, 0.4);
  g.fillStyle = color; R(0.55, -0.95, 0.4, 1.9); R(5.45, -0.55, flat ? 0.12 : 0.4, 1.1);
  g.beginPath(); g.moveTo(x, y); g.lineTo(x - 1.6 * k, y - 0.22 * k); g.lineTo(x - 2.4 * k, y - 0.7 * k); g.lineTo(x - 4.2 * k, y - 0.6 * k); g.lineTo(x - 5.3 * k, y - 0.15 * k); g.lineTo(x - 5.3 * k, y + 0.15 * k); g.lineTo(x - 4.2 * k, y + 0.6 * k); g.lineTo(x - 2.4 * k, y + 0.7 * k); g.lineTo(x - 1.6 * k, y + 0.22 * k); g.fill();
  g.fillStyle = css("--tyre"); g.beginPath(); g.ellipse(x - 2.7 * k, y, 0.4 * k, 0.24 * k, 0, 0, 7); g.fill();
}
