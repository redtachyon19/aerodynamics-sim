// Design 5. Each law is drawn as curves. Where they meet is the answer, and the car shows that state.
import { $, run, tabs } from "./wire";
const c = (d: string, k: string, x = "") => `<path d="${d}" fill="none" stroke="var(--${k})" stroke-width="2" ${x}/>`, dot = (x: number, y: number) => `<circle cx="${x}" cy="${y}" r="3.5" fill="var(--ink)"/>`;
const MINI: Record<string, string> = {
  tunnel: c("M4 50Q90 48 156 6", "down") + c("M4 50Q90 49 156 30", "drag"), ride: c("M4 46C40 40 48 10 70 10S120 34 156 40", "down") + c("M44 26a12 9 0 1 0 24-6a12 9 0 1 0-24 6", "ink"),
  straight: c("M4 8Q40 32 156 38", "drive") + c("M4 50Q100 48 156 18", "drag") + dot(124, 37), corner: c("M4 50Q80 46 130 4", "ink") + c("M4 34Q90 32 156 14", "tyre") + dot(103, 27),
  follow: c("M4 34Q50 12 156 8", "drag") + c("M4 48Q40 18 156 10", "down"), lap: c("M80 6C112 6 120 24 112 40S52 54 46 38S50 6 80 6", "soft") + dot(112, 24) };
run({ graphs: ["#g0", "#g1"], size: 14, look: { dark: false, livery: true, size: 15 }, picker: tabs($("#picker"), (id, n) => `<b>${n}</b><svg viewBox="0 0 160 56" preserveAspectRatio="xMinYMid meet" aria-hidden="true">${MINI[id]}</svg>`) });
