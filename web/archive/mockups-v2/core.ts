// Shared by the five mock-ups: the real car, the real sums, and a 3D stage whose colours each mock-up picks.
import * as THREE from "three";
import { loadCar } from "../src/data";
import { Scene, type Frame } from "../src/scene";
import { model, type Model } from "../src/sim/aero";
import { EXPERIMENTS, flapsOf, type Sol } from "../src/sim/experiments";
import { DEFAULT, type Setup } from "../src/sim/setup";
export { DEFAULT, type Setup, type Sol, type Frame };
export const $ = <T extends Element = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector<T>(s)!;
export const CARS: [string, string][] = [["2021", "2021 car"], ["2022", "2022 car"], ["2023", "2023 to 2025 car"], ["2026", "2026 car"]];
const models = new Map<string, Model>();
export async function need(...keys: string[]) { for (const k of keys) if (!models.has(k)) models.set(k, model(k, await loadCar(k))); }
export const get = (k: string) => models.get(k)!;
export const side = (s: Setup) => ({ s, M: get(s.car) });
export const exp = (id: string) => EXPERIMENTS.find((e) => e.id === id)!;
export const solve = (id: string, s: Setup, ref: Setup = s): Sol => exp(id).solve(side(s), side(ref));
export const lapTime = (t: number, dp = 2) => `${Math.floor(t / 60)}:${(t % 60).toFixed(dp).padStart(dp + 3, "0")}`;
export const signed = (v: number, dp = 0) => (Math.abs(v) < 0.5 * 10 ** -dp ? "0" : (v > 0 ? "+" : "−") + Math.abs(v).toFixed(dp));
export class Stage {
  sc: Scene; private any: any; car = ""; private ground?: string;
  constructor(public canvas: HTMLCanvasElement, private bg: string, o: { dark?: boolean; shadow?: number; ground?: string; orbit?: boolean } = {}) {
    this.sc = new Scene(canvas); this.any = this.sc; this.sc.setTheme(!!o.dark); this.sc.showArrows = false; this.sc.showFlow = false; this.ground = o.ground;
    const m = new THREE.ShadowMaterial({ opacity: o.shadow ?? 0.28 }); (m as any).map = null; (m as any).color = new THREE.Color("#000"); this.any.road.material = m;
    this.any.controls.enabled = !!o.orbit; this.any.controls.enableZoom = false;
    new ResizeObserver(() => { this.sc.resize(); this.cam && this.look(...this.cam); }).observe(canvas);
  }
  fov = 0;                                                              // a long lens (small angle) makes the view read like a drawing
  private cam?: [number[], number[], number];
  /** Camera at p looking at t, stepped back until `half` metres either side fit. */
  look(p: number[], t: number[], half: number) {
    if (this.fov) { this.sc.camera.fov = this.fov; this.sc.camera.updateProjectionMatrix(); }
    this.cam = [p, t, half]; const c = this.sc.camera, P = new THREE.Vector3(...(p as [number, number, number])), T = new THREE.Vector3(...(t as [number, number, number]));
    P.sub(T).normalize().multiplyScalar(half / (Math.tan((c.fov * Math.PI) / 360) * c.aspect)).add(T);
    this.any.camGoal = null; c.position.copy(P); this.any.controls.target.copy(T);
  }
  use(k: string) { if (k !== this.car) { this.sc.setCar(get(k).car); this.car = k; } }
  draw(dt: number, s: Setup, V: number, f: Partial<Frame> = {}, open = false) {
    this.use(s.car);
    const c = new THREE.Color(this.bg); this.any.scene.background = c; this.any.scene.fog = this.ground ? new THREE.Fog(c, 40, 300) : null;
    if (this.ground) this.any.ground.material.color.set(this.ground);
    this.sc.frame(dt, { V, hf: (s.height - s.rake / 2) / 1e3, hr: (s.height + s.rake / 2) / 1e3, flowMean: s.height / 1e3, flowRake: s.rake / 1e3, forces: [], flaps: flapsOf(s, open), ...f });
  }
  /** Page position of a point on the car (metres: back from the front axle, across, up). */
  at(x: number, y: number, z: number): [number, number] { const p = new THREE.Vector3(x, y, z).applyMatrix4(this.any.world.matrixWorld).project(this.sc.camera); return [((p.x + 1) / 2) * this.canvas.clientWidth, ((1 - p.y) / 2) * this.canvas.clientHeight]; }
}
export function loop(f: (dt: number) => void) { let l = 0; const g = (t: number) => { requestAnimationFrame(g); const d = Math.min(0.05, (t - l) / 1000); l = t; f(d); }; requestAnimationFrame(g); }
export const options = (o: [string, string][], v: string) => o.map(([a, b]) => `<option value="${a}" ${a === v ? "selected" : ""}>${b}</option>`).join("");
