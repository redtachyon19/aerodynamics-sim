// Turbulent boundary layer by Head's entrainment method, marched along a wall with a known outer speed.
//   d(theta)/ds = Cf/2 - (H + 2) theta/Ue dUe/ds            (momentum integral)
//   d(Ue theta H1)/ds = Ue * 0.0306 (H1 - 3)^-0.6169        (entrainment)
//   Cf = 0.246 * 10^(-0.678 H) * Re_theta^-0.268            (Ludwieg-Tillmann)

export const H_SEP = 2.4;                                   // Head's method: separation lies between H = 1.8 and 2.4
export const h1OfH = (H: number) => H <= 1.6 ? 3.3 + 0.8234 * (H - 1.1) ** -1.287 : 3.3 + 1.5501 * (H - 0.6778) ** -3.064;
export function hOfH1(H1: number): number {
  if (H1 <= 3.32) return 3;
  return H1 >= h1OfH(1.6) ? 1.1 + ((H1 - 3.3) / 0.8234) ** (-1 / 1.287) : 0.6778 + ((H1 - 3.3) / 1.5501) ** (-1 / 3.064);
}
export const cfLT = (H: number, reTheta: number) => 0.246 * 10 ** (-0.678 * H) * Math.max(reTheta, 20) ** -0.268;

export interface Layer { theta: number[]; H: number[]; cf: number[]; sep: number }   // sep: index where it separates, or -1

/** s: distance along the wall, ue: outer speed at s, nu: kinematic viscosity, theta0: starting momentum thickness. */
export function march(s: ArrayLike<number>, ue: ArrayLike<number>, nu: number, theta0: number, H0 = 1.4): Layer {
  const n = s.length, out: Layer = { theta: [theta0], H: [H0], cf: [cfLT(H0, (ue[0] * theta0) / nu)], sep: -1 };
  let th = theta0, H1 = h1OfH(H0);
  for (let i = 1; i < n; i++) {
    const L = s[i] - s[i - 1], g = (ue[i] - ue[i - 1]) / L;
    // small enough that theta and Ue change little per substep
    const m = Math.min(400, Math.max(2, Math.ceil(Math.abs(ue[i] / ue[i - 1] - 1) * 40), Math.ceil(L / (40 * th))));
    const rhs = (x: number, t: number, h1: number): [number, number] => {
      const u = ue[i - 1] + g * x, H = hOfH1(h1), dt = cfLT(H, (u * t) / nu) / 2 - ((H + 2) * t * g) / u;
      const F = 0.0306 * Math.max(h1 - 3, 0.02) ** -0.6169;
      return [dt, (F - h1 * (dt + (t * g) / u)) / t];
    };
    for (let k = 0; k < m && out.sep < 0; k++) {
      const d = L / m, x = k * d, [a, b] = rhs(x, th, H1), [c, e] = rhs(x + d / 2, Math.max(th + (a * d) / 2, 1e-9), Math.max(H1 + (b * d) / 2, 3.31));
      th = Math.max(th + c * d, 1e-9); H1 = Math.min(Math.max(H1 + e * d, 3.31), 60);
      if (hOfH1(H1) > H_SEP) out.sep = i;
    }
    const H = Math.min(hOfH1(H1), 3);
    out.theta.push(th); out.H.push(H); out.cf.push(out.sep >= 0 ? 0 : cfLT(H, (ue[i] * th) / nu));
  }
  return out;
}
