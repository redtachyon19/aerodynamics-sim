// Explanations for every experiment: the idea, each step of the derivation, and what it means in a race.
// The live numbers for each step are in theory.ts.
export interface Text { idea: string; race: string; limits: string[]; steps: { title: string; text: string; tex: string }[] }
export const wings: Text = {
  idea: `<p>The wing is curved and tilted so that air leaves it moving <b>upwards</b>. The wing has pushed the air up, so the air pushes the wing down. That push is downforce.</p>
    <p>You can see the same thing in the pressure. Air racing under the wing speeds up, and faster air has lower pressure. The higher pressure on top wins, and the wing is pressed down. Most of the work is done by <b>suction underneath</b>, not by air pushing on top.</p>
    <p>Two things limit it. If the air has to slow down too quickly along the back of the wing, it loses its grip and breaks away. This is a <b>stall</b>. And at the wing's ends, high-pressure air curls round to the low-pressure side, leaving two spinning vortices behind. Making those vortices costs energy, and the car feels it as drag.</p>`,
  race: `<p><b>Rear wing and DRS.</b> A steep flap gives grip in corners but costs speed on straights. The drag reduction system, used from 2011 to 2025, let a driver flatten the flap on certain straights when within one second of the car ahead. Open the rear wing in the setup to see both downforce and drag collapse. Because induced drag goes with downforce squared, losing the downforce you don't need on a straight saves a lot of drag.</p>
    <p><b>Active aero.</b> From 2026, both the front and rear wings move. Every car can flatten them on marked straights, and they return to full downforce for braking and corners. Moving both ends together keeps the car balanced.</p>
    <p><b>Front wing.</b> Lower the car and watch it. The road acts like a mirror: the gap squeezes the air, so it goes faster and sucks harder. The front wing also decides what air the rest of the car receives.</p>
    <p><b>Spoilers.</b> A road car's curved roof acts like an ordinary wing and <b>lifts</b> it at speed. A spoiler is a small barrier that spoils that flow. Air piles up in front of it, slows down and presses on the tail, and the air leaves pointing up instead of down. A spoiler mostly cancels lift. A wing stands clear of the body, with air on both sides, so it can make far more real downforce.</p>`,
  limits: ["Air is treated as incompressible. That fails when the local speed passes about 400 km/h, so tall suction peaks at the nose of the wing are overstated.", "The section is two-dimensional. The effect of the ends is added afterwards with the induced drag formula, not simulated.", "The flow is solved as if the air never broke away. The loss from a stall is a correction, so trust the numbers less once part of the wing has separated.", "Real F1 wings have three to four elements and curve along the span.", "The road car is a smooth body with no wheels or blunt tail. Ideal flow greatly exaggerates how strong a spoiler is, so only the direction and the pressure pattern are shown."],
  steps: [
    { title: "Faster air has lower pressure", text: "Follow a small block of air. If the pressure ahead of it is lower than behind it, it is pushed forwards and speeds up. Newton's second law for that block is $\\rho u\\,\\frac{du}{dx} = -\\frac{dp}{dx}$. Adding this up along the path gives Bernoulli's equation. The pressure coefficient $C_p$ measures pressure in units of $\\tfrac12\\rho U^2$.",
      tex: String.raw`p + \tfrac12\rho u^2 = \text{constant}\quad\Rightarrow\quad C_p = \frac{p-p_\infty}{\tfrac12\rho U^2} = 1-\left(\frac{u}{U}\right)^2` },
    { title: "Solving for the flow", text: "The air's speed at any point is the oncoming wind plus the effect of many small panels on the surface. Each panel has a source of strength $q_j$, and each wing element has a circulation $\\gamma$. Two rules fix them all: no air passes through the surface, and air leaves the sharp back edge smoothly (the Kutta condition).",
      tex: String.raw`\Big(\mathbf U + \sum_j q_j\,\mathbf a_{ij} + \sum_e \gamma_e\,\mathbf b_{ie}\Big)\cdot\mathbf n_i = 0,\qquad u_{\text{top edge}} = u_{\text{bottom edge}}` },
    { title: "Downforce is circulation", text: "Add up the air speed all the way round the wing. The total is the circulation $\\Gamma$. It is only non-zero because the air underneath is faster than the air on top. Downforce is directly proportional to it (the Kutta–Joukowski theorem). $c$ is the chord, the length of the wing from front to back.",
      tex: String.raw`\Gamma=\oint \mathbf u\cdot d\mathbf s,\qquad \frac{F}{\text{span}} = \rho U\Gamma,\qquad c_l = \frac{2\Gamma}{Uc}` },
    { title: "Why a steeper wing pushes harder", text: "For a thin wing, the circulation needed to keep the flow smooth at the back edge grows in step with the angle $\\alpha$. Theory gives a slope of $2\\pi$ per radian, about 0.11 per degree. A flap works the same way. It also speeds up the air at the back of the main wing, so the main wing works harder too.",
      tex: String.raw`c_l \approx 2\pi(\alpha-\alpha_0)` },
    { title: "Why it stalls", text: "Next to the surface, friction makes a thin layer of slow air. Its lost momentum is measured by the thickness $\\theta$. Where the outer flow slows down ($du/ds<0$), the second term makes the layer grow. The shape factor $H$ then rises, and near $H = 2.4$ the air at the wall stops and the flow breaks away.",
      tex: String.raw`\frac{d\theta}{ds} = \frac{C_f}{2} - (H+2)\,\frac{\theta}{u}\frac{du}{ds},\qquad \frac{F_{\text{stalled}}}{F_{\text{ideal}}}=\left(\frac{1+\sqrt{x_s}}{2}\right)^2` },
    { title: "The price: drag from the tips", text: "The tip vortices tilt the air around the wing, which tilts its force slightly backwards. That backwards part is induced drag. It grows with the <b>square</b> of downforce and shrinks for wide wings. $AR$ is span divided by chord, and $e$ (with the endplates counted in) says how well the tips are sealed.",
      tex: String.raw`C_{D,i} = \frac{C_L^2}{\pi e\,AR}` },
    { title: "Newtons and kilograms", text: "Finally, multiply by the dynamic pressure and the wing area $S$. Speed is squared, so twice the speed gives four times the force.",
      tex: String.raw`F = \tfrac12\rho U^2 S\,C_L` },
  ],
};
export const floor: Text = {
  idea: `<p>Put your thumb over the end of a hose and the water speeds up. The same amount has to get through a smaller gap. Air under a car does the same: the floor is close to the road, so the air must hurry, and <b>faster air has lower pressure</b>. Normal air pressure above the car then presses it onto the road.</p>
    <p>The upward ramp at the back, the <b>diffuser</b>, is what drives it all. It lets the air slow down gently and return to normal pressure as it leaves. The lowest pressure is therefore not at the diffuser but just ahead of it, under the middle of the car. A bigger ramp pulls more air through the whole floor.</p>
    <p>Lowering the car makes the gap tighter and the suction stronger, up to a point. Too low, and the slow layer of air stuck to the floor can no longer follow the ramp. It breaks away, the diffuser stops working and <b>downforce drops just as the car gets closest to the road</b>.</p>`,
  race: `<p><b>Ground-effect cars.</b> From 2022 to 2025, F1 floors had deep tunnels shaped like this one. The F2004 and W17 here have the flatter floors used before and after that. Floors are popular because they give downforce for little drag, and because they are less upset by the messy air behind another car than wings are.</p>
    <p><b>Sealing the edges.</b> Early ground-effect cars did this with sliding skirts that touched the road. Modern cars roll up vortices along the floor edge that act as a curtain of air.</p>
    <p><b>Rake.</b> Running the rear of the car higher than the front turns the entire floor into one long diffuser.</p>
    <p><b>Porpoising.</b> At high speed downforce pushes the car down until the floor stalls. Downforce vanishes, the springs lift the car, the flow reattaches, and it is sucked down again. The Porpoising experiment runs this on the full car. Raise the downforce correction and lower the damping to set it off.</p>`,
  limits: ["The flow only varies from front to back. Real floors have strong sideways flow and edge vortices.", "Downforce here is an optimistic upper value. The full 3D tunnel on the Car page gives much less, partly because its grid is too coarse for the floor.", "Friction on the road is ignored, and the air behind the car is given a fixed pressure of $C_{p,b}=-0.15$.", "The bounce frequency (5 Hz) and the delay (0.6 of the floor's length) are assumed."],
  steps: [
    { title: "The same air must get through", text: "Mass is conserved. The flow $Q$ through any slice is speed times width times gap. The slow layer on the floor blocks a thickness $\\delta^*$ of the gap. Air also leaks in at the edges because the pressure inside is lower.",
      tex: String.raw`Q = u\,w\,(h-\delta^*),\qquad \frac{dQ}{dx} = 2\,C_d\,h_{\text{edge}}\,U\sqrt{-C_p}` },
    { title: "Fast air, low pressure", text: "Bernoulli's equation again. The pressure where the air leaves is set by the air behind the car, $C_{p,b}$. Going backwards from the exit to the throat, the area ratio alone tells you how strong the suction is.",
      tex: String.raw`C_p = 1-\left(\frac{u}{U}\right)^2,\qquad \text{without friction or leaks: } C_{p,\text{throat}} = 1-(1-C_{p,b})\left(\frac{h_{\text{exit}}}{h_{\text{throat}}}\right)^2` },
    { title: "Add up the suction", text: "Downforce is the missing pressure times the floor area, added up from front to back.",
      tex: String.raw`F = \tfrac12\rho U^2\,w\int_0^L (-C_p)\,dx` },
    { title: "When the diffuser stalls", text: "In the diffuser the air slows, so the slow layer thickens. The app solves the layer and the channel together, because a thicker layer also narrows the channel. When the shape factor $H$ reaches 2.4, the flow leaves the floor.",
      tex: String.raw`\frac{1}{u}\frac{du}{dx} = \frac{1}{Q}\frac{dQ}{dx} - \frac{1}{h-\delta^*}\left(\frac{dh}{dx}-\frac{d\delta^*}{dx}\right),\qquad \delta^* = H\theta` },
    { title: "Downforce acts like a spring", text: "Move the car down slightly and downforce changes. The slope of the curve is a stiffness. If downforce rises as the car drops, it fights the springs. If it falls as the car drops, it helps them.",
      tex: String.raw`k_{\text{air}} = \frac{dF}{dh}` },
    { title: "Why some cars bounce: porpoising", text: "Air under the car takes a moment $\\tau$ to react, about the time it needs to travel along the floor. A force that arrives late does work on a bouncing car. For a bounce of angular frequency $\\omega$ it acts like a damper of strength $c_{\\text{air}}$. Below the stall height $dF/dh>0$, so $c_{\\text{air}}$ is <b>negative</b>. The air then feeds energy into every bounce.",
      tex: String.raw`\tau\dot F + F = F(h)\quad\Rightarrow\quad c_{\text{air}} = -\frac{dF}{dh}\,\frac{\tau}{1+\omega^2\tau^2}` },
  ],
};
export const straight: Text = {
  idea: `<p>To move forwards, a car shoves air out of the way and leaves a churning wake behind it. All that stirred-up air carries energy, and the engine paid for it. That is drag.</p>
    <p>Two things stack up. Go twice as fast and you hit twice as much air each second, and you hit it twice as hard, so the <b>force</b> is four times bigger. You also push against that force twice as fast, so the <b>power</b> needed is eight times bigger.</p>
    <p>That is why top speed is so stubborn. Near the limit almost all the engine's power goes into the air. Cutting drag works far better than adding horsepower, because it shrinks the whole bill.</p>`,
  race: `<p><b>DRS (2011 to 2025).</b> A driver within one second of the car ahead could open a slot in the rear wing on set straights. Less drag meant extra speed and a chance to pass. The wing closed as soon as the driver braked, because the corner needs the downforce back.</p>
    <p><b>Active aero (2026 onwards).</b> Both wings now flatten, for every car, not only the one behind. This is <b>straight mode</b>. Under braking the wings return to <b>corner mode</b>. Because every car has it, it no longer helps with passing by itself. Being close behind instead unlocks extra electrical power, called overtake mode.</p>
    <p><b>Choosing wings for a circuit.</b> A track with long straights rewards small, flat wings. A twisty one rewards big wings. The Full Lap experiment finds the best compromise.</p>`,
  limits: ["The car is a single mass with one gear that always gives full power.", "No wind, no hill and no battery running out.", "Opening the wing is instant, and only drag changes. The lost downforce matters little on a straight.", "The starting values are round, illustrative numbers, not any team's data."],
  steps: [
    { title: "Drag force", text: "The air's dynamic pressure times the drag area. $C_dA$ combines the car's size $A$ and how badly shaped it is, $C_d$. An F1 car has more drag than most road cars, because it spends drag to buy downforce.",
      tex: String.raw`D = \tfrac12\rho\,C_dA\,v^2` },
    { title: "Power is force times speed", text: "So the power eaten by drag grows with the cube of speed. ",
      tex: String.raw`P_{\text{drag}} = D\,v = \tfrac12\rho\,C_dA\,v^3` },
    { title: "Top speed", text: "The car stops accelerating when the power needed equals the power available. Tyre rolling resistance takes a small share too, and the app includes it.",
      tex: String.raw`P = \tfrac12\rho\,C_dA\,v_{\max}^3 + C_{rr}N\,v_{\max}\quad\Rightarrow\quad v_{\max}\approx\left(\frac{2P}{\rho\,C_dA}\right)^{1/3}` },
    { title: "What small changes are worth", text: "Because of the cube root, 10% more power gives only about 3% more speed. Ten percent less drag gives almost the same, and costs no fuel.",
      tex: String.raw`\frac{\Delta v}{v} \approx \tfrac13\left(\frac{\Delta P}{P}-\frac{\Delta C_dA}{C_dA}\right)` },
    { title: "Racing down the straight", text: "Real straights end before top speed is reached, so the app steps Newton's second law forwards every hundredth of a second. At low speed the tyres' grip $\\mu N$ limits the push. After that the engine does.",
      tex: String.raw`m\frac{dv}{dt} = \min\!\left(\mu N_{\text{rear}},\ \frac{P}{v}\right) - \tfrac12\rho\,C_dA\,v^2 - C_{rr}N` },
  ],
};
export const corner: Text = {
  idea: `<p>Going round a corner means constantly being pulled sideways, towards the inside. Only the four tyres can do the pulling. How hard they can pull depends on <b>how hard they are pressed into the road</b>.</p>
    <p>You could press harder by adding weight. But a heavier car also needs more pull to turn, so you gain nothing. Downforce is the cheat: it <b>presses the tyres down without adding any mass to turn</b>.</p>
    <p>It also builds on itself. Go faster, and you get more downforce, so more grip, so you can go faster still. A driver who goes too slowly can lose the downforce that was keeping the car on the road.</p>`,
  race: `<p><b>Slow corners and fast corners.</b> Set the radius to 15 m. Wings barely matter, because the car is too slow to use them, and only mechanical grip from the tyres and suspension counts. At 120 m the winged car is in a different league. This is why teams talk about "high-speed" and "low-speed" downforce as separate things.</p>
    <p><b>Braking.</b> The same extra load helps the tyres slow the car. Drivers brake hardest at the very start, when speed and downforce are highest, then ease off as downforce fades.</p>
    <p><b>Rain.</b> Drop the tyre grip to 0.8. Downforce is multiplied by μ too, so it helps less, but it is still the best way to get grip.</p>
    <p><b>Losing it.</b> In dirty air behind another car, the car suddenly has less downforce in the middle of the corner. The limit drops below its current speed and it slides wide. See Following.</p>`,
  limits: ["The car is a single point. Weight moving to the outside tyres and the front-to-rear balance are left out.", "The corner is flat, with a constant radius.", "Tyres are always at their best temperature.", "Above 360 km/h the corner is called flat out, because the engine would run out first."],
  steps: [
    { title: "What turning needs", text: "Moving in a circle of radius $R$ at speed $v$ takes a sideways force towards the centre. It grows with speed squared.",
      tex: String.raw`F_{\text{needed}} = \frac{m v^2}{R}` },
    { title: "What the tyres can give", text: "Friction is the grip coefficient times the load $N$. Load is weight plus downforce.",
      tex: String.raw`F_{\text{grip}} = \mu N,\qquad N = mg + \tfrac12\rho\,C_LA\,v^2` },
    { title: "Without downforce, mass cancels", text: "Set the two equal. With no downforce $m$ disappears, so a heavy car and a light one have the same limit.",
      tex: String.raw`\frac{mv^2}{R}=\mu mg\quad\Rightarrow\quad v=\sqrt{\mu g R}` },
    { title: "With downforce", text: "Now $v^2$ appears on both sides. Collect the terms and downforce makes the bottom of the fraction smaller, which makes $v$ bigger.",
      tex: String.raw`v = \sqrt{\frac{\mu g}{\dfrac1R - \dfrac{\mu\rho\,C_LA}{2m}}}` },
    { title: "Corners with no limit", text: "If the two terms are equal the bottom is zero and the speed is unlimited. Grip grows as fast as the corner needs it. Every corner wider than this radius can be taken flat out, as long as the engine can push the car there.",
      tex: String.raw`R_{\text{flat}} = \frac{2m}{\mu\rho\,C_LA}` },
    { title: "Tyres get lazier under load", text: "Real rubber gives a little less extra grip for each extra kilogram. The app uses this law, so its speeds are below the simple formula above.",
      tex: String.raw`\mu(N) = \mu_0\left(\frac{N}{mg}\right)^{-k},\quad k = 0.12` },
    { title: "Driving on the ceiling", text: "On paper a car could do it, once downforce is bigger than weight.",
      tex: String.raw`\tfrac12\rho\,C_LA\,v^2 > mg\quad\Rightarrow\quad v > \sqrt{\frac{2mg}{\rho\,C_LA}}` },
  ],
};
export const follow: Text = {
  idea: `<p>A car pulls the air near it along for the ride. Behind it, the air is already moving in the car's direction, so a car that follows meets a weaker headwind. On a straight that means less drag and more speed. This is the <b>slipstream</b>. Cyclists and geese use the same trick.</p>
    <p>But downforce needs a strong headwind too. The same weak, swirling air makes the following car's wings and floor work badly. This is <b>dirty air</b>. In a corner it slides, so its driver has to back off. The gap grows just before the straight, where a small gap matters most.</p>
    <p>So dirty air opens the gap in the corner, and the slipstream closes it on the straight. If it closes the whole gap before the straight ends, the car behind can pass.</p>`,
  race: `<p><b>Slipstreaming.</b> Drivers tuck in behind on the straight, then pull out at the last moment. Pull out too early and the headwind is back. </p>
    <p><b>Dirty air.</b> Behind a 2021 car, a follower lost around 45% of its downforce at 10 m; behind a 2022 car, around 18%. Make the car ahead the F2004, then the W17, to compare the two: they use those values. The 2022 rules moved downforce from the wings to the floor and threw the wake up and over the car behind. Teams have since found performance that makes the wake dirtier again.</p>
    <p><b>Tyres.</b> A car sliding in dirty air also overheats its tyres. That is why drivers often drop back two seconds and then attack, instead of sitting right behind.</p>
    <p><b>DRS</b> was introduced to make up for the grip lost in the corner. Follow the F2004 with the rear wing fixed, then with it opening.</p>`,
  limits: ["The width and spreading rate of the wake are assumed, so treat the size of the slipstream as a trend.", "The downforce loss follows approximate published values for 10 m and 20 m. Between and beyond them it is a smooth guess.", "The cars never move sideways, defend or brake, so a pass here means the car behind has enough speed to pull alongside.", "DRS is only allowed when the gap leaving the corner is under one second, and removes 12% of drag."],
  steps: [
    { title: "The wake carries the drag", text: "Drag on the car in front is momentum taken from the air. That missing momentum has to be found in the wake, however far back you look. We use a smooth, bell-shaped dip in speed of depth $\\Delta$ and width $\\sigma$, cut in half by the road.",
      tex: String.raw`u = U\left(1-\Delta\,e^{-r^2/2\sigma^2}\right),\qquad \int\rho u(U-u)\,dA = \tfrac12\rho U^2 C_dA` },
    { title: "Depth of the wake", text: "Doing the integral for the bell shape gives an equation for the depth. A wider wake must be shallower, because the total is fixed.",
      tex: String.raw`\pi\sigma^2\left(\Delta-\tfrac12\Delta^2\right) = \tfrac12 C_dA\quad\Rightarrow\quad \Delta = 1-\sqrt{1-\frac{C_dA}{\pi\sigma^2}}` },
    { title: "How fast it fades", text: "Turbulence spreads the wake in proportion to how strong it still is, $d\\sigma/dx\\propto\\Delta$. Far back $\\Delta\\propto 1/\\sigma^2$, so $\\sigma^2\\,d\\sigma/dx$ is constant and the width grows with the cube root of distance.",
      tex: String.raw`\sigma^3 = \sigma_0^3 + \beta\,C_dA\,x` },
    { title: "Slipstream: less drag on the straight", text: "Average the dynamic pressure $u^2$ over the front of the following car. Its drag drops by the same factor.",
      tex: String.raw`\frac{D_{\text{behind}}}{D_{\text{alone}}} = \frac1A\int\left(1-\Delta e^{-r^2/2\sigma^2}\right)^2 dA` },
    { title: "Dirty air: less grip in the corner", text: "The loss $\\lambda$ of downforce fades with distance. It is larger than the slow air alone would cause, because the air is also swirling and arrives at the wrong angle. The corner speed then follows from the grip equation in the Cornering experiment.",
      tex: String.raw`\frac{m v^2}{R} = \mu\left(mg+\tfrac12\rho\,(1-\lambda)\,C_LA\,v^2\right),\qquad \lambda(x)=\lambda_{10}\left(\frac{\lambda_{20}}{\lambda_{10}}\right)^{(x-10)/10}` },
    { title: "Put it together", text: "Both cars then race down the straight with the equation from the Straight Line experiment. The one behind has its drag reduced by the slipstream, which gets stronger as it closes in.",
      tex: String.raw`\frac{d(\text{gap})}{dt} = v_{\text{front}}-v_{\text{behind}}` },
  ],
};
export const lap: Text = {
  idea: `<p>A lap is a chain of corners joined by straights. In each corner the tyres set the limit. On each straight the engine and drag do. Before each corner the driver brakes as late as the tyres allow.</p>
    <p>Add wing and every corner gets quicker, but the car is slower at the end of every straight. Somewhere between lies the <b>best compromise</b>, and it is different for every circuit. The curve is flat near the bottom, so being slightly off costs little. That leaves room to pick more top speed for overtaking, or more grip to protect the tyres.</p>`,
  race: `<p><b>Different tracks, different wings.</b> Switch to the tight circuit. More wing now pays, because there is hardly a straight to lose time on. Teams bring low-drag wings to Monza and their biggest wings to Monaco for exactly this reason.</p>
    <p><b>Active aero</b> breaks the compromise. With flat wings on straights the car keeps its corner grip without paying full drag, so the best wing gets bigger <b>and</b> the lap gets quicker.</p>
    <p><b>Qualifying and racing.</b> In qualifying only this lap time matters. In a race, a little less wing makes a car harder to pass on the straight, and drivers often give up a tenth for that.</p>`,
  limits: ["The car follows the middle of the track. A real driver straightens the corners by using its full width.", "The circuits are made up, and flat.", "Gears, tyre wear, fuel and battery limits are left out.", "The link between drag and downforce is illustrative. Active aero removes 35% of drag where the track is nearly straight, which is an assumption.", "The car switches instantly between accelerating and braking."],
  steps: [
    { title: "The cost of downforce", text: "Total drag has a fixed part, from the wheels and body, and a part that grows with downforce squared: the induced drag from the wing derivation.",
      tex: String.raw`C_DA = 0.80 + 0.031\,(C_LA)^2` },
    { title: "First limit: corners", text: "At each point the track bends with curvature $\\kappa = 1/R$. The grip equation from the Corner experiment gives the highest speed there.",
      tex: String.raw`m\,\kappa\,v_{\text{corner}}^2 = \mu(N)\,N` },
    { title: "One tyre, two jobs", text: "A tyre has a fixed total grip. What it spends on turning is not available for braking or accelerating. The two share it like the sides of a right-angled triangle, which is called the friction circle.",
      tex: String.raw`\left(\frac{a_x}{a_{\max}}\right)^2+\left(\frac{a_y}{a_{\max}}\right)^2\le 1` },
    { title: "Second limit: accelerating", text: "Start at the slowest corner and work forwards. Over each short step $\\Delta s$ the car gains only what the engine and rear tyres allow.",
      tex: String.raw`v_{i+1}^2 = v_i^2 + 2\,\Delta s\left(\frac{F_{\text{drive}}-D}{m}\right)` },
    { title: "Third limit: braking", text: "Then work backwards from every corner. How fast could the car have been one step earlier and still slow down in time? Drag helps here.",
      tex: String.raw`v_{i-1}^2 = v_i^2 + 2\,\Delta s\left(\frac{F_{\text{brake}}+D}{m}\right)` },
    { title: "Lap time", text: "The true speed at each point is the lowest of the three. Add up the time for every step. The best wing is where a small change makes no difference.",
      tex: String.raw`T = \sum_i\frac{\Delta s}{\tfrac12(v_i+v_{i+1})},\qquad \frac{dT}{d(C_LA)} = 0` },
  ],
};
