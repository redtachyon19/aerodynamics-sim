import { CAR, G, RHO } from "../model/constants";
import { cornerSpeed, grip, load } from "../model/corner";
import { arrow, lesson, n, pen } from "../lesson";
import { css, plot } from "../panels";
import { drawCar } from "./drag";

let clA = 4.2, R = 80, mu = 1.75, m = 880, v0 = 30, v1 = 40, flat = 0, rCrit = 0, vCeil = 0;
const CAP = 100;                                                  // m/s: faster than the car can go, so the corner is flat out
const kmh = (v: number) => (v >= CAP ? "flat out" : `${(v * 3.6).toFixed(0)} km/h`);
export const cornering = lesson({
  id: "cornering", name: "Cornering", question: "Why does downforce make a car corner faster?", tall: 360, caption: "Arrows show the sideways grip from the tyres. Both cars are at their limit.",
  lead: "Both cars weigh the same and use the same tyres. One has wings. Each drives as fast as its tyres allow.",
  state: { cl: 4.2, radius: 80, mu: 1.75, mass: 880 },
  controls: [
    { id: "cl", label: "Downforce area CLA", min: 0, max: 7, step: 0.1, fmt: (v) => `${v.toFixed(1)} m²` },
    { id: "radius", label: "Corner radius", min: 10, max: 250, step: 2, fmt: (v) => `${v} m` },
    { id: "mu", label: "Tyre grip μ", min: 0.6, max: 2.2, step: 0.05, fmt: (v) => `${v.toFixed(2)}${v < 1 ? " (wet)" : ""}` },
    { id: "mass", label: "Car mass", min: 600, max: 1800, step: 10, fmt: (v) => `${v} kg` },
  ],
  plots: ["Corner speed against radius", "Grip available and grip needed"],
  idea: `<p>Going round a corner means constantly being pulled sideways, towards the inside. Only the four tyres can do the pulling. How hard they can pull depends on <b>how hard they are pressed into the road</b>.</p>
    <p>You could press harder by adding weight. But a heavier car also needs more pull to turn, so you gain nothing. Downforce is the cheat: it <b>presses the tyres down without adding any mass to turn</b>.</p>
    <p>It also builds on itself. Go faster, and you get more downforce, so more grip, so you can go faster still. A driver who goes too slowly can lose the downforce that was keeping the car on the road.</p>`,
  steps: [
    { title: "What turning needs", text: "Moving in a circle of radius $R$ at speed $v$ takes a sideways force towards the centre. It grows with speed squared.",
      tex: String.raw`F_{\text{needed}} = \frac{m v^2}{R}`, now: () => String.raw`\text{at } ${n(Math.min(v1, CAP) * 3.6, 0)}\ \text{km/h}: \frac{${n(m, 0)}\times${n(Math.min(v1, CAP), 1)}^2}{${n(R, 0)}} = ${n((m * Math.min(v1, CAP) ** 2) / R, 0)}\ \text{N}` },
    { title: "What the tyres can give", text: "Friction is the grip coefficient times the load $N$. Load is weight plus downforce.",
      tex: String.raw`F_{\text{grip}} = \mu N,\qquad N = mg + \tfrac12\rho\,C_LA\,v^2`, now: () => { const v = Math.min(v1, CAP); return String.raw`N = ${n(m * G, 0)} + ${n(0.5 * RHO * clA * v * v, 0)} = ${n(load(v, clA, m), 0)}\ \text{N}`; } },
    { title: "Without downforce, mass cancels", text: "Set the two equal. With no downforce $m$ disappears, so a heavy car and a light one have the same limit.",
      tex: String.raw`\frac{mv^2}{R}=\mu mg\quad\Rightarrow\quad v=\sqrt{\mu g R}`, now: () => String.raw`v = \sqrt{${n(mu)}\times9.81\times${n(R, 0)}} = ${n(Math.sqrt(mu * G * R) * 3.6, 0)}\ \text{km/h}` },
    { title: "With downforce", text: "Now $v^2$ appears on both sides. Collect the terms and downforce makes the bottom of the fraction smaller, which makes $v$ bigger.",
      tex: String.raw`v = \sqrt{\frac{\mu g}{\dfrac1R - \dfrac{\mu\rho\,C_LA}{2m}}}`, now: () => String.raw`\frac1R = ${n(1 / R, 4)},\qquad \frac{\mu\rho C_LA}{2m} = ${n((mu * RHO * clA) / 2 / m, 4)}\quad\Rightarrow\quad v = ${flat ? String.raw`\text{no limit}` : n(flatSpeed() * 3.6, 0) + String.raw`\ \text{km/h}`}` },
    { title: "Corners with no limit", text: "If the two terms are equal the bottom is zero and the speed is unlimited. Grip grows as fast as the corner needs it. Every corner wider than this radius can be taken flat out, as long as the engine can push the car there.",
      tex: String.raw`R_{\text{flat}} = \frac{2m}{\mu\rho\,C_LA}`, now: () => (clA > 0 ? String.raw`R_{\text{flat}} = \frac{2\times${n(m, 0)}}{${n(mu)}\times1.225\times${n(clA, 1)}} = ${n(rCrit, 0)}\ \text{m}` : String.raw`\text{never: there is no downforce}`) },
    { title: "Tyres get lazier under load", text: "Real rubber gives a little less extra grip for each extra kilogram. The app uses this law, so its speeds are below the simple formula above.",
      tex: String.raw`\mu(N) = \mu_0\left(\frac{N}{mg}\right)^{-k},\quad k = 0.12`, now: () => { const v = Math.min(v1, CAP), N = load(v, clA, m); return String.raw`\mu = ${n(mu)}\times${n(N / m / G)}^{-0.12} = ${n(grip(N, m, CAR.muLoad, mu) / N)}\ \Rightarrow\ v = ${v1 >= CAP ? String.raw`\text{flat out}` : n(v1 * 3.6, 0) + String.raw`\ \text{km/h}`}`; } },
    { title: "Could it drive on the ceiling?", text: "Yes, on paper, once downforce is bigger than weight.", tex: String.raw`\tfrac12\rho\,C_LA\,v^2 > mg\quad\Rightarrow\quad v > \sqrt{\frac{2mg}{\rho\,C_LA}}`, now: () => (clA > 0 ? String.raw`v > ${n(vCeil * 3.6, 0)}\ \text{km/h}` : String.raw`\text{not without downforce}`) },
  ],
  race: `<p><b>Slow corners and fast corners.</b> Set the radius to 15 m. Wings barely matter, because the car is too slow to use them, and only mechanical grip from the tyres and suspension counts. At 120 m the winged car is in a different league. This is why teams talk about "high-speed" and "low-speed" downforce as separate things.</p>
    <p><b>Braking.</b> The same extra load helps the tyres slow the car. Drivers brake hardest at the very start, when speed and downforce are highest, then ease off as downforce fades.</p>
    <p><b>Rain.</b> Drop μ to 0.8. Downforce is multiplied by μ too, so it helps less, but it is still the best way to get grip.</p>
    <p><b>Losing it.</b> In dirty air behind another car, the car suddenly has less downforce in the middle of the corner. The limit drops below its current speed and it slides wide. See the Slipstream page.</p>`,
  limits: ["The car is a single point. Weight moving to the outside tyres and the front-to-rear balance are left out.", "The corner is flat, with a constant radius.", "Tyres are always at their best temperature.", "Above 360 km/h the corner is called flat out, because the engine would run out first."],
}, (l) => {
  const { s } = l;
  let t = 0;
  l.on.change = () => {
    clA = s.cl as number; R = s.radius as number; mu = s.mu as number; m = s.mass as number;
    v0 = Math.min(CAP, cornerSpeed(R, 0, m, CAR.muLoad, mu)); v1 = Math.min(CAP, cornerSpeed(R, clA, m, CAR.muLoad, mu));
    flat = 1 / R <= (mu * RHO * clA) / 2 / m ? 1 : 0; rCrit = (2 * m) / (mu * RHO * clA); vCeil = Math.sqrt((2 * m * G) / RHO / clA);
    const arc = Math.PI * R, saved = arc / v0 - arc / v1, amber = css("--accent"), blue = css("--blue"), Rs = Array.from({ length: 70 }, (_, i) => 5 + i * 3.55), V = Array.from({ length: 60 }, (_, i) => i * 1.7);
    l.verdict(v1 >= CAP ? "Flat out" : `${((v1 / v0 - 1) * 100).toFixed(0)}% faster with downforce`, `Round a hairpin of this radius that saves ${saved.toFixed(2)} s.`);
    l.readout([["Without downforce", kmh(v0)], ["With downforce", kmh(v1)], ["Sideways pull, with", `${((v1 * v1) / R / G).toFixed(1)} g`], ["Downforce at that speed", `${((0.5 * RHO * clA * v1 * v1) / G).toFixed(0)} kg`]]);
    plot(l.plots[0], { xlab: "corner radius (m)", ylab: "km/h", y: [0, 370], series: [{ x: Rs, y: Rs.map((r) => 3.6 * Math.min(CAP, cornerSpeed(r, 0, m, CAR.muLoad, mu))), color: blue }, { x: Rs, y: Rs.map((r) => 3.6 * Math.min(CAP, cornerSpeed(r, clA, m, CAR.muLoad, mu))), color: amber, width: 2.5 }], dots: [{ x: R, y: v0 * 3.6, color: blue }, { x: R, y: v1 * 3.6, color: amber }] });
    plot(l.plots[1], { xlab: "speed (km/h)", ylab: "sideways g", y: [0, Math.max(3, grip(load(90, clA, m), m, CAR.muLoad, mu) / m / G)], x: [0, 360], series: [{ x: V.map((v) => v * 3.6), y: V.map(() => mu), color: blue }, { x: V.map((v) => v * 3.6), y: V.map((v) => grip(load(v, clA, m), m, CAR.muLoad, mu) / m / G), color: amber, width: 2.5 }, { x: V.map((v) => v * 3.6), y: V.map((v) => (v * v) / R / G), color: css("--fg"), dash: [5, 4] }] });
  };
  l.on.draw = (dt) => {
    t += dt;
    const { g, w, h } = pen(l.figure), rad = Math.min(h * 0.36, w * 0.24), cx = w / 2, cy = h / 2;
    g.strokeStyle = css("--road"); g.lineWidth = 92; g.beginPath(); g.arc(cx, cy, rad, 0, 7); g.stroke();
    [[v0, "--blue", -22, 0], [v1, "--accent", 22, clA]].forEach(([v, col, off, cl]) => {
      const r = rad + (off as number), a = ((v as number) / R) * t * 0.6, x = cx + r * Math.cos(a), y = cy + r * Math.sin(a), N = load(v as number, cl as number, m);
      g.save(); g.translate(x, y); g.rotate(a + Math.PI / 2); drawCar(g, 23, 0, 46, css(col as string)); g.restore();
      const F = Math.min(rad * 0.85, (grip(N, m, CAR.muLoad, mu) / m / G) * 17); arrow(g, x, y, -Math.cos(a) * F, -Math.sin(a) * F, css(col as string), 4);
    });
    l.hud(`<span><b style="color:var(--blue)">No downforce</b> ${kmh(v0)}</span><span><b style="color:var(--accent)">With downforce</b> ${kmh(v1)}</span>`);
  };
});
const flatSpeed = () => Math.sqrt((mu * G) / (1 / R - (mu * RHO * clA) / 2 / m));
