// Small canvas plots. All colours come from CSS variables so that they follow the theme.
export interface Series { x: number[]; y: number[]; color: string; width?: number; dash?: number[]; fill?: boolean }
export interface Opts {
  xlab: string; ylab: string; x?: [number, number]; y?: [number, number]; series: Series[];
  dots?: { x: number; y: number; color: string; r?: number; ring?: boolean }[]; vline?: { x: number; label: string; color: string }[];
  zero?: boolean; bands?: { x0: number; x1: number; color: string }[];
}
export const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

function ticks(a: number, b: number, n = 4): number[] {
  const raw = (b - a) / n, p = 10 ** Math.floor(Math.log10(raw)), s = [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= raw)!;
  const out = [];
  for (let v = Math.ceil(a / s) * s; v <= b + 1e-9 * s; v += s) out.push(Math.abs(v) < s * 1e-6 ? 0 : v);
  return out;
}

export function plot(cv: HTMLCanvasElement, o: Opts) {
  const w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(devicePixelRatio, 2);
  if (!w || !h) return;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext("2d")!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  const all = o.series.flatMap((s) => s.y).filter(Number.isFinite), xs = o.series.flatMap((s) => s.x);
  let [x0, x1] = o.x ?? [Math.min(...xs), Math.max(...xs)];
  let [y0, y1] = o.y ?? [Math.min(...all), Math.max(...all)];
  if (!o.y) { if (o.zero) { y0 = Math.min(0, y0); y1 = Math.max(0, y1); } const p = (y1 - y0 || 1) * 0.08; y0 -= o.zero && y0 === 0 ? 0 : p; y1 += p; }
  const L = 46, R = 10, T = 10, B = 34, X = (v: number) => L + ((v - x0) / (x1 - x0)) * (w - L - R), Y = (v: number) => h - B - ((v - y0) / (y1 - y0)) * (h - T - B);
  g.font = "11px system-ui, sans-serif"; g.lineWidth = 1;
  for (const b of o.bands ?? []) { g.fillStyle = b.color; g.fillRect(X(Math.max(b.x0, x0)), T, X(Math.min(b.x1, x1)) - X(Math.max(b.x0, x0)), h - T - B); }
  const muted = css("--muted"), grid = css("--grid");
  g.textAlign = "right"; g.textBaseline = "middle";
  for (const v of ticks(y0, y1)) { g.strokeStyle = grid; g.beginPath(); g.moveTo(L, Y(v)); g.lineTo(w - R, Y(v)); g.stroke(); g.fillStyle = muted; g.fillText(+v.toPrecision(4) + "", L - 6, Y(v)); }
  g.textAlign = "center"; g.textBaseline = "top";
  for (const v of ticks(x0, x1, 5)) { g.fillStyle = muted; const q = +v.toPrecision(4) + ""; g.fillText(q, Math.min(X(v), w - 1 - g.measureText(q).width / 2), h - B + 5); }
  g.fillText(o.xlab, L + (w - L - R) / 2, h - 13);
  g.save(); g.translate(9, T + (h - T - B) / 2); g.rotate(-Math.PI / 2); g.textBaseline = "middle"; g.fillText(o.ylab, 0, 0); g.restore();
  g.save(); g.beginPath(); g.rect(L, T - 4, w - L - R + 4, h - T - B + 8); g.clip();
  for (const s of o.series) {
    g.beginPath(); g.strokeStyle = s.color; g.lineWidth = s.width ?? 2; g.setLineDash(s.dash ?? []); g.lineJoin = "round";
    s.x.forEach((v, i) => (i ? g.lineTo(X(v), Y(s.y[i])) : g.moveTo(X(v), Y(s.y[i]))));
    g.stroke();
  }
  g.setLineDash([]);
  for (const v of o.vline ?? []) {
    g.strokeStyle = v.color; g.lineWidth = 1.5; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(X(v.x), T); g.lineTo(X(v.x), h - B); g.stroke(); g.setLineDash([]);
    g.fillStyle = css("--fg"); const right = X(v.x) > w * 0.6; g.textAlign = right ? "right" : "left"; g.textBaseline = "top"; g.fillText(v.label, X(v.x) + (right ? -5 : 5), T);
  }
  for (const d of o.dots ?? []) {
    g.beginPath(); g.arc(X(d.x), Y(d.y), d.r ?? 5, 0, 7);
    if (d.ring) { g.strokeStyle = d.color; g.lineWidth = 2; g.stroke(); } else { g.fillStyle = d.color; g.fill(); g.strokeStyle = css("--card"); g.lineWidth = 1.5; g.stroke(); }
  }
  g.restore();
}
