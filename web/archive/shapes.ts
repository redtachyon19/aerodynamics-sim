// Outlines for the live 2D tunnel, in cells. x runs downstream, y is height above the road.
import { naca } from "./airfoil.ts";
type P = [number, number];
export const NX = 420, NY = 150;
/** wheels are drawn but do not block the air: in 2D they would be walls sealing off the floor. */
export interface Shape { wheels?: { x: number; y: number; r: number }[]; polys: { tag: number; pts: P[] }[]; discs: { tag: number; x: number; y: number; r: number }[]; ref: number }
/** Side view of a fastback car, L cells long, nose at x0. */
export function fastback(x0: number, L: number, tag: number): Shape {
  const at = (p: P[]): P[] => p.map(([a, b]) => [x0 + a * L, b * L]);
  const body = at([[0.0, 0.07], [0.0, 0.14], [0.03, 0.175], [0.22, 0.215], [0.36, 0.285], [0.46, 0.295], [0.60, 0.28], [0.80, 0.235], [0.985, 0.18], [1.0, 0.16], [1.0, 0.075], [0.97, 0.05], [0.05, 0.05]]);
  const polys = [{ tag, pts: body }];
  return { polys, discs: [], wheels: [0.19, 0.81].map((a) => ({ x: x0 + a * L, y: 0.062 * L, r: 0.062 * L })), ref: L };
}
export type Preset = "car" | "wing" | "follow" | "cylinder" | "empty";
export function shape(p: Preset, h = 14): Shape {
  if (p === "car") return fastback(110, 130, 1);
  if (p === "follow") { const a = fastback(60, 95, 1), b = fastback(60 + 95 + h, 95, 2); return { polys: [...a.polys, ...b.polys], discs: [], wheels: [...a.wheels!, ...b.wheels!], ref: 95 }; }
  if (p === "wing") return { polys: [{ tag: 1, pts: naca(0.06, 0.4, 0.14, 80, 80, 10, [130, h + 8]).pts }], discs: [], ref: 80 };
  if (p === "cylinder") return { polys: [], discs: [{ tag: 1, x: 120, y: NY / 2 + 0.3, r: 12 }], ref: 24 };
  return { polys: [], discs: [], ref: 100 };
}
export function tagAt(s: Shape, x: number, y: number): number {
  for (const d of s.discs) if ((x - d.x) ** 2 + (y - d.y) ** 2 < d.r * d.r) return d.tag;
  for (const { tag, pts } of s.polys) {
    let c = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [a, b] = pts[i], [p, q] = pts[j]; if (b > y !== q > y && x < ((p - a) * (y - b)) / (q - b) + a) c = !c; }
    if (c) return tag;
  }
  return 0;
}
