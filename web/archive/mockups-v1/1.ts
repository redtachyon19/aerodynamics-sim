import { $, CARS, DEFAULT, Stage, lapTime, loop, need, options, signed, solve, type Setup } from "./core";
type K = "ff" | "rf" | "height";
const G: { k: K; name: string; min: number; max: number; x: number; z: number; unit: string; up: string; dn: string }[] = [
  { k: "ff", name: "Front wing", min: -15, max: 15, x: -0.95, z: 0.3, unit: "°", up: "Drag up for a steeper wing", dn: "" },
  { k: "height", name: "Ride height", min: 45, max: 135, x: 1.8, z: 0.06, unit: "", up: "Drag down to run closer to the road", dn: "" },
  { k: "rf", name: "Rear wing", min: -20, max: 15, x: 4.25, z: 0.98, unit: "°", up: "Drag up for a steeper wing", dn: "" }];
let s: Setup = { ...DEFAULT, rf: 6 }, dirty = true; const RAIL = 150;
const st = new Stage($<HTMLCanvasElement>("#view"), "#c5d0c6", { shadow: 0.3 });
st.look([1.65, 1.0, 9], [1.65, 0.72, 0], 4.25);
$("#car").innerHTML = options(CARS, s.car);
$("#grips").innerHTML = G.map((g) => `<div class="grip" id="g-${g.k}" style="height:${RAIL}px"><div class="rail" style="height:${RAIL}px"></div><div class="tick" style="top:${(1 - (DEFAULT[g.k] - g.min) / (g.max - g.min)) * RAIL}px"></div><button class="knob" role="slider" aria-label="${g.name}" aria-valuemin="${g.min}" aria-valuemax="${g.max}"></button></div><div class="name" id="n-${g.k}"><b>${g.name}</b><span>${g.up}</span>${g.k === "rf" ? `<label><input type="checkbox" id="drs">Flatten it on straights</label>` : ""}</div>`).join("");
const put = (g: (typeof G)[number], v: number) => { s = { ...s, [g.k]: Math.round(Math.min(g.max, Math.max(g.min, v))) }; dirty = true; };
for (const g of G) {
  const b = $<HTMLButtonElement>(`#g-${g.k} button`);
  b.addEventListener("pointerdown", (e) => { b.setPointerCapture(e.pointerId); const y = e.clientY, v = s[g.k]; b.onpointermove = (m) => put(g, v - ((m.clientY - y) / RAIL) * (g.max - g.min)); });
  b.addEventListener("pointerup", () => (b.onpointermove = null));
  b.addEventListener("keydown", (e) => { const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); put(g, s[g.k] + d); } });
}
$("#drs").addEventListener("change", (e) => { s = { ...s, wing: (e.target as HTMLInputElement).checked ? "rear" : "fixed" }; dirty = true; });
$("#track").addEventListener("change", (e) => { s = { ...s, track: +(e.target as HTMLSelectElement).value }; dirty = true; });
$("#car").addEventListener("change", async (e) => { const k = (e.target as HTMLSelectElement).value; await need(k); s = { ...s, car: k }; dirty = true; });
$("#undo").addEventListener("click", () => { s = { ...DEFAULT, car: s.car, track: s.track }; $<HTMLInputElement>("#drs").checked = false; dirty = true; });
function show() {
  const std = { ...DEFAULT, car: s.car, track: s.track }, a = solve("lap", s).m, b = solve("lap", std).m, p = solve("tunnel", { ...s, wing: "fixed" }).m, q = solve("tunnel", std).m, d = a.time - b.time;
  $("#time").textContent = lapTime(a.time);
  $("#verdict").textContent = Math.abs(d) < 0.005 ? "The car as built" : `${Math.abs(d).toFixed(2)} seconds ${d < 0 ? "faster" : "slower"} than the car as built`; $("#verdict").className = d > 0.005 ? "slow" : "";
  const f = (id: string, v: number, w: number, u: string, dp = 0) => { const t = signed(v - w, dp); $(id).innerHTML = `${v.toFixed(dp)} ${u}${t === "0" ? "" : `<i class="${v < w ? "bad" : ""}">${t}</i>`}`; };
  f("#f1", a.top, b.top, "km/h"); f("#f2", a.slow, b.slow, "km/h", 1); f("#f3", p.down, q.down, "kg");
  const top = a.top - b.top, cor = a.slow - b.slow;
  $("#why").textContent = Math.abs(top) < 0.5 && Math.abs(cor) < 0.1 ? "Drag any red handle. The lap is worked out again as you move it." : `${Math.abs(top) < 0.5 ? "The straights are about the same" : top > 0 ? "It gains on the straights" : "It gives up speed on the straights"}${Math.abs(cor) < 0.1 ? "." : top * cor > 0 ? (cor > 0 ? " and in the corners too." : " and in the corners too.") : cor > 0 ? ", and gains in the corners." : ", and gives up speed in the corners."}`;
  $<HTMLButtonElement>("#undo").disabled = G.every((g) => s[g.k] === DEFAULT[g.k]) && s.wing === "fixed";
  for (const g of G) { const k = $(`#g-${g.k} button`); k.textContent = g.unit ? signed(s[g.k]) + g.unit : `${s[g.k]}`; k.style.top = `${(1 - (s[g.k] - g.min) / (g.max - g.min)) * RAIL}px`; k.setAttribute("aria-valuenow", `${s[g.k]}`); }
}
function place() {
  let d = "";
  for (const g of G) {
    const [x, y] = st.at(g.x, 0, g.z), e = $(`#g-${g.k}`), n = $(`#n-${g.k}`);
    const [gx, gy] = g.k === "ff" ? [x - 90, y - RAIL + 10] : g.k === "rf" ? [x + 100, y - RAIL / 2] : [x, y + 50];
    e.style.left = `${gx}px`; e.style.top = `${gy}px`;
    const [nx, ny] = g.k === "height" ? [gx + 44, gy + 30] : g.k === "ff" ? [gx - 60, gy - 108] : [gx - 100, gy - 142];
    n.style.left = `${Math.max(24, nx)}px`; n.style.top = `${ny}px`;
    d += g.k === "height" ? `M${x} ${y + 6}V${gy}` : `M${x + (g.k === "ff" ? -8 : 8)} ${y}H${gx}`;
  }
  $("#lead").innerHTML = `<path d="${d}"/>`;
}
await need(s.car);
loop((dt) => { if (dirty) { dirty = false; show(); } st.draw(dt, s, 50); place(); });
