// The live 2D tunnel on a round cylinder at Reynolds number 100. Published: Cd 1.32-1.40, Strouhal 0.164-0.168 in open air.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Tunnel2D } from "../src/model/lbm2d.ts";

test("empty tunnel stays uniform", () => {
  const s = new Tunnel2D(80, 40, 0.1, 0.01, 0.1, true);
  for (let i = 0; i < 2000; i++) s.step();
  let m = 0; for (let c = 0; c < 3200; c++) if (!s.solid[c]) m = Math.max(m, Math.abs(s.ux[c] - 0.1), Math.abs(s.uy[c]));
  assert.ok(m < 1e-5, `${m}`);
});
test("cylinder: drag and shedding rate", () => {
  const D = 10, U = 0.1, nx = 280, ny = 252, s = new Tunnel2D(nx, ny, U, (U * D) / 100, 0, true), cx = 100, cy = 125.3;
  s.setBody((x, y) => (Math.hypot(x - cx, y - cy) < D / 2 ? 1 : 0)); s.reset();
  const L: number[] = [], N = 16000, T0 = performance.now(), up: number[] = [];
  let dr = 0;
  for (let i = 0; i < N; i++) { s.step(); if (i >= N * 0.6) { dr += s.fx[1]; L.push(s.fy[1]); } }
  for (let i = 1; i < L.length; i++) if (L[i - 1] < 0 && L[i] >= 0) up.push(i - 1 + L[i - 1] / (L[i - 1] - L[i]));
  const cd = dr / L.length / (0.5 * U * U * D), St = ((up.length - 1) / (up[up.length - 1] - up[0])) * (D / U);
  console.log(`   ${((nx * ny * N) / (performance.now() - T0) / 1000).toFixed(0)} million cells/s, Cd ${cd.toFixed(3)}, Strouhal ${St.toFixed(4)}, ${up.length - 1} periods`);
  assert.ok(Math.abs(cd - 1.36) < 0.1 && Math.abs(St - 0.166) < 0.01);
});
