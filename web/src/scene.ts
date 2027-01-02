import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { CP_SCALE, TAG, runWeights, type Car } from "./data";
import type { Track } from "./model/corner";
import { SIGMA0, SPREAD } from "./model/wake";
import { BG, CP_STOPS, GHOST, INK, LIVERY, PURPLE, RED, glsl } from "./palette";

export type View = "front" | "side" | "rear" | "under" | "top" | "chase" | "wide" | "pair" | "duo" | "bend" | "frontWing" | "rearWing" | "floor";
/** A force to draw, in newtons. The arrow's tip sits at `at` (car frame, metres), or its tail does if `from` is set. */
export interface Force { name: string; at: [number, number, number]; dir: [number, number, number]; newtons: number; from?: boolean; color?: string }
/** Position on the ground (metres), heading (radians) and steering angle. */
export interface Spot { x: number; y: number; psi: number; steer?: number }
export interface Flaps { front: number; rear: number; frontOpen: number; rearOpen: number }     // degrees
export interface Frame {
  V: number; hf: number; hr: number; flowMean: number; flowRake: number; forces: Force[]; flaps: Flaps;
  spot?: Spot; twin?: { spot: Spot; hf: number; hr: number; flaps: Flaps } | null; wake?: { x: number; y: number; cdA: number } | null;
}

const MAT: Record<string, { color: string; rough: number; metal: number }> = {
  carbon: { color: "#1c1e22", rough: 0.55, metal: 0.25 }, black: { color: "#08090a", rough: 0.7, metal: 0 },
  tyre: { color: "#151516", rough: 0.92, metal: 0 }, rim: { color: "#4a4e55", rough: 0.35, metal: 0.8 }, band: { color: LIVERY.band, rough: 0.6, metal: 0 },
};

const stops = CP_STOPS.map(([v, c]) => ({ v, c: new THREE.Color(c) }));
const cpGLSL = `vec3 cpColor(float c){ vec3 r=vec3(${stops[0].c.toArray().map((x) => x.toFixed(4))});
${stops.slice(1).map((s, i) => `r=mix(r,vec3(${s.c.toArray().map((x) => x.toFixed(4))}),clamp((c-(${stops[i].v.toFixed(2)}))/${(s.v - stops[i].v).toFixed(2)},0.,1.));`).join("\n")} return r; }`;

export class Scene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(32, 1, 0.2, 900);
  private controls: OrbitControls;
  private world = new THREE.Group();           // z-up, metres, front axle at x = 0
  private rig: Rig | null = null;               // the car under test, always at the origin: the world moves past it
  private twin: Rig | null = null;
  private trackGroup = new THREE.Group();

  private wake: THREE.Points; private wakeMat: THREE.ShaderMaterial;
  private car: Car | null = null;
  private cpAttr: THREE.BufferAttribute | null = null;
  private rolling: Rolling[] = [];
  private paint = { value: 0 };                // 0 livery .. 1 pressure
  private paintTarget = 0;
  private flowMat: THREE.ShaderMaterial;
  private flow: THREE.Mesh | null = null;
  private flowRun = -1;
  private road: THREE.Mesh;
  private roadTex: THREE.CanvasTexture;
  private under: THREE.Mesh;
  private underTex: THREE.DataTexture | null = null;
  private underMat: THREE.MeshBasicMaterial;
  private arrows: { g: THREE.Group; tail: THREE.Vector3; on: boolean }[] = [];
  private lastKey = "";
  private clock = 0;
  private camGoal: { p: THREE.Vector3; t: THREE.Vector3 } | null = null;
  showFlow = true; showArrows = true;
  private shade!: THREE.Mesh;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.environment = new THREE.PMREMGenerator(this.renderer).fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    const key = new THREE.DirectionalLight("#ffffff", 2.4);
    key.position.set(-3, 7, 4); key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -4, right: 5, top: 4, bottom: -4, far: 20 });
    key.target.position.set(1.8, 0, 0);
    this.scene.add(key, key.target);

    this.world.rotation.x = -Math.PI / 2;
    this.scene.add(this.world);
    this.world.add(this.trackGroup);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true; this.controls.dampingFactor = 0.14; this.grips();
    this.controls.minDistance = 2; this.controls.maxDistance = 90;
    this.controls.addEventListener("start", () => (this.camGoal = null));

    this.roadTex = new THREE.CanvasTexture(roadCanvas());
    this.roadTex.wrapS = this.roadTex.wrapT = THREE.RepeatWrapping;
    this.roadTex.repeat.set(12, 6); this.roadTex.anisotropy = 8; this.roadTex.colorSpace = THREE.SRGBColorSpace;
    this.road = new THREE.Mesh(new THREE.PlaneGeometry(24, 12), new THREE.MeshBasicMaterial({ map: this.roadTex, toneMapped: false, depthWrite: false }));
    this.road.position.set(2, 0, 0); this.road.renderOrder = -5;
    this.shade = new THREE.Mesh(new THREE.PlaneGeometry(16, 12), new THREE.ShadowMaterial({ opacity: 0.18, depthWrite: false })); this.shade.position.set(2, 0, 0.001); this.shade.receiveShadow = true; this.shade.renderOrder = -1; this.world.add(this.shade);
    this.world.add(this.road);

    this.underMat = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    this.under = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.underMat);
    this.world.add(this.under);

    this.flowMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.NormalBlending,
      uniforms: { time: { value: 0 }, res: { value: new THREE.Vector2(1, 1) }, width: { value: 2.2 }, fade: { value: 0.6 } },
      vertexShader: `attribute vec3 nxt; attribute vec3 dat; uniform vec2 res; uniform float width; varying vec3 v; varying float e;
        void main(){ vec4 a=projectionMatrix*modelViewMatrix*vec4(position,1.), b=projectionMatrix*modelViewMatrix*vec4(nxt,1.);
          vec2 d=(b.xy/b.w-a.xy/a.w)*res; d=length(d)>1e-5?normalize(d):vec2(1.,0.);
          a.xy+=vec2(-d.y,d.x)/res*width*dat.x*a.w; gl_Position=a; v=vec3(dat.y,dat.z,0.); e=dat.x; }`,
      // dat = (side, travel time along the line, local speed / U)
      fragmentShader: `varying vec3 v; varying float e; uniform float time, fade;
        void main(){ float p=fract(v.x*.55-time); float dash=smoothstep(.45,1.,p)*(1.-smoothstep(.97,1.,p));
          vec3 still=${glsl("#858b92")}, c=v.y<1.?mix(${glsl(RED)},still,smoothstep(.25,1.,v.y)):mix(still,${glsl(PURPLE)},smoothstep(1.,1.45,v.y)); float soft=1.-abs(e)*.6; gl_FragColor=vec4(c,(.10+.85*dash)*soft*fade); }`,
    });

    // the wake: puffs of slowed air drifting back from the car in front, spread and faded by the same formulas the sums use
    this.wakeMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { time: { value: 0 }, cdA: { value: 1.3 }, px: { value: 1 } },
      vertexShader: `attribute vec4 seed; uniform float time, cdA, px; varying float a;
        void main(){ float x=fract(seed.z+time*(.85+.3*seed.w))*70.; float s=pow(${(SIGMA0 ** 3).toFixed(4)}+${SPREAD.toFixed(3)}*cdA*x,1./3.); float d=1.-sqrt(max(0.,1.-cdA/(3.14159*s*s)));
          float sw=x*.35+seed.w*6.28; vec3 p=vec3(x,(seed.x+.12*sin(sw))*s,abs(seed.y+.12*cos(sw))*s+.04);
          a=d*exp(-.35*(seed.x*seed.x+seed.y*seed.y))*smoothstep(0.,1.5,x)*(1.-smoothstep(55.,70.,x)); vec4 q=modelViewMatrix*vec4(p,1.); gl_Position=projectionMatrix*q; gl_PointSize=clamp(px*.26/-q.z,1.5,60.); }`,
      fragmentShader: `varying float a; void main(){ float r=length(gl_PointCoord-.5); if(r>.5) discard; gl_FragColor=vec4(${glsl(RED)},min(.9,a*7.)*(1.-r*2.)); }`,
    });
    const N = 7000, seed = new Float32Array(N * 4), gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
    for (let i = 0; i < N; i++) seed.set([gauss(), gauss(), Math.random(), Math.random()], i * 4);
    const wg = new THREE.BufferGeometry();
    wg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(N * 3), 3)); wg.setAttribute("seed", new THREE.BufferAttribute(seed, 4));
    this.wake = new THREE.Points(wg, this.wakeMat); this.wake.frustumCulled = false; this.wake.visible = false; this.wake.renderOrder = 6;
    this.world.add(this.wake);
    for (let i = 0; i < 6; i++) this.arrows.push(this.makeArrow());
    this.resize();
    this.paintSky(); this.setView("front", true);
  }

  private makeArrow() {
    const g = new THREE.Group(), m = new THREE.MeshBasicMaterial({ color: "#ffb224", toneMapped: false });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1, 16), m), head = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.16, 20), m);
    shaft.name = "s"; head.name = "h"; g.add(shaft, head); this.world.add(g);     // points along +y
    return { g, tail: new THREE.Vector3(), on: false };
  }

  /** Always free to drag. The wheel only zooms when pinching or in full screen, so that the page can still scroll. */
  private grips() { const c = this.canvas; c.style.touchAction = "pan-y"; c.addEventListener("wheel", (e) => { this.controls.enableZoom = e.ctrlKey || !!document.fullscreenElement; }, { capture: true }); }
  /** Where a point (metres: back from the front axle, across, up) lands on the canvas; ok is false behind the camera. */
  at(x: number, y: number, z: number): { x: number; y: number; ok: boolean } { const p = new THREE.Vector3(x, y, z).applyMatrix4(this.world.matrixWorld).project(this.camera); return { x: ((p.x + 1) / 2) * this.canvas.clientWidth, y: ((1 - p.y) / 2) * this.canvas.clientHeight, ok: p.z < 1 }; }
  /** Position of the other car, if it is shown. */
  other(): [number, number] | null { const t = this.twin?.root; return t?.visible ? [t.position.x, t.position.y] : null; }
  private paintSky() {
    const c = new THREE.Color(BG);                                        // plain paper: whatever is far away fades into the page
    this.scene.background = c; this.scene.fog = this.trackGroup.children.length > 0 ? new THREE.Fog(c, 30, 260) : new THREE.Fog(c, 11, 21);
  }

  /** Lay a track, or null for the wind tunnel's moving belt. speed: colours the line driven (m/s at each point). */
  setTrack(t: Track | null, closed = true, speed: number[] | null = null) {
    for (const m of [...this.trackGroup.children] as THREE.Mesh[]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); this.trackGroup.remove(m); }
    this.road.visible = !t;
    if (t) {
      const n = t.x.length, w = 6.5, C = (h: string) => new THREE.Color(h), ink = C(INK), light = C("#9aa0a6"), red = C(RED);
      const near = (i: number) => { let k = 0; for (let j = -8; j <= 8; j += 2) k = Math.max(k, Math.abs(t.k[closed ? (i + j + n) % n : Math.min(n - 1, Math.max(0, i + j))])); return k; };
      const strip = (a: number, b: number, order: number, color: (i: number) => THREE.Color, on: (i: number) => boolean = () => true) => {
        const pos: number[] = [], col: number[] = [], idx: number[] = [], m = closed ? n : n - 1;
        for (let i = 0; i < m; i++) {
          if (!on(i)) continue;
          const c = color(i), o = pos.length / 3;
          for (const q of [i, (i + 1) % n]) {
            const p = (q - 1 + n) % n, e = (q + 1) % n, P = closed || q > 0 ? p : q, E = closed || q < n - 1 ? e : q, tx = t.x[E] - t.x[P], ty = t.y[E] - t.y[P], l = Math.hypot(tx, ty);
            for (const s of [a, b]) { pos.push(t.x[q] - (ty / l) * s, t.y[q] + (tx / l) * s, 0); col.push(c.r, c.g, c.b); }
          }
          idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
        g.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3)); g.setIndex(idx);
        // flat layers are painted in order without writing depth, so they never flicker against each other
        const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide, depthWrite: false }));
        mesh.frustumCulled = false; mesh.renderOrder = order; this.trackGroup.add(mesh);
      };
      // nothing but lines: the two edges, red kerbs where it bends, marks to show speed, and the path of the car
      for (const s of [-1, 1]) { strip(s * (w - 0.09), s * (w + 0.09), -3, () => ink); strip(s * (w + 0.15), s * (w + 0.85), -3, () => red, (i) => i % 2 === 0 && near(i) > 1 / 260); strip(s * (w + 0.3), s * (w + 0.5), -3, () => light, (i) => i % Math.max(2, Math.round(20 / t.ds)) === 0 && near(i) <= 1 / 260); }
      const lo = Math.min(...(speed ?? [0])), hi = Math.max(...(speed ?? [1])), a = C(RED), b = C(PURPLE);
      strip(-0.07, 0.07, -2, (i) => (speed ? a.clone().lerp(b, (speed[i] - lo) / Math.max(hi - lo, 1)) : light), (i) => !!speed || i % 2 === 0);
    }
    this.paintSky();
  }

  private build(car: Car, twin: "ghost" | "solid" | null): Rig {
    const { info } = car, root = new THREE.Group(), body = new THREE.Group(), rig: Rig = { root, body, wheels: [], flaps: {}, wheelbase: info.wheelbase };
    body.matrixAutoUpdate = false; root.add(body); this.world.add(root);
    const pos = new THREE.BufferAttribute(car.pos, 3), index = new THREE.BufferAttribute(car.index, 1), master = new THREE.BufferGeometry();
    master.setAttribute("position", pos); master.setIndex(index);
    if (car.skin) { master.setAttribute("normal", new THREE.BufferAttribute(car.skin.normal, 4, true)); master.setAttribute("uv", new THREE.BufferAttribute(car.skin.uv, 2)); } else master.computeVertexNormals();
    const cp = new THREE.BufferAttribute(new Float32Array(info.nv), 1).setUsage(THREE.DynamicDrawUsage);
    if (!twin) this.cpAttr = cp;
    const mats = new Map<string, THREE.Material>(), hubs = new Map<string, THREE.Group>();
    for (const g of info.groups) {
      if (!mats.has(g.material)) mats.set(g.material, info.materials && twin !== "ghost" ? this.skin(car, +g.material.slice(1), !twin) : twin ? this.twinMaterial(g.material, twin) : this.material(g.material));
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", pos); geo.setAttribute("normal", master.getAttribute("normal")); if (car.skin) geo.setAttribute("uv", master.getAttribute("uv"));
      if (!twin) geo.setAttribute("cp", cp);
      geo.setIndex(index); geo.setDrawRange(g.start, g.count);
      const mesh = new THREE.Mesh(geo, mats.get(g.material));
      mesh.castShadow = mesh.receiveShadow = twin !== "ghost"; mesh.frustumCulled = false;
      if (g.tag === TAG.wheelsF || g.tag === TAG.wheelsR) {
        const id = `${g.tag}${g.side}`, x = g.tag === TAG.wheelsF ? 0 : info.wheelbase, r = x ? info.tyre_rr ?? info.tyre_r : info.tyre_r;
        let y0 = Infinity, y1 = -Infinity;
        for (let i = g.start; i < g.start + g.count; i++) { const y = car.pos[car.index[i] * 3 + 1]; y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
        if (!hubs.has(id)) {
          const steer = new THREE.Group(), spin = new THREE.Group(), h = info.hubs?.find((q) => q.tag === g.tag && q.side === g.side);   // a front wheel leans, so its axle is not level
          steer.position.set(...(h?.c ?? [x, (y0 + y1) / 2, r] as [number, number, number])); steer.add(spin); hubs.set(id, spin); root.add(steer);
          rig.wheels.push({ steer, spin, r, front: x === 0, axle: new THREE.Vector3(...(h?.axis ?? [0, 1, 0] as [number, number, number])).normalize(), turned: 0 });
        }
        const hub = hubs.get(id)!; mesh.position.copy(hub.parent!.position).negate(); (g.still ? hub.parent! : hub).add(mesh);   // calipers and brake ducts steer but do not turn
      } else {
        body.add(mesh);
        if (g.material === "accent" && (g.tag === TAG.frontWing || g.tag === TAG.rearWing)) {   // the last wing element is the one that moves
          let a = [Infinity, 0], b = [-Infinity, 0];
          for (let i = g.start; i < g.start + g.count; i++) { const o = car.index[i] * 3, x = car.pos[o], z = car.pos[o + 2]; if (x < a[0]) a = [x, z]; if (x > b[0]) b = [x, z]; }
          mesh.matrixAutoUpdate = false; rig.flaps[g.tag === TAG.frontWing ? "front" : "rear"] = { mesh, le: a as [number, number], te: b as [number, number] };
        }
      }
    }
    return rig;
  }
  private twinMaterial(name: string, kind: "ghost" | "solid") {
    if (kind === "ghost") return new THREE.MeshStandardMaterial({ color: GHOST, roughness: 0.6, transparent: true, opacity: 0.38, depthWrite: true });
    const d = MAT[name];
    return new THREE.MeshPhysicalMaterial({ color: d?.color ?? (name === "accent" ? LIVERY.rivalAccent : LIVERY.rival), roughness: d?.rough ?? 0.35, metalness: d?.metal ?? 0.15, clearcoat: d ? 0 : 0.7, side: THREE.DoubleSide });
  }
  private drop(rig: Rig | null) { if (rig) { this.world.remove(rig.root); rig.root.traverse((o) => { if (o instanceof THREE.Mesh) { const m = o.material as THREE.MeshStandardMaterial; o.geometry.dispose(); m.map?.dispose(); m.dispose(); } }); } }

  setCar(car: Car) {
    this.drop(this.rig); this.car = car; this.lastKey = ""; this.flowRun = -1;
    this.rig = this.build(car, null); this.rolling = this.rig.wheels.map((w) => rolling(car, w));
    const { nx, ny, x0, x1, y1 } = car.info.map;
    this.underTex?.dispose();
    this.underTex = new THREE.DataTexture(new Uint8Array(nx * 2 * ny * 4), nx, 2 * ny);
    this.underTex.colorSpace = THREE.SRGBColorSpace;
    this.underTex.magFilter = this.underTex.minFilter = THREE.LinearFilter;
    this.underMat.map = this.underTex; this.underMat.needsUpdate = true;
    this.under.scale.set(x1 - x0, 2 * y1, 1);
    this.under.position.set((x0 + x1) / 2, 0, 0.003);
  }
  setTwin(car: Car | null, kind: "ghost" | "solid") { this.drop(this.twin); this.twin = car ? this.build(car, kind) : null; }

  private pose(rig: Rig, hf: number, hr: number, f: Flaps, spin: number, steer: number) {
    const slope = (hr - hf) / rig.wheelbase;
    rig.body.matrix.set(1, 0, 0, 0, 0, 1, 0, 0, slope, 0, 1, hf, 0, 0, 0, 1); rig.body.matrixWorldNeedsUpdate = true;
    for (const w of rig.wheels) { w.turned = (w.turned - spin / w.r) % (2 * Math.PI); w.spin.quaternion.setFromAxisAngle(w.axle, w.turned); if (w.front) w.steer.rotation.z = steer; }
    for (const [k, trim, open] of [["front", f.front, f.frontOpen], ["rear", f.rear, f.rearOpen]] as const) {
      const q = rig.flaps[k];
      if (!q) continue;
      const A = about(q.le, trim), te = new THREE.Vector3(q.te[0], 0, q.te[1]).applyMatrix4(A);   // set the angle about the front edge, open about the back edge
      q.mesh.matrix.copy(k === "rear" ? about([te.x, te.z], open).multiply(A) : about(q.le, trim + open)); q.mesh.matrixWorldNeedsUpdate = true;
    }
  }

  private material(name: string) {
    const d = MAT[name] ?? { color: name === "accent" ? LIVERY.accent : LIVERY.paint, rough: 0.32, metal: 0.15 };
    const m = new THREE.MeshPhysicalMaterial({ color: d.color, roughness: d.rough, metalness: d.metal, clearcoat: MAT[name] ? 0 : 0.8, clearcoatRoughness: 0.15, fog: false, side: THREE.DoubleSide });
    return this.painted(m);
  }
  /** A material of a downloaded car, with its own picture. pressure: it can also show the pressure colours. */
  private skin(car: Car, k: number, pressure: boolean) {
    const d = car.info.materials![k], img = car.skin!.maps[k], see = d.alpha === "BLEND";
    const m = new THREE.MeshPhysicalMaterial({ color: new THREE.Color().setRGB(...d.color), roughness: d.rough, metalness: d.metal, fog: !pressure, side: THREE.DoubleSide, transparent: see, opacity: see ? d.opacity : 1, depthWrite: !see, alphaTest: d.alpha === "MASK" ? 0.5 : 0 });
    if (img) { const t = new THREE.Texture(img); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.needsUpdate = true; m.map = t; }
    return pressure ? this.painted(m) : m;
  }
  private painted(m: THREE.MeshPhysicalMaterial) {
    m.onBeforeCompile = (s) => {
      s.uniforms.cpMix = this.paint;
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float cp; varying float vCp;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvCp=cp;");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying float vCp; uniform float cpMix;\n${cpGLSL}`)
        .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.75,cpMix);")
        .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor*=1.-cpMix;")
        .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb=mix(diffuseColor.rgb,cpColor(vCp),cpMix); diffuseColor.a=mix(diffuseColor.a,1.,cpMix);");
    };
    return m;
  }

  setPressure(on: boolean) { this.paintTarget = on ? 1 : 0; }

  setView(v: View, now = false) {
    const cams: Record<View, [number[], number[]]> = {
      front: [[-4.9, 2.1, 4.6], [1.45, 0.25, 0]], side: [[1.6, 0.95, 8.2], [1.6, 0.75, 0]], rear: [[8.0, 1.7, 4.0], [1.9, 0.3, 0]],
      under: [[1.7, -4.2, 2.6], [1.7, 0.35, 0]], top: [[1.7, 8.6, 0.01], [1.7, 0, 0]],
      chase: [[10.5, 2.7, 1.9], [0, 0.5, 0]], wide: [[17, 13, 17], [-3, 0, 0]], pair: [[12.5, 3.4, 8.2], [-4, 0.1, 0.6]], duo: [[10.6, 2.7, -1.2], [0.4, 0.35, 1.5]], bend: [[-7.6, 2.5, 6.6], [2.6, 0.2, 0]],
      frontWing: [[-3.4, 1.0, 2.0], [-0.75, 0.2, 0]], rearWing: [[6.6, 1.7, 1.9], [4.0, 0.75, 0]], floor: [[-1.6, -2.6, 3.2], [1.8, 0.1, 0]],
    };
    const [p, t] = cams[v], half = { front: 2.3, side: 3.1, rear: 2.3, under: 3.0, top: 3.1, chase: 2, wide: 7, pair: 5.2, duo: 3.2, bend: 3.7, frontWing: 1.2, rearWing: 1.1, floor: 2.4 }[v];
    const P = new THREE.Vector3(...(p as [number, number, number])), T = new THREE.Vector3(...(t as [number, number, number]));
    if (v === "rearWing" && this.car) { const i = this.car.info, dx = i.wheelbase + (i.rear_wing_x ?? 0.5) - 4.1; P.x += dx; T.x += dx; }
    // step back until the car fits the width of the window
    const need = half / (Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.aspect), d = P.distanceTo(T);
    const tall = Math.max(1, (this.car?.info.tall ?? 1) / 1.1);           // room for the arrows above a tall car
    P.sub(T).multiplyScalar(Math.max(1, need / d) * tall).add(T);
    this.camGoal = { p: P, t: T };
    if (now) { this.camera.position.copy(this.camGoal.p); this.controls.target.copy(this.camGoal.t); this.camGoal = null; }
  }

  /** Blend the tunnel runs nearest to the current ride heights onto the car and the road. */
  private applyFlow(mean: number, rake: number) {
    const car = this.car!, ws = runWeights(car.info, mean, rake);
    const key = ws.map((w) => `${w.k}:${w.w.toFixed(2)}`).join();
    if (key === this.lastKey) return;
    this.lastKey = key;
    const out = this.cpAttr!.array as Float32Array;
    out.fill(0);
    for (const { k, w } of ws) { const c = car.runs[k].cp, f = w / CP_SCALE; for (let i = 0; i < c.length; i++) out[i] += c[i] * f; }
    for (const r of this.rolling) tabulate(r, out);
    this.cpAttr!.needsUpdate = true;

    const { nx, ny } = car.info.map, px = this.underTex!.image.data as unknown as Uint8Array;
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      let c = 0;
      for (const { k, w } of ws) c += (w * car.runs[k].road[i * ny + j]) / CP_SCALE;
      const [r, g, b] = cpRGB(c), a = Math.min(1, Math.abs(c) * 1.1) * 235 * Math.min(1, (ny - j) / 6) * Math.min(1, i / 8, (nx - 1 - i) / 8);
      for (const row of [ny + j, ny - 1 - j]) { const o = (row * nx + i) * 4; px[o] = r; px[o + 1] = g; px[o + 2] = b; px[o + 3] = a; }
    }
    this.underTex!.needsUpdate = true;

    const best = ws.reduce((a, b) => (b.w > a.w ? b : a)).k;
    if (best !== this.flowRun) { this.flowRun = best; this.buildLines(best); }
  }

  private buildLines(k: number) {
    const car = this.car!, q = car.runs[k].pts, lens = car.info.runs[k].lines;
    let nv = 0;
    for (const n of lens) nv += n * 4;
    const pos = new Float32Array(nv * 3), nxt = new Float32Array(nv * 3), dat = new Float32Array(nv * 3), idx: number[] = [];
    let v = 0, o = 0, seed = 0;
    for (const n of lens) {
      for (const m of [1, -1]) {
        let t = ((seed++ * 0.618) % 1) * 1.8;
        for (let i = 0; i < n; i++) {
          const a = (o + i) * 4, b = (o + Math.min(i + 1, n - 1)) * 4, z = (o + Math.max(i - 1, 0)) * 4;
          const p = [q[a] / 2000, (m * q[a + 1]) / 2000, q[a + 2] / 2000], s = Math.max(q[a + 3] / 8000, 0.08);
          // the last point extrapolates forward so that its screen direction is defined
          const e = i < n - 1 ? [q[b] / 2000, (m * q[b + 1]) / 2000, q[b + 2] / 2000] : p.map((c, d) => 2 * c - ((d === 1 ? m : 1) * q[z + d]) / 2000);
          if (i > 0) t += Math.hypot(p[0] - pos[(v - 2) * 3], p[1] - pos[(v - 2) * 3 + 1], p[2] - pos[(v - 2) * 3 + 2]) / s;
          for (const side of [-1, 1]) { pos.set(p, v * 3); nxt.set(e, v * 3); dat.set([side, t, s], v * 3); v++; }
          if (i > 0) idx.push(v - 4, v - 3, v - 2, v - 3, v - 1, v - 2);
        }
      }
      o += n;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("nxt", new THREE.BufferAttribute(nxt, 3));
    g.setAttribute("dat", new THREE.BufferAttribute(dat, 3)); g.setIndex(idx);
    if (this.flow) { this.flow.geometry.dispose(); this.flow.geometry = g; }
    else { this.flow = new THREE.Mesh(g, this.flowMat); this.flow.frustumCulled = false; this.flow.renderOrder = 5; this.world.add(this.flow); }
  }

  /** Where to put each force's label, in CSS pixels. */
  anchors(): { x: number; y: number; visible: boolean }[] {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    return this.arrows.map((a) => { const p = a.tail.clone().applyMatrix4(this.world.matrixWorld).project(this.camera); return { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h, visible: a.on && this.showArrows && p.z < 1 }; });
  }

  frame(dt: number, f: Frame) {
    if (!this.car || !this.rig) return;
    // Wheels and air are slowed for the eye: at 300 km/h they would only strobe.
    const vis = f.V * 0.055;
    this.pose(this.rig, f.hf, f.hr, f.flaps, vis * dt, f.spot?.steer ?? 0);
    this.applyFlow(f.flowMean, f.flowRake);
    if (this.paint.value > 0.01 && vis * dt) {                 // the pressure stays where the air is while the wheel turns through it
      const out = this.cpAttr!.array as Float32Array;
      for (const r of this.rolling) {
        const turn = (r.wheel.turned / (2 * Math.PI)) * ANGLES + 4 * ANGLES;
        for (let i = 0; i < r.ids.length; i++) { const a = r.angle[i] + turn, j = Math.floor(a), t = a - j, o = r.band[i] * ANGLES; out[r.ids[i]] = r.table[o + (j % ANGLES)] * (1 - t) + r.table[o + ((j + 1) % ANGLES)] * t; }
      }
      this.cpAttr!.needsUpdate = true;
    }
    this.roadTex.offset.x -= (vis * dt) / 2;
    this.flowMat.uniforms.time.value += vis * dt * 0.30;
    if (this.flow) this.flow.visible = this.showFlow && f.V > 0.5 && !f.wake;
    this.paint.value += (this.paintTarget - this.paint.value) * Math.min(1, dt * 7);
    this.underMat.opacity = 0.95 * this.paint.value;

    // The car stays put at C and faces -x; the track is turned and shifted underneath it.
    const C = 1.8;
    if (f.spot) {
      const a = Math.PI - f.spot.psi, c = Math.cos(a), s = Math.sin(a), to = (x: number, y: number): [number, number] => [c * x - s * y, s * x + c * y], o = to(f.spot.x, f.spot.y);
      this.trackGroup.rotation.z = a; this.trackGroup.position.set(C - o[0], -o[1], 0);
      if (this.twin) {
        this.twin.root.visible = !!f.twin;
        if (f.twin) {
          const t = f.twin, d = to(t.spot.x - f.spot.x, t.spot.y - f.spot.y), b = t.spot.psi - f.spot.psi;
          this.twin.root.rotation.z = b; this.twin.root.position.set(C + d[0] - C * Math.cos(b), d[1] - C * Math.sin(b), 0);
          this.pose(this.twin, t.hf, t.hr, t.flaps, vis * dt, t.spot.steer ?? 0);
        }
      }
    } else if (this.twin) this.twin.root.visible = false;
    this.wake.visible = !!f.wake && this.showFlow;
    if (f.wake) { this.wake.position.set(f.wake.x, f.wake.y, 0); this.wakeMat.uniforms.cdA.value = f.wake.cdA; this.wakeMat.uniforms.time.value += (f.V * dt) / 70 / 3; }

    const up = new THREE.Vector3(0, 1, 0);
    this.arrows.forEach((a, i) => {
      const q = f.forces[i], len = q ? Math.min(1.7, Math.abs(q.newtons) / 9000) : 0;
      a.on = len > 0.03; a.g.visible = a.on && this.showArrows;
      if (!a.on) return;
      const d = new THREE.Vector3(...q.dir).multiplyScalar(Math.sign(q.newtons)).normalize(), tip = new THREE.Vector3(...q.at).addScaledVector(d, q.from ? len + 0.16 : 0);
      a.g.position.copy(tip); a.g.quaternion.setFromUnitVectors(up, d);
      const s = a.g.getObjectByName("s")!, h = a.g.getObjectByName("h")! as THREE.Mesh;
      s.scale.y = len; s.position.y = -0.16 - len / 2; h.position.y = -0.08;
      (h.material as THREE.MeshBasicMaterial).color.set(q.color ?? "#ffb224");
      a.tail.copy(tip).addScaledVector(d, q.from ? 0.05 : -(len + 0.2));
    });
    const now = performance.now(), real = Math.min(1, (now - this.clock) / 1000);   // the camera glide ignores the physics time cap
    this.clock = now;
    if (this.camGoal) {
      const f = 1 - Math.exp(-real * 5);
      this.camera.position.lerp(this.camGoal.p, f); this.controls.target.lerp(this.camGoal.t, f);
      if (this.camera.position.distanceTo(this.camGoal.p) < 0.01) this.camGoal = null;
    }
    this.controls.update();
    const below = this.camera.position.y < 0;
    const track = this.trackGroup.children.length > 0;
    this.road.visible = !below && !track; this.shade.visible = this.under.visible = !below; this.trackGroup.visible = !below && track;
    this.renderer.render(this.scene, this.camera);
  }

  resize() {
    const w = this.canvas.clientWidth || 1, h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = Math.min(60, Math.max(30, 34 * Math.sqrt(1.6 / Math.max(w / h, 0.4))));
    this.camera.updateProjectionMatrix();
    this.flowMat.uniforms.res.value.set(w, h); this.wakeMat.uniforms.px.value = h * Math.min(devicePixelRatio, 2);
  }
}

interface Rig {
  root: THREE.Group; body: THREE.Group; wheels: { steer: THREE.Group; spin: THREE.Group; r: number; front: boolean; axle: THREE.Vector3; turned: number }[]; wheelbase: number;
  flaps: { front?: Flap; rear?: Flap };
}
interface Flap { mesh: THREE.Mesh; le: [number, number]; te: [number, number] }
/** Turn by `deg` (trailing edge up) about a spanwise line through (x, z). */
function about([x, z]: [number, number], deg: number) {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return new THREE.Matrix4().set(c, 0, -s, x - c * x + s * z, 0, 1, 0, 0, s, 0, c, z - s * x - c * z, 0, 0, 0, 1);
}

// Pressure on a turning wheel, by angle round the axle for every band of the same radius and place along the axle.
const ANGLES = 60, RINGS = 12, SLICES = 20;
interface Rolling { wheel: Rig["wheels"][number]; ids: Uint32Array; angle: Float32Array; band: Uint16Array; table: Float32Array }
function rolling(car: Car, wheel: Rig["wheels"][number]): Rolling {
  const seen = new Set<number>(), c = wheel.steer.position, d = wheel.axle, e1 = new THREE.Vector3(1, 0, 0).addScaledVector(d, -d.x).normalize(), e2 = d.clone().cross(e1), q = new THREE.Vector3();
  for (const m of wheel.spin.children) { const { start, count } = (m as THREE.Mesh).geometry.drawRange; for (let i = start; i < start + count; i++) seen.add(car.index[i]); }
  const ids = Uint32Array.from(seen), angle = new Float32Array(ids.length), band = new Uint16Array(ids.length);
  ids.forEach((v, i) => {
    q.fromArray(car.pos, v * 3).sub(c);
    const s = q.dot(d), x = q.dot(e1), y = q.dot(e2), bin = (u: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor(u * n)));
    angle[i] = ((Math.atan2(y, x) / (2 * Math.PI) + 1) % 1) * ANGLES; band[i] = bin(Math.hypot(x, y) / (wheel.r * 1.001), RINGS) * SLICES + bin(s / 0.5 + 0.5, SLICES);
  });
  return { wheel, ids, angle, band, table: new Float32Array(RINGS * SLICES * ANGLES) };
}
function tabulate(r: Rolling, cp: Float32Array) {
  const n = new Uint16Array(r.table.length); r.table.fill(0);
  for (let i = 0; i < r.ids.length; i++) { const o = r.band[i] * ANGLES + (Math.round(r.angle[i]) % ANGLES); r.table[o] += cp[r.ids[i]]; n[o]++; }
  for (let b = 0; b < r.table.length; b += ANGLES) {
    const have: number[] = [];
    for (let a = 0; a < ANGLES; a++) if (n[b + a]) { r.table[b + a] /= n[b + a]; have.push(a); }
    have.forEach((a, k) => { const z = have[k + 1] ?? have[0] + ANGLES; for (let j = a + 1; j < z; j++) { const t = (j - a) / (z - a); r.table[b + (j % ANGLES)] = r.table[b + a] * (1 - t) + r.table[b + (z % ANGLES)] * t; } });   // between spokes
  }
}
export function cpRGB(c: number): [number, number, number] {
  let i = 0;
  while (i < stops.length - 2 && c > stops[i + 1].v) i++;
  const t = Math.min(1, Math.max(0, (c - stops[i].v) / (stops[i + 1].v - stops[i].v)));
  const k = stops[i].c.clone().lerp(stops[i + 1].c, t).convertLinearToSRGB();
  return [k.r * 255, k.g * 255, k.b * 255];
}

function roadCanvas(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d")!;
  g.fillStyle = BG; g.fillRect(0, 0, 512, 512); g.fillStyle = "#c3c8cd";                // a 1 m grid
  for (const k of [0, 256]) { g.fillRect(k, 0, 5, 512); g.fillRect(0, k, 512, 5); }
  return c;
}
