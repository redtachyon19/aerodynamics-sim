// Shrink meshes with meshoptimizer, keeping texture seams. Called by geometry/imported.py.
// usage: node tools/simplify.mjs jobs.json   each job: { file, nv, ni, keep, error }; file = float32 xyz nx ny nz u v per vertex, then uint32 indices
import { readFileSync, writeFileSync } from "node:fs";
import { MeshoptSimplifier as S } from "../web/node_modules/meshoptimizer/meshopt_simplifier.js";
await S.ready;
for (const j of JSON.parse(readFileSync(process.argv[2], "utf8"))) {
  const b = readFileSync(j.file), a = b.buffer.slice(b.byteOffset, b.byteOffset + b.length), v = new Float32Array(a, 0, j.nv * 8), f = new Uint32Array(a, j.nv * 32, j.ni);
  const pos = new Float32Array(j.nv * 3), att = new Float32Array(j.nv * 5);
  for (let i = 0; i < j.nv; i++) { pos.set(v.subarray(i * 8, i * 8 + 3), i * 3); att.set(v.subarray(i * 8 + 3, i * 8 + 8), i * 5); }
  const goal = Math.max(3, Math.floor((j.ni * j.keep) / 3) * 3);
  const [out] = S.simplifyWithAttributes(f, pos, 3, att, 5, [0.004, 0.004, 0.004, 0.02, 0.02], null, goal, j.error, ["ErrorAbsolute", "Prune"]);
  writeFileSync(j.file + ".out", new Uint8Array(out.buffer, out.byteOffset, out.byteLength));
}
