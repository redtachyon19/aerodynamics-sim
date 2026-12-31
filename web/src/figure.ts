// The figure: the 3D car, on the page colour, with every force and its live reading on top.
import { $, fmtN, type Lab } from "./lab";
import { BG, INK, PURPLE, RED, SOFT } from "./palette";
import { Scene, type Flaps, type Frame, type View } from "./scene";
import { flapsOf } from "./sim/experiments";
import { hasWing } from "./sim/setup";
import type { Kind, Live } from "./sim/theory";

export interface Look { bg: string; ink: string; soft: string; colors: Record<Kind, string> }
export const PAPER: Look = { bg: BG, ink: INK, soft: SOFT, colors: { down: PURPLE, drag: RED, drive: PURPLE, weight: SOFT, tyre: SOFT, sum: INK } };
export const CAMS: Record<string, [View, string][]> = {
  tunnel: [["front", "Front"], ["rear", "Rear"], ["frontWing", "Front wing"], ["rearWing", "Rear wing"], ["side", "Side"], ["under", "Under"], ["top", "Top"]],
  ride: [["side", "Side"], ["front", "Front"], ["rear", "Rear"], ["top", "Top"]],
  straight: [["duo", "Chase"], ["front", "Front"], ["side", "Side"], ["top", "Top"]],
  corner: [["bend", "Outside"], ["chase", "Chase"], ["wide", "Wide"], ["top", "Top"]],
  follow: [["pair", "Both cars"], ["chase", "Chase"], ["front", "Front"], ["side", "Side"]],
  lap: [["chase", "Chase"], ["front", "Front"], ["side", "Side"], ["wide", "Wide"]],
};
/** Views of this car: no close-up of a wing it does not have. */
export const camsOf = (id: string, car: string) => CAMS[id].filter(([c]) => (c !== "frontWing" || hasWing(car, "front")) && (c !== "rearWing" || hasWing(car, "rear")));
const NICE = [0.5, 1, 2, 5, 10, 15, 20, 25, 30, 40, 50, 100].map((k) => k * 1e3), sub = (s: string) => { const [a, b] = s.split("_"); return `<tspan font-style="italic">${a}</tspan>${b ? `<tspan dx="1" dy="4" font-size=".78em">${b}</tspan><tspan dy="-4">&#8203;</tspan>` : ""}`; };
export class Figure {
  sc: Scene; hot = ""; cam: View = "front"; pressure = true; air = true; arrows = true; twin = true;
  private svg: SVGSVGElement; private drawn = ""; private aimed = ""; private twinKey = ""; private trackKey = ""; private car = ""; private full = 5e3; private ids = new Set<string>(); private eased = new Map<string, number>();
  constructor(private lab: Lab, public box: HTMLElement) {
    box.insertAdjacentHTML("afterbegin", `<canvas></canvas><svg class="vec" aria-hidden="true"></svg>`);
    const cv = $<HTMLCanvasElement>("canvas", box); this.sc = new Scene(cv); this.svg = $<SVGSVGElement>("svg", box); this.sc.showArrows = false;
    lab.on((w) => { if (w === "exp") { this.aimed = ""; this.cam = CAMS[lab.exp.id][0][0]; this.pressure = ["tunnel", "ride"].includes(lab.exp.id); this.air = ["tunnel", "follow"].includes(lab.exp.id); } else if (w === "car") { this.aimed = ""; if (!camsOf(lab.exp.id, lab.s.car).some(([c]) => c === this.cam)) this.cam = CAMS[lab.exp.id][0][0]; } this.scale(); });
    new ResizeObserver(() => { this.sc.resize(); this.aimed = ""; }).observe(box);
  }
  view(c: View) { this.cam = c; this.aimed = ""; }
  /** The length of the longest arrow is a round number of newtons, fixed for the whole run. */
  private scale() { const id = this.lab.exp.id, m = Math.max(...this.lab.vectors(this.lab.live()).map((v) => Math.abs(v.N)).filter(Number.isFinite), id === "straight" ? 13e3 : id === "follow" ? 12e3 : 0); this.full = NICE.find((k) => k >= (id === "lap" ? 45e3 : m * 0.98)) ?? 1e5; }
  /** Pointing at a total lights every arrow in it; pointing at something with no arrow changes nothing. */
  private lit(id: string, k?: Kind) { const h = this.hot; return !h || !this.ids.has(h) && h !== "F" || (h === "F" && !this.ids.has("F") ? k === "down" : h === id); }
  /** Move the camera once when the view is chosen, then leave it to the reader's hand. */
  private aim() {
    const id = this.lab.exp.id, key = `${id},${this.cam}`; if (this.aimed === key || !this.box.clientWidth) return;
    const first = !this.aimed.startsWith(id); this.aimed = key; this.sc.setView(this.cam, first);
  }
  /** What the scene holds: your car, the other car and the road. Rebuilt only when one of them changes. */
  private stage() {
    const { lab, sc } = this, e = lab.exp, [A, B] = lab.sides;
    if (this.car !== A.s.car) { sc.setCar(A.M.car); this.car = A.s.car; }
    const same = e.twin === "ghost" && e.id !== "straight" && JSON.stringify(A.s) === JSON.stringify(B.s), tk = e.twin && !same ? `${e.twin}${B.s.car}` : "";       // an identical ghost would sit inside your car
    if (tk !== this.twinKey) { sc.setTwin(tk ? B.M.car : null, e.twin ?? "ghost"); this.twinKey = tk; }
    const s = A.s, k = e.track ? `${e.id}${e.id === "straight" || e.id === "follow" ? s.length : e.id === "corner" ? s.radius : JSON.stringify(s)}` : "";
    if (k !== this.trackKey) { const T = e.track?.(A, lab.now); sc.setTrack(T?.t ?? null, T?.closed, T?.speed ?? null); this.trackKey = k; }
  }
  /** Flaps swing over a fraction of a second for the eye. The sums switch at once. */
  private swing(id: string, f: Flaps, dt: number): Flaps { const out = { ...f }; for (const k of ["frontOpen", "rearOpen"] as const) { const n = id + k, v = this.eased.get(n) ?? f[k], w = v + (f[k] - v) * (1 - Math.exp(-dt * 10)); this.eased.set(n, w); out[k] = w; } return out; }
  draw(dt: number, l: Live) {
    this.stage(); this.aim(); const { sc } = this, L = PAPER, s = this.lab.s, id = this.lab.exp.id, f = this.lab.frame() as Partial<Frame>, go = this.lab.playing ? dt : 0;
    sc.showFlow = this.air; sc.setPressure(this.pressure);
    const twin = this.twin || id === "follow" ? f.twin : null;
    sc.frame(go, { V: l.V, flowMean: (l.hf + l.hr) / 2, flowRake: l.hr - l.hf, ...f, hf: l.hf, hr: l.hr, forces: [], flaps: this.swing("a", f.flaps ?? flapsOf(s, l.open !== "none"), dt), twin: twin ? { ...twin, flaps: this.swing("b", twin.flaps, dt) } : null });
    const w = this.box.clientWidth, h = this.box.clientHeight, fs = 16, still = id === "tunnel" || id === "ride", o: string[] = [], lab: { x: number; y: number; h: number; a: string; t: string; c: string; id: string; k?: Kind; up: boolean; ax: number; ay: number }[] = [];
    this.svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
    const P = (x: number, y: number, z: number): [number, number] => { const p = sc.at(x, y, z); return [p.x, p.y]; };
    const oth = sc.other();
    if (oth) { const q = sc.at(oth[0] + 1.8, oth[1], Math.max(1.25, (this.lab.sides[1].M.car.info.tall ?? 0) + 0.15)); if (q.ok && q.x > 0 && q.x < w && q.y > 0 && q.y < h - 34) lab.push({ x: q.x, y: q.y - 6, h: 20, a: "middle", t: id === "follow" ? "Car ahead" : "Ghost", c: L.soft, id: "", up: false, ax: 0, ay: 0 }); }
    const vecs = this.arrows ? this.lab.vectors(l).filter((v) => this.cam === "frontWing" ? v.id === "Front wing" : this.cam === "rearWing" ? v.id === "Rear wing" : still || (v.id !== "W" && v.id !== "N")) : []; this.ids = new Set(vecs.map((v) => v.id));
    for (const v of vecs) {
      const len = ((id === "ride" ? 0.75 : still ? 1.35 : 2.7) * v.N) / this.full, c = L.colors[v.kind], dim = this.lit(v.id, v.kind) ? 1 : 0.25, down = v.dir[2] === -1, B = v.at, E: [number, number, number] = [B[0] + v.dir[0] * len, B[1] + v.dir[1] * len, B[2] + v.dir[2] * len];
      // down arrows end on the part they press; a negative one starts there and points up. Weight and tyre loads start where they act.
      const S: [number, number, number] = [B[0], B[1], B[2] + Math.abs(len)];
      let a: [number, number], b: [number, number];
      if (down) [a, b] = v.N >= 0 ? [P(...S), P(...B)] : [P(...B), P(...S)];
      else if (v.id === "W") [a, b] = [P(...B), P(B[0], 0, B[2] - len)]; else if (v.id === "N" || v.id === "B") [a, b] = [P(B[0], 0, B[2] - len), P(...B)]; else [a, b] = [P(...B), P(...E)];
      const dx = b[0] - a[0], dy = b[1] - a[1], D = Math.hypot(dx, dy);
      const ux = dx / (D || 1), uy = dy / (D || 1), hd = Math.min(11, D * 0.6), hx = b[0] - ux * hd, hy = b[1] - uy * hd;
      if (D > 2) o.push(v.limit ? `<g opacity="${dim}"><path d="M${a[0]} ${a[1]}L${b[0]} ${b[1]}" stroke="${L.ink}" stroke-width="1.4" stroke-dasharray="5 4"/><path d="M${b[0] - uy * 9} ${b[1] + ux * 9}L${b[0] + uy * 9} ${b[1] - ux * 9}" stroke="${L.ink}" stroke-width="2"/></g>`
        : `<g opacity="${dim}"><path d="M${a[0]} ${a[1]}L${hx} ${hy}" stroke="${L.bg}" stroke-width="6"/><path d="M${a[0]} ${a[1]}L${hx} ${hy}" stroke="${c}" stroke-width="2.6"/><path d="M${b[0]} ${b[1]}L${hx - uy * 5} ${hy + ux * 5}L${hx + uy * 5} ${hy - ux * 5}Z" fill="${c}"/></g>`);
      const vert = Math.abs(uy) > 0.75 || D < 2, top = Math.min(a[1], b[1]), bot = Math.max(a[1], b[1]), under = v.id === "N" || v.id === "B" || v.id === "W", tip = v.id === "Fy" || v.limit;
      lab.push({ x: under ? a[0] + 10 : vert && !tip ? a[0] : tip ? b[0] + ux * 14 : v.id === "D" ? b[0] + 8 : (a[0] + b[0]) / 2, y: under ? bot + (v.id === "W" ? -6 : 2) : tip ? b[1] + uy * 14 + (v.limit ? -8 : 14) : vert ? top - 10 : v.id === "D" ? b[1] + 2 : Math.max(a[1], b[1]) + 24, h: 20, a: under || v.id === "D" ? "start" : tip ? (ux < 0 ? "end" : "start") : "middle", t: `${sub(v.sym)}<tspan font-weight="600"> ${fmtN(v.N)} N</tspan>`, c: v.limit ? L.ink : c, id: v.id, k: v.kind, up: vert && !under && !tip, ax: a[0], ay: top });
    }
    // labels that would touch are lifted, and keep a thin line to their arrow
    const up = lab.filter((q) => q.up).sort((a, b) => b.y - a.y), put: typeof lab = [];
    for (const q of up) { let go = true; while (go) { go = false; for (const p of put) if (Math.abs(p.x - q.x) < fs * 7.6 && Math.abs(p.y - q.y) < 21) { q.y = p.y - 21; go = true; } } put.push(q); if (q.ay - q.y > 24) o.push(`<path d="M${q.ax} ${q.ay - 3}V${q.y + 5}" stroke="${q.c}" stroke-width="1" opacity=".6"/>`); }
    {                                                      // seen from any angle, so any two may meet: move the lower one down
      const box = (q: (typeof lab)[0]) => { const n = q.t.replace(/<[^>]*>|&#8203;/g, "").length * fs * 0.54, x = q.a === "start" ? q.x : q.a === "end" ? q.x - n : q.x - n / 2; return [x, x + n]; }, set: typeof lab = [];
      const lid = 52; for (const q of lab) q.y = Math.max(lid, q.y);
      for (const q of lab.sort((a, b) => a.y - b.y)) { const [a0, a1] = box(q); for (const p of set) { const [b0, b1] = box(p); if (a0 < b1 + 4 && b0 < a1 + 4 && Math.abs(q.y - p.y) < 20) q.y = p.y + 20; } set.push(q); }
    }
    for (const q of lab) o.push(`<text x="${Math.min(w - (q.a === "start" ? fs * 6.4 : 4), Math.max(q.a === "middle" ? fs * 3.5 : 6, q.x))}" y="${Math.max(16, Math.min(h - 6, q.y))}" text-anchor="${q.a}" data-c="${q.c}" font-size="${fs}" opacity="${q.id === "" || this.lit(q.id, q.k) ? 1 : 0.3}" HALO>${q.t}</text>`);
    const all = o.join("").replace(/<text ([^>]*) HALO>(.*?)<\/text>/g, (_, a, t) => { const c = a.match(/data-c="([^"]*)"/)[1]; return `<text ${a} fill="${L.bg}" stroke="${L.bg}" stroke-width="6" stroke-linejoin="round">${t}</text><text ${a} fill="${c}">${t}</text>`; });
    if (all !== this.drawn) { this.drawn = all; this.svg.innerHTML = all; }
  }
}
