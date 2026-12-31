import type { AeroTable, Axle } from "./vehicle";

export interface MeshGroup { tag: number; material: string; start: number; count: number; side: number }
export interface Run {
  i: number; j: number; hf: number; hr: number; CzS: number; CzS_err: number; CzS_front: number; CzS_rear: number; CxS: number;
  CzS_tag: number[]; CxS_tag: number[]; lines: number[]; slab: number[];
}
export interface CarInfo {
  key: string; label: string; note: string; paint: string; accent: string; wheelbase: number; tyre_r: number;
  nv: number; ni: number; groups: MeshGroup[]; runs: Run[]; dx: number;
  grid: { mean: number[]; rake: number[] };   // ride heights tested in the tunnel
  aero: AeroTable;                           // the same plus an assumed stall below them
  vehicle: { m_s: number; I_y: number; a: number; b: number; rho: number; front: Axle; rear: Axle };
  lag: { kappa: number; length: number; source: string };
  map: { nx: number; ny: number; x0: number; x1: number; y1: number };
  onset: { kind: string; speed: number | null; frequency: number | null };
}
export interface RunData { cp: Int8Array; road: Int8Array; pts: Int16Array }
export interface Car { info: CarInfo; pos: Float32Array; index: Uint32Array; runs: RunData[] }

export const CP_SCALE = 32;
export const TAG = { body: 0, floor: 1, frontWing: 2, rearWing: 3, wheelsF: 4, wheelsR: 5 };

const base = import.meta.env.BASE_URL + "data/";
const bin = async (u: string) => {
  const r = await fetch(u);
  if (!r.ok) throw new Error(`${u}: ${r.status}`);
  return r.arrayBuffer();
};

export async function loadIndex(): Promise<{ key: string; label: string }[]> {
  const r = await fetch(base + "index.json");
  if (!r.ok) throw new Error("No tunnel data found. Run: uv run python -m tunnel.sweep");
  return r.json();
}

export async function loadCar(key: string): Promise<Car> {
  const info: CarInfo = await (await fetch(`${base}${key}/car.json`)).json();
  const [mesh, ...runs] = await Promise.all([bin(`${base}${key}/mesh.bin`), ...info.runs.map((_, k) => bin(`${base}${key}/r${k}.bin`))]);
  const nr = info.map.nx * info.map.ny;
  return {
    info,
    pos: new Float32Array(mesh, 0, info.nv * 3),
    index: new Uint32Array(mesh, info.nv * 12, info.ni),
    runs: runs.map((b) => {
      const o = info.nv + nr;
      return { cp: new Int8Array(b, 0, info.nv), road: new Int8Array(b, info.nv, nr), pts: new Int16Array(b, o + (o % 2)) };
    }),
  };
}

/** Bilinear weights of the tunnel runs surrounding a (mean ride height, rake) point. */
export function runWeights(info: CarInfo, mean: number, rake: number): { k: number; w: number }[] {
  const at = (x: number[], v: number): [number, number] => {
    const c = Math.min(x[x.length - 1], Math.max(x[0], v));
    let i = 0;
    while (i < x.length - 2 && c >= x[i + 1]) i++;
    return [i, (c - x[i]) / (x[i + 1] - x[i])];
  };
  const [i, t] = at(info.grid.mean, mean), [j, s] = at(info.grid.rake, rake);
  const out: { k: number; w: number }[] = [];
  for (const [ii, jj, w] of [[i, j, (1 - t) * (1 - s)], [i + 1, j, t * (1 - s)], [i, j + 1, (1 - t) * s], [i + 1, j + 1, t * s]])
    if (w > 1e-6) out.push({ k: info.runs.findIndex((r) => r.i === ii && r.j === jj), w });
  return out;
}
