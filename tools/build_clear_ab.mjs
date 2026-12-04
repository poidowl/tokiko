// From the repository root: node tools/build_clear_ab.mjs
import fs from "node:fs";
import { synthKuda, encodeWav } from "../kuda.mjs";

const sr = 24000;
function normTake(x, target = 0.062) {
  let sq = 0, n = 0, pk = 0;
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]);
    if (a > pk) pk = a;
    if (a > 0.004) { sq += x[i] * x[i]; n++; }
  }
  const rms = Math.sqrt(sq / Math.max(1, n));
  const g = Math.min(0.92 / Math.max(1e-6, pk), target / Math.max(1e-6, rms));
  let i0 = 0, i1 = x.length - 1;
  while (i0 < i1 && Math.abs(x[i0]) < 0.003) i0++;
  while (i1 > i0 && Math.abs(x[i1]) < 0.003) i1--;
  const sub = x.subarray(Math.max(0, i0 - 1200), Math.min(x.length, i1 + 1200));
  return Float32Array.from(sub, v => v * g);
}

const parts = [];
const gapPair = new Float32Array(Math.round(sr * 0.28));
const gapNext = new Float32Array(Math.round(sr * 0.58));

for (const [txt, extra] of [
  ["あーー", { flatHz: 300 }],
  ["いーー", { flatHz: 300 }],
  ["あのね、ちょっときいて", {}],
  ["ときこです、よろしくね", {}],
  ["あおいそら、さかながおよぐ", {}],
  ["こえのくりあなひびき、じつげんす'っぞ！", {}],
]) {
  for (const preset of ["kawaii", "clear"]) {
    const { samples } = synthKuda(txt, { preset, ...extra, seed: 2024, srOut: sr });
    parts.push(normTake(samples));
    parts.push(preset === "kawaii" ? gapPair : gapNext);
  }
}
const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
let off = 0;
for (const p of parts) { out.set(p, off); off += p.length; }
if (!out.every(x => Number.isFinite(x) && Math.abs(x) < 1)) throw Error("Invalid audio");
fs.writeFileSync("assets/clear-ab.wav", encodeWav(out, sr));
console.log("Wrote assets/clear-ab.wav:", (out.length / sr).toFixed(2) + "s");
