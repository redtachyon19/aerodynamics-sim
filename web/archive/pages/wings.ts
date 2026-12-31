import { finite, naca, roadCar, solve, streamline, velocity, viscous, type Element, type Flow, type P2, type Viscous } from "../model/airfoil";
import { G, NU, RHO } from "../model/constants";
import { arrow, cpColor, lesson, n, pen } from "../lesson";
import { css, plot } from "../panels";

const CHORD = 0.3, OPEN = 2;                                    // m; flap angle with DRS open
const deg = (v: number) => `${v}°`;
type Kind = "rear" | "front" | "spoiler";
let f: Flow, v: Viscous, F = { CL: 0, CDi: 0, arE: 1, alphaI: 0 }, down = 0, drag = 0, S = 1, re = 1, V = 70, slope = 6, total = 0, cd2 = 0;

export const wings = lesson({
  id: "wings", name: "Wings", question: "How does a wing push a car into the road?", tall: 380, caption: "Blue surface: suction. Amber: pressure. The dots move with the air. On the race wings, arrows show how hard each part is pushed.",
  lead: "A race car's wing is an aircraft wing turned upside down. Change its shape and watch the air bend around it. The flow is solved again every time you move a slider.",
  state: { kind: "rear", angle: 2, flap: 25, drs: false, height: 90, lip: 0, span: 1.0, speed: 250 },
  controls: [
    { id: "kind", label: "Shape", options: [["rear", "Rear wing"], ["front", "Front wing"], ["spoiler", "Road car spoiler"]] },
    { id: "angle", label: "Main wing angle", min: -2, max: 20, step: 1, fmt: deg, when: (s) => s.kind !== "spoiler" },
    { id: "flap", label: "Flap angle", min: 0, max: 50, step: 1, fmt: deg, when: (s) => s.kind !== "spoiler" },
    { id: "height", label: "Height above the road", min: 40, max: 300, step: 5, fmt: (x) => `${x} mm`, when: (s) => s.kind === "front" },
    { id: "lip", label: "Spoiler height", min: 0, max: 90, step: 5, fmt: (x) => `${x} mm`, when: (s) => s.kind === "spoiler" },
    { id: "span", label: "Span", min: 0.6, max: 2, step: 0.05, fmt: (x) => `${x.toFixed(2)} m`, when: (s) => s.kind !== "spoiler" },
    { id: "speed", label: "Speed", min: 50, max: 350, step: 5, fmt: (x) => `${x} km/h` },
    { id: "drs", toggle: "Open the flap (DRS)", when: (s) => s.kind === "rear" },
  ],
  plots: ["Pressure along the surface", "Downforce as the flap steepens"],
  idea: `<p>The wing is curved and tilted so that air leaves it moving <b>upwards</b>. The wing has pushed the air up, so the air pushes the wing down. That push is downforce.</p>
    <p>You can see the same thing in the pressure. Air racing under the wing speeds up, and faster air has lower pressure. The higher pressure on top wins, and the wing is pressed down. Most of the work is done by <b>suction underneath</b>, not by air pushing on top.</p>
    <p>Two things limit it. If the air has to slow down too quickly along the back of the wing, it loses its grip and breaks away. This is a <b>stall</b>. And at the wing's ends, high-pressure air curls round to the low-pressure side, leaving two spinning vortices behind. Making those vortices costs energy, and the car feels it as drag.</p>`,
  steps: [
    { title: "Faster air has lower pressure", text: "Follow a small block of air. If the pressure ahead of it is lower than behind it, it is pushed forwards and speeds up. Newton's second law for that block is $\\rho u\\,\\frac{du}{dx} = -\\frac{dp}{dx}$. Adding this up along the path gives Bernoulli's equation. The pressure coefficient $C_p$ measures pressure in units of $\\tfrac12\\rho U^2$.",
      tex: String.raw`p + \tfrac12\rho u^2 = \text{constant}\quad\Rightarrow\quad C_p = \frac{p-p_\infty}{\tfrac12\rho U^2} = 1-\left(\frac{u}{U}\right)^2`,
      now: () => { const u = Math.max(...f.vt.map(Math.abs)); return String.raw`\frac{u_{\max}}{U} = ${n(u)}\quad\Rightarrow\quad C_{p,\min} = 1-${n(u)}^2 = ${n(1 - u * u, 1)}`; } },
    { title: "Solving for the flow", text: "The air's speed at any point is the oncoming wind plus the effect of many small panels on the surface. Each panel has a source of strength $q_j$, and each wing element has a circulation $\\gamma$. Two rules fix them all: no air passes through the surface, and air leaves the sharp back edge smoothly (the Kutta condition).",
      tex: String.raw`\Big(\mathbf U + \sum_j q_j\,\mathbf a_{ij} + \sum_e \gamma_e\,\mathbf b_{ie}\Big)\cdot\mathbf n_i = 0,\qquad u_{\text{top edge}} = u_{\text{bottom edge}}`,
      now: () => String.raw`${f.xm.length}\ \text{panels} + ${f.els.length}\ \text{circulation${f.els.length > 1 ? "s" : ""}} = ${f.xm.length + f.els.length}\ \text{equations, solved together}` },
    { title: "Downforce is circulation", text: "Add up the air speed all the way round the wing. The total is the circulation $\\Gamma$. It is only non-zero because the air underneath is faster than the air on top. Downforce is directly proportional to it (the Kutta–Joukowski theorem). $c$ is the chord, the length of the wing from front to back.",
      tex: String.raw`\Gamma=\oint \mathbf u\cdot d\mathbf s,\qquad \frac{F}{\text{span}} = \rho U\Gamma,\qquad c_l = \frac{2\Gamma}{Uc}`,
      now: () => { const g = Math.abs(f.circ); return String.raw`\frac{\Gamma}{Uc} = ${n(g)}\ \Rightarrow\ c_l = ${n(2 * g)}\qquad\text{adding up the pressure instead gives } ${n(f.cl)}`; } },
    { title: "Why a steeper wing pushes harder", text: "For a thin wing, the circulation needed to keep the flow smooth at the back edge grows in step with the angle $\\alpha$. Theory gives a slope of $2\\pi$ per radian, about 0.11 per degree. A flap works the same way. It also speeds up the air at the back of the main wing, so the main wing works harder too.",
      tex: String.raw`c_l \approx 2\pi(\alpha-\alpha_0)`,
      now: () => String.raw`\text{slope of this wing} = ${n(slope)}\ \text{per radian}\qquad(2\pi = 6.28)` },
    { title: "Why it stalls", text: "Next to the surface, friction makes a thin layer of slow air. Its lost momentum is measured by the thickness $\\theta$. Where the outer flow slows down ($du/ds<0$), the second term makes the layer grow. The shape factor $H$ then rises, and near $H = 2.4$ the air at the wall stops and the flow breaks away.",
      tex: String.raw`\frac{d\theta}{ds} = \frac{C_f}{2} - (H+2)\,\frac{\theta}{u}\frac{du}{ds},\qquad \frac{F_{\text{stalled}}}{F_{\text{ideal}}}=\left(\frac{1+\sqrt{x_s}}{2}\right)^2`,
      now: () => v.sep.map((x, i) => String.raw`\text{${i ? "flap" : f.els.length > 1 ? "main" : "body"}: }x_s = ${n(x)},\ \text{keeps }${Math.round(v.keep[i] * 100)}\%`).join(String.raw`\qquad `) },
    { title: "The price: drag from the tips", text: "The tip vortices tilt the air around the wing, which tilts its force slightly backwards. That backwards part is induced drag. It grows with the <b>square</b> of downforce and shrinks for wide wings. $AR$ is span divided by chord, and $e$ (with the endplates counted in) says how well the tips are sealed.",
      tex: String.raw`C_{D,i} = \frac{C_L^2}{\pi e\,AR}`,
      now: () => (S ? String.raw`C_{D,i} = \frac{${n(F.CL)}^2}{\pi\times ${n(F.arE)}} = ${n(F.CL ** 2 / Math.PI / F.arE)}\quad\text{and surface friction adds only }${n(cd2, 3)}` : "") },
    { title: "Newtons and kilograms", text: "Finally, multiply by the dynamic pressure and the wing area $S$. Speed is squared, so twice the speed gives four times the force.",
      tex: String.raw`F = \tfrac12\rho U^2 S\,C_L`,
      now: () => (total ? String.raw`F = \tfrac12\times1.225\times${n(V, 1)}^2\times${n(S)}\times${n(F.CL)} = ${n(down, 0)}\ \text{N} = ${n(down / G, 0)}\ \text{kg}` : String.raw`\text{not worked out for a whole road car: see the last section}`) },
  ],
  race: `<p><b>Rear wing and DRS.</b> A steep flap gives grip in corners but costs speed on straights. The drag reduction system, used from 2011 to 2025, let a driver flatten the flap on certain straights when within one second of the car ahead. Press the button above to see both downforce and drag collapse. Because induced drag goes with downforce squared, losing the downforce you don't need on a straight saves a lot of drag.</p>
    <p><b>Active aero.</b> From 2026, both the front and rear wings move. Every car can flatten them on marked straights, and they return to full downforce for braking and corners. Moving both ends together keeps the car balanced.</p>
    <p><b>Front wing.</b> Switch to it and lower it. The road acts like a mirror: the gap squeezes the air, so it goes faster and sucks harder. The front wing also decides what air the rest of the car receives.</p>
    <p><b>Spoilers.</b> A road car's curved roof acts like an ordinary wing and <b>lifts</b> it at speed. A spoiler is a small barrier that spoils that flow. Air piles up in front of it, slows down and presses on the tail, and the air leaves pointing up instead of down. Raise the lip and watch the tail turn a stronger amber while the suction on the roof fades. A spoiler mostly cancels lift. A wing stands clear of the body, with air on both sides, so it can make far more real downforce.</p>`,
  limits: ["Air is treated as incompressible. That fails when the local speed passes about 400 km/h, so tall suction peaks at the nose of the wing are overstated.", "The section is two-dimensional. The effect of the ends is added afterwards with the induced drag formula, not simulated.", "The flow is solved as if the air never broke away. The loss from a stall is a correction, so trust the numbers less once part of the wing has separated.", "Real F1 wings have three to four elements and curve along the span.", "The road car is a smooth body with no wheels or blunt tail. Ideal flow greatly exaggerates how strong a spoiler is, so only the direction and the pressure pattern are shown."],
}, (l) => {
  const { s } = l;
  let lines: P2[][] = [], box = [-0.9, 2.4], sweep: { a: number; ideal: number; real: number }[] = [], sweepKey = "", t = 0;
  const plain = roadCar(0.06, 0);                                    // the same body without a spoiler
  const build = (flapNow: number, extra = 0): Element[] => {
    if (s.kind === "spoiler") return [roadCar(0.06, (s.lip as number) / 4500)];
    const y = s.kind === "front" ? (s.height as number) / 1000 / CHORD + 0.1 : 3, a = (s.angle as number) + extra, m = naca(0.05, 0.4, 0.12, 80, 1, a, [0, y]), p = m.pts[0];
    return [m, naca(0.04, 0.4, 0.1, 70, 0.45, flapNow + extra, [p[0] - 0.01, p[1] + 0.05])];
  };
  const wing = (flapNow: number) => {
    const ground = s.kind !== "rear", a = solve(build(flapNow), ground), w = viscous(a, re), cl = a.clEl.reduce((q, c, i) => q + c * w.keep[i], 0);
    return { a, w, cl };
  };
  l.on.change = (id) => {
    if (id === "kind") { s.span = s.kind === "front" ? 1.8 : 1; l.sync(); }
    const kind = s.kind as Kind, flapNow = kind === "rear" && s.drs ? OPEN : (s.flap as number);
    V = (s.speed as number) / 3.6; re = (V * (kind === "spoiler" ? 4.5 : CHORD)) / NU;
    const r = wing(flapNow); f = r.a; v = r.w; cd2 = v.cd;
    if (kind === "spoiler") {
      total = 0; S = 0; down = drag = 0; slope = 2 * Math.PI;
      const tail = f.cp.filter((_, i) => f.ty[i] !== 0 && f.xm[i] > 0.86 && f.tx[i] < 0).reduce((a, c, _, z) => a + c / z.length, 0);
      l.verdict(s.lip ? "The lip raises pressure on the tail" : "The curved roof lifts the car", s.lip ? "Air slows in front of the spoiler and presses down on the tail." : "Fast air over the roof means low pressure on top. Raise the spoiler to fight it.");
      l.readout([["Average pressure on the tail, Cp", tail.toFixed(2)], ["Fastest air over the roof", `${(Math.max(...f.vt.filter((_, i) => f.tx[i] < 0).map(Math.abs)) * V * 3.6).toFixed(0)} km/h`]]);
      box = [-0.25, 1.35];
    } else {
      const span = s.span as number;
      S = span * CHORD; slope = (solve(build(flapNow, 1), kind === "front").cl - f.cl) * (180 / Math.PI);
      F = finite(r.cl, slope, span / CHORD, 0.2 / span, kind === "front" ? (s.height as number) / 1000 / span : null);
      const q = 0.5 * RHO * V * V; down = q * S * F.CL; drag = q * S * (F.CL ** 2 / Math.PI / F.arE + v.cd); total = 1;
      const fast = Math.max(...f.vt.map(Math.abs)) * V * 3.6, bad = Math.min(...v.sep), high = v.sep[1] < v.sep[0] ? "flap" : "main wing";
      l.verdict(s.drs && kind === "rear" ? "Flap open: low drag" : bad < 0.6 ? `The ${high} is stalling` : "The air is following the wing", bad < 0.6 ? `The flow breaks away ${Math.round(bad * 100)}% of the way along it. A steeper angle now adds drag, not grip.` : `Each kilogram of drag buys ${(down / drag).toFixed(1)} kg of downforce.`);
      l.readout([["Downforce", `${Math.round(down / G)} kg`], ["Drag", `${Math.round(drag / G)} kg`], ["Power to push it", `${Math.round((drag * V) / 1000)} kW`], ["Fastest air", fast > 1000 ? "beyond this model" : `${fast.toFixed(0)} km/h`]]);
      box = [-0.75, 2.35];
    }
    const mid = f.ym.reduce((a, c) => a + c, 0) / f.ym.length, w = box[1] - box[0], H = (w * l.figure.clientHeight) / Math.max(l.figure.clientWidth, 1), lo = f.ground ? 0 : mid - H / 2, N = 22;
    lines = Array.from({ length: N }, (_, i) => streamline(f, box[0], lo + (H * (i + 0.5)) / N, box[1], w / 110));
    const key = [s.kind, s.angle, s.height, s.span, s.speed].join();
    if (kind !== "spoiler" && key !== sweepKey) { sweepKey = key; sweep = Array.from({ length: 13 }, (_, i) => { const x = wing((i * 50) / 12); return { a: (i * 50) / 12, ideal: x.a.cl, real: x.cl }; }); }
    const amber = css("--accent"), blue = css("--blue");
    const c0 = f.els.map((e) => [Math.min(...e.pts.map((p) => p[0])), e.chord]);
    plot(l.plots[0], { xlab: "distance along the wing (chords)", ylab: "Cp (down = suction)", zero: true, series: f.els.map((_, k) => { const i = f.start[k], j = f.start[k + 1]; return { x: f.xm.slice(i, j), y: f.cp.slice(i, j), color: k ? blue : amber }; }), y: undefined, x: [c0[0][0] - 0.02, Math.max(...f.xm) + 0.02] });
    l.plots[1].parentElement!.hidden = kind === "spoiler";
    if (kind !== "spoiler") plot(l.plots[1], { xlab: "flap angle (degrees)", ylab: "section downforce coefficient", zero: true, series: [{ x: sweep.map((p) => p.a), y: sweep.map((p) => p.ideal), color: css("--muted"), dash: [4, 4] }, { x: sweep.map((p) => p.a), y: sweep.map((p) => p.real), color: amber, width: 2.5 }], dots: [{ x: flapNow, y: r.cl, color: css("--fg") }] });
  };
  l.on.draw = (dt) => {
    t += dt;
    const { g, w, h } = pen(l.figure), k = w / (box[1] - box[0]), mid = f.ym.reduce((a, c) => a + c, 0) / f.ym.length, base = f.ground ? h - 26 : h / 2 + mid * k, X = (x: number) => (x - box[0]) * k, Y = (y: number) => base - y * k;
    const line = css("--flowline");
    g.lineWidth = 1.3; g.strokeStyle = line;
    for (const p of lines) { g.beginPath(); p.forEach(([a, b], i) => (i ? g.lineTo(X(a), Y(b)) : g.moveTo(X(a), Y(b)))); g.stroke(); }
    // dots ride the streamlines at the local air speed
    g.fillStyle = css("--fg");
    for (const p of lines) {
      const T = [0]; for (let i = 1; i < p.length; i++) { const d = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); T.push(T[i - 1] + d / Math.max(0.15, speedAt(p[i]))); }
      const end = T[T.length - 1], gap = 0.55;
      for (let q = (t * 0.45) % gap; q < end; q += gap) { let i = 1; while (T[i] < q) i++; const a = (q - T[i - 1]) / (T[i] - T[i - 1]), x = p[i - 1][0] + a * (p[i][0] - p[i - 1][0]), y = p[i - 1][1] + a * (p[i][1] - p[i - 1][1]); g.beginPath(); g.arc(X(x), Y(y), 1.8, 0, 7); g.fill(); }
    }
    if (f.ground) { g.fillStyle = css("--road"); g.fillRect(0, Y(0), w, h); }
    f.els.forEach((e, q) => {
      g.beginPath(); e.pts.forEach(([a, b], i) => (i ? g.lineTo(X(a), Y(b)) : g.moveTo(X(a), Y(b)))); g.closePath(); g.fillStyle = css("--card"); g.fill();
      g.lineWidth = 6; g.lineCap = "round";
      for (let i = f.start[q]; i < f.start[q + 1]; i++) { g.strokeStyle = cpColor(f.cp[i], 5); g.beginPath(); g.moveTo(X(f.xm[i] - (f.tx[i] * f.len[i]) / 2), Y(f.ym[i] - (f.ty[i] * f.len[i]) / 2)); g.lineTo(X(f.xm[i] + (f.tx[i] * f.len[i]) / 2), Y(f.ym[i] + (f.ty[i] * f.len[i]) / 2)); g.stroke(); }
      g.lineCap = "butt";
      if (s.kind === "spoiler") return;
      const cx = e.pts.reduce((a, p) => a + p[0], 0) / e.pts.length, cy = Math.min(...e.pts.filter((p) => Math.abs(p[0] - cx) < 0.1).map((p) => p[1]));
      arrow(g, X(cx), Y(cy) + 6, 0, Math.min(90, 26 * f.clEl[q] * v.keep[q]), css("--accent"), 5);
    });
    if (s.kind === "spoiler") {
      // at true scale the lip is only a few pixels tall, so show the tail magnified, with the plain tail dashed
      const M = 4, iw = Math.min(210, w * 0.42), ih = 118, ix = w - iw - 12, iy = 12, tip = plain.pts[0], kk = k * M;
      const px = (x: number) => ix + iw - 24 + (x - tip[0]) * kk, py = (y: number) => iy + ih * 0.7 - (y - tip[1]) * kk;
      const trace = (e: Element) => { g.beginPath(); e.pts.forEach(([a, b], i) => (i ? g.lineTo(px(a), py(b)) : g.moveTo(px(a), py(b)))); g.closePath(); };
      g.save(); g.beginPath(); g.roundRect(ix, iy, iw, ih, 8); g.fillStyle = css("--bg"); g.fill(); g.strokeStyle = css("--line"); g.lineWidth = 1; g.stroke(); g.clip();
      trace(f.els[0]); g.fillStyle = css("--card"); g.fill(); g.strokeStyle = css("--accent"); g.lineWidth = 2.5; g.stroke();
      trace(plain); g.strokeStyle = css("--muted"); g.lineWidth = 1.3; g.setLineDash([4, 4]); g.stroke(); g.setLineDash([]);
      g.fillStyle = css("--fg"); g.font = "12px system-ui, sans-serif"; g.textAlign = "right"; g.textBaseline = "alphabetic"; g.fillText(`Tail, ${M} times larger`, ix + iw - 10, iy + 18);
      g.fillStyle = css("--muted"); g.fillText("Dashed: no spoiler", ix + iw - 10, iy + ih - 9); g.restore();
    }
  };
  const memo = new WeakMap<P2, number>();                             // air speed at each streamline point, worked out once
  function speedAt(p: P2) {
    let u = memo.get(p);
    if (u === undefined) { u = Math.hypot(...velocity(f, p[0], p[1])); memo.set(p, u); }
    return u;
  }
});
