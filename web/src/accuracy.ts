import { rich } from "./sim/math";
const CHECKS: [string, string, string][] = [
  ["Wing sections", "Exact flow round a wing from a conformal map", "0.4 to 0.9% low with 320 panels; the app uses 150 to 238"],
  ["Wing sections", "Adding up pressure against $2\\Gamma/Vc$", "0.04% apart"],
  ["Boundary layer", "Flat plate friction, $0.0592\\,Re^{-1/5}$", "1.4% low"],
  ["Boundary layer", "Drag of a NACA 0012 wing, about 0.0081", "0.6% high"],
  ["Straight Line", "Exact formula for a coasting car", "Equal to 6 digits"],
  ["Cornering", "$v=\\sqrt{\\mu gR}$, and the formula with downforce", "Equal to 6 digits"],
  ["Following", "Momentum missing from the wake at 5, 20 and 80 m", "Equal to 5 digits"],
  ["Full Lap", "Lap of a perfect circle", "0.3% apart"],
  ["Porpoising", "Separate Python version of the same model", "Equal to 8 digits"],
  ["3D wind tunnel", "Cylinder and sphere drag", "Cylinder matches; sphere within 5%"],
  ["3D wind tunnel", "Ahmed body, a simple car shape", "Drag between 18% too low and 54% too high"],
];
const WRONG = [
  "<b>Downforce is several times too low.</b> The 3D grid is too coarse for thin wings and floor edges. The downforce correction in the setup lets you see what a stronger car would do, but it is a multiplier, not a fix.",
  "<b>The cars cannot be ranked against each other.</b> Moving a car 5 mm on the grid can change its downforce by about a fifth.",
  "<b>Balance is doubtful.</b> The 2021 car shows more than 100% of its downforce on the front axle, because its rear body lifts too much in the tunnel.",
  "<b>One point is not repeatable.</b> The 2026 car near 80 mm ride height with full rake reads far too high.",
  "<b>The downloaded cars are sealed.</b> No air flows through their radiators, brakes or engine bays. Their mass and power are approximate published figures, their grip and springs are assumed, and their wing angles use a typical wing section.",
  "<b>The Aventador's rear wing reads slightly wrong.</b> The tunnel gives it a little lift at nearly every height. Changing its angle moves the force the right way, but by too little. The Ferrari 296's body lift also jumps between nearby heights, and the Urus lifts far more than a real SUV would.",
  "<b>Stall below the lowest height tested is assumed</b>, and so is the time the air takes to react when the car bounces.",
];
export const accuracy = () => `<form method="dialog"><h2>Accuracy and limits</h2><button aria-label="Close">Close</button></form>
<p>Each solver is compared with something it did not produce. This shows the equations are solved correctly. It does not show that they describe a particular real car.</p>
<table><thead><tr><th>Part</th><th>Compared with</th><th>Result</th></tr></thead><tbody>${CHECKS.map((r) => `<tr>${r.map((c) => `<td>${rich(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>
<h3>Known to be wrong</h3><ul>${WRONG.map((t) => `<li>${t}</li>`).join("")}</ul>
<p class="fine">Personal educational project, not affiliated with any team, car maker or Formula 1. The cars named by rules are generic shapes made for this simulator. The others are simplified 3D models: Ferrari 296 GT3 by MattDoesBlender (CC BY-NC-SA 4.0) and Lamborghini Urus SE by Ddiaz Design (CC BY 4.0), both changed for this project. The makers of the W17, F2004 and Aventador models are not named in their files. None of the numbers are real team data.</p>`;
