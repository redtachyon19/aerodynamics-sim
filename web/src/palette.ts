// The whole palette: greys plus two colours, each with one meaning everywhere.
// Purple helps the car (downforce, drive, suction, fast air); red holds it back (drag, pressure, slow air).
// style.css repeats the text colours as variables; a test keeps the two the same.
export const BG = "#eceef0", INK = "#111111", SOFT = "#5a5d61", PURPLE = "#5b2a86", RED = "#b3161b", GHOST = "#8d949c";
/** The livery every car wears, so that a colour on the car never means something else. */
export const LIVERY = { paint: "#e4e6e8", accent: "#c4161c", band: "#c4161c", rival: PURPLE, rivalAccent: "#c9ced6" };
/** Pressure colours: suction purple, ambient neutral, pressure red. Shared by shader, legend and road map. */
export const CP_STOPS: [number, string][] = [[-2, "#3c1466"], [-1, "#6f3fa8"], [-0.4, "#c3aadf"], [0, "#ebe8e8"], [0.4, "#e89a92"], [1, "#c4161c"]];
/** A colour as a GLSL constant, for shaders that write screen colours directly. */
export const glsl = (h: string) => `vec3(${[1, 3, 5].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255).toFixed(3)).join()})`;
