import { Tunnel2D } from "../model/lbm2d";
import { NX, NY, shape, tagAt, type Preset, type Shape } from "../model/shapes";
import { lesson, n } from "../lesson";
import { css, plot } from "../panels";

const U = 0.1;
let T: Tunnel2D, S: Shape, Re = 1000, cd = 0, cl = 0, cd2 = 0, st = 0, mass = 1;
export const tunnel = lesson({
  id: "tunnel", name: "Live tunnel", question: "What does the air actually do?", tall: 400, caption: "Air flows from left to right. Drag with the mouse or a finger to draw a wall. Choose another shape to clear it.",
  lead: "A wind tunnel running in your browser. Nothing here is a recording: 63,000 cells of air are updated hundreds of times a second. Draw on it to put something in the way.",
  state: { preset: "cylinder", view: "speed", re: 200, h: 20, run: true },
  controls: [
    { id: "preset", label: "In the tunnel", options: [["cylinder", "Cylinder"], ["car", "Car"], ["follow", "Two cars"], ["wing", "Race wing"], ["empty", "Empty"]] },
    { id: "view", label: "Colour by", options: [["speed", "Speed"], ["pressure", "Pressure"], ["spin", "Spin"]] },
    { id: "re", label: "Reynolds number", min: 50, max: 1500, step: 50, fmt: (v) => `${v}` },
    { id: "h", label: "Gap", min: 4, max: 90, step: 2, fmt: (v) => `${v} cells`, when: (s) => s.preset === "follow" || s.preset === "wing" },
    { id: "run", toggle: "Running" },
  ],
  plots: ["Drag and lift, live"],
  idea: `<p>Air is a crowd of molecules bumping into each other. You don't need to follow each one. This solver keeps, in every small square, a count of how many are heading in each of <b>nine directions</b>. Then it repeats two simple moves: everyone steps to the next square, and everyone who meets there swaps momentum.</p>
    <p>That is all. Nobody tells the air to make vortices, wakes or suction. They appear by themselves. Watch the cylinder: after a while the wake starts to swing from side to side and sheds vortices in a steady rhythm. It is the same effect that makes wires hum in the wind.</p>`,
  steps: [
    { title: "Move, then collide", text: "$f_i$ is the amount of air moving in direction $\\mathbf c_i$. After moving, it relaxes towards the balanced state $f_i^{eq}$ at a rate set by $\\tau$. The app uses a more stable version with two rates, but the idea is the same.",
      tex: String.raw`f_i(\mathbf x+\mathbf c_i,\,t+1) = f_i(\mathbf x,t) - \frac1\tau\Big[f_i-f_i^{eq}\Big]`, now: () => String.raw`${NX}\times${NY}\times 9 = ${n(NX * NY * 9, 0)}\ \text{numbers updated every step},\qquad t = ${n(T.t, 0)}\ \text{steps}` },
    { title: "The balanced state", text: "Colliding molecules settle into a pattern that depends only on local density $\\rho$ and velocity $\\mathbf u$. The weights $w_i$ are 4/9, 1/9 and 1/36.",
      tex: String.raw`f_i^{eq} = w_i\rho\left[1+3\,\mathbf c_i\!\cdot\!\mathbf u+\tfrac92(\mathbf c_i\!\cdot\!\mathbf u)^2-\tfrac32u^2\right],\qquad \rho=\sum_i f_i,\quad \rho\mathbf u=\sum_i f_i\mathbf c_i` },
    { title: "This is the Navier–Stokes equation", text: "Average over many cells and steps, and those two moves reproduce the equations of fluid motion. The left side is the air's acceleration. The right side is pressure pushing and friction smoothing.",
      tex: String.raw`\frac{\partial\mathbf u}{\partial t}+(\mathbf u\cdot\nabla)\mathbf u = -\frac1\rho\nabla p+\nu\nabla^2\mathbf u,\qquad p=\frac\rho3,\quad \nu=\frac13\left(\tau-\tfrac12\right)`, now: () => String.raw`\nu = ${n(T.nu, 4)}\quad\Rightarrow\quad\tau = ${n(3 * T.nu + 0.5, 3)}` },
    { title: "The Reynolds number", text: "It compares the air's momentum with its stickiness. A low number means syrupy, smooth flow. A high number means the flow breaks into eddies. A real F1 car runs at about 20 million, far beyond what a browser can resolve.",
      tex: String.raw`Re = \frac{UL}{\nu}`, now: () => String.raw`Re = \frac{${U}\times${n(S.ref, 0)}}{${n(T.nu, 4)}} = ${n(Re, 0)}` },
    { title: "Measuring the force", text: "When air hits a wall it bounces straight back. Each bounce hands momentum to the body. Adding up the bounces gives the force, with no need to measure pressure.",
      tex: String.raw`\mathbf F = \sum_{\text{walls}}(f_i+f_{\bar i})\,\mathbf c_i,\qquad C_d=\frac{F_x}{\tfrac12\rho U^2L}`, now: () => (T.t > 3000 ? String.raw`C_d = ${n(cd)},\qquad C_l = ${n(cl)}\ (\text{negative pushes down})` : String.raw`\text{settling, first reading at 3{,}000 steps}`) },
    { title: "The rhythm of the wake", text: "For a cylinder the swinging frequency $f$ follows a simple law. The Strouhal number stays between about 0.16 and 0.21 over a huge range of speeds.",
      tex: String.raw`St = \frac{fD}{U}`, now: () => (st > 0 && S.discs.length ? String.raw`St = ${n(st, 3)}` : String.raw`\text{shown for the cylinder once it has swung a few times}`) },
  ],
  race: `<p><b>Two cars.</b> Choose <b>Two cars</b> and compare their drag. The car behind sits in the hole left by the first, and its drag almost disappears. The effect is exaggerated because in 2D air cannot flow round the sides.</p>
    <p><b>Race wing.</b> Look at the fast air between the wing and the road. Close the gap to a few cells and friction chokes it, so downforce falls. That is a simple form of the stall that affects low cars.</p>
    <p><b>Car.</b> A plain car shape makes <b>lift</b>, because air speeds up over the roof. That is the problem wings and spoilers solve.</p>`,
  limits: ["It is two-dimensional, like an endlessly wide car. Forces and slipstreams come out much stronger than in reality.", "The Reynolds number is thousands of times too low, so air breaks away too early. For that reason a spoiler does not work properly here, and it is shown on the Wings page instead.", "Car wheels are drawn but do not block the air. In 2D they would be walls that seal the floor.", "The walls of the tunnel are close, which raises drag slightly.", "A simple turbulence model (Smagorinsky) keeps the flow steady at higher Reynolds numbers."],
}, (l) => {
  const { s } = l, off = document.createElement("canvas"), painted = new Set<number>();
  off.width = NX; off.height = NY;
  const g0 = off.getContext("2d")!, img = g0.createImageData(NX, NY);
  let tr: { t: number; d: number; l: number }[] = [], sumD = 0, sumL = 0, sum2 = 0, cnt = 0, ups: number[] = [], prev = 0, accD = 0, accL = 0, key = "", tick = 0, dots: [number, number][] = [];
  const clearStats = () => { sumD = sumL = sum2 = cnt = 0; ups = []; };
  const place = () => T.setBody((x, y) => (painted.has(Math.floor(y) * NX + Math.floor(x)) ? 1 : tagAt(S, x, y)));
  l.on.change = (id) => {
    const p = s.preset as Preset, k = `${p}${s.h}`;
    if (id === "preset") { painted.clear(); s.h = p === "wing" ? 14 : 30; if (p === "cylinder" && (s.re as number) > 400) s.re = 200; if (p !== "cylinder" && (s.re as number) < 500) s.re = 1000; }
    if (!T) { T = new Tunnel2D(NX, NY, U, 0.02, 0.16, true); }
    S = shape(p, s.h as number); Re = s.re as number; T.nu = (U * S.ref) / Re; T.cs = Re > 300 ? 0.16 : 0;
    if (k !== key) { const fresh = !key || id === "preset"; key = `${s.preset}${s.h}`; place(); if (fresh) { T.reset(); tr = []; } clearStats(); }
    if (id === "re") clearStats();
    if (id === "preset" || !dots.length) { dots = Array.from({ length: 500 }, () => [Math.random() * NX, 1 + Math.random() * (NY - 3)]); l.sync(); }
  };
  const step = () => {
    T.step();
    const q = 0.5 * U * U * S.ref, d = T.fx[1] / q, li = T.fy[1] / q;
    accD += d / 40; accL += li / 40;                                   // averages of 40 steps: sound waves make single steps jumpy
    if (T.t % 40 === 0) { tr.push({ t: T.t, d: accD, l: accL }); accD = accL = 0; if (tr.length > 400) tr.shift(); }
    if (T.t > 3000) { sumD += d; sumL += li; sum2 += T.fx[2] / q; cnt++; const m = li - sumL / cnt; if (prev < 0 && m >= 0) ups.push(T.t); prev = m; if (ups.length > 9) ups.shift(); }
  };
  // draw obstacles
  let pen0: [number, number] | null = null;
  const at = (e: PointerEvent): [number, number] => { const r = l.figure.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * NX, (1 - (e.clientY - r.top) / r.height) * NY]; };
  const dab = (e: PointerEvent) => { const [x, y] = at(e), [a, b] = pen0 ?? [x, y], m = Math.ceil(Math.hypot(x - a, y - b)) + 1; for (let i = 0; i <= m; i++) { const px = a + ((x - a) * i) / m, py = b + ((y - b) * i) / m; for (let u = -2; u <= 2; u++) for (let v = -2; v <= 2; v++) if (u * u + v * v < 6) painted.add(Math.floor(py + v) * NX + Math.floor(px + u)); } pen0 = [x, y]; place(); clearStats(); };
  l.figure.style.cursor = "crosshair"; l.figure.style.touchAction = "none";
  l.figure.addEventListener("pointerdown", (e) => { l.figure.setPointerCapture(e.pointerId); pen0 = null; dab(e); });
  l.figure.addEventListener("pointermove", (e) => { if (e.buttons) dab(e); });
  l.on.draw = () => {
    if (s.run) { const t0 = performance.now(); let k = 0; do { step(); k++; } while (performance.now() - t0 < 10 && k < 20); move(k); }
    if (!Number.isFinite(T.rho[NX * 40 + NX / 2])) { T.reset(); place(); clearStats(); tr = []; l.verdict("The flow blew up", "Restarted. Try a lower Reynolds number."); return; }
    const cv = l.figure, d = Math.min(devicePixelRatio, 2), w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * d)) { cv.width = Math.round(w * d); } if (cv.height !== Math.round(h * d)) cv.height = Math.round(h * d);
    const g = cv.getContext("2d")!, view = s.view as string, D = img.data;
    for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) {
      const c = y * NX + x, o = 4 * ((NY - 1 - y) * NX + x);
      let r = 0, gr = 0, b = 0;
      if (T.solid[c]) { const e = T.solid[c] > 7 ? 60 : 225; r = gr = b = e; }
      else if (view === "speed") { const v = Math.min(1, Math.hypot(T.ux[c], T.uy[c]) / (1.7 * U)); [r, gr, b] = ramp(v); }
      else { const v = Math.max(-1, Math.min(1, view === "pressure" ? (T.rho[c] - 1) / 3 / (0.5 * U * U) : x > 0 && x < NX - 1 && y > 0 && y < NY - 1 ? (T.uy[c + 1] - T.uy[c - 1] - T.ux[c + NX] + T.ux[c - NX]) * 14 : 0)), a = Math.sqrt(Math.abs(v)); r = 24 + a * (v > 0 ? 231 : 20); gr = 27 + a * (v > 0 ? 130 : 110); b = 32 + a * (v > 0 ? 5 : 223); }
      D[o] = r; D[o + 1] = gr; D[o + 2] = b; D[o + 3] = 255;
    }
    g0.putImageData(img, 0, 0); g.imageSmoothingEnabled = true; g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(off, 0, 0, cv.width, cv.height);
    const kx = cv.width / NX, ky = cv.height / NY, Y = (y: number) => cv.height - (y + 1) * ky;
    g.fillStyle = "rgba(255,255,255,.55)"; for (const [x, y] of dots) g.fillRect(x * kx, Y(y), 2, 2);
    for (const c of S.wheels ?? []) { g.fillStyle = "#15181c"; g.strokeStyle = "#8b929b"; g.lineWidth = 2; g.beginPath(); g.ellipse(c.x * kx, Y(c.y), c.r * kx, c.r * ky, 0, 0, 7); g.fill(); g.stroke(); }
    if (tick++ % 12 === 0) {
      if (cnt) { cd = sumD / cnt; cl = sumL / cnt; cd2 = sum2 / cnt; }
      st = ups.length > 3 ? ((ups.length - 1) / (ups[ups.length - 1] - ups[0])) * (S.ref / U) : 0;
      mass = T.t;
      const p = s.preset as Preset, ok = cnt > 500;
      l.verdict(painted.size ? "Your own shape is in the tunnel" : { cylinder: "Vortices peel off in turn", car: "Fast air over the roof lifts the car", follow: "The second car hides in the wake", wing: "Fast air under the wing pulls it down", empty: "Draw a shape with the mouse" }[p], ok ? "Values are averages since the flow settled." : `Letting the flow settle: ${Math.min(100, Math.round(mass / 35))}%`);
      l.readout([["Drag coefficient", ok ? cd.toFixed(2) : "–"], [cl > 0 || !ok ? "Lift coefficient" : "Downforce coefficient", ok ? Math.abs(cl).toFixed(2) : "–"], ...(p === "follow" ? [["Drag of the car behind", ok ? `${cd2.toFixed(2)} (${Math.round((cd2 / cd) * 100)}%)` : "–"] as [string, string]] : []), ["Steps", T.t.toLocaleString("en-GB")]]);
      if (tr.length > 4) { const late = tr.slice(Math.min(tr.length - 3, T.t < 16000 ? 25 : 0)); plot(l.plots[0], { xlab: "steps", ylab: "coefficient", series: [{ x: late.map((q) => q.t), y: late.map((q) => q.d), color: css("--accent") }, { x: late.map((q) => q.t), y: late.map((q) => q.l), color: css("--blue") }] }); }
      l.live?.();
    }
  };
  const move = (k: number) => { for (const p of dots) { const c = Math.floor(p[1]) * NX + Math.floor(p[0]); p[0] += T.ux[c] * k; p[1] += T.uy[c] * k; if (!(p[0] < NX - 2) || p[1] < 1 || p[1] > NY - 2 || T.solid[Math.floor(p[1]) * NX + Math.floor(p[0])]) { p[0] = 1; p[1] = 1 + Math.random() * (NY - 3); } } };
});
const STOPS = [[16, 20, 48], [36, 74, 150], [60, 160, 190], [236, 206, 110], [250, 120, 40]];
function ramp(v: number): [number, number, number] { const p = v * (STOPS.length - 1), i = Math.min(STOPS.length - 2, Math.floor(p)), t = p - i; return [0, 1, 2].map((k) => STOPS[i][k] + t * (STOPS[i + 1][k] - STOPS[i][k])) as [number, number, number]; }
