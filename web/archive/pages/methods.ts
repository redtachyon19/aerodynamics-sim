import { rich, type Page } from "../lesson";

const CHECKS: [string, string, string, string][] = [
  ["Wings: panel method", "Exact flow round a wing from a conformal map", "0.4 to 0.9% low with 320 panels", "Error halves when panels double, as it should. The page uses 150 panels, so expect about 2%."],
  ["Wings: circulation", "Adding up pressure against $2\\Gamma/Uc$", "0.04% apart", "Two separate routes to the same force."],
  ["Boundary layer", "Flat plate friction, $0.0592\\,Re^{-1/5}$", "1.4% low", ""],
  ["Boundary layer", "Drag of a NACA 0012 wing, about 0.0081", "0.6% high", "Turbulent from the nose, Reynolds number 6 million."],
  ["Underbody", "Exact answer with no friction and no leaks", "0.01% apart", "With friction, the mass of air is conserved to 0.02%."],
  ["Drag", "Exact formula for a coasting car", "Equal to 6 digits", ""],
  ["Slipstream", "Momentum missing from the wake at 5, 20 and 80 m", "Equal to 5 digits", "This checks the maths. The width of the wake is an assumption."],
  ["Cornering", "$v=\\sqrt{\\mu gR}$, and the formula with downforce", "Equal to 6 digits", ""],
  ["Lap time", "Lap of a perfect circle", "0.3% apart", "Halving the step along the track changes a lap by at most 0.3%."],
  ["Live tunnel", "Cylinder at Reynolds number 100: drag 1.32 to 1.40", "1.43", "Slightly high, because the tunnel walls are close."],
  ["Live tunnel", "Same cylinder: wake rhythm, Strouhal 0.164 to 0.168", "0.168", ""],
];
const WRONG = [
  "<b>3D car tunnel (Car page).</b> Downforce is far too low, and the cars cannot be ranked against each other. Moving a car 5 mm on the grid can change its downforce by about a fifth, and the bump near 80 mm for the 2026 car is not real.",
  "<b>3D car tunnel, simple car shape.</b> On the Ahmed body, a standard test, drag is between 18% too low and 54% too high.",
  "<b>Live tunnel and spoilers.</b> The air in it is too sticky and breaks away before it reaches the tail. A spoiler there <b>raises</b> lift, which is the wrong way round, so it was left out.",
  "<b>Spoiler on the Wings page.</b> The direction is right, but ideal flow exaggerates the size many times over.",
];
export function methods(): Page {
  const el = document.createElement("article");
  el.className = "lesson"; el.id = "page-methods"; el.hidden = true;
  el.innerHTML = `<header><h2>Can the results be trusted?</h2><p>Each model is compared with something it did not produce: an exact formula, a conservation law or a published measurement. These checks run with <code>npm test</code>.</p></header>
    <div class="read-on methods"><section><h3>What was checked</h3><div class="scroll"><table><thead><tr><th>Model</th><th>Compared with</th><th>Result</th><th>Note</th></tr></thead><tbody>${CHECKS.map((r) => `<tr>${r.map((c) => `<td>${rich(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
    <p>This shows the equations are solved correctly. It does not show that they describe any particular car.</p></section>
    <section><h3>What is known to be wrong</h3><ul>${WRONG.map((t) => `<li>${t}</li>`).join("")}</ul></section>
    <section><h3>How the pages fit together</h3><p>The Car page uses a 3D wind tunnel that ran for hours on a graphics card, with the results saved. Every other page solves its equations in your browser as you move the sliders. They are separate models and share only a few round numbers for a typical car: 880 kg, 740 kW, drag area 1.35 m² and downforce area 4.2 m².</p>
    <p>None of these numbers come from a team, and none of the shapes copy a real car.</p></section></div>`;
  return { id: "methods", name: "Methods", el, frame: () => {}, refresh: () => {} };
}
