// A wing section with the pressure on it, drawn as arrows normal to the surface, and the air flowing past.
import { streamline } from "./model/airfoil";
import { css } from "./panels";
import type { WingFlow } from "./sim/aero";
export function drawSection(cv: HTMLCanvasElement, W: WingFlow) {
  const w = cv.clientWidth, h = cv.clientHeight, d = Math.min(devicePixelRatio, 2), { f } = W;
  if (!w || !h) return;
  cv.width = Math.round(w * d); cv.height = Math.round(h * d);
  const g = cv.getContext("2d")!, xs = f.xm, x0 = Math.min(...xs), x1 = Math.max(...xs), ym = (Math.min(...f.ym) + Math.max(...f.ym)) / 2, k = (w * 0.66) / (x1 - x0), X = (x: number) => w * 0.17 + (x - x0) * k, Y = (y: number) => h * 0.44 - (y - ym) * k;
  g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, w, h);
  g.strokeStyle = css("--flowline"); g.lineWidth = 1;
  const a = x0 - (w * 0.17) / k, b = x1 + (w * 0.17) / k, H = h / k, N = 15;
  for (let i = 0; i < N; i++) { const p = streamline(f, a, ym - H * 0.75 + (H * 1.3 * (i + 0.5)) / N, b, (b - a) / 90); g.beginPath(); p.forEach(([x, y], j) => (j ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); g.stroke(); }
  const lo = Math.max(1, -Math.min(...f.cp)), s = Math.min(16, (h * 0.3) / lo);
  f.els.forEach((e, q) => {
    g.beginPath(); e.pts.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); g.closePath(); g.fillStyle = css("--soft"); g.fill(); g.strokeStyle = css("--fg"); g.lineWidth = 1.3; g.stroke();
    for (let i = f.start[q]; i < f.start[q + 1]; i += 2) {                         // outward normal of a counter-clockwise outline is (ty, -tx)
      const c = f.cp[i], L = Math.abs(c) * s, x = X(f.xm[i]), y = Y(f.ym[i]), nx = f.ty[i], ny = f.tx[i];
      g.strokeStyle = c < 0 ? css("--blue") : css("--accent"); g.globalAlpha = 0.85; g.beginPath(); g.moveTo(x, y); g.lineTo(x + nx * L, y + ny * L); g.stroke(); g.globalAlpha = 1;
    }
  });
  g.font = "11px system-ui, sans-serif"; g.fillStyle = css("--blue"); g.fillText("suction", 4, h - 6); g.fillStyle = css("--accent"); g.fillText("pressure", 48, h - 6);
}
