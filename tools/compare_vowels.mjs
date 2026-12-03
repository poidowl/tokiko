// From the repository root: node tools/compare_vowels.mjs
import fs from "node:fs";
import { synthKuda, encodeWav } from "../kuda.mjs";

const sr = 24000;
const parts = [];
for (const vowel of "あいうえお") {
  for (const preset of ["kawaii", "clear"]) {
    const { samples } = synthKuda(vowel + "ーー", {
      preset, flatHz: 300, seed: 2024, srOut: sr,
    });
    const rms = Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);
    parts.push(Float32Array.from(samples, x => 0.055 * x / rms));
    parts.push(new Float32Array(preset === "kawaii" ? 6000 : 14000));
  }
}
const out = new Float32Array(parts.reduce((n, part) => n + part.length, 0));
let offset = 0;
for (const part of parts) {
  out.set(part, offset);
  offset += part.length;
}
if (!out.every(x => Number.isFinite(x) && Math.abs(x) < 1)) throw Error("Invalid audio");
fs.writeFileSync("assets/clear-vowels.wav", encodeWav(out, sr));
