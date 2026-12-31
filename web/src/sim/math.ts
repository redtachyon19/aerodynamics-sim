import katex from "katex";
export const tex = (t: string, display = false) => katex.renderToString(t, { displayMode: display, throwOnError: false });
/** Text with $formulas$ in it. */
export const rich = (h: string) => h.replace(/\$([^$]+)\$/g, (_, t) => tex(t));
/** Number for use inside a formula. */
export const n = (v: number, d = 2) => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString("en-GB").replace(/,/g, "{,}") : v.toFixed(d));
