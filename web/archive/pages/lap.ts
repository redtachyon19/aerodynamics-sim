import { G, RHO } from "../model/constants";
import { lap as solveLap, polar, setup, type Lap } from "../model/corner";
import { TRACKS } from "../model/tracks";
import { lesson, n, pen } from "../lesson";
import { css, plot } from "../panels";

let cl = 4, L: Lap, best = 4, tBest = 0, grid: number[] = [], times: number[] = [], tr = TRACKS[0], act = false;
const mmss = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, "0")}`;
export const lapPage = lesson({
  id: "lap", name: "Lap time", question: "How much wing is the right amount?", tall: 430, caption: "Blue: slow. Amber: fast. The dot drives the lap 1.5 times faster than real time.",
  lead: "More wing is faster in corners and slower on straights. The app drives a full lap at the limit for every wing size and finds the quickest.",
  state: { cl: 3, track: "0", active: false },
  controls: [
    { id: "track", label: "Circuit", options: TRACKS.map((t, i) => [`${i}`, t.name]) },
    { id: "cl", label: "Downforce area CLA", min: 1, max: 8, step: 0.25, fmt: (v) => `${v.toFixed(2)} m²` },
    { id: "active", toggle: "Active aero: flat wings on straights" },
  ],
  plots: ["Speed round the lap", "Lap time against downforce"],
  idea: `<p>A lap is a chain of corners joined by straights. In each corner the tyres set the limit. On each straight the engine and drag do. Before each corner the driver brakes as late as the tyres allow.</p>
    <p>Add wing and every corner gets quicker, but the car is slower at the end of every straight. Somewhere between lies the <b>best compromise</b>, and it is different for every circuit. The curve is flat near the bottom, so being slightly off costs little. That leaves room to pick more top speed for overtaking, or more grip to protect the tyres.</p>`,
  steps: [
    { title: "The cost of downforce", text: "Total drag has a fixed part, from the wheels and body, and a part that grows with downforce squared: the induced drag from the Wings page.",
      tex: String.raw`C_DA = 0.80 + 0.031\,(C_LA)^2`, now: () => String.raw`C_DA = 0.80 + 0.031\times${n(cl)}^2 = ${n(polar(cl))}\ \text{m}^2` },
    { title: "First limit: corners", text: "At each point the track bends with curvature $\\kappa = 1/R$. The grip equation from the Cornering page gives the highest speed there.",
      tex: String.raw`m\,\kappa\,v_{\text{corner}}^2 = \mu(N)\,N`, now: () => String.raw`\text{slowest corner: } ${n(Math.min(...L.v) * 3.6, 0)}\ \text{km/h},\quad\text{tightest radius } ${n(1 / Math.max(...tr.k.map(Math.abs)), 0)}\ \text{m}` },
    { title: "One tyre, two jobs", text: "A tyre has a fixed total grip. What it spends on turning is not available for braking or accelerating. The two share it like the sides of a right-angled triangle, which is called the friction circle.",
      tex: String.raw`\left(\frac{a_x}{a_{\max}}\right)^2+\left(\frac{a_y}{a_{\max}}\right)^2\le 1`, now: () => String.raw`\text{this lap: up to } ${n(Math.max(...L.gLat.map(Math.abs)), 1)}\,g\ \text{sideways},\quad ${n(-Math.min(...L.gLong), 1)}\,g\ \text{braking}` },
    { title: "Second limit: accelerating", text: "Start at the slowest corner and work forwards. Over each short step $\\Delta s$ the car gains only what the engine and rear tyres allow.",
      tex: String.raw`v_{i+1}^2 = v_i^2 + 2\,\Delta s\left(\frac{F_{\text{drive}}-D}{m}\right)`, now: () => String.raw`\text{top speed reached: } ${n(L.top * 3.6, 0)}\ \text{km/h}` },
    { title: "Third limit: braking", text: "Then work backwards from every corner. How fast could the car have been one step earlier and still slow down in time? Drag helps here.",
      tex: String.raw`v_{i-1}^2 = v_i^2 + 2\,\Delta s\left(\frac{F_{\text{brake}}+D}{m}\right)`, now: () => String.raw`\text{drag alone at top speed: } ${n((0.5 * RHO * polar(cl) * (act ? 0.65 : 1) * L.top ** 2) / setup(cl).mass / G, 1)}\,g\ \text{of braking, just by lifting off}` },
    { title: "Lap time", text: "The true speed at each point is the lowest of the three. Add up the time for every step. The best wing is where a small change makes no difference.",
      tex: String.raw`T = \sum_i\frac{\Delta s}{\tfrac12(v_i+v_{i+1})},\qquad \frac{dT}{d(C_LA)} = 0`, now: () => String.raw`T = ${n(L.time)}\ \text{s},\qquad \text{best } ${n(tBest)}\ \text{s at } C_LA = ${n(best)}\ \text{m}^2` },
  ],
  race: `<p><b>Different tracks, different wings.</b> Switch to the tight circuit. The best setting is now the most wing on offer, because there is hardly a straight to lose time on. Teams bring low-drag wings to Monza and their biggest wings to Monaco for exactly this reason.</p>
    <p><b>Active aero</b> breaks the compromise. With flat wings on straights the car keeps its corner grip without paying full drag, so the best wing gets bigger <b>and</b> the lap gets quicker.</p>
    <p><b>Qualifying and racing.</b> In qualifying only this lap time matters. In a race, a little less wing makes a car harder to pass on the straight, and drivers often give up a tenth for that.</p>`,
  limits: ["The car follows the middle of the track. A real driver straightens the corners by using its full width.", "The circuits are made up, and flat.", "Gears, tyre wear, fuel and battery limits are left out.", "The link between drag and downforce is illustrative. Active aero removes 35% of drag where the track is nearly straight, which is an assumption.", "The car switches instantly between accelerating and braking."],
}, (l) => {
  const { s } = l;
  let t = 0, key = "";
  l.on.change = () => {
    cl = s.cl as number; tr = TRACKS[+(s.track as string)]; act = s.active as boolean;
    const a = act ? 0.35 : 0, k = `${s.track}${act}`;
    if (k !== key) { key = k; grid = Array.from({ length: 29 }, (_, i) => 1 + i * 0.25); times = grid.map((c) => solveLap(tr, setup(c), a).time); tBest = Math.min(...times); best = grid[times.indexOf(tBest)]; }
    L = solveLap(tr, setup(cl), a);
    const off = L.time - tBest;
    l.verdict(off < 0.005 ? "This is the quickest setup" : `${off.toFixed(2)} s slower than the best`, off < 0.005 ? (best === grid[grid.length - 1] ? "This circuit wants all the wing it can get." : "Corner speed and top speed are in balance.") : cl < best ? "Too little wing: it loses more in the corners than it gains on the straights." : "Too much wing: it is dragging down the straights.");
    l.readout([["Lap time", mmss(L.time)], ["Top speed", `${(L.top * 3.6).toFixed(0)} km/h`], ["Slowest corner", `${(Math.min(...L.v) * 3.6).toFixed(0)} km/h`], ["Lap spent off the brakes", `${(L.full * 100).toFixed(0)}%`]]);
    const amber = css("--accent");
    plot(l.plots[0], { xlab: "distance (m)", ylab: "km/h", y: [0, 380], series: [{ x: L.v.map((_, i) => i * tr.ds), y: L.v.map((v) => v * 3.6), color: amber }] });
    plot(l.plots[1], { xlab: "downforce area (m²)", ylab: "seconds", series: [{ x: grid, y: times, color: amber, width: 2.5 }], dots: [{ x: best, y: tBest, color: css("--good"), ring: true, r: 8 }, { x: cl, y: L.time, color: css("--fg") }] });
  };
  l.on.draw = (dt) => {
    t = (t + dt * 1.5) % L.time;
    const { g, w, h } = pen(l.figure), x0 = Math.min(...tr.x), x1 = Math.max(...tr.x), y0 = Math.min(...tr.y), y1 = Math.max(...tr.y), k = Math.min((w - 70) / (x1 - x0), (h - 40) / (y1 - y0)), X = (i: number) => (w - (x1 - x0) * k) / 2 + (tr.x[i] - x0) * k, Y = (i: number) => (h + (y1 - y0) * k) / 2 - (tr.y[i] - y0) * k, N = tr.x.length, lo = Math.min(...L.v), hi = L.top;
    g.lineCap = "round"; g.lineWidth = 17; g.strokeStyle = css("--road"); g.beginPath(); for (let i = 0; i <= N; i++) (i ? g.lineTo(X(i % N), Y(i % N)) : g.moveTo(X(0), Y(0))); g.stroke();
    g.lineWidth = 7;
    for (let i = 0; i < N; i += 3) { const j = (i + 3) % N, q = (L.v[i] - lo) / (hi - lo); g.strokeStyle = `color-mix(in oklab, ${css("--accent")} ${Math.round(q * 100)}%, ${css("--blue")})`; g.beginPath(); g.moveTo(X(i), Y(i)); g.lineTo(X(j), Y(j)); g.stroke(); }
    let i = 0; while (i < N - 1 && L.t[i + 1] < t) i++;
    g.fillStyle = css("--fg"); g.beginPath(); g.arc(X(i), Y(i), 8, 0, 7); g.fill(); g.strokeStyle = css("--card"); g.lineWidth = 2; g.stroke();
    l.hud(`<span><b>${mmss(t)}</b></span><span>${(L.v[i] * 3.6).toFixed(0)} km/h</span><span>${Math.abs(L.gLat[i]).toFixed(1)} g sideways</span>${act ? `<span>wings ${L.low[i] ? "flat" : "up"}</span>` : ""}`);
  };
});
