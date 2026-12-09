#!/usr/bin/env node
// kuda.mjs — 0B重み・依存ゼロ 分岐声道デジタルウェーブガイド音声合成エンジン (管 / KUDA v0.2.7)
// 物理構造:
//   1. 4分岐 Kelly-Lochbaum 散乱格子 (88.2kHz: 主声道 M=31..33 + 鼻道 MN=23 + 副鼻腔 MS=10 + 梨状窩 MP=3..5)
//   2. 5独立調音器官の協調調音モデル (唇 lip / 舌先 tip / 舌背 dorsum / 軟口蓋 velum / 声門 glottis)
//      音素別目標・閉鎖強度表 (PHON_ROWS) + 器官別時定数・先回り表 (ORGAN_DYN / CONS_LOC) による統一駆動
//   3. Fant-LF 2段指数声門流 + Coltman 木管エアジェット + Benade 多孔質木管ボーア + 4系統分離ダイポール乱流
// 動作環境: Node.js / ブラウザ両対応 単一ファイル ESM (外部 import ゼロ)

export const SR = 44100;
const FP = 5.0;

const clamp01 = (x) => Math.max(0.0, Math.min(1.0, x));
const cos01 = (u) => 0.5 - 0.5 * Math.cos(Math.PI * u);
const cos10 = (u) => 0.5 + 0.5 * Math.cos(Math.PI * u);
const pairMap = (s) => Object.fromEntries(s.trim().split(/\s+/).map((p) => p.split(":")));

export function makeRng(seed) {
  let a = (Math.trunc(seed) ^ 0x6d2b79f5) >>> 0;
  const random = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296.0;
  };
  return { random, uniform: (lo, hi) => lo + (hi - lo) * random() };
}

const ROMA3 = pairMap(`
  sha:シャ shi:シ shu:シュ she:シェ sho:ショ cha:チャ chi:チ chu:チュ che:チェ cho:チョ
  tsu:ツ tsa:ツァ tsi:ツィ tse:ツェ tso:ツォ kya:キャ kyi:キ kyu:キュ kye:キェ kyo:キョ
  gya:ギャ gyi:ギ gyu:ギュ gye:ギェ gyo:ギョ sya:シャ syi:シ syu:シュ sye:シェ syo:ショ
  zya:ジャ zyi:ジ zyu:ジュ zye:ジェ zyo:ジョ jya:ジャ jyi:ジ jyu:ジュ jye:ジェ jyo:ジョ
  tya:チャ tyi:チ tyu:チュ tye:チェ tyo:チョ cya:チャ cyi:チ cyu:チュ cye:チェ cyo:チョ
  dya:ヂャ dyi:ヂ dyu:ヂュ dye:ヂェ dyo:ヂョ nya:ニャ nyi:ニ nyu:ニュ nye:ニェ nyo:ニョ
  hya:ヒャ hyi:ヒ hyu:ヒュ hye:ヒェ hyo:ヒョ bya:ビャ byi:ビ byu:ビュ bye:ビェ byo:ビョ
  pya:ピャ pyi:ピ pyu:ピュ pye:ピェ pyo:ピョ mya:ミャ myi:ミ myu:ミュ mye:ミェ myo:ミョ
  rya:リャ ryi:リ ryu:リュ rye:リェ ryo:リョ fya:フャ fyu:フュ fyo:フョ vya:ヴャ vyu:ヴュ vyo:ヴョ
  pha:ファ phi:フィ phu:フ phe:フェ pho:フォ phy:フィ thi:ティ dhi:ディ twu:トゥ dwu:ドゥ dzu:ヅ dzi:ヂ
  tha:サ thu:ス the:ゼ tho:ソ wha:ワ whi:ウィ whu:ウ whe:ウェ who:ウォ
  kwa:クァ gwa:グァ xtu:ッ xya:ャ xyu:ュ xyo:ョ
`);
const ROMA2 = pairMap(`
  ka:カ ki:キ ku:ク ke:ケ ko:コ sa:サ si:シ su:ス se:セ so:ソ ta:タ ti:チ tu:ツ te:テ to:ト
  na:ナ ni:ニ nu:ヌ ne:ネ no:ノ ha:ハ hi:ヒ hu:フ he:ヘ ho:ホ ma:マ mi:ミ mu:ム me:メ mo:モ
  ya:ヤ yi:イ yu:ユ ye:イェ yo:ヨ ra:ラ ri:リ ru:ル re:レ ro:ロ wa:ワ wi:ウィ wu:ウ we:ウェ wo:ヲ
  ga:ガ gi:ギ gu:グ ge:ゲ go:ゴ za:ザ zi:ジ zu:ズ ze:ゼ zo:ゾ da:ダ di:ヂ du:ヅ de:デ do:ド
  ba:バ bi:ビ bu:ブ be:ベ bo:ボ pa:パ pi:ピ pu:プ pe:ペ po:ポ ja:ジャ ji:ジ ju:ジュ je:ジェ jo:ジョ
  fa:ファ fi:フィ fu:フ fe:フェ fo:フォ va:ヴァ vi:ヴィ vu:ヴ ve:ヴェ vo:ヴォ
  ca:カ ci:シ cu:ク ce:セ co:コ qa:クァ qi:クィ qu:ク qe:クェ qo:クォ xa:ァ xi:ィ xu:ゥ xe:ェ xo:ォ
`);
const ROMA1 = pairMap("a:ア i:イ u:ウ e:エ o:オ");
const CONS_FB = pairMap("t:ト d:ド k:ク c:ク g:グ s:ス z:ズ p:プ b:ブ v:ブ f:フ m:ム r:ル j:ジ w:ウ y:イ q:ク x:クス");
const MACRON = pairMap("ā:a- ī:i- ū:u- ē:e- ō:o- â:a- î:i- û:u- ê:e- ô:o-");

export function romajiToKata(s) {
  let str = String(s || "");
  if (!/[A-Za-z-āīūēōĀĪŪĒŌâîûêôÂÎÛÊÔ]/.test(str)) return str;
  if (/[āīūēōĀĪŪĒŌâîûêôÂÎÛÊÔ]/.test(str)) str = str.replace(/[āīūēōĀĪŪĒŌâîûêôÂÎÛÊÔ]/g, (c) => MACRON[c.toLowerCase()] || c);
  const low = str.toLowerCase().replace(/l/g, "r");
  let out = "", i = 0;
  const n = str.length;
  while (i < n) {
    const ch = low[i];
    if (ch < "a" || ch > "z") {
      if (ch === "-" && out.length && !/[、。，．,.!！?？… 　/|]/.test(out[out.length - 1])) out += "ー";
      else out += str[i];
      i++;
      continue;
    }
    if (low.startsWith("xtsu", i)) { out += "ッ"; i += 4; continue; }
    if (ch === "n") {
      const nx = low[i + 1] || "", nx2 = low[i + 2] || "";
      if (nx === "n") { out += "ン"; i += /[aiueoy]/.test(nx2) ? 1 : 2; continue; }
      if ((nx === "'" || nx === "’") && /[aiueoy]/.test(nx2)) { out += "ン"; i += 2; continue; }
      if (!/[aiueoy]/.test(nx)) { out += "ン"; i++; continue; }
    }
    if (ch === "m" && (low[i + 1] === "b" || low[i + 1] === "p")) { out += "ン"; i++; continue; }
    if (low.startsWith("tch", i) || low.startsWith("ck", i)) { out += "ッ"; i++; continue; }
    if (ch === low[i + 1] && !/[aiueon]/.test(ch)) {
      if (ch !== "r" && ch !== "h" && ch !== "w" && ch !== "y") out += "ッ";
      i++;
      continue;
    }
    const s3 = low.slice(i, i + 3);
    if (ROMA3[s3]) { out += ROMA3[s3]; i += 3; continue; }
    const s2 = low.slice(i, i + 2);
    if (ROMA2[s2]) { out += ROMA2[s2]; i += 2; continue; }
    if (ROMA1[ch]) { out += ROMA1[ch]; i++; continue; }
    if (s2 === "ch") { out += "チ"; i += 2; continue; }
    if (s2 === "sh") { out += "シュ"; i += 2; continue; }
    if (s2 === "ts" || s2 === "th") { out += s2 === "ts" ? "ツ" : "ス"; i += 2; continue; }
    if (s2 === "ph") { out += "フ"; i += 2; continue; }
    if (ch === "h") { out += (out.length && /[ァ-ヶ]$/.test(out)) ? "ー" : "フ"; i++; continue; }
    if (CONS_FB[ch]) out += CONS_FB[ch];
    i++;
  }
  return out;
}

export function toKata(s) {
  let out = "";
  for (const ch of romajiToKata(s)) {
    const code = ch.codePointAt(0);
    out += (code >= 0x3041 && code <= 0x3096) ? String.fromCodePoint(code + 0x60) : ch;
  }
  return out;
}

export function smooth1(x, ms) {
  const n = x.length;
  const out = new Float64Array(n);
  const k = Math.max(1, Math.trunc(ms / FP));
  if (k <= 1 || n === 0) {
    for (let i = 0; i < n; i++) out[i] = x[i];
    return out;
  }
  const a = new Float64Array(n + 2 * k);
  const x0 = x[0], xLast = x[n - 1];
  for (let i = 0; i < k; i++) { a[i] = x0; a[k + n + i] = xLast; }
  for (let i = 0; i < n; i++) a[k + i] = x[i];
  const startBase = k + Math.floor((k - 1) / 2) - (k - 1);
  const inv = 1.0 / k;
  let sum = 0.0;
  for (let m = 0; m < k; m++) sum += a[startBase + m];
  out[0] = sum * inv;
  for (let i = 1; i < n; i++) {
    sum += a[startBase + i + k - 1] - a[startBase + i - 1];
    out[i] = sum * inv;
  }
  return out;
}

// 臨界減衰2次系タスクダイナミクスフィルタ (Saltzman & Munhall 1989): 時定数 tauSec・先回り時間 leadSec
function critDamp2(uArr, fpz, tauSec, leadSec = 0.0) {
  const n = uArr.length;
  const out = new Float64Array(n);
  if (n === 0) return out;
  const leadFr = Math.max(0, Math.round(leadSec / fpz));
  const w0 = 1.0 / Math.max(0.002, tauSec);
  const eh = Math.exp(-w0 * fpz), wh = w0 * fpz;
  const a00 = eh * (1.0 + wh), a01 = eh * fpz;
  const a10 = -eh * w0 * wh, a11 = eh * (1.0 - wh);
  const b0 = 1.0 - eh * (1.0 + wh), b1 = eh * w0 * wh;
  let y = uArr[0], v = 0.0;
  for (let t = 0; t < n; t++) {
    const u = uArr[Math.min(n - 1, t + leadFr)];
    const ny = a00 * y + a01 * v + b0 * u;
    v = a10 * y + a11 * v + b1 * u;
    y = ny;
    out[t] = y;
  }
  return out;
}

// Fujisaki & Hirose (1984) 対数F0指令応答モデル
function f0Fujisaki(moras, n, fpz, opts = {}) {
  const { phrases: inPhr = null, question = false, reg = 300.0 } = opts;
  const phrases = inPhr && inPhr.length ? inPhr : guessPhrases(moras);
  const idx = [];
  for (let j = 0; j < moras.length; j++) if (moras[j].kind !== "pau") idx.push(j);
  const out = new Float64Array(n).fill(reg);
  if (!idx.length || !phrases.length) return out;

  const alpha = 2.85, beta = 19.0;
  const Gp = (dt) => (dt > 0 ? alpha * alpha * dt * Math.exp(-alpha * dt) : 0.0);
  const Ga = (dt) => (dt > 0 ? 1.0 - (1.0 + beta * dt) * Math.exp(-beta * dt) : 0.0);
  const pCmds = [], aCmds = [];

  for (let pi = 0; pi < phrases.length; pi++) {
    const [s, L, rawAcc, qf] = phrases[pi];
    if (s >= idx.length) continue;
    const mStart = moras[idx[s]];
    const mEnd = moras[idx[Math.min(idx.length - 1, s + L - 1)]];
    let hasPauBefore = pi === 0;
    if (pi > 0) {
      const prevLast = idx[Math.min(idx.length - 1, phrases[pi - 1][0] + phrases[pi - 1][1] - 1)];
      for (let j = prevLast + 1; j < idx[s]; j++) if (moras[j].kind === "pau") { hasPauBefore = true; break; }
    }
    const downstep = pi === 0 ? 1.0 : (hasPauBefore ? 0.9 : 0.84);
    pCmds.push({ t0: mStart.a - 0.068, Ap: (hasPauBefore ? (pi === 0 ? 0.3 : 0.22) : 0.14) * downstep });

    const acc = rawAcc ?? 0;
    const t1 = (acc === 1 || L === 1) ? mStart.a - 0.032 : moras[idx[Math.min(idx.length - 1, s + 1)]].a - 0.022;
    const pScale = pi === 0 ? 1.0 : 0.92;
    const t2 = (acc > 0 && acc < L) ? moras[idx[s + acc - 1]].e - 0.015 : mEnd.e + 0.035;
    const Aa = ((acc > 0 && acc < L) ? (acc === 1 ? 0.31 : 0.29) : 0.16) * pScale;
    if (t2 > t1 + 0.02) aCmds.push({ t1, t2, Aa });
    if (qf || (question && pi === phrases.length - 1)) {
      aCmds.push({ t1: Math.max(mStart.a, mEnd.e - 0.115), t2: mEnd.e + 0.18, Aa: 0.34 });
    }
  }

  const uStart = moras[idx[0]].a;
  const uSpan = Math.max(0.4, moras[idx[idx.length - 1]].e - uStart);
  const lnArr = new Float64Array(n);
  for (let t = 0; t < n; t++) {
    const sec = (t + 0.5) * fpz;
    let lnF0 = -0.13 * clamp01((sec - uStart) / uSpan);
    for (let p = 0; p < pCmds.length; p++) lnF0 += pCmds[p].Ap * Gp(sec - pCmds[p].t0);
    for (let k = 0; k < aCmds.length; k++) lnF0 += aCmds[k].Aa * (Ga(sec - aCmds[k].t1) - Ga(sec - aCmds[k].t2));
    lnArr[t] = lnF0;
  }
  let lnSum = 0.0, lnCnt = 0;
  for (const j of idx) {
    const m = moras[j];
    const t0 = Math.max(0, Math.floor((m.b || m.a) / fpz));
    const t1 = Math.min(n - 1, Math.ceil(m.e / fpz));
    for (let t = t0; t <= t1; t++) { lnSum += lnArr[t]; lnCnt++; }
  }
  const shiftLn = Math.log(Math.max(90.0, reg * 1.012)) - (lnCnt > 0 ? lnSum / lnCnt : 0.0);
  for (let t = 0; t < n; t++) out[t] = Math.exp(lnArr[t] + shiftLn);
  return out;
}

const CORE_KANJI_KANA = `
  日本語:にほんご 今日:きょう 明日:あした 昨日:きのう 天気:てんき 元気:げんき 物語:ものがたり 始ま:はじま
  私:わたし 僕:ぼく 君:きみ 皆:みんな 一緒:いっしょ 大丈夫:だいじょうぶ 本当:ほんとう 内緒:ないしょ 春:はる
  夏:なつ 秋:あき 冬:ふゆ 朝:あさ 夜:よる 空:そら 風:かぜ 花:はな 歌:うた 声:こえ
  音:おと 心:こころ 夢:ゆめ 光:ひかり 世界:せかい 時間:じかん 言葉:ことば 優し:やさし 嬉し:うれし
  楽し:たのし 可愛:かわい 好き:すき 聴い:きい 聞い:きい
`.trim().split(/\s+/).map((p) => p.split(":"));

function normalizeClearText(s) {
  let str = String(s || "");
  if (!/[\u4e00-\u9faf]/.test(str)) return str;
  for (const [k, kana] of CORE_KANJI_KANA) if (str.includes(k)) str = str.split(k).join(kana);
  return str;
}

export function encodeWav(samples, sampleRate = SR) {
  const n = samples.length, buf = new ArrayBuffer(44 + n * 2), view = new DataView(buf);
  const wStr = (off, str) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)); };
  wStr(0, "RIFF"); view.setUint32(4, 36 + n * 2, true); wStr(8, "WAVEfmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  wStr(36, "data"); view.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) view.setInt16(44 + i * 2, Math.round(Math.max(-1.0, Math.min(1.0, samples[i])) * 32767.0), true);
  return new Uint8Array(buf);
}

const M = 31, MN = 23, MS = 10, MP = 3;
const VEL_J = 14, SIN_J = 15, PIR_J = 4;

const neon = { hz: 296.0, smile: 0.54, rd_base: 1.40, rd_tail: 2.14, scoop: 1.54, asp: 0.044, aspMid: 0.178, rate: 1.00 };
const carbon = {
  ...neon,
  smile: 0.57,
  epiLen: 6, epiArea: 0.20, epiFlare: 0.26, pharOpen: 1.66, mpLen: 5, sinOnNasal: true,
  wallLoss: 0.9996, cheekLoss: 0.9995, epiLoss: 0.9997, orificeVisc: 0.010,
  fleshYield: 0.110, neckRad: 0.09, thoraxRad: 0.039,
  rgClosed: 0.954, rgOpenDrop: 0.140,
  rd_base: 1.40, rd_tail: 2.02, oqFloor: 0.68,
  closureSharpness: 1.76, returnTimeScale: 0.77,
  chinkScale: 0.27, asp: 0.024, aspMid: 0.068, syncAsp: true,
  jitterScale: 0.22, epiSway: 0.028,
  accentLung: 0.34, agcDepth: 0.00,
  mucosalRing: true, mucosalDetune: 1.000, mucosalDirect: 0.57, mucosalDrive: 0.23, mucosalFb: 0.19,
  mucosalCutoffHz: 2480, mucosalOctave: 0.12, mucosalThird: 0.04, mucosalAttackMs: 24,
  chestBody: 1.37, voiceAttackMs: 82,
  fluteMode: 0.88, fluteBias: 0.22, fluteChiff: 1.28, fluteVib: 0.86, woodPole: 0.34,
  viscAlpha: 0.91, roomScale: 0.05,
  vowelContrast: 1.02, clearArtic: true, homorganicLab: true,
};
// Experimental Astra edition: gliding oral/velum articulation & soft C->V glottal handoff (from origin/Astra)
const astra = {
  ...neon,
  oralGlideMs: 55, velumGlideMs: 95, clearArtic: true, voiceAttackMs: 80, softHandoff: true,
  accentLung: 0.055, epiLen: 5, epiArea: 0.34, closureSharpness: 1.4, returnTimeScale: 0.88,
};
// Experimental Hikkoshi edition: Sanshin-Gattai QKV transposed-attention mass transport + two-head oral reservoir + single-stream chisel
const hikkoshi = {
  ...carbon,
  hz: 284.0, smile: 0.68,
  fluteMode: 0.0, fluteChiff: 0.0, fluteVib: 0.35, woodPole: 0.18,
  mucosalRing: false, chestBody: 0.62, voiceAttackMs: 42,
  hikkoshiEngine: true,
  hikkoshiKFan: 10,
  hikkoshiEps: 0.072,
  hikkoshiTate: 0.80,
  hikkoshiRoof: 0.96,
  hikkoshiMode: "naname",
  hikkoshiAero: true,
  hikkoshiDepth: 0.935,
  hikkoshiUSpan: 0.45,
  hikkoshiGSpan: 0.142,
  hikkoshiFcGlot: 2420.0,
};
// Experimental Hikkoshi × Tsukinami ("月引") fusion edition:
//   Hikkoshi QKV transposed-attention mass transport & two-head aerodynamic oral reservoir Qo
//   × Tsukinami 1-grain vocal DNA ("芋判" tsubu=42), N=6 kubire_n subtractive harmonic sculptor,
//     Kusanagi 2-lip soft-closing Bernoulli mucosal door, 6 zero-noise consonant rows + /r/ -4dB tap dip,
//     zero-oscillator noise-carved vibrato & furafura drift, and drifting allpass dispersion!
const tsukinami = {
  ...hikkoshi,
  hz: 312.0,
  smile: 0.74,
  agcDepth: 0.14,
  viscAlpha: 0.90,
  roomScale: 0.06,
  hikkoshiEps: 0.064,
  hikkoshiTate: 0.82,
  hikkoshiRoof: 0.96,
  hikkoshiDepth: 0.938,
  hikkoshiUSpan: 0.45,
  hikkoshiGSpan: 0.138,
  hikkoshiFcGlot: 2680.0,
  tsukinamiCarve: true,
  tsukinamiTsubu: 42,
  tsukinamiAra: 3,
  tsukinamiKubireN: 6,
  tsukinamiKubireG: 0.35,
  tsukinamiDoor: 0.86,
  tsukinamiGrainGain: 1.0,
  tsukinamiApDrift: 0.085,
};
const amae = { hz: 286.0, smile: 0.48, rd_base: 1.54, rd_tail: 2.28, scoop: 1.68, asp: 0.050, aspMid: 0.195, rate: 1.08 };
const genki = { hz: 306.0, smile: 0.60, rd_base: 1.38, rd_tail: 2.06, scoop: 1.35, asp: 0.044, aspMid: 0.182, rate: 0.95 };

export const KUDA_PRESETS = { Carbon: carbon, Neon: neon, Astra: astra, Hikkoshi: hikkoshi, Tsukinami: tsukinami };
export const KUDA_PRESET_LEGACY = {
  clear: carbon, sakura: carbon, kawaii: neon, astra, hikkoshi,
  tsukinami, tsukihikko: tsukinami, "hikkoshi-tsukinami": tsukinami,
  amae, genki,
};

function resolveKudaPreset(name) {
  if (typeof name === "string" && name !== "") {
    if (Object.prototype.hasOwnProperty.call(KUDA_PRESETS, name)) return KUDA_PRESETS[name];
    if (Object.prototype.hasOwnProperty.call(KUDA_PRESET_LEGACY, name)) return KUDA_PRESET_LEGACY[name];
  }
  return KUDA_PRESETS.Carbon;
}

// ============================================================================
// 5独立調音器官の協調調音テーブル (lip / tip / dorsum / velum / glottis)
// 今後の子音・母音改良はこの表の1行を編集するだけで全経路に反映される
// ============================================================================
const ORGAN_DYN = {
  lip:     { tau: 0.0075, lead: 0.0095, m0: 24.0, mW: 3.5, mMin: 0.00, sealMax: 0.06, partJ: 27, openA: 2.15, smMs: 14 },
  tip:     { tau: 0.0078, lead: 0.0095, palTau: 0.0140, palLead: 0.0155, m0: 17.5, mW: 5.0, mMin: 0.12, cavA: 1.85, smMs: 14 },
  dorsum:  { tau: [0.024, 0.019, 0.014], leadMul: 1.35, gTau: [0.016, 0.012, 0.0095], gLeadMul: 1.25 },
  velum:   { j: VEL_J, smMs: [24, 16], legSmMs: 16, carryDur: 0.028, carryAmp: 0.52, anticDur: 0.030, anticAmp: 0.50, anticUAmp: 0.08, stopClose: [0.70, 0.30], hiatusClose: [0.64, 0.36] },
  glottis: { smMs: [11, 8], legSmMs: 12, rdSmMs: 26, chinkSmMs: 26, bareVoDur: 0.046, bareLungDur: 0.052, stopCarryU: 0.16, stopCarryAmp: 0.38, fricCarryU: 0.18, fricCarryAmp: 0.40, hiatus: [0.74, 0.26, 0.18, 0.82] },
};

const CONS_LOC = {
  lab:  { organ: "lip",    c: 28.9, w: 0.95, inj: 29, tau: ORGAN_DYN.lip.tau,    lead: ORGAN_DYN.lip.lead },
  alv:  { organ: "tip",    c: 26.5, w: 1.10, inj: 27, tau: ORGAN_DYN.tip.tau,    lead: ORGAN_DYN.tip.lead },
  pal:  { organ: "tip",    c: 23.0, w: 1.35, inj: 24, tau: ORGAN_DYN.tip.palTau, lead: ORGAN_DYN.tip.palLead },
  velF: { organ: "dorsum", c: 19.8, w: 1.55, inj: 20, tau: 0.0140,               lead: 0.0155 },
  velA: { organ: "dorsum", c: 17.8, w: 1.55, inj: 18, tau: 0.0140,               lead: 0.0155 },
  vel:  { organ: "dorsum", c: 16.4, w: 1.65, inj: 17, tau: 0.0140,               lead: 0.0155 },
  uvl:  { organ: "dorsum", c: 14.5, w: 1.75, inj: 15, tau: 0.0140,               lead: 0.0155 },
};

// 音素別5器官ターゲット・閉鎖強度表 (1行=1音素)
// [c, pl, mn, cdur, vl, sib, lipRound, peakW, homPeakW, relDur, minA, velPeak, burstAmp, legBurst]
const PHON_ROWS = [
  ["",   null,   null,    0.000, 0, "",    0, 0.00, 0.00, 0.000, 2.000, 0.00, 0.00, 0.00],
  ["p",  "lab",  "stop",  0.070, 1, "",    0, 0.72, 0.86, 0.032, 0.005, 0.00, 0.32, 0.44],
  ["b",  "lab",  "stop",  0.048, 0, "",    0, 0.72, 0.86, 0.032, 0.012, 0.00, 0.24, 0.44],
  ["m",  "lab",  "nas",   0.058, 0, "",    0, 0.62, 0.86, 0.024, 0.032, 0.68, 0.08, 0.00],
  ["f",  "lab",  "fric",  0.072, 1, "",    0, 0.60, 0.86, 0.026, 0.160, 0.00, 0.18, 0.00],
  ["w",  "lab",  "glide", 0.048, 0, "",    0, 0.85, 0.85, 0.048, 2.000, 0.00, 0.00, 0.00],
  ["t",  "alv",  "stop",  0.061, 1, "",    0, 0.50, 0.72, 0.022, 0.005, 0.00, 0.20, 0.96],
  ["d",  "alv",  "stop",  0.055, 0, "",    1, 0.50, 0.72, 0.022, 0.012, 0.00, 0.32, 0.86],
  ["n",  "alv",  "nas",   0.056, 0, "",    1, 0.46, 0.72, 0.028, 0.056, 0.64, 0.00, 0.00],
  ["s",  "alv",  "fric",  0.106, 1, "alv", 0, 0.50, 0.72, 0.022, 0.080, 0.00, 0.00, 0.00],
  ["z",  "alv",  "fric",  0.092, 0, "alv", 0, 0.50, 0.72, 0.022, 0.085, 0.00, 0.32, 0.00],
  ["ts", "alv",  "affr",  0.098, 1, "alv", 0, 0.50, 0.72, 0.022, 0.005, 0.00, 0.76, 0.00],
  ["r",  "alv",  "tap",   0.032, 0, "",    1, 0.78, 0.78, 0.022, 0.058, 0.00, 0.00, 0.00],
  ["sh", "pal",  "fric",  0.106, 1, "pal", 0, 0.60, 0.86, 0.026, 0.080, 0.00, 0.00, 0.00],
  ["ch", "pal",  "affr",  0.104, 1, "pal", 0, 0.60, 0.86, 0.026, 0.005, 0.00, 0.46, 0.00],
  ["j",  "pal",  "fric",  0.094, 0, "pal", 0, 0.60, 0.86, 0.026, 0.085, 0.00, 0.32, 0.00],
  ["y",  "pal",  "glide", 0.038, 0, "",    0, 0.52, 0.52, 0.056, 2.000, 0.00, 0.00, 0.00],
  ["k",  "vel",  "stop",  0.072, 1, "",    2, 0.84, 0.84, 0.044, 0.005, 0.00, 0.19, 0.70],
  ["g",  "vel",  "stop",  0.054, 0, "",    2, 0.84, 0.84, 0.044, 0.012, 0.00, 0.30, 0.56],
  ["h",  "glot", "h",     0.074, 1, "",    0, 0.60, 0.86, 0.026, 0.500, 0.00, 0.00, 0.00],
];
const PHON = {};
const VOICED_OBS = new Set(["g", "d", "b", "z", "j"]);
for (const [c, pl, mn, cdur, vl, sib, lipRound, peakW, homPeakW, relDur, minA, velPeak, burstAmp, legBurst] of PHON_ROWS) {
  PHON[c] = { pl, mn, cdur, vl: Boolean(vl), sib, lipRound, peakW, homPeakW, relDur, minA, velPeak, burstAmp, legBurst };
}
const VDUR = { a: 0.094, e: 0.090, i: 0.086, o: 0.096, u: 0.086 };
const V_PLUNG = { a: 1.12, o: 1.02, u: 1.06, i: 1.02, e: 1.08 };

// 舌背異音テーブル (音素環境に応じた舌背ターゲット混合)
const DORSUM_ALLO = [
  ["a_front", "a", "e", 0.20, (e, nx) => e.v === "a" && nx && nx.kind === "CV" && !nx.c && (nx.v === "i" || nx.v === "e")],
  ["u_cor",   "u", "e", 0.24, (e)     => e.v === "u" && e.ph.sib === "alv"],
  ["o_cor",   "o", "e", 0.24, (e, nx) => e.v === "o" && !e.isPhraseEnd && e.ph.pl === "alv" && nx && nx.kind === "CV" && nx.ph.pl === "alv"],
];

// 舌背V-to-V先行遷移窓テーブル: [matchFn, startFn, endFn]
const DORSUM_LEAD = [
  [(e) => e.afterPau,                 (e, pv) => Math.max(pv.a + 0.02, e.a - 0.110),      (e, t0) => Math.max(t0 + 0.036, e.a - 0.028)],
  [(e) => e.afterQ,                   (e, pv) => Math.max(0, pv.a + 0.30 * (pv.e - pv.a)), (e, t0) => Math.max(t0 + 0.032, e.c ? e.cEnd - 0.006 : e.a + 0.024)],
  [(e) => e.afterLabN,                (e, pv) => Math.max(0, pv.a + 0.52 * (pv.e - pv.a)), (e, t0) => Math.max(t0 + 0.032, e.cEnd + 0.008)],
  [(e) => e.afterHiatN,               (e)     => Math.max(0, e.a - 0.020),                 (e)     => e.a + 0.018],
  [(e, h) => h && e.ph.mn === "nas",  (e)     => Math.max(0, e.a - 0.034),                 (e, t0) => Math.max(t0 + 0.058, e.cEnd + 0.028)],
  [() => true,                        (e)     => Math.max(0, e.a - 0.024),                 (e, t0) => Math.max(t0 + 0.028, e.c ? e.cEnd + 0.006 : e.a + 0.032)],
];

// 舌先先行挙上テーブル (先行母音末尾から次子音への先回り)
const TIP_ANTIC_RULES = [
  { prevC: "", prevV: "u", nextC: "n", post: "alv", lead: 0.028, peak: 0.44 },
];

function effPlace(c, v, pal) {
  const pl = PHON[c]?.pl ?? null;
  if (pl === "vel" && (v === "i" || v === "e" || pal)) return "velF";
  if (pl === "vel" && v === "a") return "velA";
  if (c === "h" && (v === "i" || pal)) return "pal";
  return pl;
}

// O(E) 協調調音リンカ: 隣接音素間の同器官閉鎖維持・促音先行閉鎖・撥音母音境界を一括解決
function linkCoarticulation(events, homorganicLab) {
  const nEv = events.length;
  for (let i = 0; i < nEv; i++) {
    const e = events[i], prv = i > 0 ? events[i - 1] : null, nxt = i + 1 < nEv ? events[i + 1] : null;
    e.ph = PHON[e.c || ""] || PHON[""];
    e.pl = e.kind === "CV" ? effPlace(e.c, e.v, e.pal) : (e.kind === "N" ? (e.nPlace || "uvl") : (e.kind === "Q" ? e.nextPlace : null));
  }
  for (let i = 0; i < nEv; i++) {
    const e = events[i], prv = i > 0 ? events[i - 1] : null, nxt = i + 1 < nEv ? events[i + 1] : null;
    if (e.kind === "N") {
      const npl = e.pl, nxtCV = Boolean(nxt && nxt.kind === "CV");
      const nxtPl = nxtCV && nxt.c ? nxt.pl : null;
      const nxtMn = nxtCV && nxt.c ? nxt.ph.mn : null;
      e.hiatusV = homorganicLab && npl === "uvl" && nxtCV && !nxt.c;
      e.preStop = homorganicLab && nxtCV && nxtMn === "stop";
      e.homPost = homorganicLab && nxtCV && ((npl === "lab" && nxt.ph.pl === "lab") || (npl === "alv" && (nxt.c === "t" || nxt.c === "d" || (nxt.c === "n" && nxt.v !== "i"))));
      e.homHold = homorganicLab && nxtCV && ((npl === "lab" && nxtPl === "lab" && (nxtMn === "stop" || nxtMn === "nas")) || (npl === "alv" && nxtPl === "alv" && (nxtMn === "stop" || (nxt.c === "n" && nxt.v !== "i"))));
    } else if (e.kind === "CV") {
      e.afterPau = homorganicLab && Boolean(prv && prv.kind === "pau");
      e.afterQ = homorganicLab && Boolean(prv && prv.kind === "Q");
      e.afterLabN = homorganicLab && Boolean(prv && prv.kind === "N" && prv.nPlace === "lab" && e.ph.pl === "lab");
      e.afterHiatN = homorganicLab && !e.c && Boolean(prv && prv.kind === "N");
      e.postN = Boolean(prv && prv.kind === "N");
      e.fromHomN = homorganicLab && Boolean(prv && prv.kind === "N" && prv.nPlace === e.pl && !(e.c === "n" && e.v === "i"));
      e.fromHom = e.fromHomN || (homorganicLab && Boolean(prv && prv.kind === "Q" && prv.nextPlace === e.pl));
    }
  }
}

const K2V = {};
for (const [row, cons] of [
  ["アイウエオ", ""], ["カキクケコ", "k"], ["サシスセソ", "s"], ["タチツテト", "t"], ["ナニヌネノ", "n"], ["ハヒフヘホ", "h"],
  ["マミムメモ", "m"], ["ヤ・ユ・ヨ", "y"], ["ラリルレロ", "r"], ["ワ・・・ヲ", "w"], ["ガギグゲゴ", "g"], ["ザジズゼゾ", "z"],
  ["ダヂヅデド", "d"], ["バビブベボ", "b"], ["パピプペポ", "p"],
]) {
  const chars = Array.from(row), vs = ["a", "i", "u", "e", "o"];
  for (let i = 0; i < 5; i++) if (chars[i] !== "・") K2V[chars[i]] = [cons, vs[i]];
}
Object.assign(K2V, {
  "シ": ["sh", "i"], "チ": ["ch", "i"], "ツ": ["ts", "u"], "ジ": ["j", "i"], "ヂ": ["j", "i"], "ヅ": ["z", "u"],
  "フ": ["f", "u"], "ヴ": ["b", "u"], "ヲ": ["", "o"],
});
const SMALL = pairMap("ャ:a ュ:u ョ:o ァ:a ィ:i ゥ:u ェ:e ォ:o");
const PALC = pairMap("s:sh z:j t:ch d:j");
const PAUSE = new Set(Array.from("、。，．,.!！?？… 　"));
const SPECIAL = new Set(["ン", "ッ", "ー"]);
const PART = new Set(Array.from("モニガヲデヘテ"));
const LONGV = pairMap("a:ア i:イ u:ウ e:エイ o:オウ");
const HA_LEXICAL_END = new Set("ハハ チチハハ コノハ ソノハ アノハ ドノハ イロハ アロハ ヤマハ ナハ".split(" "));
const NO_TO_MO_U_RE = /^(?:ウエ(?![ンイ])|ウチ|ウシロ|ウラ|ウミ|ウタ(?![ンイ])|ウン|ウワサ|ウワギ|ウゴキ|ウサギ|ウナギ)/;
const NO_ONLY_U_RE = /^(?:ウデ|ウソ|ウマ|ウシ)/;

export const ACCENT_KAWAII = {
  reg: 335.0, rng: 9.2, jump: 4.8, fall: 5.2, sag: 1.0, lag: 1.0, rlag: 0.5,
  ds: 1.7, ds_h: 0.4, reset: 0.72, decl: 0.9, fin: 0.55, qrise: 5.8, sm: 32.0,
};

function splitMarked(text) {
  const out = [];
  for (const ch of toKata(text)) {
    if (ch === "'" || ch === "’") out.push("'");
    else if (ch === " " || ch === "/" || ch === "|") {
      if (out.length && out[out.length - 1] !== "/" && out[out.length - 1] !== "、") out.push("/");
    } else if (ch === "?" || ch === "？") {
      if (out.length && (out[out.length - 1] === "/" || out[out.length - 1] === "、")) out[out.length - 1] = "?";
      else if (out.length) out.push("?");
    } else if (PAUSE.has(ch)) {
      if (out.length && out[out.length - 1] === "/") out[out.length - 1] = "、";
      else if (out.length && out[out.length - 1] !== "、" && out[out.length - 1] !== "?") out.push("、");
    } else if (SMALL[ch] && out.length && !["、", "ッ", "ン", "ー", "'", "/"].includes(out[out.length - 1])) {
      out[out.length - 1] += ch;
    } else if (K2V[ch] || ch === "ッ" || ch === "ン" || ch === "ー" || ch === "#") {
      out.push(ch);
    }
  }
  while (out.length && (out[out.length - 1] === "、" || out[out.length - 1] === "/")) out.pop();
  return out;
}

export function annotate(text) {
  const toks = splitMarked(String(text || "").replace(/0/g, "#"));
  const clean = [], phr = [];
  let cur = null, k = 0;
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t === "、" || t === "/" || t === "?") {
      if (t === "?" && cur !== null) cur[3] = 1;
      if (t === "、" || (t === "?" && i + 1 < toks.length)) clean.push("、");
      cur = null;
      continue;
    }
    if (t === "#") { if (cur !== null && cur[2] === null) cur[2] = 0; continue; }
    if (t === "'") { if (cur !== null) cur[2] = k - cur[0]; continue; }
    if (cur === null) { cur = [k, 0, null, 0]; phr.push(cur); }
    cur[1] += 1;
    clean.push(t);
    k += 1;
  }
  return [clean.join(""), phr];
}

function guessPhrases(moras) {
  const chunks = [], qs = [];
  let cur = [];
  for (const m of moras) {
    const t = typeof m === "object" ? m.t : m;
    if (t === "'" || t === "/") continue;
    if (t === "、" || t === "?") {
      if (cur.length) { chunks.push(cur); qs.push(t === "?"); cur = []; }
      else if (t === "?" && qs.length) qs[qs.length - 1] = true;
    } else cur.push(t);
  }
  if (cur.length) { chunks.push(cur); qs.push(false); }
  const phr = [];
  let k = 0;
  for (let ci = 0; ci < chunks.length; ci++) {
    const seg = chunks[ci], L = seg.length;
    const W = L - ((PART.has(seg[L - 1]) && L > 2) ? 1 : 0);
    let acc = W >= 3 ? Math.max(1, W - 2) : 1;
    while (acc > 1 && SPECIAL.has(seg[acc - 1])) acc--;
    phr.push([k, L, acc, qs[ci] ? 1 : 0]);
    k += L;
  }
  return phr;
}

function heavy(m1, m2) {
  return SPECIAL.has(m2.t) || (m1.v != null && (LONGV[m1.v] || "").includes(m2.t));
}

function smoothTri(x, k) {
  if (k <= 1 || !x.length) return x.slice();
  let cur = x.slice();
  for (let p = 0; p < 2; p++) {
    const hl = p === 0 ? Math.floor(k / 2) : (k - 1 - Math.floor(k / 2));
    const hr = k - 1 - hl, n = cur.length;
    const pad = new Float64Array(hl + n + hr), c = new Float64Array(pad.length + 1);
    for (let i = 0; i < hl; i++) pad[i] = cur[0];
    for (let i = 0; i < n; i++) pad[hl + i] = cur[i];
    for (let i = 0; i < hr; i++) pad[hl + n + i] = cur[n - 1];
    for (let i = 0; i < pad.length; i++) c[i + 1] = c[i] + pad[i];
    const nx = new Array(n);
    for (let i = 0; i < n; i++) nx[i] = (c[i + k] - c[i]) / k;
    cur = nx;
  }
  return cur;
}

export function f0Rule(moras, n, opts = {}) {
  const {
    phrases: inPhr = null, question = false, reg = 340.0, rng = 8.0, jump = 4.0, fall = 5.0,
    sag = 1.0, lag = 1.0, rlag = 0.5, ds = 2.0, ds_h = 0.5, reset = 0.6, decl = 1.2, fin = 2.5, qrise = 5.0,
    sm = 35.0, fp_ms = 5.0, fit_range = true,
  } = opts;
  const ml = moras.slice();
  const nonPauT = inPhr ? ml.filter((m) => m.kind !== "pau").map((m) => m.t) : null;
  const phrases = !inPhr
    ? guessPhrases(ml)
    : inPhr.map((p) => (p[2] != null ? p.slice() : [p[0], p[1], guessPhrases(nonPauT.slice(p[0], p[0] + p[1]))[0][2], ...p.slice(3)]));
  const idx = [];
  for (let j = 0; j < ml.length; j++) if (ml[j].kind !== "pau") idx.push(j);
  const lv = new Array(ml.length).fill(null);
  if (idx.length && phrases.length) {
    let top = 0.0;
    for (let pi = 0; pi < phrases.length; pi++) {
      const [s, L, acc, qf] = phrases[pi];
      if (pi > 0) {
        const [ps, pL, pacc] = phrases[pi - 1];
        top -= pacc ? ds : ds_h;
        for (let j = idx[ps + pL - 1] + 1; j < idx[s]; j++) if (ml[j].kind === "pau") { top *= (1 - reset); break; }
      }
      const H = top, Lo = top - jump;
      const weak = L > 1 && heavy(ml[idx[s]], ml[idx[s + 1]]);
      for (let q = 0; q < L; q++) {
        const j = idx[s + q], pos = q + 1;
        let a, b;
        if (acc === 1 && pos === 1) { a = b = H; }
        else if (acc && pos > acc) {
          a = b = H - (fall + sag * (pos - acc - 1));
          if (pos === acc + 1) a = H - fall * (1 - lag);
        } else if (pos === 1) {
          a = b = L === 1 ? H - 1.0 : (weak ? (H - jump * 0.45) : Lo);
        } else {
          a = b = H;
          if (pos === 2 && !weak) a = H - jump * rlag;
        }
        lv[j] = [a, b];
      }
      if (qf) lv[idx[s + L - 1]][1] = lv[idx[s + L - 1]][0] + qrise;
    }
    const last = idx[idx.length - 1];
    if (question) lv[last][1] = lv[last][0] + qrise;
    else if (!phrases[phrases.length - 1][3]) {
      lv[last][1] = lv[last][0] - fin;
      if (idx.length > 1) lv[idx[idx.length - 2]][1] -= fin * 0.25;
    }
  }
  const kt = [], kv = [];
  for (let i = 0; i < ml.length; i++) {
    if (lv[i] === null) continue;
    const b = (ml[i].e - ml[i].b < 0.02) ? ml[i].a : ml[i].b;
    kt.push(b, ml[i].e);
    kv.push(lv[i][0], lv[i][1]);
  }
  if (!kt.length) return new Array(n).fill(0.0);
  const t0 = kt[0];
  for (let i = 0; i < kv.length; i++) kv[i] -= decl * (kt[i] - t0);
  const fp = fp_ms / 1000.0;
  let st = new Array(n), j = 0;
  for (let i = 0; i < n; i++) {
    const t = i * fp;
    if (t <= kt[0]) { st[i] = kv[0]; continue; }
    if (t >= kt[kt.length - 1]) { st[i] = kv[kv.length - 1]; continue; }
    while (kt[j + 1] < t) j++;
    const a = kt[j], b = kt[j + 1];
    st[i] = kv[j] + (b <= a ? 0.0 : (t - a) / (b - a)) * (kv[j + 1] - kv[j]);
  }
  st = smoothTri(st, Math.max(1, Math.trunc(sm / fp_ms)));
  const vs = st.slice().sort((a, b) => a - b);
  if (fit_range && rng) {
    const lo = vs[Math.trunc(0.05 * (vs.length - 1))], hi = vs[Math.trunc(0.95 * (vs.length - 1))];
    const k = (hi - lo > 1e-6) ? (rng / (hi - lo)) : 1.0;
    for (let i = 0; i < n; i++) st[i] *= k;
    for (let i = 0; i < vs.length; i++) vs[i] *= k;
  }
  let sum = 0.0;
  for (let i = 0; i < vs.length; i++) sum += vs[i];
  const mu = sum / vs.length;
  const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = reg * Math.pow(2.0, (st[i] - mu) / 12.0);
  return out;
}

function parseMoras(text) {
  const s = toKata(String(text || ""))
    .replace(/([アカサタナハマヤラワガザダバパ])ァ/g, "$1ー").replace(/([イキシチニヒミリギジヂビピ])ィ/g, "$1ー")
    .replace(/([ウクスツヌフムユルグズヅブプ])ゥ/g, "$1ー").replace(/([エケセテネヘメレゲゼデベペ])ェ/g, "$1ー")
    .replace(/([オコソトノホモヨロゴゾドボポ])ォ/g, "$1ー");
  const ms = [], cuts = new Set();
  let mOrd = 0;
  for (const ch of s) {
    if (ch === "'" || ch === "’" || ch === "0" || ch === "#") continue;
    if (ch === "/" || ch === "|") { if (mOrd > 0) cuts.add(mOrd); continue; }
    if (PAUSE.has(ch)) {
      if (ms.length && ms[ms.length - 1] !== "、") ms.push("、");
    } else if (SMALL[ch] && ms.length && !["、", "ッ", "ン", "ー"].includes(ms[ms.length - 1])) {
      ms[ms.length - 1] += ch;
    } else if (K2V[ch] || ch === "ッ" || ch === "ン" || ch === "ー") {
      ms.push(ch);
      mOrd++;
    }
  }
  while (ms.length && ms[0] === "、") ms.shift();
  while (ms.length && ms[ms.length - 1] === "、") ms.pop();

  const chunks = [];
  let cur = [], ord = 0;
  for (let i = 0; i < ms.length; i++) {
    if (ms[i] === "、") { if (cur.length) { chunks.push(cur); cur = []; } continue; }
    if (cuts.has(ord) && cur.length) { chunks.push(cur); cur = []; }
    cur.push(i); ord++;
  }
  if (cur.length) chunks.push(cur);
  for (const idxs of chunks) {
    if (idxs.length >= 2 && ms[idxs[idxs.length - 1]] === "ハ") {
      const prev = ms[idxs[idxs.length - 2]];
      const chunkStr = idxs.map((i) => ms[i]).join("");
      if (prev !== "ッ" && !HA_LEXICAL_END.has(chunkStr)) ms[idxs[idxs.length - 1]] = "ワ";
    }
    let pv = null;
    for (let k = 0; k < idxs.length; k++) {
      const idx = idxs[k], t = ms[idx];
      if (t === "ウ" && pv === "o") {
        const prev = k > 0 ? ms[idxs[k - 1]] : "", prev2 = k > 1 ? ms[idxs[k - 2]] : "";
        const tail = idxs.slice(k).map((i) => ms[i]).join("");
        const blocked = prev === "ヲ" || (k >= 2 && (
          (prev === "ノ" && (NO_TO_MO_U_RE.test(tail) || NO_ONLY_U_RE.test(tail))) ||
          (prev2 !== "ン" && (prev === "ト" || prev === "モ") && NO_TO_MO_U_RE.test(tail))
        ));
        if (!blocked) ms[idx] = "ー";
      } else if (t === "イ" && pv === "e") {
        ms[idx] = "ー";
      }
      const d = decodeMora(ms[idx]);
      pv = (d.kind === "Q" || d.kind === "N") ? null : (d.v || pv);
    }
  }
  return ms;
}

function decodeMora(m) {
  if (m === "、") return { kind: "pau", c: "", v: null, pal: false };
  if (m === "ッ") return { kind: "Q", c: "", v: null, pal: false };
  if (m === "ン") return { kind: "N", c: "", v: null, pal: false };
  if (m === "ー") return { kind: "long", c: "", v: null, pal: false };
  if (m.length === 2 && SMALL[m[1]] && K2V[m[0]]) {
    const [c0] = K2V[m[0]], v = SMALL[m[1]];
    if (c0 === "sh" || c0 === "ch" || c0 === "j") return { kind: "CV", c: c0, v, pal: false };
    if ("ャュョ".includes(m[1])) return PALC[c0] ? { kind: "CV", c: PALC[c0], v, pal: false } : { kind: "CV", c: c0, v, pal: true };
    return { kind: "CV", c: c0 || (m[0] === "イ" ? "y" : "w"), v, pal: false };
  }
  const [c, v] = K2V[m] || ["", "a"];
  return { kind: "CV", c, v, pal: false };
}

// 解剖学的5母音・子音姿勢ガウシアン表
const VOWEL_SPEC = {
  a: [0.88, 2.50, [[-2.12, 9.6, 3.6], [3.05, 21.5, 4.5]], 1, 0.72, 0.25, 30.0, 2.2],
  i: [0.95, 2.60, [[3.15, 10.5, 4.2], [-2.38, 23.0, 3.6]], 1, 1.45, 0.24, 30.2, 1.8],
  u: [1.04, 2.40, [[2.80, 8.6, 3.5], [-2.24, 16.2, 3.1], [1.75, 24.0, 2.8]], -1, 2.10, -0.18, 29.8, 2.5],
  e: [0.92, 2.30, [[1.80, 11.0, 4.0], [-1.48, 19.2, 3.2]], 1, 0.62, 0.24, 29.8, 2.2],
  o: [1.04, 2.50, [[-2.08, 12.0, 3.3], [3.45, 22.5, 3.4]], -1, 1.98, -0.15, 29.6, 2.3],
};

const POSTURE_SPEC = {
  lab:   [0.24, 2.50, [[-2.08, 12.0, 3.3], [3.45, 22.5, 3.4], [-2.60, 29.6, 2.3]]],
  alv:   [0.55, 2.35, [[0.35, 12.0, 4.0], [-1.15, 26.5, 2.0], [0.65, 30.2, 1.8]]],
  pal:   [0.26, 2.55, [[2.95, 10.5, 4.2], [-2.30, 22.8, 3.5], [1.25, 30.2, 1.8]]],
  vel:   [0.22, 2.40, [[2.45, 8.6, 3.1], [-2.28, 15.6, 2.5], [2.15, 22.8, 2.9], [-1.68, 29.8, 2.3]]],
  velL:  [0.30, 2.40, [[2.05, 8.8, 3.2], [-2.05, 15.8, 2.8], [1.45, 23.5, 3.0], [-1.32, 29.8, 2.2]]],
  velA:  [0.22, 2.25, [[1.85, 9.0, 3.2], [-2.18, 17.0, 2.4], [2.35, 23.8, 2.7], [0.35, 30.0, 2.0]]],
  velAL: [0.30, 2.35, [[1.20, 9.5, 3.4], [-1.95, 17.8, 2.6], [1.65, 24.8, 3.0], [0.45, 30.0, 2.0]]],
  velF:  [0.32, 2.40, [[1.85, 10.5, 4.0], [-1.75, 20.0, 3.2], [0.85, 29.8, 2.2]]],
  uvl:   [0.45, 2.35, [[1.15, 8.5, 3.2], [-1.55, 15.0, 3.0], [1.20, 23.5, 3.4], [0.25, 30.0, 2.2]]],
  r:     [0.30, 2.20, [[0.50, 10.0, 3.5], [2.10, 20.5, 2.8], [-2.05, 26.8, 1.8], [1.10, 30.2, 1.5]]],
};

const gaussJ = (j, c, w) => Math.exp(-0.5 * Math.pow((j - c) / w, 2));

export function buildVowelArea(v, smile = 0.52, contrast = 1, epiLen = 4, epiArea = 0.33, pharOpen = 1, epiFlare = 0) {
  const extraEpi = epiLen - 4, M_cur = M + extraEpi;
  const A = new Float64Array(M_cur);
  const sm = Math.max(0, Math.min(1.5, smile));
  const spec = VOWEL_SPEC[v];
  const epiScale = spec ? spec[0] : 1.0;
  for (let jFull = 0; jFull < M_cur; jFull++) {
    let a = 2.40;
    if (jFull < epiLen) {
      const uEpi = jFull / Math.max(1, epiLen - 1);
      const je = (epiLen === 4) ? jFull : (3.0 * uEpi);
      const flare = epiFlare > 0 && uEpi > 0.55 ? (1.0 + epiFlare * Math.pow((uEpi - 0.55) / 0.45, 1.7)) : 1.0;
      a = (epiArea + 0.054 * je) * epiScale * flare;
    } else if (jFull === epiLen) {
      a = 1.82 * (0.62 + 0.38 * epiScale);
    } else {
      const j = jFull - extraEpi;
      if (spec) {
        const [, base, terms, ls, lb, lsm, lc, lw] = spec;
        a = base;
        for (const [amp, c, w] of terms) a += amp * gaussJ(j, c, w);
        const lipTerm = (lb + lsm * sm) * gaussJ(j, lc, lw);
        a = ls > 0 ? a + lipTerm : a - lipTerm;
      } else {
        a = 2.35;
      }
      if (contrast !== 1 && v) a = 2.35 * Math.pow(a / 2.35, contrast);
      if (pharOpen !== 1) a *= 1.0 + (pharOpen - 1.0) * gaussJ(j, 7.2, 2.4);
    }
    if (jFull === epiLen && pharOpen !== 1) a *= 0.5 + 0.5 * pharOpen;
    A[jFull] = Math.max(0.22, a);
  }
  return A;
}

function buildConsPostures(epiLen = 4, epiArea = 0.36, clearArtic = false, homorganicLab = false) {
  const extraEpi = epiLen - 4, M_cur = M + extraEpi, out = {};
  const plList = homorganicLab ? ["lab", "alv", "pal", "vel", "velA", "velF", "uvl", "r"] : ["lab", "alv", "pal", "vel", "velA", "velF", "r"];
  for (const pl of plList) {
    const A = new Float64Array(M_cur);
    const key = (!clearArtic && (pl === "vel" || pl === "velA")) ? (pl + "L") : pl;
    const [floor, base, terms] = POSTURE_SPEC[key];
    for (let jFull = 0; jFull < M_cur; jFull++) {
      if (jFull < epiLen) {
        A[jFull] = epiArea + 0.055 * ((epiLen === 4) ? jFull : (3.0 * jFull / Math.max(1, epiLen - 1)));
      } else if (jFull === epiLen) {
        A[jFull] = 1.82;
      } else {
        const j = jFull - extraEpi;
        let a = base;
        for (const [amp, c, w] of terms) a += amp * gaussJ(j, c, w);
        A[jFull] = Math.max(floor, a);
      }
    }
    out[pl] = A;
  }
  return out;
}

// ============================================================================
// Tsukinami (月並み / 草薙) 引き算ノミプリミティブ (オシレータゼロ・単一乱数流削り出し)
// ============================================================================
export function tsukiArakezuri(x, w, p = 1) {
  const n = x.length, width = Math.max(1, w | 0);
  let cur = Float64Array.from(x);
  for (let pass = 0; pass < p; pass++) {
    const y = new Float64Array(n);
    let s = 0.0;
    for (let i = 0; i < n; i++) {
      s += cur[i];
      if (i >= width) s -= cur[i - width];
      y[i] = s / (i + 1 < width ? i + 1 : width);
    }
    cur = y;
  }
  return cur;
}

export function tsukiKaruku(x, w) {
  const a = tsukiArakezuri(x, w, 1), n = x.length, out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = x[i] - a[i];
  return out;
}

export function tsukiKiridashi(x, atama, oshiri, magari = 1.5) {
  const n = x.length, y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let t = 1.0;
    if (atama > 0 && i < atama) t = Math.pow(i / atama, magari);
    if (oshiri > 0 && n - 1 - i < oshiri) {
      const tr = Math.pow((n - 1 - i) / oshiri, magari);
      if (tr < t) t = tr;
    }
    y[i] = x[i] * t;
  }
  return y;
}

export function tsukiFurafura(n, seedVal, d0, haba, smWidth) {
  const out = new Float64Array(n);
  if (haba === 0.0 || n === 0) { out.fill(d0); return out; }
  const rng = makeRng(seedVal), walk = new Float64Array(n);
  let v = 0.0;
  for (let i = 0; i < n; i++) {
    v = (v + rng.uniform(-1.0, 1.0)) * 0.9995;
    walk[i] = v;
  }
  const sm = tsukiArakezuri(walk, Math.max(1, smWidth | 0), 2);
  let sum = 0.0;
  for (let i = 0; i < n; i++) sum += sm[i];
  const mean = sum / n;
  let pk = 0.0;
  for (let i = 0; i < n; i++) {
    sm[i] -= mean;
    const av = Math.abs(sm[i]);
    if (av > pk) pk = av;
  }
  const sc = haba / (pk || 1.0);
  for (let i = 0; i < n; i++) out[i] = d0 + sm[i] * sc;
  return out;
}

function carveTsukinamiVibWave(n, seedVal, vibHz, combG = 0.93) {
  const out = new Float64Array(n);
  if (n === 0) return out;
  const wv = Math.max(3, Math.round(1000.0 / FP / Math.max(1.5, vibHz) / 2.0));
  const pad = 36 * wv, len = n + pad;
  const rng = makeRng(seedVal), vn = new Float64Array(len);
  for (let i = 0; i < len; i++) vn[i] = rng.uniform(-1.0, 1.0);
  for (let i = wv; i < len; i++) vn[i] -= combG * vn[i - wv];
  const vw = tsukiArakezuri(vn, Math.max(2, wv >> 1), 2).subarray(pad, pad + n);
  let sq = 0.0;
  for (let i = 0; i < n; i++) sq += vw[i] * vw[i];
  const inv = 1.0 / ((Math.sqrt(sq / n) || 1.0) * 1.414);
  for (let i = 0; i < n; i++) {
    const v = vw[i] * inv;
    out[i] = v > 1.5 ? 1.5 : (v < -1.5 ? -1.5 : v);
  }
  return out;
}

/**
 * Carves Tsukinami's single fixed vocal-color DNA grain ("芋判", tsubu=42 @ 44.1kHz -> 84 ticks @ 88.2kHz)
 * directly from the head of the single white-noise stream `rawNoise`!
 * Returns both:
 *  - `grainMass`: non-negative normalized mass distribution (sum === 1.0 within < 1e-15) for exact mass conservation
 *  - `grainAc`: zero-mean unit-RMS bipolar mucosal edge signature for glottal cycle coloration
 */
export function carveTsukinamiGrain(rawNoise, tsubu44 = 42, ara44 = 3, ablate = false) {
  const Gs = Math.max(12, Math.min(96, tsubu44 | 0));
  const gLen = Gs << 1;
  const mLen = Math.max(4, Gs >> 1);
  const grainMass = new Float64Array(mLen);
  const grainAc = new Float64Array(gLen);
  if (ablate || rawNoise.length < Gs * 6) {
    grainMass[0] = 1.0;
    return { grainMass, grainAc, gLen, mLen };
  }
  const src44 = new Float64Array(Gs * 3);
  for (let i = 0; i < src44.length; i++) {
    src44[i] = 0.5 * (rawNoise[i << 1] + rawNoise[(i << 1) + 1]);
  }
  const carved = tsukiArakezuri(src44, Math.max(2, ara44 | 0), 3).subarray(Gs, Gs * 2);
  let gm = 0.0;
  for (let i = 0; i < Gs; i++) gm += carved[i];
  gm /= Gs;
  const zm = new Float64Array(Gs);
  for (let i = 0; i < Gs; i++) zm[i] = carved[i] - gm;
  const atama = Gs >> 2, oshiri = Gs >> 1;
  const g44 = tsukiKiridashi(zm, atama, oshiri, 1.5);
  let sq = 0.0;
  for (let i = 0; i < Gs; i++) sq += g44[i] * g44[i];
  const invRms = 1.0 / (Math.sqrt(sq / Gs) || 1.0);
  for (let i = 0; i < Gs; i++) g44[i] *= invRms;

  for (let i = 0; i < Gs; i++) {
    const v0 = g44[i], v1 = i + 1 < Gs ? g44[i + 1] : 0.0;
    grainAc[i << 1] = v0;
    grainAc[(i << 1) + 1] = 0.5 * (v0 + v1);
  }
  let acMean = 0.0;
  for (let g = 0; g < gLen; g++) acMean += grainAc[g];
  acMean /= gLen;
  for (let g = 0; g < gLen; g++) grainAc[g] -= acMean;

  const ones = new Float64Array(mLen).fill(1.0);
  const kEnv = tsukiKiridashi(ones, Math.max(1, mLen >> 2), Math.max(2, mLen >> 1), 1.35);
  let sumW = 0.0;
  for (let m = 0; m < mLen; m++) {
    const gIdx = Math.min(gLen - 1, m << 2);
    const w = (kEnv[m] + 1e-4) * Math.exp(0.62 * grainAc[gIdx]);
    grainMass[m] = w;
    sumW += w;
  }
  const invSum = 1.0 / (sumW || 1.0);
  for (let m = 0; m < mLen; m++) grainMass[m] *= invSum;
  return { grainMass, grainAc, gLen, mLen };
}

function buildScore(text, opts = {}) {
  const {
    rate = 1.0, pau_s = 0.24, flatHz = null, uta_hz = null, uta_dur = null, utaPortamentoSec = 0.025,
    hz = 296.0, smile = 0.52, rd_base = 1.40, rd_tail = 2.14, scoop = 1.54, flatTiming = false, seed = 2024,
  } = opts;

  const clearArtic = Boolean(opts.clearArtic);
  const homorganicLab = Boolean(opts.homorganicLab);
  const tsukinamiCarve = Boolean(opts.tsukinamiCarve);
  const normText = clearArtic ? normalizeClearText(text) : text;
  const rawMs = parseMoras(normText);
  const isSinging = Boolean(uta_hz && uta_hz.length);
  const dec = rawMs.map((m, idx) => ({ raw: m, ...decodeMora(m), idx }));

  const phraseLen = new Int32Array(dec.length);
  for (let i = 0; i < dec.length; ) {
    if (dec[i].kind === "pau") { i++; continue; }
    let j = i;
    while (j < dec.length && dec[j].kind !== "pau") j++;
    for (let q = i; q < j; q++) phraseLen[q] = j - i;
    i = j;
  }

  let curT = 0.42, noteIdx = 0;
  const events = [];
  const getNoteDur = (k) => Array.isArray(uta_dur) && uta_dur.length ? uta_dur[Math.min(k, uta_dur.length - 1)] : (typeof uta_dur === "number" && uta_dur > 0 ? uta_dur : null);
  const moraRole = new Int8Array(dec.length);
  if (clearArtic && !flatTiming && !isSinging) {
    const [, phrEarly] = annotate(normText);
    const nonPauIdx = [];
    for (let i = 0; i < dec.length; i++) if (dec[i].kind !== "pau") nonPauIdx.push(i);
    for (const [ps, pL, pAcc] of phrEarly) {
      if (pAcc > 0 && pAcc <= pL && ps + pAcc - 1 < nonPauIdx.length) {
        moraRole[nonPauIdx[ps + pAcc - 1]] = 1;
        if (pAcc < pL && ps + pAcc < nonPauIdx.length) moraRole[nonPauIdx[ps + pAcc]] = -1;
      }
      if (pL >= 3 && ps + pL - 2 < nonPauIdx.length && moraRole[nonPauIdx[ps + pL - 2]] === 0) moraRole[nonPauIdx[ps + pL - 2]] = 2;
    }
  }

  for (let i = 0; i < dec.length; i++) {
    const d = dec[i], prev = dec[i - 1], nxt = dec[i + 1], nxt2 = dec[i + 2];
    const isPhraseStart = !prev || prev.kind === "pau";
    const isPhraseEnd = !nxt || nxt.kind === "pau";
    const isUttEnd = i === dec.length - 1;
    const pLen = phraseLen[i];

    if (d.kind === "pau") {
      const prevLen = i > 0 ? phraseLen[i - 1] : 3, nextLen = i + 1 < dec.length ? phraseLen[i + 1] : 3;
      const dur = (prevLen <= 1 && nextLen <= 1) ? 0.17 : ((prevLen <= 1 || nextLen <= 1) ? 0.16 : pau_s);
      events.push({ ...d, a: curT, cEnd: curT, e: curT + dur, pLen: 0, isPhraseStart: false, isPhraseEnd: false, isUttEnd: false });
      curT += dur;
      continue;
    }
    if (d.kind === "Q") {
      const nd = isSinging ? getNoteDur(noteIdx++) : null;
      const dur = nd != null ? Math.max(0.045, nd) : 0.084 * rate;
      const nextPlace = (nxt ? effPlace(nxt.c, nxt.v, nxt.pal) : "alv") || "alv";
      events.push({ ...d, a: curT, cEnd: curT + dur, e: curT + dur, pLen, nextPlace, isPhraseStart: false, isPhraseEnd: false, isUttEnd: false });
      curT += dur;
      continue;
    }
    if (d.kind === "N") {
      const nd = isSinging ? getNoteDur(noteIdx++) : null;
      const isPreVowelN = homorganicLab && nxt && nxt.kind === "CV" && !nxt.c;
      const dur = nd != null ? Math.max(0.06, nd) : (flatTiming ? 0.098 : ((isPhraseEnd && pLen >= 2) || isPreVowelN ? 0.120 : 0.096)) * rate;
      const nextPlace = nxt && nxt.kind === "CV" ? effPlace(nxt.c, nxt.v, nxt.pal) : null;
      const nPlace = (nextPlace === "lab" || nextPlace === "alv" || nextPlace === "pal" || nextPlace === "vel" || nextPlace === "velA" || nextPlace === "velF") ? nextPlace : "uvl";
      events.push({ ...d, a: curT, cEnd: curT, e: curT + dur, pLen, nPlace, isPhraseStart, isPhraseEnd, isUttEnd });
      curT += dur;
      continue;
    }
    if (d.kind === "long") {
      const prevV = [...events].reverse().find((e) => e.v)?.v || "a";
      const nd = isSinging ? getNoteDur(noteIdx++) : null;
      const dur = nd != null ? Math.max(0.06, nd) : (flatTiming ? 0.098 : 0.100) * rate;
      events.push({ ...d, v: prevV, a: curT, cEnd: curT, e: curT + dur, pLen, isPhraseStart, isPhraseEnd, isUttEnd });
      curT += dur;
      continue;
    }

    const nd = isSinging ? getNoteDur(noteIdx++) : null;
    const ph = PHON[d.c] || PHON[""];
    let cd = (flatTiming ? (d.c ? 0.072 : 0.0) : (tsukinamiCarve && d.c === "r" ? 0.025 : ph.cdur)) * rate;
    let vd = (flatTiming ? 0.092 : (VDUR[d.v] || 0.088)) * rate;
    if (nd != null) {
      cd = d.c ? (d.c === "r" ? Math.max(0.036, cd) : Math.min(cd * 0.92, 0.30 * nd)) : 0.0;
      vd = Math.max(0.055, nd - cd);
    } else {
      if (!flatTiming && isPhraseStart && pLen >= 2) vd *= tsukinamiCarve ? 0.90 : 0.94;
      else if (tsukinamiCarve && !flatTiming && !isSinging && !isPhraseEnd && pLen >= 3 && (! dec[i - 2] || dec[i - 2].kind === "pau")) vd *= 1.10;
      if (clearArtic && !flatTiming && !isSinging) {
        if (moraRole[i] === 1 && !isPhraseEnd) vd *= 1.12;
        else if (moraRole[i] === -1 && !isPhraseEnd) vd *= 0.93;
        else if (moraRole[i] === 2) vd *= 1.07;
      }
      if (isUttEnd) vd *= (clearArtic ? 1.54 : 1.48);
      else if (isPhraseEnd && pLen >= 2) vd *= 1.28;
      else if (isPhraseEnd && pLen === 1) vd *= 2.05;
    }

    const nextVL = nxt && ((nxt.kind === "CV" && PHON[nxt.c]?.vl) || (nxt.kind === "Q" && nxt2 && nxt2.kind === "CV" && PHON[nxt2.c]?.vl));
    const prevDev = events.length > 0 && events[events.length - 1].devoiced;
    const isFinalSu = isUttEnd && (d.c === "s" || d.c === "sh") && (d.v === "u" || d.v === "i");
    const devoiced = !isSinging && !flatTiming && !prevDev && (d.v === "i" || d.v === "u") && ph.vl && (isFinalSu || nextVL);
    if (devoiced) vd = Math.min(vd, 0.044 * rate);

    events.push({ ...d, a: curT, cEnd: curT + cd, e: curT + cd + vd, pLen, devoiced, isPhraseStart, isPhraseEnd, isUttEnd });
    curT += cd + vd;
  }

  linkCoarticulation(events, homorganicLab);

  const fpz = FP / 1000.0;
  const n = Math.max(1, Math.ceil((curT + 0.36) / fpz));
  const epiLen = opts.epiLen ?? 4, extraEpi = epiLen - 4, M_cur = M + extraEpi;
  const chinkScale = opts.chinkScale ?? 1.0;

  const VAREA = {};
  for (const v of ["a", "i", "u", "e", "o", ""]) VAREA[v] = buildVowelArea(v, smile, opts.vowelContrast, epiLen, opts.epiArea ?? 0.33, opts.pharOpen ?? 1, opts.epiFlare ?? 0);
  if (homorganicLab) {
    for (const [name, b0, b1, w1] of DORSUM_ALLO) {
      VAREA[name] = new Float64Array(M_cur);
      for (let j = 0; j < M_cur; j++) VAREA[name][j] = (1.0 - w1) * VAREA[b0][j] + w1 * VAREA[b1][j];
    }
  }
  const CPOST = buildConsPostures(epiLen, (opts.epiArea ?? 0.33) + 0.03, clearArtic, homorganicLab);

  const A_tr = Array.from({ length: n }, () => new Float64Array(M_cur));
  const vel_tr = new Float64Array(n), vo_tr = new Float64Array(n), rd_tr = new Float64Array(n);
  const chink_tr = new Float64Array(n), pLung_tr = new Float64Array(n), fric_tr = new Float64Array(n);
  const sibAlvFric_tr = new Float64Array(n), sibPalFric_tr = new Float64Array(n);
  const broadFric_tr = new Float64Array(n), glotFric_tr = new Float64Array(n);
  const burst_tr = new Float64Array(n), labPop_tr = new Float64Array(n);
  const fricJ_tr = new Int32Array(n).fill(-1);
  const stop_tr = new Float64Array(n), sigh_tr = new Float64Array(n), scoop_tr = new Float64Array(n);
  const lipPart_tr = new Float64Array(n), sibPalCav_tr = new Float64Array(n);
  const voicedBool = new Array(n).fill(false);

  const nEv = events.length;
  const evIdx = new Int32Array(n).fill(-1), nextStartIdx = new Int32Array(n);
  const nextVFrom = new Array(nEv + 1).fill(null), prevVUpTo = new Array(nEv + 1).fill(null);
  for (let i = nEv - 1; i >= 0; i--) nextVFrom[i] = events[i].v ? events[i].v : nextVFrom[i + 1];
  for (let i = 0; i < nEv; i++) prevVUpTo[i + 1] = events[i].v ? events[i].v : prevVUpTo[i];
  for (let t = 0, ei = 0; t < n; t++) {
    const sec = (t + 0.5) * fpz;
    while (ei < nEv && events[ei].e <= sec) ei++;
    evIdx[t] = (ei < nEv && sec >= events[ei].a) ? ei : -1;
    nextStartIdx[t] = ei;
  }

  // 器官1〜3の空間姿勢軌道生成: 舌背V-to-V基底 (dorsum) + 唇 (lip)・舌先 (tip) 独立重畳
  if (clearArtic) {
    const vAnchors = [];
    for (let i = 0; i < nEv; i++) {
      const e = events[i];
      if (e.kind === "pau" || !e.v) continue;
      const pv = i > 0 ? events[i - 1] : null, nx = i + 1 < nEv ? events[i + 1] : null;
      let t0 = 0, t1 = 0;
      for (const [mFn, sFn, eFn] of DORSUM_LEAD) if (mFn(e, homorganicLab)) { t0 = sFn(e, pv); t1 = eFn(e, t0); break; }
      // Tsukinami fric_hold: hold upcoming vowel dorsum cavity stationary early during voiceless consonants
      if (tsukinamiCarve && e.kind === "CV" && e.c && e.ph?.vl) {
        t0 = Math.min(t0, Math.max(pv ? pv.cEnd + 0.015 : 0.0, e.a - 0.016));
        t1 = Math.min(t1, Math.max(t0 + 0.014, e.a + 0.30 * (e.cEnd - e.a)));
      }
      let vKey = e.v;
      if (homorganicLab) {
        for (const [name, , , , matchFn] of DORSUM_ALLO) if (matchFn(e, nx)) { vKey = name; break; }
      }
      vAnchors.push({ v: vKey, t0, t1 });
    }

    const dorsumU = Array.from({ length: M_cur }, () => new Float64Array(n));
    const gestU = Array.from({ length: M_cur }, () => new Float64Array(n));
    const gestW = Array.from({ length: M_cur }, () => new Float64Array(n));

    for (let t = 0, ak = 0; t < n; t++) {
      const sec = (t + 0.5) * fpz;
      while (ak + 1 < vAnchors.length && sec >= vAnchors[ak + 1].t0) ak++;
      let baseV;
      if (!vAnchors.length) baseV = VAREA.a;
      else if (ak === 0 && sec < vAnchors[0].t1) baseV = VAREA[vAnchors[0].v];
      else {
        const curA = vAnchors[ak], prvV = ak > 0 ? vAnchors[ak - 1].v : curA.v;
        if (prvV !== curA.v && sec < curA.t1) {
          const s = cos01(clamp01((sec - curA.t0) / Math.max(0.012, curA.t1 - curA.t0)));
          const b0 = VAREA[prvV], b1 = VAREA[curA.v];
          baseV = new Float64Array(M_cur);
          for (let j = 0; j < M_cur; j++) baseV[j] = b0[j] * (1.0 - s) + b1[j] * s;
        } else baseV = VAREA[curA.v];
      }
      for (let j = 0; j < M_cur; j++) dorsumU[j][t] = baseV[j];

      const ei = evIdx[t], ev = ei >= 0 ? events[ei] : null;
      let cPostKey = null, cPostW = 0.0, palW = 0.0;
      if (homorganicLab && ev && ev.kind === "CV" && sec >= ev.cEnd) {
        const nxtE = ei + 1 < nEv ? events[ei + 1] : null;
        for (const r of TIP_ANTIC_RULES) {
          if (ev.c === r.prevC && ev.v === r.prevV && (ev.e - sec) < r.lead && nxtE && nxtE.kind === "CV" && nxtE.c === r.nextC) {
            cPostKey = r.post;
            cPostW = r.peak * cos01(clamp01(1.0 - (ev.e - sec) / r.lead));
            break;
          }
        }
      }
      if (ev) {
        if (homorganicLab && ev.kind === "Q" && ev.pl && CPOST[ev.pl]) {
          cPostKey = ev.pl;
          const uQ = (sec - ev.a) / Math.max(0.01, ev.e - ev.a);
          cPostW = uQ < 0.25 ? (0.55 + 0.31 * cos01(uQ / 0.25)) : 0.86;
        } else if (ev.kind === "N" && ev.pl && CPOST[ev.pl]) {
          cPostKey = ev.pl;
          cPostW = ev.hiatusV
            ? 0.52 * Math.sin(Math.PI * Math.min(1.0, 0.10 + 0.80 * ((sec - ev.a) / Math.max(0.01, ev.e - ev.a))))
            : (ev.homPost ? 0.84 : 0.68);
        } else if (ev.kind === "CV" && ev.c) {
          const pl = ev.pl, ph = ev.ph, mn = ph.mn;
          if (ev.c === "y") {
            cPostKey = "pal";
            if (homorganicLab) {
              if (sec < ev.cEnd) {
                const uY = Math.min(1.0, (sec - ev.a) / Math.max(0.008, ev.cEnd - ev.a));
                cPostW = ev.isPhraseStart ? ph.peakW : ph.peakW * (0.30 + 0.70 * cos01(uY));
              } else {
                const uRel = (sec - ev.cEnd) / ph.relDur;
                cPostW = uRel < 1.0 ? ph.peakW * cos10(uRel) : 0.0;
              }
            } else {
              cPostW = sec < ev.cEnd ? 0.88 : Math.max(0, 0.88 * (1.0 - (sec - ev.cEnd) / 0.032));
            }
          } else if (ev.c === "w") {
            cPostKey = "lab";
            cPostW = sec < ev.cEnd ? ph.peakW : ph.peakW * cos10(Math.min(1.0, (sec - ev.cEnd) / ph.relDur));
          } else if (mn === "tap") {
            cPostKey = "r";
            cPostW = sec < ev.cEnd ? ph.peakW : Math.max(0, 0.72 * Math.pow(Math.max(0, 1.0 - (sec - ev.cEnd) / ph.relDur), 1.4));
          } else if (pl && pl !== "glot" && CPOST[pl]) {
            cPostKey = pl;
            const isSmoothNas = homorganicLab && mn === "nas";
            const transDur = (!homorganicLab && mn === "nas") ? (pl === "alv" ? 0.022 : 0.032) : ph.relDur;
            const peakW = ev.fromHom ? ph.homPeakW : ((!homorganicLab && mn === "nas") ? (pl === "alv" ? 0.50 : 0.72) : ph.peakW);
            if (sec < ev.cEnd) {
              if (!ev.isPhraseStart && !ev.fromHom) {
                const entryU = Math.min(1.0, (sec - ev.a) / Math.min(0.020, Math.max(0.010, 0.5 * (ev.cEnd - ev.a))));
                cPostW = peakW * (0.45 + 0.55 * cos01(entryU));
              } else cPostW = peakW;
            } else {
              const u = (sec - ev.cEnd) / transDur;
              cPostW = u < 1.0 ? peakW * (isSmoothNas ? cos10(u) : Math.pow(1.0 - u, 1.4)) : 0.0;
            }
          }
          if (ev.pal) {
            const alreadyPal = pl === "pal", isBack = ev.v === "u" || ev.v === "o";
            if (sec < ev.cEnd) palW = (ev.c === "r") ? 0.26 : (alreadyPal && isBack ? 0.62 : 0.82);
            else {
              const u = (sec - ev.cEnd) / (alreadyPal ? (isBack ? 0.024 : 0.042) : 0.030);
              palW = u < 1.0 ? (alreadyPal ? (isBack ? 0.48 : 0.84) : 0.78) * Math.pow(1.0 - u, 1.3) : 0.0;
            }
          }
        }
      }
      const cp = cPostKey ? CPOST[cPostKey] : null;
      const isPureLab = cPostKey === "lab" && !(ev && ev.c === "w");
      const isApicalOnly = cPostKey === "alv" || cPostKey === "r";
      for (let j = 0; j < M_cur; j++) {
        let w = 0.0, tgt = dorsumU[j][t];
        if (cp && cPostW > 0.001) {
          const spat = isPureLab
            ? clamp01((j - (ORGAN_DYN.lip.m0 + extraEpi)) / ORGAN_DYN.lip.mW)
            : (isApicalOnly ? Math.max(ORGAN_DYN.tip.mMin, Math.min(1.0, (j - (ORGAN_DYN.tip.m0 + extraEpi)) / ORGAN_DYN.tip.mW)) : 1.0);
          w = cPostW * spat;
          tgt = cp[j];
        }
        if (palW > 0.001) {
          const pw = palW * clamp01(1.0 - Math.abs(j - (20.0 + extraEpi)) / 7.5);
          tgt = w > 0.001 ? (tgt * (1.0 - pw) + VAREA.i[j] * pw) : VAREA.i[j];
          w = Math.min(1.0, w + pw * (1.0 - w));
        }
        gestW[j][t] = w;
        gestU[j][t] = tgt;
      }
    }

    const { tau: dTaus, leadMul, gTau: gTaus, gLeadMul } = ORGAN_DYN.dorsum;
    const glideScale = opts.oralGlideMs ? Math.max(0.5, opts.oralGlideMs / 24.0) : 1.0;
    const eSw = opts.epiSway ?? 0.095;
    const tsukiSwayA = tsukinamiCarve ? tsukiFurafura(n, seed + 3119, 0.0, 1.0, Math.round(0.28 / fpz)) : null;
    const tsukiSwayB = tsukinamiCarve ? tsukiFurafura(n, seed + 3137, 0.0, 1.0, Math.round(0.36 / fpz)) : null;
    for (let j = 0; j < M_cur; j++) {
      const jRef = Math.max(0, j - extraEpi), zone = jRef <= 18 ? 0 : (jRef <= 24 ? 1 : 2);
      const tauD = dTaus[zone] * glideScale, tauG = gTaus[zone] * (1.0 + 0.35 * (glideScale - 1.0));
      const smDors = critDamp2(dorsumU[j], fpz, tauD, tauD * leadMul);
      const smW = critDamp2(gestW[j], fpz, tauG, tauG * gLeadMul);
      const smGest = critDamp2(gestU[j], fpz, tauG, tauG * gLeadMul);
      const wMix = (jRef % 7) / 6.0;
      for (let t = 0; t < n; t++) {
        const w = clamp01(smW[t]);
        const osc = tsukinamiCarve
          ? ((1.0 - wMix) * tsukiSwayA[t] + wMix * tsukiSwayB[t])
          : Math.sin(2 * Math.PI * (0.65 + 0.032 * jRef) * (t * fpz) + jRef * 0.72);
        const sway = 1.0 + (j <= epiLen ? eSw : 0.026) * osc;
        A_tr[t][j] = Math.max(0.20, (smDors[t] * (1.0 - w) + smGest[t] * w) * sway);
      }
    }
  } else {
    const rawA = Array.from({ length: M_cur }, () => new Float64Array(n));
    for (let t = 0; t < n; t++) {
      const sec = (t + 0.5) * fpz, ei = evIdx[t], ev = ei >= 0 ? events[ei] : null;
      let v = "a", cPostKey = null, cPostW = 0.0, palW = 0.0;
      if (ev) {
        if (ev.v) v = ev.v;
        else if (ev.kind === "Q" || ev.kind === "N") {
          v = events[ei + 1]?.v || events[ei - 1]?.v || "a";
          if (ev.kind === "N" && ev.pl && CPOST[ev.pl]) { cPostKey = ev.pl; cPostW = 0.72; }
        } else v = nextVFrom[ei + 1] || prevVUpTo[ei] || "a";

        if (ev.kind === "CV" && ev.c) {
          const pl = ev.pl, mn = ev.ph.mn;
          if (ev.c === "y") {
            cPostKey = "pal"; cPostW = sec < ev.cEnd ? 0.90 : Math.max(0, 0.90 * (1.0 - (sec - ev.cEnd) / 0.034));
          } else if (ev.c === "w") {
            cPostKey = "lab"; cPostW = sec < ev.cEnd ? 1.0 : Math.max(0, 1.0 - (sec - ev.cEnd) / 0.042);
          } else if (mn === "tap") {
            cPostKey = "r"; cPostW = sec < ev.cEnd ? 0.85 : Math.max(0, 0.78 * Math.pow(Math.max(0, 1.0 - (sec - ev.cEnd) / 0.032), 1.3));
          } else if (pl && pl !== "glot" && CPOST[pl]) {
            cPostKey = pl;
            const transDur = pl === "alv" ? 0.026 : ((mn === "stop" || mn === "nas") ? 0.036 : 0.028);
            const peakW = pl === "alv" ? 0.55 : ((mn === "stop" || mn === "nas") ? 0.76 : 0.62);
            const u = (sec - ev.cEnd) / transDur;
            cPostW = sec < ev.cEnd ? peakW : (u < 1.0 ? peakW * Math.pow(1.0 - u, 1.35) : 0.0);
          }
          if (ev.pal) {
            const alreadyPal = pl === "pal", isBack = ev.v === "u" || ev.v === "o";
            if (sec < ev.cEnd) palW = (ev.c === "r") ? 0.28 : (alreadyPal && isBack ? 0.65 : 0.86);
            else {
              const u = (sec - ev.cEnd) / (alreadyPal ? (isBack ? 0.026 : 0.048) : 0.034);
              palW = u < 1.0 ? (alreadyPal ? (isBack ? 0.50 : 0.88) : 0.82) * Math.pow(1.0 - u, 1.25) : 0.0;
            }
          }
        }
      } else {
        const ni = nextStartIdx[t];
        v = nextVFrom[ni] || prevVUpTo[ni] || "a";
      }
      const base = VAREA[v], cp = cPostKey ? CPOST[cPostKey] : null;
      for (let j = 0; j < M_cur; j++) {
        let val = base[j];
        if (cp && cPostW > 0.001) val = val * (1.0 - cPostW) + cp[j] * cPostW;
        if (palW > 0.001) val = val * (1.0 - palW) + VAREA.i[j] * palW;
        rawA[j][t] = val;
      }
    }
    const eSw = opts.epiSway ?? 0.095;
    for (let j = 0; j < M_cur; j++) {
      const sm = smooth1(rawA[j], 18), jRef = Math.max(0, j - extraEpi);
      for (let t = 0; t < n; t++) {
        const sway = 1.0 + (j <= epiLen ? eSw : 0.030) * Math.sin(2 * Math.PI * (0.65 + 0.032 * jRef) * (t * fpz) + jRef * 0.72);
        A_tr[t][j] = Math.max(0.20, sm[t] * sway);
      }
    }
  }

  // 器官1〜5の局所閉鎖・軟口蓋 (velum)・声門 (glottis)・乱流ソース軌道生成
  const consKeys = Object.keys(CONS_LOC);
  const consAmt = {}, consMinA = {};
  for (const k of consKeys) { consAmt[k] = new Array(n).fill(0); consMinA[k] = new Array(n).fill(2.0); }

  rd_tr.fill(rd_base);
  chink_tr.fill(0.36 * chinkScale);
  let vLung = opts.initialLung ?? 0.94;
  const lung_tr = new Float64Array(n).fill(vLung);
  const tsukiLungWalk = tsukinamiCarve ? tsukiFurafura(n, seed + 3103, 0.95, 0.048, Math.round(0.32 / fpz)) : null;

  for (let t = 0; t < n; t++) {
    const sec = (t + 0.5) * fpz, ei = evIdx[t], ev = ei >= 0 ? events[ei] : null;
    if (!ev || ev.kind === "pau") {
      vo_tr[t] = 0.0;
      rd_tr[t] = rd_tail;
      const pDur = ev ? (ev.e - ev.a) : 0.0;
      if (clearArtic && ev && ev.kind === "pau" && ei > 0 && ei + 1 < nEv && pDur >= 0.135) {
        const uP = (sec - ev.a) / pDur;
        if (uP >= 0.22 && uP <= 0.85) {
          const bBell = Math.pow(Math.sin(Math.PI * ((uP - 0.22) / 0.63)), 1.45);
          vLung = Math.min(0.95, vLung + (0.60 * fpz) / Math.max(0.08, 0.63 * pDur));
          pLung_tr[t] = 0.17 * bBell;
          chink_tr[t] = (0.50 + 0.34 * bBell) * chinkScale;
          glotFric_tr[t] = 0.105 * bBell;
          broadFric_tr[t] = 0.020 * bBell;
          vel_tr[t] = 0.34 * bBell;
          lipPart_tr[t] = 0.50 * bBell;
          fricJ_tr[t] = VEL_J;
        } else pLung_tr[t] = 0.02;
      } else pLung_tr[t] = 0.02;
      lung_tr[t] = vLung;
      continue;
    }

    pLung_tr[t] = tsukinamiCarve ? tsukiLungWalk[t] : (0.95 + 0.05 * Math.sin(2 * Math.PI * 0.9 * sec));

    if (ev.kind === "Q") {
      vo_tr[t] = 0.0;
      stop_tr[t] = 1.0;
      const pl = ev.pl;
      if (pl && CONS_LOC[pl]) {
        consAmt[pl][t] = 1.0;
        consMinA[pl][t] = 0.010;
        fricJ_tr[t] = CONS_LOC[pl].inj;
        if (pl !== "lab") lipPart_tr[t] = 1.0;
      } else fricJ_tr[t] = 2;
      continue;
    }

    if (ev.kind === "N") {
      const uN = (sec - ev.a) / Math.max(0.01, ev.e - ev.a);
      const bellN = Math.sin(Math.PI * Math.min(1.0, 0.12 + 0.78 * uN));
      const npl = ev.pl;
      if (ev.hiatusV) {
        const [hU, hSpan, hFl, hAmp] = ORGAN_DYN.glottis.hiatus;
        const hiatusDip = uN > hU ? (hFl + hAmp * cos10((uN - hU) / hSpan)) : 1.0;
        vo_tr[t] = 0.86 * hiatusDip;
        voicedBool[t] = uN <= 0.88;
        const [hcU, hcSpan] = ORGAN_DYN.velum.hiatusClose;
        const velClose = uN > hcU ? cos10(Math.min(1.0, (uN - hcU) / hcSpan)) : 1.0;
        vel_tr[t] = (0.95 + 0.65 * Math.sin(Math.PI * Math.min(1.0, uN * 1.15))) * velClose;
        consAmt.uvl[t] = 0.55 * Math.sin(Math.PI * Math.min(1.0, 0.12 + 0.80 * uN)) * velClose;
        consMinA.uvl[t] = 0.38;
        rd_tr[t] = rd_base + 0.28 + 0.35 * (1.0 - hiatusDip);
        pLung_tr[t] *= 0.76 * (0.55 + 0.45 * hiatusDip);
        continue;
      }
      vo_tr[t] = clearArtic ? 0.86 : 0.84;
      voicedBool[t] = true;
      const [scU, scSpan] = ORGAN_DYN.velum.stopClose;
      vel_tr[t] = (ev.preStop && uN > scU)
        ? (0.85 + 0.70 * bellN) * cos10(Math.min(1.0, (uN - scU) / scSpan))
        : (clearArtic ? (0.85 + 0.70 * bellN) : 1.85);
      if (ev.homHold) {
        consAmt[npl][t] = 0.64 + 0.36 * (uN < 0.28 ? cos01(uN / 0.28) : 1.0);
        consMinA[npl][t] = npl === "alv" ? 0.012 : 0.018;
      } else {
        consAmt[npl][t] = clearArtic ? (0.62 + 0.38 * bellN) : 1.0;
        consMinA[npl][t] = clearArtic ? 0.016 : 0.010;
      }
      if (npl === "alv") lipPart_tr[t] = 0.8;
      rd_tr[t] = rd_base + (clearArtic ? 0.20 : 0.14);
      pLung_tr[t] *= (clearArtic ? 0.76 : 1.14);
      continue;
    }

    const pl = ev.pl, ph = ev.ph, mn = ph.mn;
    const isAlvSib = ph.sib === "alv", isPalSib = ph.sib === "pal";

    if (sec < ev.cEnd && pl) {
      const u = (sec - ev.a) / Math.max(0.005, ev.cEnd - ev.a);
      if (isPalSib) sibPalCav_tr[t] = 1.0;
      const keepRound = (ev.v === "o" || ev.v === "u") && ((clearArtic && pl === "vel" && ph.lipRound === 2) || (homorganicLab && ph.lipRound === 1));
      if (pl !== "lab" && pl !== "glot" && !keepRound) lipPart_tr[t] = 1.0;

      if (pl === "glot") {
        vo_tr[t] = u > 0.78 ? (u - 0.78) / 0.22 : 0.0;
        rd_tr[t] = 2.35;
        const hf = 0.90 * Math.pow(Math.sin(Math.PI * Math.min(1, u)), 1.55);
        fric_tr[t] = glotFric_tr[t] = hf;
        fricJ_tr[t] = 2;
      } else if (ev.c === "h" && pl === "pal") {
        vo_tr[t] = u > 0.72 ? Math.pow((u - 0.72) / 0.28, 1.35) : 0.0;
        consAmt.pal[t] = 0.36 * Math.sin(Math.PI * Math.min(1, u));
        consMinA.pal[t] = ph.minA;
        const hf = 0.56 * Math.pow(Math.sin(Math.PI * Math.min(1, u)), 1.85);
        fric_tr[t] = hf; sibPalFric_tr[t] = hf * 0.45; glotFric_tr[t] = hf * 0.65; sibPalCav_tr[t] = 0.45;
        fricJ_tr[t] = CONS_LOC.pal.inj;
      } else if (mn === "stop") {
        const isVL = ph.vl, isVel = CONS_LOC[pl].organ === "dorsum";
        const holdEnd = isVL ? (isVel ? 0.50 : 0.56) : (clearArtic && isVel ? 0.52 : 0.60);
        if (u < holdEnd) {
          const closeRamp = (clearArtic && !ev.isPhraseStart && !ev.fromHom) ? cos01(Math.min(1.0, u / 0.28)) : 1.0;
          const { stopCarryU, stopCarryAmp } = ORGAN_DYN.glottis;
          vo_tr[t] = isVL
            ? (clearArtic && !ev.isPhraseStart && !ev.afterQ && u < stopCarryU ? stopCarryAmp * (1.0 - u / stopCarryU) : 0.0)
            : (clearArtic ? (0.52 - 0.18 * closeRamp) : 0.32);
          if (!isVL) { voicedBool[t] = true; pLung_tr[t] *= (clearArtic ? 0.86 : 0.80); }
          consAmt[pl][t] = clearArtic ? (0.55 + 0.45 * closeRamp) : 1.0;
          consMinA[pl][t] = clearArtic ? (isVL ? (ph.minA + 0.04 * (1.0 - closeRamp)) : ph.minA) : 0.005;
          stop_tr[t] = clearArtic ? (isVL ? ((ev.fromHom || u > 0.18) ? 1.0 : u / 0.18) : (ev.fromHom ? 0.94 : (u > 0.20 && u < holdEnd - 0.06 ? 0.92 : 0.45 * closeRamp))) : 1.0;
          fricJ_tr[t] = CONS_LOC[pl].inj;
        } else {
          const rel = (u - holdEnd) / (1.0 - holdEnd);
          const vlStart = isVel ? (clearArtic ? 0.75 : 0.70) : 0.65;
          const vdWait = (clearArtic && isVel) ? 0.26 : 0.15;
          vo_tr[t] = isVL
            ? (rel > vlStart ? (rel - vlStart) / (1.0 - vlStart) : 0.0)
            : (rel < vdWait ? 0.34 : (0.34 + 0.66 * Math.min(1.0, (rel - vdWait) / (1.0 - vdWait))));
          if (!isVL || rel > vlStart) voicedBool[t] = true;
          consAmt[pl][t] = Math.max(0.0, 1.0 - (clearArtic ? (isVel ? 1.12 : 1.10) : 1.85) * rel);
          consMinA[pl][t] = clearArtic ? (isVel ? (0.10 + 0.46 * rel) : (0.12 + 0.48 * rel)) : (0.18 + 0.68 * rel);
          const bEnv = Math.sin(Math.PI * Math.min(1.0, rel * (clearArtic && isVel ? 1.02 : 1.18)));
          if (pl === "lab") {
            lipPart_tr[t] = Math.min(0.70, rel * 1.18);
            labPop_tr[t] = (clearArtic ? (isVL && ev.afterQ ? 0.44 : ph.burstAmp) : ph.legBurst) * bEnv;
            if (isVL && rel < vlStart) glotFric_tr[t] = 0.38 * bEnv;
          } else {
            burst_tr[t] = (clearArtic ? ph.burstAmp : ph.legBurst) * (clearArtic ? Math.pow(bEnv, 1.35) : bEnv);
            if (clearArtic && isVL) {
              broadFric_tr[t] = Math.max(broadFric_tr[t], (pl === "alv" ? 0.30 : 0.27) * Math.sin(Math.PI * Math.pow(rel, 0.68)));
              glotFric_tr[t] = Math.max(glotFric_tr[t], 0.45 * (1.0 - 0.40 * rel));
            }
          }
          fricJ_tr[t] = CONS_LOC[pl].inj;
        }
      } else if (mn === "affr") {
        vo_tr[t] = 0.0;
        const holdAffr = clearArtic ? (isAlvSib ? 0.44 : (ev.v === "i" ? 0.28 : 0.35)) : 0.14;
        if (u < holdAffr) {
          consAmt[pl][t] = 1.0;
          consMinA[pl][t] = clearArtic ? ph.minA : 0.010;
          stop_tr[t] = clearArtic ? 1.0 : 0.85;
          if (!clearArtic) {
            const toe = 0.26 * Math.pow(u / 0.14, 1.4);
            fric_tr[t] = toe;
            if (isAlvSib) sibAlvFric_tr[t] = toe; else sibPalFric_tr[t] = toe;
          }
        } else {
          const fr = (u - holdAffr) / (1.0 - holdAffr);
          consAmt[pl][t] = 0.94 - 0.16 * fr;
          consMinA[pl][t] = 0.08 + 0.05 * fr;
          let af;
          if (clearArtic) {
            if (fr < 0.24) burst_tr[t] = ph.burstAmp * Math.sin(Math.PI * (fr / 0.24));
            af = (isAlvSib ? 1.18 : 1.08) * Math.pow(Math.sin(Math.PI * Math.pow(Math.min(1, fr), isAlvSib ? 0.46 : 0.58)), 1.25);
          } else {
            af = 0.26 * Math.max(0, 1.0 - fr * 2.5) + 0.96 * Math.pow(Math.sin(Math.PI * Math.min(1, fr)), 1.75);
          }
          fric_tr[t] = af;
          if (isAlvSib) sibAlvFric_tr[t] = af; else sibPalFric_tr[t] = af;
        }
        fricJ_tr[t] = CONS_LOC[pl].inj;
      } else if (mn === "fric") {
        const isVL = ph.vl, prevEv = ei > 0 ? events[ei - 1] : undefined;
        const isDzu = clearArtic && ev.raw && (ev.raw[0] === "ヅ" || ev.raw[0] === "ヂ");
        const isAffrStart = !isVL && (clearArtic ? (isDzu || !prevEv || prevEv.kind === "pau" || prevEv.kind === "N" || prevEv.kind === "Q") : (!prevEv || prevEv.kind === "pau" || prevEv.kind === "N"));
        const affrCut = clearArtic ? ((ev.c === "j" || isDzu) ? ((!prevEv || prevEv.kind === "pau" || prevEv.kind === "N") ? 0.34 : 0.25) : 0.24) : ((ev.c === "j") ? 0.22 : 0.14);
        if (isAffrStart && u < affrCut) {
          vo_tr[t] = 0.34; pLung_tr[t] *= 0.80; voicedBool[t] = true;
          consAmt[pl][t] = 1.0; consMinA[pl][t] = 0.008; stop_tr[t] = clearArtic ? 1.0 : 0.90;
          fricJ_tr[t] = CONS_LOC[pl].inj;
        } else {
          const fu = isAffrStart ? (u - affrCut) / (1.0 - affrCut) : u;
          const fricArch = Math.sin(Math.PI * Math.min(1.0, 0.10 + 0.82 * fu));
          const { fricCarryU, fricCarryAmp } = ORGAN_DYN.glottis;
          vo_tr[t] = isVL ? (clearArtic && !ev.isPhraseStart && u < fricCarryU ? fricCarryAmp * (1.0 - u / fricCarryU) : 0.0) : (clearArtic ? (0.54 - 0.18 * fricArch) : 0.33);
          if (!isVL) voicedBool[t] = true;
          if (clearArtic && isAffrStart && fu < 0.24) burst_tr[t] = ph.burstAmp * Math.sin(Math.PI * (fu / 0.24));
          const envF = isVL ? Math.pow(Math.sin(Math.PI * Math.min(1, fu)), 1.75) : Math.pow(Math.sin(Math.PI * Math.pow(Math.min(1, fu), clearArtic && isAffrStart ? 0.65 : 1.0)), 1.40);
          const sRel = (homorganicLab && isVL && isAlvSib && u > 0.78) ? (0.45 + 0.55 * cos10((u - 0.78) / 0.22)) : 1.0;
          consAmt[pl][t] = clearArtic ? (isVL ? (0.48 + 0.48 * fricArch) * sRel : (0.50 + 0.42 * fricArch)) : 0.96;
          consMinA[pl][t] = (ev.c === "f") ? 0.16 : (clearArtic && !isVL ? 0.085 : 0.08);
          const fv = (isVL ? (ev.c === "f" ? 0.70 : 1.00) : 1.24) * envF;
          fric_tr[t] = fv;
          if (ev.c === "f") { lipPart_tr[t] = 0.45; labPop_tr[t] = ph.burstAmp * envF; broadFric_tr[t] = fv; }
          else if (isAlvSib) sibAlvFric_tr[t] = fv;
          else if (isPalSib) sibPalFric_tr[t] = fv;
          else broadFric_tr[t] = fv;
          fricJ_tr[t] = CONS_LOC[pl].inj;
        }
      } else if (mn === "nas") {
        const soft = ev.isPhraseStart ? (clearArtic ? (0.28 + 0.72 * Math.min(1, (sec - ev.a) / 0.045)) : (0.35 + 0.65 * Math.min(1, (sec - ev.a) / 0.024))) : 1.0;
        const bell = Math.sin(Math.PI * Math.min(1.0, 0.10 + 0.82 * u));
        vo_tr[t] = (clearArtic ? 0.86 : 0.84) * soft;
        voicedBool[t] = true;
        if (homorganicLab) {
          vel_tr[t] = ev.fromHomN
            ? (0.85 + 0.65 * bell) * (u > 0.64 ? cos10(Math.min(1.0, (u - 0.64) / 0.36)) : 1.0)
            : (ev.isPhraseStart ? 0.82 : ph.velPeak) * Math.sin(Math.PI * Math.pow(clamp01(u), 0.85));
          if (pl === "lab") {
            const entry = ev.fromHomN ? 1.0 : (u < 0.32 ? (0.56 + 0.38 * cos01(u / 0.32)) : 0.94);
            const relOut = ev.fromHomN ? (u > 0.76 ? (0.30 + 0.70 * cos10((u - 0.76) / 0.24)) : 1.0) : (u > 0.62 ? (0.48 + 0.52 * cos10((u - 0.62) / 0.38)) : 1.0);
            consAmt.lab[t] = entry * relOut;
            consMinA.lab[t] = ev.fromHomN ? 0.018 : (u > 0.62 ? (ph.minA + 0.16 * ((u - 0.62) / 0.38)) : ph.minA);
            if (ev.fromHomN && u > 0.80) labPop_tr[t] = Math.max(labPop_tr[t], ph.burstAmp * Math.sin(Math.PI * ((u - 0.80) / 0.20)));
          } else if (ev.fromHomN) {
            consAmt[pl][t] = u > 0.76 ? (0.36 + 0.64 * cos10((u - 0.76) / 0.24)) : 1.0;
            consMinA[pl][t] = 0.018;
            lipPart_tr[t] = 0.75;
          } else {
            const baseN = ev.postN ? (0.58 + 0.42 * bell) : (0.54 + 0.34 * bell);
            consAmt[pl][t] = baseN * ((!ev.postN && u > 0.60) ? (0.48 + 0.52 * cos10((u - 0.60) / 0.40)) : 1.0);
            consMinA[pl][t] = ev.postN ? 0.046 : (u > 0.60 ? (ph.minA + 0.18 * ((u - 0.60) / 0.40)) : ph.minA);
          }
        } else {
          vel_tr[t] = clearArtic ? (0.85 + 0.70 * bell) : 1.85;
          consAmt[pl][t] = clearArtic ? (pl === "lab" ? (0.76 + 0.24 * bell) : (0.58 + 0.42 * bell)) : 1.0;
          consMinA[pl][t] = clearArtic ? (pl === "lab" ? 0.016 : 0.046) : 0.010;
        }
        rd_tr[t] = rd_base + (clearArtic ? 0.22 : 0.14);
        pLung_tr[t] *= (clearArtic ? (ev.isUttEnd ? 0.94 : 0.72) : 1.14) * soft;
      } else if (mn === "tap") {
        const flap = Math.sin(Math.PI * u);
        const soft = ev.isPhraseStart ? (0.35 + 0.65 * Math.min(1, (sec - ev.a) / 0.022)) : 1.0;
        vo_tr[t] = (clearArtic ? (0.92 - 0.34 * flap) : (0.92 - 0.44 * flap)) * soft;
        // Tsukinami kotoba rdl = -4.0 dB (0.63) envelope dip on /r/ tap so /r/ never blurs into /n/!
        pLung_tr[t] *= (tsukinamiCarve ? (1.00 - 0.37 * flap) : (clearArtic ? (0.98 - 0.24 * flap) : (1.00 - 0.38 * flap))) * soft;
        voicedBool[t] = true;
        consAmt[pl][t] = Math.min(1.0, flap * (clearArtic ? 1.22 : 1.04));
        consMinA[pl][t] = clearArtic ? ph.minA : 0.060;
      } else if (mn === "glide") {
        const soft = ev.isPhraseStart ? (0.28 + 0.72 * Math.min(1, (sec - ev.a) / 0.028)) : 1.0;
        vo_tr[t] = 0.92 * soft;
        pLung_tr[t] *= 0.94 * soft;
        voicedBool[t] = true;
      }
    } else {
      const vU = (sec - ev.cEnd) / Math.max(0.01, ev.e - ev.cEnd);
      if (homorganicLab && !ev.devoiced && mn === "nas" && pl && consAmt[pl]) {
        const dtV = sec - ev.cEnd;
        if (dtV >= 0 && dtV < 0.036) {
          const uTail = dtV / 0.036;
          consAmt[pl][t] = Math.max(consAmt[pl][t], 0.44 * cos10(uTail));
          consMinA[pl][t] = 0.22 + 0.58 * uTail;
        }
      }
      if (ev.devoiced) {
        vo_tr[t] = 0.0;
        if (isPalSib) sibPalCav_tr[t] = 0.90;
        if (pl !== "lab" && pl !== "glot") lipPart_tr[t] = 0.85;
        const df = ((isAlvSib || isPalSib) ? 0.74 : 0.55) * Math.pow(Math.sin(Math.PI * (0.12 + 0.88 * vU)), 1.7);
        fric_tr[t] = df;
        if (isAlvSib) sibAlvFric_tr[t] = df;
        else if (isPalSib) sibPalFric_tr[t] = df;
        else glotFric_tr[t] = df;
        fricJ_tr[t] = (pl && CONS_LOC[pl]) ? CONS_LOC[pl].inj : 2;
        rd_tr[t] = 2.25;
      } else {
        const bareStart = (ev.isPhraseStart || ev.afterHiatN) && !ev.c;
        const { bareVoDur, bareLungDur } = ORGAN_DYN.glottis;
        const softOn = bareStart ? (clearArtic ? (0.20 + 0.80 * Math.sin(0.5 * Math.PI * Math.min(1.0, (sec - ev.a) / bareLungDur))) : (0.30 + 0.70 * Math.min(1.0, (sec - ev.a) / 0.022))) : 1.0;
        vo_tr[t] = bareStart ? Math.min(1.0, clearArtic ? (0.25 + 0.75 * ((sec - ev.a) / bareVoDur)) : (0.35 + 0.65 * ((sec - ev.a) / 0.020))) : 1.0;
        voicedBool[t] = true;
        const longEnd = ev.isUttEnd || (ev.isPhraseEnd && ev.pLen >= 2);
        const sTail = (longEnd && vU > 0.52) ? Math.pow((vU - 0.52) / 0.48, 1.35) * (ev.isUttEnd ? 1.0 : 0.45) : 0.0;
        if (longEnd && (ev.e - sec) < 0.105) scoop_tr[t] = Math.pow(1.0 - Math.max(0, ev.e - sec) / 0.105, 1.65) * (ev.isUttEnd ? 1.0 : 0.76);
        const edge = Math.max(0, 1.0 - vU * 4.5) * 0.16 + (vU > 0.82 ? (vU - 0.82) / 0.18 * 0.18 : 0);
        sigh_tr[t] = sTail;
        rd_tr[t] = rd_base + (rd_tail - rd_base) * sTail + 0.18 * edge;

        const afterVL = ph.vl, afterSoftC = ev.c === "h" || ev.c === "f", afterGlide = mn === "glide";
        let onsetRamp, nucShape;
        if (clearArtic) {
          const sCurve = (span) => cos01(Math.min(1.0, Math.max(0.0, vU / span)));
          onsetRamp = ev.isPhraseStart
            ? (afterSoftC ? (0.48 + 0.52 * sCurve(0.62)) : afterVL ? (0.50 + 0.50 * sCurve(0.66)) : (0.78 + 0.22 * sCurve(0.45)))
            : (afterVL ? (0.52 + 0.48 * sCurve(0.64)) : (0.94 + 0.06 * sCurve(0.35)));
          nucShape = Math.sin(Math.PI * clamp01(vU));
          const nxtEv = events[ei + 1], { carryDur, carryAmp, anticDur, anticAmp, anticUAmp } = ORGAN_DYN.velum;
          if (mn === "nas" && (sec - ev.cEnd) < carryDur) {
            vel_tr[t] = Math.max(vel_tr[t], carryAmp * cos10((sec - ev.cEnd) / carryDur));
          }
          if (nxtEv && (nxtEv.kind === "N" || (nxtEv.kind === "CV" && nxtEv.ph.mn === "nas")) && (ev.e - sec) < anticDur) {
            const antVelAmp = (homorganicLab && ev.v === "u" && nxtEv.kind === "CV") ? anticUAmp : anticAmp;
            vel_tr[t] = Math.max(vel_tr[t], antVelAmp * cos01(1.0 - (ev.e - sec) / anticDur));
          }
        } else {
          onsetRamp = afterSoftC ? Math.min(1.0, 0.45 + 1.45 * vU) : (afterVL ? Math.min(1.0, 0.66 + 1.40 * vU) : (afterGlide && ev.isPhraseStart ? Math.min(0.92, 0.72 + 0.35 * vU) : Math.min(1.0, 0.90 + 0.30 * vU)));
          nucShape = Math.sin(Math.PI * Math.pow(clamp01(vU), 0.80));
        }
        const vGain = clearArtic ? (ev.v === "a" ? 1.04 : ((mn === "nas" && !ev.isUttEnd) ? 0.85 : 1.00)) : (V_PLUNG[ev.v] || 1.06);
        pLung_tr[t] *= softOn * onsetRamp * (clearArtic ? (0.91 + 0.12 * nucShape) : (0.87 + 0.19 * nucShape)) * vGain;
        chink_tr[t] = (ev.v === "a" ? 0.24 : 0.36) * chinkScale;
        if (ev.v === "a") rd_tr[t] -= 0.10;

        if (longEnd && vU > (clearArtic ? 0.44 : 0.58)) {
          const uRel = (vU - (clearArtic ? 0.44 : 0.58)) / (clearArtic ? 0.56 : 0.42);
          const sRel = clearArtic ? cos01(Math.min(1.0, uRel)) : uRel;
          pLung_tr[t] *= 1.0 - (ev.isUttEnd ? (clearArtic ? 0.38 : 0.42) : 0.20) * sRel;
          if (clearArtic && ev.isUttEnd) vo_tr[t] *= 1.0 - 0.14 * sRel;
        }
      }
    }
  }

  if (clearArtic) {
    let curLung = opts.initialLung ?? 0.94;
    for (let t = 0; t < n; t++) {
      const ei = evIdx[t], ev = ei >= 0 ? events[ei] : null;
      if (ev && ev.kind === "pau" && ei > 0 && ei + 1 < nEv && (ev.e - ev.a) >= 0.135) {
        const uP = ((t + 0.5) * fpz - ev.a) / (ev.e - ev.a);
        if (uP >= 0.22 && uP <= 0.85) curLung = Math.min(0.95, curLung + (0.58 * fpz) / Math.max(0.08, 0.63 * (ev.e - ev.a)));
      } else if (vo_tr[t] > 0.05 || fric_tr[t] > 0.05) {
        curLung = Math.max(0.36, curLung - (0.105 * vo_tr[t] + 0.15 * fric_tr[t]) * fpz);
        pLung_tr[t] *= 0.89 + 0.13 * curLung;
        if (voicedBool[t]) rd_tr[t] += 0.11 * (0.92 - curLung);
      }
      lung_tr[t] = curLung;
    }
  }

  // 器官1 (唇開離 lipPart) & 器官2 (硬口蓋舌下前腔 sibPalCav) + 各部位の臨界減衰閉鎖重畳
  const lipPartSm = smooth1(Array.from(lipPart_tr), ORGAN_DYN.lip.smMs);
  const sibPalCavSm = smooth1(Array.from(sibPalCav_tr), ORGAN_DYN.tip.smMs);
  for (let t = 0; t < n; t++) {
    const lp = lipPartSm[t];
    if (lp > 0.01) {
      for (let j = ORGAN_DYN.lip.partJ + extraEpi; j < M_cur; j++) {
        A_tr[t][j] = A_tr[t][j] * (1.0 - lp) + Math.max(A_tr[t][j], ORGAN_DYN.lip.openA) * lp;
      }
    }
    const scv = sibPalCavSm[t];
    if (scv > 0.01) {
      for (let j = 25 + extraEpi; j <= 27 + extraEpi; j++) A_tr[t][j] = A_tr[t][j] * (1.0 - scv) + ORGAN_DYN.tip.cavA * scv;
      for (let j = 28 + extraEpi; j < M_cur; j++) A_tr[t][j] = A_tr[t][j] * (1.0 - scv) + ORGAN_DYN.lip.openA * scv;
    }
  }

  for (const pl of consKeys) {
    const loc = CONS_LOC[pl], locC = loc.c + extraEpi;
    let minTrack = consMinA[pl];
    if (clearArtic) {
      const filledMin = new Float64Array(n);
      for (let t = 0; t < n; t++) {
        if (consAmt[pl][t] > 0.001) filledMin[t] = minTrack[t];
        else {
          let best = 0.12;
          for (let d = 1; d <= 10; d++) {
            if (t - d >= 0 && consAmt[pl][t - d] > 0.001) { best = minTrack[t - d]; break; }
            if (t + d < n && consAmt[pl][t + d] > 0.001) { best = minTrack[t + d]; break; }
          }
          filledMin[t] = best;
        }
      }
      minTrack = smooth1(filledMin, 9);
    }
    const smAmt = clearArtic ? critDamp2(Float64Array.from(consAmt[pl]), fpz, loc.tau, loc.lead) : smooth1(consAmt[pl], 10);
    for (let t = 0; t < n; t++) {
      const rawA_t = consAmt[pl][t];
      const homNasSeal = homorganicLab && (pl === "lab" || pl === "alv") && rawA_t > 0.95 && consMinA[pl][t] <= 0.02;
      const sealW = (clearArtic && stop_tr[t] > 0.72 && rawA_t > 0.88) ? Math.min(1.0, (stop_tr[t] - 0.72) / 0.22) : (homNasSeal ? 0.88 : 0.0);
      const a = sealW > 0.0 ? (smAmt[t] + (Math.max(smAmt[t], 0.98) - smAmt[t]) * sealW) : smAmt[t];
      if (a <= 0.005) continue;
      const targetMin = sealW > 0.0 ? (minTrack[t] + (consMinA[pl][t] - minTrack[t]) * sealW) : minTrack[t];
      const fullLipSeal = homorganicLab && pl === "lab" && targetMin <= ORGAN_DYN.lip.sealMax;
      for (let j = 5 + extraEpi; j < M_cur; j++) {
        let g = gaussJ(j, locC, loc.w);
        if (fullLipSeal && j >= M_cur - 2) g = Math.max(g, j === M_cur - 1 ? 0.90 : 0.96);
        const w = Math.min(1.0, a * g);
        if (w > 0.001) A_tr[t][j] = A_tr[t][j] * (1.0 - w) + targetMin * w;
      }
    }
  }

  // 器官4 (軟口蓋 velum) & 器官5 (声門 glottis) 平滑化
  const velSm = opts.velumGlideMs
    ? smooth1(Array.from(vel_tr), opts.velumGlideMs)
    : (clearArtic ? smooth1(smooth1(Array.from(vel_tr), ORGAN_DYN.velum.smMs[0]), ORGAN_DYN.velum.smMs[1]) : smooth1(Array.from(vel_tr), ORGAN_DYN.velum.legSmMs));
  const voSm = clearArtic ? smooth1(smooth1(Array.from(vo_tr), ORGAN_DYN.glottis.smMs[0]), ORGAN_DYN.glottis.smMs[1]) : smooth1(Array.from(vo_tr), ORGAN_DYN.glottis.legSmMs);
  const rdSm = smooth1(Array.from(rd_tr), ORGAN_DYN.glottis.rdSmMs);
  const chinkSm = smooth1(Array.from(chink_tr), ORGAN_DYN.glottis.chinkSmMs);
  const pLungSm = clearArtic ? smooth1(smooth1(Array.from(pLung_tr), 24), 18) : smooth1(Array.from(pLung_tr), 16);

  // Tsukinami single-stream time-domain difference chisel delays (88.2 kHz ticks) & 6 zero-noise consonant rows gate
  const chiselD_tr = new Int32Array(n).fill(10);
  const chiselGateRaw = new Float64Array(n).fill(tsukinamiCarve ? 0.0 : 1.0);
  const TSUKI_NOISE_CONS = new Set(["s", "sh", "z", "j", "ts", "ch", "k", "t", "p", "h", "f"]);
  {
    for (let t = 0; t < n; t++) {
      const ei = evIdx[t], ev = ei >= 0 ? events[ei] : null;
      if (!ev) continue;
      const c = ev.c || "", v = ev.v || "a", pal = Boolean(ev.pal);
      const isFront = v === "i" || v === "e" || pal;
      if (c === "s" || c === "z" || c === "ts") chiselD_tr[t] = 7;          // ~6300 Hz alveolar dental obstacle
      else if (c === "sh" || c === "j" || c === "ch") chiselD_tr[t] = 12;   // ~3675 Hz palatal sibilant
      else if (c === "k" || c === "g") chiselD_tr[t] = isFront ? 14 : 23;   // ki/ke 3000 Hz vs ka/ku/ko 1900 Hz
      else if (c === "t" || c === "d") chiselD_tr[t] = 10;                  // 4500 Hz alveolar burst
      else if (c === "p" || c === "b") chiselD_tr[t] = 36;                  // 1200 Hz bilabial burst
      else if (c === "f") chiselD_tr[t] = 25;                               // 1750 Hz bilabial breath
      else if (c === "h") chiselD_tr[t] = (v === "i" || pal) ? 13 : (v === "e" ? 19 : (v === "a" ? 30 : 38));
      if (tsukinamiCarve) {
        const sec = (t + 0.5) * fpz;
        if (ev.devoiced || (TSUKI_NOISE_CONS.has(c) && sec <= ev.cEnd + 0.018)) {
          chiselGateRaw[t] = 1.0;
        } else if (ev.kind === "Q") {
          const nxC = events[ei + 1]?.c || "";
          if (TSUKI_NOISE_CONS.has(nxC)) chiselGateRaw[t] = 1.0;
        }
      }
    }
    const filledD = new Int32Array(chiselD_tr);
    for (let t = 0; t < n; t++) {
      if (fricJ_tr[t] >= 0) continue;
      for (let d = 1; d <= 12; d++) {
        if (t + d < n && fricJ_tr[t + d] >= 0) { filledD[t] = chiselD_tr[t + d]; break; }
        if (t - d >= 0 && fricJ_tr[t - d] >= 0) { filledD[t] = chiselD_tr[t - d]; break; }
      }
    }
    chiselD_tr.set(filledD);
  }
  const chiselGateSm = tsukinamiCarve ? smooth1(chiselGateRaw, 10) : chiselGateRaw;

  {
    const filled = new Int32Array(fricJ_tr);
    for (let t = 0; t < n; t++) {
      if (filled[t] >= 0) continue;
      let best = 27;
      for (let d = 1; d <= 12; d++) {
        if (t + d < n && fricJ_tr[t + d] >= 0) { best = fricJ_tr[t + d]; break; }
        if (t - d >= 0 && fricJ_tr[t - d] >= 0) { best = fricJ_tr[t - d]; break; }
      }
      filled[t] = best;
    }
    for (let t = 0; t < n; t++) fricJ_tr[t] = filled[t] > 4 ? (filled[t] + extraEpi) : filled[t];
  }

  const fricSm = smooth1(Array.from(fric_tr), 46);
  const sibAlvFricSm = smooth1(smooth1(Array.from(sibAlvFric_tr), 32), 32);
  const sibPalFricSm = smooth1(smooth1(Array.from(sibPalFric_tr), 36), 36);
  const broadFricSm = smooth1(Array.from(broadFric_tr), 36);
  const glotFricSm = smooth1(Array.from(glotFric_tr), 38);
  const burstSm = clearArtic ? smooth1(smooth1(Array.from(burst_tr), 16), 12) : smooth1(Array.from(burst_tr), 14);
  const labPopSm = smooth1(Array.from(labPop_tr), clearArtic ? 10 : 14);
  const stopSm = smooth1(Array.from(stop_tr), clearArtic ? 8 : 10);
  if (clearArtic) {
    for (let t = 0; t < n; t++) {
      const openGate = clamp01((0.78 - stopSm[t]) / 0.48);
      sibAlvFricSm[t] *= openGate; sibPalFricSm[t] *= openGate; broadFricSm[t] *= openGate; fricSm[t] *= openGate;
    }
  }
  const sighSm = smooth1(Array.from(sigh_tr), 30);
  const scoopSm = smooth1(Array.from(scoop_tr), 16);

  let f0_fr;
  const morasForRule = events.map((e) => ({ t: e.raw, kind: e.kind, c: e.c || "", v: e.v, a: e.a, b: e.cEnd, e: e.e }));
  if (flatHz) {
    f0_fr = new Array(n).fill(flatHz);
  } else if (uta_hz && uta_hz.length) {
    const nonPau = events.filter((e) => e.kind !== "pau");
    const noteAt = (sec) => {
      let val = uta_hz[0];
      for (let i = 0; i < nonPau.length; i++) {
        if (sec >= nonPau[i].a && sec <= nonPau[i].e) return uta_hz[Math.min(i, uta_hz.length - 1)];
        if (sec > nonPau[i].e) val = uta_hz[Math.min(i, uta_hz.length - 1)];
      }
      return val;
    };
    if (clearArtic) {
      const lnTarget = new Float64Array(n);
      for (let t = 0; t < n; t++) lnTarget[t] = Math.log(Math.max(80, noteAt((t + 0.5) * fpz)));
      const smLn = critDamp2(lnTarget, fpz, utaPortamentoSec, utaPortamentoSec * 0.95);
      f0_fr = new Array(n);
      for (let t = 0; t < n; t++) {
        f0_fr[t] = Math.exp(smLn[t]);
        const stHigh = Math.max(0.0, 12.0 * Math.log2(f0_fr[t] / Math.max(120, hz)));
        if (stHigh > 2.5 && voicedBool[t]) rdSm[t] = Math.min(2.05, rdSm[t] + 0.028 * (stHigh - 2.5));
      }
    } else {
      f0_fr = new Array(n);
      for (let t = 0; t < n; t++) f0_fr[t] = noteAt((t + 0.5) * fpz);
      f0_fr = smooth1(f0_fr, 45);
    }
  } else {
    const [, phrases] = annotate(normText);
    const isQ = /[?？]$/.test(String(normText || "").trim());
    f0_fr = clearArtic
      ? f0Fujisaki(morasForRule, n, fpz, { phrases, question: isQ, reg: hz })
      : f0Rule(morasForRule, n, Object.assign({}, ACCENT_KAWAII, { reg: hz, phrases, question: isQ }));
  }

  const tsukiVibWave = tsukinamiCarve ? carveTsukinamiVibWave(n, seed + 33, isSinging ? 5.4 : 5.2, 0.93) : null;
  const tsukiF0Wander = tsukinamiCarve ? tsukiFurafura(n, seed + 47, 0.0, isSinging ? 0.11 : 0.16, Math.round(0.11 / fpz)) : null;

  {
    const rngF0 = makeRng(seed + 7919), microSt = new Array(n).fill(0.0);
    let cf0 = 0.0, mu1 = 0.0, mu2 = 0.0, ctDrift = 0.0, vibPhase = 0.4, vHold = 0.0, lastV = "";
    const decay = Math.exp(-fpz / 0.030);
    for (let t = 0; t < n; t++) {
      const vNow = voicedBool[t] ? 1 : 0, vPrev = t > 0 && voicedBool[t - 1] ? 1 : 0;
      const sec = (t + 0.5) * fpz, ev = evIdx[t] >= 0 ? events[evIdx[t]] : null;
      if (vNow && !vPrev) {
        cf0 = (ev && ev.isPhraseStart) ? (flatHz ? -2.00 : -0.50) : ((ev && VOICED_OBS.has(ev.c)) ? (clearArtic ? -0.55 : -1.15) : (flatHz ? 1.80 : (clearArtic ? 0.45 : 1.25)));
      } else cf0 *= decay;
      const g = (rngF0.random() + rngF0.random() + rngF0.random() - 1.5) * 0.82;
      const muNew = 0.80 * mu1 - 0.28 * mu2 + 0.31 * g;
      mu2 = mu1; mu1 = muNew;
      let microVib;
      if (tsukinamiCarve) {
        // Tsukinami zero-oscillator prosody: noise-comb-carved vibrato + furafura drift (zero Math.sin!)
        const curV = ev?.v || lastV;
        if (vNow && curV === lastV && (!ev?.c || sec >= ev.cEnd)) vHold += fpz;
        else { vHold = 0.0; lastV = curV; }
        const vibBloom = clamp01((vHold - (isSinging ? 0.140 : 0.125)) / (isSinging ? 0.165 : 0.180));
        microVib = (isSinging ? 0.30 : 0.22) * vibBloom * tsukiVibWave[t] + tsukiF0Wander[t] + (isSinging ? 0.38 : 0.58) * mu1;
      } else if (clearArtic) {
        const curV = ev?.v || lastV;
        if (vNow && curV === lastV && (!ev?.c || sec >= ev.cEnd)) vHold += fpz;
        else { vHold = 0.0; lastV = curV; }
        ctDrift = 0.96 * ctDrift + 0.09 * mu1;
        const vibBloom = clamp01((vHold - (isSinging ? 0.145 : 0.130)) / (isSinging ? 0.165 : 0.180));
        vibPhase += 2.0 * Math.PI * ((isSinging ? 5.45 : 5.3) + (isSinging ? 0.65 : 0.7) * ctDrift) * fpz;
        microVib = (isSinging ? 0.31 : 0.24) * vibBloom * Math.sin(vibPhase) + (isSinging ? 0.55 : 0.85) * mu1 + (isSinging ? 0.65 : 0.95) * ctDrift;
      } else {
        microVib = 0.40 * Math.sin(2 * Math.PI * 5.6 * sec + 0.4) + mu1;
      }
      microSt[t] = cf0 + microVib + (isSinging && clearArtic ? 0.18 * scoop : scoop) * scoopSm[t];
    }
    const smMicro = smooth1(microSt, 6);
    for (let t = 0; t < n; t++) f0_fr[t] *= Math.pow(2.0, smMicro[t] / 12.0);
  }

  if (opts.accentLung) {
    const aLung = opts.accentLung, f0Macro = smooth1(Array.from(f0_fr), 22), vF0 = [];
    for (let t = 0; t < n; t++) if (voicedBool[t] && sighSm[t] < 0.25) vF0.push(f0Macro[t]);
    vF0.sort((a, b) => a - b);
    const medF0 = vF0.length ? vF0[Math.floor(vF0.length * 0.45)] : hz;
    const effortGain = new Float64Array(n);
    for (let t = 0; t < n; t++) {
      const st = Math.max(-4.5, Math.min(6.0, 12.0 * Math.log2(Math.max(70, f0Macro[t]) / Math.max(70, medF0))));
      effortGain[t] = Math.max(0.55, 1.0 + aLung * st);
      if (voicedBool[t]) {
        rdSm[t] = Math.max(0.92, rdSm[t] - (clearArtic ? 0 : 0.042) * st);
        chinkSm[t] = Math.max(0.04, chinkSm[t] * (1.0 - (clearArtic ? 0 : 0.055) * st));
      }
    }
    const smEffort = smooth1(effortGain, 16);
    for (let t = 0; t < n; t++) pLungSm[t] *= smEffort[t];
    if (opts.fluteVib > 0.0) {
      let vh = 0.0, lv = "", phV = 0.4;
      for (let t = 0; t < n; t++) {
        const sec = (t + 0.5) * fpz, ev = evIdx[t] >= 0 ? events[evIdx[t]] : null;
        const curV = ev?.v || lv;
        if (voicedBool[t] && curV === lv && (!ev?.c || sec >= ev.cEnd)) vh += fpz;
        else { vh = 0.0; lv = curV; }
        const bloom = clamp01((vh - 0.095) / 0.135);
        let s;
        if (tsukinamiCarve) {
          s = tsukiVibWave[t];
        } else {
          phV += 2.0 * Math.PI * 5.20 * fpz;
          s = Math.sin(phV);
        }
        pLungSm[t] *= (1.0 + 0.038 * opts.fluteVib * bloom * s);
        f0_fr[t] *= Math.pow(2.0, (0.15 * opts.fluteVib * bloom * s) / 12.0);
      }
    }
  }

  return {
    n, fpz, M_cur, epiLen, pirJ: PIR_J + extraEpi, velJ: VEL_J + extraEpi, sinJ: SIN_J + extraEpi, A_tr,
    velSm, voSm, rdSm, chinkSm, pLungSm, fricSm, sibAlvFricSm, sibPalFricSm, broadFricSm, glotFricSm,
    burstSm, labPopSm, fricJ_tr: Int32Array.from(fricJ_tr), chiselD_tr, chiselGateSm, stopSm, sighSm,
    f0_fr: f0_fr instanceof Float64Array ? f0_fr : Float64Array.from(f0_fr),
    voicedBool: Uint8Array.from(voicedBool, (v) => (v ? 1 : 0)),
    events,
    finalLung: clearArtic ? lung_tr[n - 1] : 0.94,
  };
}

/**
 * Column-normalized Transposed Attention kernel over K sparse open-phase slots (from hikkoshiTTS).
 * Guarantees sum_k outWeights[k] === 1.0 within IEEE-754 precision (< 1e-15).
 * At eps === Infinity, outWeights[k] = 1/K (exact K-Fan).
 */
export function attnTransport(K, gBase, eps, outWeights, outGammas) {
  const invK = 1.0 / K;
  if (!Number.isFinite(eps)) {
    for (let k = 0; k < K; k++) {
      outGammas[k] = K === 1 ? gBase : (k + gBase) * invK;
      outWeights[k] = invK;
    }
    return 0.0;
  }
  const safeEps = eps > 1e-5 ? eps : 1e-5;
  let z = 0.0;
  const effTemp = 0.95 + safeEps * 4.0;
  for (let k = 0; k < K; k++) {
    const rawG = K === 1 ? gBase : (k + gBase) * invK;
    outGammas[k] = rawG;
    const wk = Math.exp(-(rawG * rawG) / effTemp);
    outWeights[k] = wk;
    z += wk;
  }
  const invZ = 1.0 / (z || 1.0);
  let sumW = 0.0;
  for (let k = 0; k < K; k++) {
    outWeights[k] *= invZ;
    sumW += outWeights[k];
  }
  return Math.abs(sumW - 1.0);
}

function applyAntiAliasLpf(buf, srIn, cutoffHz) {
  const w0 = 2.0 * Math.PI * cutoffHz / srIn, cosW = Math.cos(w0), alpha = Math.sin(w0) / Math.SQRT2;
  const b0 = (1 - cosW) * 0.5, b1 = 1 - cosW, a0 = 1 + alpha;
  const nb0 = b0 / a0, nb1 = b1 / a0, nb2 = b0 / a0, na1 = (-2 * cosW) / a0, na2 = (1 - alpha) / a0;
  let src = buf;
  for (let stage = 0; stage < 2; stage++) {
    const out = new Float32Array(src.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < src.length; i++) {
      const x0 = src[i], y0 = nb0 * x0 + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2;
      x2 = x1; x1 = x0; y2 = y1; y1 = y0; out[i] = y0;
    }
    src = out;
  }
  return src;
}

const LUT_N = 2048;
const COS_HALF_PI_LUT = new Float64Array(LUT_N + 1), SIN_PI_LUT = new Float64Array(LUT_N + 1);
for (let i = 0; i <= LUT_N; i++) {
  const x = i / LUT_N;
  COS_HALF_PI_LUT[i] = 0.5 * (1.0 - Math.cos(Math.PI * x));
  SIN_PI_LUT[i] = Math.sin(Math.PI * x);
}
const EXP_N = 4096, EXP_SCALE = EXP_N / 4.0;
const EXP_NEG_LUT = new Float64Array(EXP_N + 2);
for (let i = 0; i <= EXP_N + 1; i++) EXP_NEG_LUT[i] = Math.exp(-i / EXP_SCALE);

const GZ_N = 7, GZ_B0 = new Float64Array(GZ_N), GZ_B1 = new Float64Array(GZ_N);
for (let s = 0; s < GZ_N; s++) {
  const fc = 880.0 * Math.pow(4650.0 / 880.0, s / (GZ_N - 1));
  const w0 = 2.0 * Math.PI * fc / (2 * SR), alpha = Math.sin(w0) / (2.0 * (1.40 + 0.35 * (s % 2))), a0 = 1.0 + alpha;
  GZ_B0[s] = (1.0 - alpha) / a0; GZ_B1[s] = (-2.0 * Math.cos(w0)) / a0;
}

const AP_B0 = new Float64Array(20), AP_B1 = new Float64Array(20);
for (let s = 0; s < 20; s++) {
  const fc = 650.0 * Math.pow(5800.0 / 650.0, s / 19.0);
  const w0 = 2.0 * Math.PI * fc / SR, alpha = Math.sin(w0) / (2.0 * (1.5 + 0.6 * (((s * 7) % 5) / 4.0))), a0 = 1.0 + alpha;
  AP_B0[s] = (1.0 - alpha) / a0; AP_B1[s] = (-2.0 * Math.cos(w0)) / a0;
}

const NASAL_A = new Float64Array(MN), NASAL_K = new Float64Array(MN - 1);
for (let q = 0; q < MN; q++) NASAL_A[q] = q < 4 ? 1.3 : q < 11 ? 2.4 : q < 17 ? 1.8 : 0.55;
for (let q = 0; q < MN - 1; q++) NASAL_K[q] = (NASAL_A[q] - NASAL_A[q + 1]) / (NASAL_A[q] + NASAL_A[q + 1]);
const NASAL_J6_INV = 2.0 / (NASAL_A[6] + NASAL_A[7] + 0.18);
const NOS_RAD_GAIN = Math.sqrt(NASAL_A[MN - 1] / 3.0) * 1.15;
const A_NOS_CONST = Math.exp(-2.0 * Math.PI * 5600.0 / (2 * SR));

const CLOSURE_CACHE = new Map();
function getClosureLut(expVal) {
  const key = Math.round(expVal * 10000);
  let lut = CLOSURE_CACHE.get(key);
  if (!lut) {
    lut = new Float64Array(LUT_N + 1);
    const e = key / 10000.0;
    for (let i = 0; i <= LUT_N; i++) lut[i] = 1.0 - Math.pow(i / LUT_N, e);
    CLOSURE_CACHE.set(key, lut);
  }
  return lut;
}

const CANONICAL_OPTS = {
  preset: "Carbon", hz: 296.0, flatHz: null, smile: 0.54, rd_base: 1.40, rd_tail: 2.14, scoop: 1.54,
  asp: 0.044, aspMid: 0.178, rate: 1.00, seed: 2024, srOut: 24000, bernS: 3.58,
  epiLen: 4, epiArea: 0.33, pharOpen: 1.0, epiFlare: 0.0, mpLen: MP, thoraxRad: 0.0, sinOnNasal: false,
  wallLoss: 0.9980, cheekLoss: 0.9970, epiLoss: 0.9982,
  fleshYield: 0.0, neckRad: 0.0, rgClosed: 0.920, rgOpenDrop: 0.130, oqFloor: 0.66,
  closureSharpness: 1.0, returnTimeScale: 1.0, chinkScale: 1.0, syncAsp: false,
  jitterScale: 1.0, epiSway: 0.0, accentLung: 0.0, agcDepth: 0.26,
  mucosalRing: false, mucosalDirect: 0.50, mucosalDrive: 0.24, mucosalFb: 0.265,
  mucosalDetune: 1.0, mucosalCutoffHz: 2350.0, mucosalOctave: 0.12, mucosalThird: 0.085, mucosalAttackMs: 46.0,
  chestBody: 0.0, voiceAttackMs: 0.0, orificeVisc: 0.0, viscAlpha: 0.50, roomScale: 1.0,
  vowelContrast: 1.0, clearArtic: false, fluteMode: 0.0, fluteBias: 0.12, fluteChiff: 0.0, fluteVib: 0.0, woodPole: 0.0,
  oralGlideMs: null, velumGlideMs: null, softHandoff: false,
  hikkoshiEngine: false, hikkoshiKFan: 10, hikkoshiEps: 0.072, hikkoshiTate: 0.80, hikkoshiRoof: 0.96,
  hikkoshiMode: "naname", hikkoshiAero: true, hikkoshiDepth: 0.935, hikkoshiUSpan: 0.45, hikkoshiGSpan: 0.142, hikkoshiFcGlot: 2420.0,
  tsukinamiCarve: false, tsukinamiTsubu: 42, tsukinamiAra: 3, tsukinamiKubireN: 6, tsukinamiKubireG: 0.35,
  tsukinamiDoor: 0.86, tsukinamiGrainGain: 1.0, tsukinamiApDrift: 0.085, tsukinamiAblateGrain: false,
  _score: null,
};

// 単一ループ 88.2kHz 分岐導波管カーネル (V8 OSR最適化を維持)
function runWaveguideLoop(sc, AFlat, cfg, closureLut, rawOut) {
  const N = rawOut.length, n = sc.n, M_cur = sc.M_cur, extraEpi = sc.epiLen - 4;
  const pirJ = sc.pirJ, velJ = sc.velJ, sinJ = sc.sinJ;
  const { velSm, voSm, rdSm, chinkSm, pLungSm, sibAlvFricSm, sibPalFricSm, broadFricSm, glotFricSm, burstSm, labPopSm, fricJ_tr, stopSm, sighSm, f0_fr } = sc;

  let rngA = ((cfg[0] | 0) ^ 0x6d2b79f5) >>> 0;
  const asp = cfg[1], aspMid = cfg[2], returnTimeScale = cfg[3];
  const wallLoss = cfg[4], cheekLoss = cfg[5], epiLoss = cfg[6];
  const rgClosed = cfg[7], rgOpenDrop = cfg[8], oqFloor = cfg[9];
  const jitterScale = cfg[10], viscAlpha = cfg[11], fleshYield = cfg[12], neckRad = cfg[13];
  const syncAsp = cfg[14] > 0.5, sinOnNasal = cfg[15] > 0.5, mpLen = cfg[16] | 0;
  const mucosalRing = cfg[17] > 0.5, mucosalDirect = cfg[18], mucosalDrive = cfg[19], mucosalFb = cfg[20];
  const mucosalCutoffHz = cfg[21], mucosalOctave = cfg[22], mucosalThird = cfg[23], mucosalAttackMs = cfg[24];
  const chestBody = cfg[25], voiceAttackMs = cfg[26], orificeVisc = cfg[27], mucosalDetune = cfg[28], thoraxRad = cfg[29], fluteMode = cfg[30], fluteBias = cfg[31], fluteChiff = cfg[32], woodPole = cfg[33];
  const softHandoff = cfg[34] > 0.5;

  let R = new Float64Array(M_cur), L = new Float64Array(M_cur);
  let Rn = new Float64Array(M_cur), Ln = new Float64Array(M_cur);
  let nR = new Float64Array(MN), nL = new Float64Array(MN);
  let nRn = new Float64Array(MN), nLn = new Float64Array(MN);

  const sinDelayLen = 2 * MS - 1, sinRing = new Float64Array(sinDelayLen);
  let sinIdx = 0;
  const sinRoundGain = Math.pow(0.992, 2 * MS - 1) * 0.90;

  const pirDelayLen = 2 * mpLen - 1, pirRing = new Float64Array(pirDelayLen);
  let pirIdx = 0;
  const pStep = mpLen === 5 ? 0.935 : (mpLen > 3 ? 0.965 : 0.95);
  const pEnd = mpLen === 5 ? 0.12 : (mpLen > 3 ? 0.88 : 0.85);
  const pirRoundGain = Math.pow(pStep, 2 * mpLen - 1) * pEnd;
  const pirMouth = mpLen === 5 ? 0.008 : 0.25;

  const A = new Float64Array(M_cur), dA = new Float64Array(M_cur);
  const k = new Float64Array(M_cur - 1), cycR = new Float64Array(10);
  const kBase = new Float64Array(M_cur - 1), secLoss = new Float64Array(M_cur), dk = new Float64Array(M_cur - 1);

  let ph = 0.0, lpRet1 = 0.0, lpRet2 = 0.0;
  let cycJit = 0.0, cycShim = 0.0, cycMuc = 0.0, cycTp = 0.0;
  let radLipState = 0.0, radNosState = 0.0, nasalWake = 0, viscLp1 = 0.0, viscLp2 = 0.0;
  let hp1 = 0.0, hp2 = 0.0, lpA1 = 0.0, lpA2 = 0.0, wPrev = 0.0, hp1Prev = 0.0;
  let mHp = 0.0, mWPrev = 0.0, mLp1 = 0.0, mLp2 = 0.0, mLp3 = 0.0, fLp4 = 0.0, fLp5 = 0.0, mucLp2 = 0.0;
  let pOral = 0.0;
  let sH1 = 0.0, sH2 = 0.0, sH3 = 0.0, sW0 = 0.0, sW1 = 0.0, sW2 = 0.0, sL1 = 0.0, sL2 = 0.0;
  let pH1 = 0.0, pH2 = 0.0, pH3 = 0.0, pW0 = 0.0, pW1 = 0.0, pW2 = 0.0, pL1 = 0.0, pL2 = 0.0;
  let bHp = 0.0, bWPrev = 0.0, bLp1 = 0.0, bLp2 = 0.0;
  let wallLp1 = 0.0, wallLp2 = 0.0;
  let thxY1 = 0.0, thxY2 = 0.0, thxDc1 = 0.0, thxDc2 = 0.0;
  const thxW0 = 2.0 * Math.PI * 138.0 / (2 * SR), thxR = Math.exp(-thxW0 / 2.4);
  const thxA1 = 2.0 * thxR * Math.cos(thxW0), thxA2 = -thxR * thxR;
  const thxGain = (1.0 - thxR) * Math.sqrt(1.0 - 2.0 * thxR * Math.cos(2.0 * thxW0) + thxR * thxR);
  let fleshPhar = 0.0, fleshOral = 0.0, fleshSubPh = 0.0, fleshSubOr = 0.0;

  const nasalLoss = sinOnNasal ? 0.9780 : 0.9920, wgSR = 2 * SR;
  const frameStepInv = 1.0 / (sc.fpz * SR), oneMinusANos = 1.0 - A_NOS_CONST, oneMinusVisc = 1.0 - viscAlpha;
  const twoPiOverWg = -2.0 * Math.PI / wgSR;

  const mucBuf = new Float64Array(4096);
  let gzX1_0 = 0, gzX2_0 = 0, gzY1_0 = 0, gzY2_0 = 0;
  let gzX1_1 = 0, gzX2_1 = 0, gzY1_1 = 0, gzY2_1 = 0;
  let gzX1_2 = 0, gzX2_2 = 0, gzY1_2 = 0, gzY2_2 = 0;
  let gzX1_3 = 0, gzX2_3 = 0, gzY1_3 = 0, gzY2_3 = 0;
  let gzX1_4 = 0, gzX2_4 = 0, gzY1_4 = 0, gzY2_4 = 0;
  let gzX1_5 = 0, gzX2_5 = 0, gzY1_5 = 0, gzY2_5 = 0;
  let gzX1_6 = 0, gzX2_6 = 0, gzY1_6 = 0, gzY2_6 = 0;
  let mucWrite = 0, mucLast = 0.0, mucLp = 0.0, mucExcEnv = 0.0, mucDelaySm = 0.0;
  const mucAlpha = mucosalRing ? (1.0 - Math.exp(-2.0 * Math.PI * mucosalCutoffHz / wgSR)) : 0.0;
  const mucFilterDelay = mucosalRing ? Math.min(12.0, 0.15 + (1.0 - mucAlpha) / Math.max(0.08, mucAlpha)) : 0.0;
  const mucExcRise = mucosalAttackMs > 0.0 ? (1.0 / (mucosalAttackMs * 0.001 * wgSR)) : 1.0;
  let bodyLow = 0.0;
  const bodyAlpha = chestBody > 0.0 ? (1.0 - Math.exp(-2.0 * Math.PI * 385 / wgSR)) : 0.0;
  let attackPhase = voiceAttackMs > 0.0 ? 0.0 : 1.0;
  const attackRise = voiceAttackMs > 0.0 ? (1.0 / (voiceAttackMs * 0.001 * wgSR)) : 1.0;

  let curF0Idx = -1, rowOff = 0, sharpTract = true;
  let f0Base = 0, df0 = 0, voBase = 0, dvo = 0, rdBase = 0, drd = 0;
  let chinkBase = 0, dchink = 0, pLungBase = 0, dpLung = 0, velBase = 0, dvel = 0;
  let sibAlvBase = 0, dsibAlv = 0, sibPalBase = 0, dsibPal = 0;
  let broadBase = 0, dbroad = 0, glotBase = 0, dglot = 0;
  let burstBase = 0, dburst = 0, labPopBase = 0, dlabPop = 0;
  let stopBase = 0, dstop = 0, sighBase = 0, dsigh = 0;
  let fJ = 0, aRBase = 0, daR = 0, lipGainBase = 0, dlipGain = 0;

  const jSplitPhar = 10 + extraEpi, jSplitOral = 24 + extraEpi, jBurstFront = 27 + extraEpi;
  const jFleshPh = 8 + extraEpi, jFleshOr = 20 + extraEpi, jWallPh = 5 + extraEpi;

  for (let i = 0; i < N; i++) {
    const fPos = i * frameStepInv;
    let f0Idx = fPos | 0;
    if (f0Idx >= n) f0Idx = n - 1;
    const frac = fPos - f0Idx;

    if (f0Idx !== curF0Idx) {
      curF0Idx = f0Idx;
      const f1Idx = f0Idx + 1 < n ? f0Idx + 1 : n - 1;
      rowOff = f0Idx * M_cur;
      const row1Off = f1Idx * M_cur;
      sharpTract = false;
      for (let j = 0; j < M_cur; j++) {
        const a0 = AFlat[rowOff + j], a1 = AFlat[row1Off + j], diff = a1 - a0;
        dA[j] = diff;
        if (Math.abs(diff) > 0.10 * (a0 + a1) || a0 < 0.08 || a1 < 0.08) sharpTract = true;
      }
      if (!sharpTract) {
        for (let j = 0; j < M_cur - 1; j++) {
          const a0a = AFlat[rowOff + j], a0b = AFlat[rowOff + j + 1];
          const a1a = AFlat[row1Off + j], a1b = AFlat[row1Off + j + 1];
          const k0 = (a0a - a0b) / (a0a + a0b);
          kBase[j] = k0;
          dk[j] = ((a1a - a1b) / (a1a + a1b)) - k0;
        }
      }
      const lip0 = AFlat[rowOff + M_cur - 1] > 0.015 ? AFlat[rowOff + M_cur - 1] : 0.015;
      const lip1 = AFlat[row1Off + M_cur - 1] > 0.015 ? AFlat[row1Off + M_cur - 1] : 0.015;
      lipGainBase = Math.sqrt(lip0 / 3.0);
      dlipGain = Math.sqrt(lip1 / 3.0) - lipGainBase;
      const rLip0 = Math.sqrt(lip0 / Math.PI), rLip1 = Math.sqrt(lip1 / Math.PI);
      const fRad0 = Math.min(18000.0, 4100.0 / (rLip0 > 0.24 ? rLip0 : 0.24));
      const fRad1 = Math.min(18000.0, 4100.0 / (rLip1 > 0.24 ? rLip1 : 0.24));
      aRBase = Math.exp(twoPiOverWg * fRad0);
      daR = Math.exp(twoPiOverWg * fRad1) - aRBase;

      f0Base = f0_fr[f0Idx]; df0 = f0_fr[f1Idx] - f0Base;
      voBase = voSm[f0Idx]; dvo = voSm[f1Idx] - voBase;
      rdBase = rdSm[f0Idx]; drd = rdSm[f1Idx] - rdBase;
      chinkBase = chinkSm[f0Idx]; dchink = chinkSm[f1Idx] - chinkBase;
      pLungBase = pLungSm[f0Idx]; dpLung = pLungSm[f1Idx] - pLungBase;
      velBase = velSm[f0Idx]; dvel = velSm[f1Idx] - velBase;
      sibAlvBase = sibAlvFricSm[f0Idx]; dsibAlv = sibAlvFricSm[f1Idx] - sibAlvBase;
      sibPalBase = sibPalFricSm[f0Idx]; dsibPal = sibPalFricSm[f1Idx] - sibPalBase;
      broadBase = broadFricSm[f0Idx]; dbroad = broadFricSm[f1Idx] - broadBase;
      glotBase = glotFricSm[f0Idx]; dglot = glotFricSm[f1Idx] - glotBase;
      burstBase = burstSm[f0Idx]; dburst = burstSm[f1Idx] - burstBase;
      labPopBase = labPopSm[f0Idx]; dlabPop = labPopSm[f1Idx] - labPopBase;
      stopBase = stopSm[f0Idx]; dstop = stopSm[f1Idx] - stopBase;
      sighBase = sighSm[f0Idx]; dsigh = sighSm[f1Idx] - sighBase;
      fJ = fricJ_tr[f0Idx];
    }

    if (sharpTract || orificeVisc > 0.0) {
      for (let j = 0; j < M_cur; j++) A[j] = AFlat[rowOff + j] + dA[j] * frac;
      if (sharpTract) {
        for (let j = 0; j < M_cur - 1; j++) k[j] = (A[j] - A[j + 1]) / (A[j] + A[j + 1]);
      } else {
        for (let j = 0; j < M_cur - 1; j++) k[j] = kBase[j] + dk[j] * frac;
      }
      if (orificeVisc > 0.0) {
        for (let j = pirJ + 1; j < M_cur - 1; j++) {
          const baseL = (j < jSplitPhar || j > jSplitOral) ? wallLoss : cheekLoss;
          const amin = A[j] < A[j + 1] ? A[j] : A[j + 1];
          secLoss[j] = amin < 0.75 ? (baseL * (1.0 - orificeVisc * (0.75 - amin) / (amin + 0.10))) : baseL;
        }
      }
    } else {
      A[pirJ] = AFlat[rowOff + pirJ] + dA[pirJ] * frac;
      A[pirJ + 1] = AFlat[rowOff + pirJ + 1] + dA[pirJ + 1] * frac;
      A[velJ] = AFlat[rowOff + velJ] + dA[velJ] * frac;
      A[velJ + 1] = AFlat[rowOff + velJ + 1] + dA[velJ + 1] * frac;
      A[sinJ] = AFlat[rowOff + sinJ] + dA[sinJ] * frac;
      A[sinJ + 1] = AFlat[rowOff + sinJ + 1] + dA[sinJ + 1] * frac;
      for (let j = 0; j < M_cur - 1; j++) k[j] = kBase[j] + dk[j] * frac;
    }

    const f0 = f0Base + df0 * frac, vo = voBase + dvo * frac, rd = rdBase + drd * frac;
    const chinkAmp = chinkBase + dchink * frac, pLung = pLungBase + dpLung * frac, velA = velBase + dvel * frac;
    const sibAlvF = sibAlvBase + dsibAlv * frac, sibPalF = sibPalBase + dsibPal * frac;
    const broadF = broadBase + dbroad * frac, glotF = glotBase + dglot * frac;
    const burst = burstBase + dburst * frac, labPop = labPopBase + dlabPop * frac;
    const stopW = stopBase + dstop * frac, sigh = sighBase + dsigh * frac;

    pOral = pOral * (1.0 - 0.008 * stopW - 0.025 * (1.0 - stopW)) + 0.008 * stopW * (pLung < 1.0 ? pLung : 1.0);
    const burstDrive = burst * 0.48 + (1.0 - stopW) * pOral * 0.06;

    let oq = 0.49 + 0.16 * rd;
    if (oq < oqFloor) oq = oqFloor; else if (oq > 0.86) oq = 0.86;
    let rkp = (22.0 + 13.0 * rd) * 0.01;
    if (rkp < 0.32) rkp = 0.32; else if (rkp > 0.55) rkp = 0.55;
    const te = oq;
    const taBase = 0.0096 + 0.0092 * (rd > 1.1 ? rd - 1.1 : 0.0) + 0.022 * sigh;

    const aR = aRBase + daR * frac, oneMinusAR = 1.0 - aR;
    const lipGain = lipGainBase + dlipGain * frac;
    const velPos = velA > 0.0 ? velA : 0.0;
    const velGate = velPos < 0.12 ? (velPos / 0.12) : 1.0;

    const pirDenomInv = 2.0 / (A[pirJ] + A[pirJ + 1] + pirMouth);
    const velDenomInv = 2.0 / (A[velJ] + A[velJ + 1] + velPos);
    const sinDenomInv = 2.0 / (A[sinJ] + A[sinJ + 1] + 0.18);

    let tp = (oq / (1.0 + rkp)) * (1.0 + 0.10 * jitterScale * cycTp);
    if (tp < 0.28) tp = 0.28; else if (tp > oq - 0.08) tp = oq - 0.08;
    let ta1 = taBase * (1.0 + 0.34 * jitterScale * cycMuc);
    if (ta1 < 0.0090) ta1 = 0.0090; else if (ta1 > 0.046) ta1 = 0.046;
    let f0Jit = f0 * (1.0 + 0.0148 * jitterScale * cycJit);
    if (f0Jit < 70.0) f0Jit = 70.0;
    let periodTicks = wgSR / f0Jit;
    const xE1 = EXP_SCALE / (ta1 * returnTimeScale * periodTicks);
    let aTa1 = xE1 < EXP_N ? (EXP_NEG_LUT[xE1 | 0] + (EXP_NEG_LUT[(xE1 | 0) + 1] - EXP_NEG_LUT[xE1 | 0]) * (xE1 - (xE1 | 0))) : Math.exp(-xE1 / EXP_SCALE);
    const xE2 = EXP_SCALE / (0.0049 * returnTimeScale * periodTicks);
    let aTa2 = xE2 < EXP_N ? (EXP_NEG_LUT[xE2 | 0] + (EXP_NEG_LUT[(xE2 | 0) + 1] - EXP_NEG_LUT[xE2 | 0]) * (xE2 - (xE2 | 0))) : Math.exp(-xE2 / EXP_SCALE);

    const breathMult = 1.0 + 2.1 * sigh + 0.34 * (rd > 1.45 ? rd - 1.45 : 0.0);
    const fwdFrac = (sibAlvF + sibPalF) > 0.15 ? 0.95 : 0.72;
    const hasTurb = fJ > pirJ ? 0.50 : 0.0;
    const injValid = (fJ >= 0 && fJ < M_cur - 1) ? 1.0 : 0.0;
    const injJ = (fJ >= 0 && fJ < M_cur - 1) ? fJ : 0;

    let sampleOut = 0.0;

    for (let sub = 0; sub < 2; sub++) {
      ph += 1.0 / periodTicks;
      if (ph >= 1.0) {
        ph -= 1.0;
        for (let m = 0; m < 10; m++) {
          rngA = (rngA + 0x6d2b79f5) | 0;
          let tr = Math.imul(rngA ^ (rngA >>> 15), 1 | rngA);
          tr = (tr + Math.imul(tr ^ (tr >>> 7), 61 | tr)) ^ tr;
          cycR[m] = ((tr ^ (tr >>> 14)) >>> 0) * 2.3283064365386963e-10;
        }
        cycJit = 0.40 * cycJit + 0.91 * ((cycR[0] + cycR[1] + cycR[2] - 1.5) * 0.85);
        cycMuc = 0.30 * cycMuc + 0.95 * ((cycR[3] + cycR[4] + cycR[5] - 1.5) * 0.85);
        cycTp  = 0.30 * cycTp  + 0.95 * ((cycR[6] + cycR[7] + cycR[8] - 1.5) * 0.85);
        cycShim = 0.46 * cycShim + 0.88 * (cycR[9] - 0.5) * 0.068;

        tp = (oq / (1.0 + rkp)) * (1.0 + 0.10 * jitterScale * cycTp);
        if (tp < 0.28) tp = 0.28; else if (tp > oq - 0.08) tp = oq - 0.08;
        ta1 = taBase * (1.0 + 0.34 * jitterScale * cycMuc);
        if (ta1 < 0.0090) ta1 = 0.0090; else if (ta1 > 0.046) ta1 = 0.046;
        f0Jit = f0 * (1.0 + 0.0148 * jitterScale * cycJit);
        if (f0Jit < 70.0) f0Jit = 70.0;
        periodTicks = wgSR / f0Jit;
        const xR1 = EXP_SCALE / (ta1 * returnTimeScale * periodTicks);
        aTa1 = xR1 < EXP_N ? (EXP_NEG_LUT[xR1 | 0] + (EXP_NEG_LUT[(xR1 | 0) + 1] - EXP_NEG_LUT[xR1 | 0]) * (xR1 - (xR1 | 0))) : Math.exp(-xR1 / EXP_SCALE);
        const xR2 = EXP_SCALE / (0.0049 * returnTimeScale * periodTicks);
        aTa2 = xR2 < EXP_N ? (EXP_NEG_LUT[xR2 | 0] + (EXP_NEG_LUT[(xR2 | 0) + 1] - EXP_NEG_LUT[xR2 | 0]) * (xR2 - (xR2 | 0))) : Math.exp(-xR2 / EXP_SCALE);
      }

      let attEnv = 1.0;
      if (voiceAttackMs > 0.0) {
        if (softHandoff) {
          attackPhase += (vo > 0.28 && stopW < 0.42) ? attackRise : -attackRise;
          if (attackPhase > 1.0) attackPhase = 1.0; else if (attackPhase < 0.0) attackPhase = 0.0;
        } else {
          const inPause = pLung < 0.18 && vo < 0.05;
          const inVoiceless = vo < 0.18 || stopW > 0.50;
          const minPoise = inPause ? 0.0 : (inVoiceless ? 0.06 : 0.62);
          const deltaAtt = (vo > 0.28 && stopW < 0.42) ? attackRise : (inPause ? -4.2 * attackRise : -3.8 * attackRise);
          attackPhase += deltaAtt;
          if (attackPhase > 1.0) attackPhase = 1.0; else if (attackPhase < minPoise) attackPhase = minPoise;
        }
        attEnv = attackPhase * attackPhase * (3.0 - 2.0 * attackPhase);
      }

      let gp = 0.0;
      if (ph < te) {
        let bern = 0.0;
        if (ph < tp) {
          const xLut = (ph / tp) * LUT_N, idxL = xLut | 0;
          bern = COS_HALF_PI_LUT[idxL] + (COS_HALF_PI_LUT[idxL + 1] - COS_HALF_PI_LUT[idxL]) * (xLut - idxL);
        } else {
          const denom = te - tp;
          const u = (ph - tp) / (denom > 1e-6 ? denom : 1e-6);
          const xCl = u * LUT_N, idxC = xCl < LUT_N ? (xCl | 0) : LUT_N - 1;
          const rawBern = closureLut[idxC] + (closureLut[idxC + 1] - closureLut[idxC]) * (xCl - idxC);
          let modalBern = rawBern;
          if (fluteMode > 0.0) {
            const cosDrop = 1.0 - (COS_HALF_PI_LUT[idxC] + (COS_HALF_PI_LUT[idxC + 1] - COS_HALF_PI_LUT[idxC]) * (xCl - idxC));
            const cBlend = 0.26 * fluteMode;
            modalBern = (1.0 - cBlend) * rawBern + cBlend * 1.48 * cosDrop;
          }
          bern = voiceAttackMs > 0.0 ? ((1.0 - u * u) * (1.0 - attEnv) + modalBern * attEnv) : modalBern;
        }
        const xSin = (ph / te) * LUT_N, idxS = xSin | 0;
        gp = bern + chinkAmp * (SIN_PI_LUT[idxS] + (SIN_PI_LUT[idxS + 1] - SIN_PI_LUT[idxS]) * (xSin - idxS));
      }
      if (softHandoff) {
        const softReturn = 1.0 - attEnv;
        const onsetTa = aTa1 + softReturn * (0.96 - aTa1);
        lpRet1 = (1.0 - onsetTa) * gp + onsetTa * lpRet1;
        lpRet2 = (1.0 - aTa2) * lpRet1 + aTa2 * lpRet2;
      } else {
        const votSoft = voiceAttackMs > 0.0 ? (1.0 - attEnv) : 0.0;
        const aTa1Eff = votSoft > 0.001 ? (aTa1 + (0.962 - aTa1) * Math.min(1.0, 1.50 * votSoft)) : aTa1;
        const aTa2Eff = votSoft > 0.001 ? (aTa2 + (0.934 - aTa2) * Math.min(1.0, 1.50 * votSoft)) : aTa2;
        lpRet1 = (1.0 - aTa1Eff) * gp + aTa1Eff * lpRet1;
        lpRet2 = (1.0 - aTa2Eff) * lpRet1 + aTa2Eff * lpRet2;
      }

      const lx = L[0] * 1.3;
      const lxCl = lx > 3.0 ? 3.0 : (lx < -3.0 ? -3.0 : lx);
      const lx2 = lxCl * lxCl;
      const pLoad = lxCl * (27.0 + lx2) / (27.0 + 9.0 * lx2);
      const onsetScale = voiceAttackMs > 0.0 ? (softHandoff ? (0.30 + 0.70 * attEnv) : (0.14 + 0.86 * attEnv)) : 1.0;
      const uGlot = vo * onsetScale * pLung * (1.0 + jitterScale * cycShim) * lpRet2 * (1.0 - 0.08 * pLoad);

      let t = 0;
      rngA = (rngA + 0x6d2b79f5) | 0; t = Math.imul(rngA ^ (rngA >>> 15), 1 | rngA); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      const w = -1.0 + 2.0 * (((t ^ (t >>> 14)) >>> 0) * 2.3283064365386963e-10);
      const h1 = 0.72 * (hp1 + w - wPrev); wPrev = w; hp1 = h1;
      const h2 = 0.72 * (hp2 + h1 - hp1Prev); hp1Prev = h1; hp2 = h2;
      lpA1 = 0.14 * h2 + 0.86 * lpA1;
      lpA2 = 0.14 * lpA1 + 0.86 * lpA2;

      rngA = (rngA + 0x6d2b79f5) | 0; t = Math.imul(rngA ^ (rngA >>> 15), 1 | rngA); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      const wm = -1.0 + 2.0 * (((t ^ (t >>> 14)) >>> 0) * 2.3283064365386963e-10);
      const mh = 0.92 * (mHp + wm - mWPrev); mWPrev = wm; mHp = mh;
      mLp1 = 0.14 * mh + 0.86 * mLp1;
      mLp2 = 0.14 * mLp1 + 0.86 * mLp2;
      mLp3 = 0.14 * mLp2 + 0.86 * mLp3;

      fLp4 = 0.088 * mLp3 + 0.912 * fLp4;
      fLp5 = 0.088 * fLp4 + 0.912 * fLp5;
      const abductFloor = (syncAsp && voiceAttackMs > 0.0) ? (0.15 + 0.80 * (1.0 - attEnv)) : 0.03;
      const openMod = syncAsp ? (abductFloor + (1.0 - abductFloor) * (lpRet2 < 1.3 ? lpRet2 : 1.3)) : (0.26 + 0.74 * (lpRet2 < 1.4 ? lpRet2 : 1.4));
      const votBreath = (syncAsp && voiceAttackMs > 0.0) ? (1.0 + 3.20 * (1.0 - 0.55 * fluteMode) * (1.0 - attEnv)) : 1.0;
      const glotH = fluteMode > 0.0
        ? ((syncAsp ? (1.0 - 0.76 * vo) : (1.0 - vo)) * glotF * (1.50 - 0.22 * fluteMode) * ((1.0 - 0.45 * fluteMode) * (0.72 * mLp3 + 0.28 * lpA2) + 0.75 * fluteMode * fLp5))
        : ((syncAsp ? (1.0 - 0.76 * vo) : (1.0 - vo)) * glotF * 1.50 * (0.72 * mLp3 + 0.28 * lpA2));
      const sustainQuiet = 1.0 - 0.66 * fluteMode * attEnv;
      const rawJet = vo * pLung * openMod * breathMult * votBreath * sustainQuiet * (asp * lpA2 * 0.44 + aspMid * mLp3 * 0.78);
      let boreChiff = 0.0;
      if (fluteChiff > 0.0) {
        const sN = lpRet2 < 1.1 ? (lpRet2 > 0.0 ? lpRet2 * 0.909 : 0.0) : 1.0;
        const flank = 0.22 + 2.75 * sN * (1.0 - sN);
        const attW = 1.0 - attEnv, stopRelease = stopW * (1.0 - stopW) * 2.2;
        boreChiff = fluteChiff * vo * pLung * (1.0 - 0.70 * stopW) * flank * (0.10 + 2.50 * attW * attW + stopRelease) * fLp5 * 0.092;
      }
      const glotJet = rawJet + 0.26 * boreChiff + glotH;

      let uAir = uGlot;
      if (fluteMode > 0.0) {
        const gJet = 1.72;
        const xIn = gJet * (lpRet2 - 0.33) + fluteBias;
        const xC = xIn > 3.0 ? 3.0 : (xIn < -3.0 ? -3.0 : xIn), xC2 = xC * xC;
        const tX = xC * (27.0 + xC2) / (27.0 + 9.0 * xC2);
        const xZero = -0.33 * gJet + fluteBias;
        const zC = xZero > 3.0 ? 3.0 : (xZero < -3.0 ? -3.0 : xZero), zC2 = zC * zC;
        const tZ = zC * (27.0 + zC2) / (27.0 + 9.0 * zC2);
        const uFlute = vo * onsetScale * pLung * (1.0 + jitterScale * cycShim) * ((tX - tZ) * 0.90) * (1.0 - 0.08 * pLoad);
        uAir = (1.0 - fluteMode) * uGlot + fluteMode * uFlute;
      }

      let srcFlow = uAir + glotJet;
      if (mucosalRing) {
        const f0Clamp = f0 > 70.0 ? f0 : 70.0;
        const woodDelayComp = woodPole > 0.0 ? (woodPole * 0.55 * mucFilterDelay) : 0.0;
        let targetD1 = (wgSR / f0Clamp) * mucosalDetune - (mucFilterDelay + woodDelayComp);
        if (targetD1 < 8.0) targetD1 = 8.0; else if (targetD1 > 4000.0) targetD1 = 4000.0;
        mucDelaySm = mucDelaySm > 0.0 ? (mucDelaySm + (fluteMode > 0.0 ? 0.012 : 0.008) * (targetD1 - mucDelaySm)) : targetD1;
        const d1 = mucDelaySm;

        const pos1 = mucWrite + 4096.0 - d1, fl1 = pos1 | 0, i1a = fl1 & 4095;
        const t1 = mucBuf[i1a] + (mucBuf[(i1a + 1) & 4095] - mucBuf[i1a]) * (pos1 - fl1);
        const pos2 = mucWrite + 4096.0 - d1 * 0.5, fl2 = pos2 | 0, i2a = fl2 & 4095;
        const t2 = mucBuf[i2a] + (mucBuf[(i2a + 1) & 4095] - mucBuf[i2a]) * (pos2 - fl2);
        const pos3 = mucWrite + 4096.0 - d1 * 0.3333333333333333, fl3 = pos3 | 0, i3a = fl3 & 4095;
        const t3 = mucBuf[i3a] + (mucBuf[(i3a + 1) & 4095] - mucBuf[i3a]) * (pos3 - fl3);

        const ret = t1 + (1.0 - fluteMode) * (mucosalOctave * (t2 - t1) + mucosalThird * (t3 - t1));
        const vib = 0.85 * ret + 0.15 * mucLast;
        mucLast = ret;
        mucLp += mucAlpha * (vib - mucLp);
        mucLp2 += (woodPole > 0.0 ? (mucAlpha * 1.35) : 1.0) * (mucLp - mucLp2);
        const boreOut = woodPole > 0.0 ? ((1.0 - woodPole) * mucLp + woodPole * mucLp2) : mucLp;
        mucExcEnv += (vo > 0.16 && stopW < 0.5) ? mucExcRise : -4.0 * mucExcRise;
        if (mucExcEnv > 1.0) mucExcEnv = 1.0; else if (mucExcEnv < 0.0) mucExcEnv = 0.0;
        const fb = 0.68 + mucosalFb * (vo < 1.0 ? vo : 1.0) * (1.0 - stopW);
        mucBuf[mucWrite] = (mucosalDrive * srcFlow + boreChiff) * mucExcEnv + fb * boreOut;
        mucWrite = (mucWrite + 1) & 4095;
        srcFlow = mucosalDirect * srcFlow + (1.0 + 0.14 * woodPole) * boreOut + fluteMode * (mucosalOctave * t2 + mucosalThird * t3);
      }
      if (chestBody > 0.0) {
        bodyLow += bodyAlpha * (srcFlow - bodyLow);
        srcFlow += chestBody * (vo < 1.0 ? vo : 1.0) * (1.0 - 0.5 * stopW) * bodyLow;
      }
      if (mucosalRing) {
        let gx = srcFlow, gy;
        gy = GZ_B0[0] * gx + GZ_B1[0] * gzX1_0 + gzX2_0 - GZ_B1[0] * gzY1_0 - GZ_B0[0] * gzY2_0; gzX2_0 = gzX1_0; gzX1_0 = gx; gzY2_0 = gzY1_0; gzY1_0 = gy; gx = gy;
        gy = GZ_B0[1] * gx + GZ_B1[1] * gzX1_1 + gzX2_1 - GZ_B1[1] * gzY1_1 - GZ_B0[1] * gzY2_1; gzX2_1 = gzX1_1; gzX1_1 = gx; gzY2_1 = gzY1_1; gzY1_1 = gy; gx = gy;
        gy = GZ_B0[2] * gx + GZ_B1[2] * gzX1_2 + gzX2_2 - GZ_B1[2] * gzY1_2 - GZ_B0[2] * gzY2_2; gzX2_2 = gzX1_2; gzX1_2 = gx; gzY2_2 = gzY1_2; gzY1_2 = gy; gx = gy;
        gy = GZ_B0[3] * gx + GZ_B1[3] * gzX1_3 + gzX2_3 - GZ_B1[3] * gzY1_3 - GZ_B0[3] * gzY2_3; gzX2_3 = gzX1_3; gzX1_3 = gx; gzY2_3 = gzY1_3; gzY1_3 = gy; gx = gy;
        gy = GZ_B0[4] * gx + GZ_B1[4] * gzX1_4 + gzX2_4 - GZ_B1[4] * gzY1_4 - GZ_B0[4] * gzY2_4; gzX2_4 = gzX1_4; gzX1_4 = gx; gzY2_4 = gzY1_4; gzY1_4 = gy; gx = gy;
        gy = GZ_B0[5] * gx + GZ_B1[5] * gzX1_5 + gzX2_5 - GZ_B1[5] * gzY1_5 - GZ_B0[5] * gzY2_5; gzX2_5 = gzX1_5; gzX1_5 = gx; gzY2_5 = gzY1_5; gzY1_5 = gy; gx = gy;
        gy = GZ_B0[6] * gx + GZ_B1[6] * gzX1_6 + gzX2_6 - GZ_B1[6] * gzY1_6 - GZ_B0[6] * gzY2_6; gzX2_6 = gzX1_6; gzX1_6 = gx; gzY2_6 = gzY1_6; gzY1_6 = gy;
        srcFlow = gy;
      }
      const rg = rgClosed - rgOpenDrop * vo * (lpRet2 < 1.2 ? lpRet2 : 1.2);
      Rn[0] = srcFlow + rg * L[0];

      rngA = (rngA + 0x6d2b79f5) | 0; t = Math.imul(rngA ^ (rngA >>> 15), 1 | rngA); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      const tw = -1.0 + 2.0 * (((t ^ (t >>> 14)) >>> 0) * 2.3283064365386963e-10);
      const sy1 = 0.67 * (sH1 + tw - sW0); sW0 = tw; sH1 = sy1;
      const sy2 = 0.67 * (sH2 + sy1 - sW1); sW1 = sy1; sH2 = sy2;
      const sy3 = 0.67 * (sH3 + sy2 - sW2); sW2 = sy2; sH3 = sy3;
      sL1 = 0.26 * sy3 + 0.74 * sL1;
      sL2 = 0.26 * sL1 + 0.74 * sL2;

      const py1 = 0.75 * (pH1 + tw - pW0); pW0 = tw; pH1 = py1;
      const py2 = 0.75 * (pH2 + py1 - pW1); pW1 = py1; pH2 = py2;
      const py3 = 0.75 * (pH3 + py2 - pW2); pW2 = py2; pH3 = py3;
      pL1 = 0.20 * py3 + 0.80 * pL1;
      pL2 = 0.20 * pL1 + 0.80 * pL2;

      const bh = 0.94 * (bHp + tw - bWPrev); bWPrev = tw; bHp = bh;
      bLp1 = 0.11 * bh + 0.89 * bLp1;
      bLp2 = 0.15 * bLp1 + 0.85 * bLp2;

      const sibDip = sibAlvF * (sL2 * 1.22) + sibPalF * (pL2 * 1.28);
      const burstNoise = (fJ === jBurstFront) ? (bLp2 * 0.88 + pL2 * 0.24 + sL2 * 0.14) : (bLp2 * 1.22);
      const turbDipole = hasTurb * (sibDip + broadF * (bLp2 * 1.85) + burstDrive * burstNoise) * injValid;

      for (let j = 0; j < pirJ; j++) {
        const wS = k[j] * (R[j] - L[j + 1]);
        Rn[j + 1] = (R[j] + wS) * epiLoss; Ln[j] = (L[j + 1] + wS) * epiLoss;
      }
      {
        const pa = R[pirJ], pb = L[pirJ + 1], pc = pirRing[pirIdx];
        const PJ = (A[pirJ] * pa + A[pirJ + 1] * pb + pirMouth * pc) * pirDenomInv;
        Ln[pirJ] = (PJ - pa) * wallLoss; Rn[pirJ + 1] = (PJ - pb) * wallLoss;
        pirRing[pirIdx] = (PJ - pc) * pirRoundGain;
        pirIdx++; if (pirIdx === pirDelayLen) pirIdx = 0;
      }
      if (orificeVisc > 0.0) {
        for (let j = pirJ + 1; j < velJ; j++) {
          const wS = k[j] * (R[j] - L[j + 1]), sL = secLoss[j];
          Rn[j + 1] = (R[j] + wS) * sL; Ln[j] = (L[j + 1] + wS) * sL;
        }
      } else {
        for (let j = pirJ + 1; j < jSplitPhar; j++) {
          const wS = k[j] * (R[j] - L[j + 1]);
          Rn[j + 1] = (R[j] + wS) * wallLoss; Ln[j] = (L[j + 1] + wS) * wallLoss;
        }
        for (let j = jSplitPhar; j < velJ; j++) {
          const wS = k[j] * (R[j] - L[j + 1]);
          Rn[j + 1] = (R[j] + wS) * cheekLoss; Ln[j] = (L[j + 1] + wS) * cheekLoss;
        }
      }
      {
        const pa = R[velJ], pb = L[velJ + 1], pc = nL[0];
        const PJ = (A[velJ] * pa + A[velJ + 1] * pb + velPos * pc) * velDenomInv;
        Ln[velJ] = (PJ - pa) * cheekLoss; Rn[velJ + 1] = (PJ - pb) * cheekLoss;
        nRn[0] = velGate * (PJ - pc) * nasalLoss;
      }
      if (!sinOnNasal) {
        const pa = R[sinJ], pb = L[sinJ + 1], pc = sinRing[sinIdx];
        const PJ = (A[sinJ] * pa + A[sinJ + 1] * pb + 0.18 * pc) * sinDenomInv;
        Ln[sinJ] = (PJ - pa) * cheekLoss; Rn[sinJ + 1] = (PJ - pb) * cheekLoss;
        sinRing[sinIdx] = (PJ - pc) * sinRoundGain;
        sinIdx++; if (sinIdx === sinDelayLen) sinIdx = 0;
      } else {
        const wS = k[sinJ] * (R[sinJ] - L[sinJ + 1]);
        Rn[sinJ + 1] = (R[sinJ] + wS) * cheekLoss; Ln[sinJ] = (L[sinJ + 1] + wS) * cheekLoss;
      }
      if (orificeVisc > 0.0) {
        for (let j = sinJ + 1; j < M_cur - 1; j++) {
          const wS = k[j] * (R[j] - L[j + 1]), sL = secLoss[j];
          Rn[j + 1] = (R[j] + wS) * sL; Ln[j] = (L[j + 1] + wS) * sL;
        }
      } else {
        for (let j = sinJ + 1; j <= jSplitOral; j++) {
          const wS = k[j] * (R[j] - L[j + 1]);
          Rn[j + 1] = (R[j] + wS) * cheekLoss; Ln[j] = (L[j + 1] + wS) * cheekLoss;
        }
        for (let j = jSplitOral + 1; j < M_cur - 1; j++) {
          const wS = k[j] * (R[j] - L[j + 1]);
          Rn[j + 1] = (R[j] + wS) * wallLoss; Ln[j] = (L[j + 1] + wS) * wallLoss;
        }
      }
      Rn[injJ + 1] += fwdFrac * turbDipole;
      Ln[injJ] -= (1.0 - fwdFrac) * turbDipole;

      let pRadNos = 0.0;
      if (velGate > 0.0) nasalWake = 2800;
      if (nasalWake > 0) {
        nasalWake--;
        if (sinOnNasal) {
          for (let q = 0; q < 6; q++) {
            const wn = NASAL_K[q] * (nR[q] - nL[q + 1]);
            nRn[q + 1] = (nR[q] + wn) * nasalLoss; nLn[q] = (nL[q + 1] + wn) * nasalLoss;
          }
          {
            const pa = nR[6], pb = nL[7], pc = sinRing[sinIdx];
            const PJ = (NASAL_A[6] * pa + NASAL_A[7] * pb + 0.18 * pc) * NASAL_J6_INV;
            nLn[6] = (PJ - pa) * nasalLoss; nRn[7] = (PJ - pb) * nasalLoss;
            sinRing[sinIdx] = (PJ - pc) * sinRoundGain;
            sinIdx++; if (sinIdx === sinDelayLen) sinIdx = 0;
          }
          for (let q = 7; q < MN - 1; q++) {
            const wn = NASAL_K[q] * (nR[q] - nL[q + 1]);
            nRn[q + 1] = (nR[q] + wn) * nasalLoss; nLn[q] = (nL[q + 1] + wn) * nasalLoss;
          }
        } else {
          for (let q = 0; q < MN - 1; q++) {
            const wn = NASAL_K[q] * (nR[q] - nL[q + 1]);
            nRn[q + 1] = (nR[q] + wn) * nasalLoss; nLn[q] = (nL[q + 1] + wn) * nasalLoss;
          }
        }
        const nInc = nR[MN - 1];
        radNosState = oneMinusANos * nInc + A_NOS_CONST * radNosState;
        const nRefl = -0.988 * radNosState;
        nLn[MN - 1] = nRefl;
        pRadNos = (nInc + nRefl) * NOS_RAD_GAIN;
        const r1 = nR, l1 = nL; nR = nRn; nRn = r1; nL = nLn; nLn = l1;
      }

      const pInc = R[M_cur - 1];
      radLipState = oneMinusAR * pInc + aR * radLipState;
      const pRefl = -0.992 * radLipState;
      Ln[M_cur - 1] = pRefl;
      const pRadLip = (pInc + pRefl) * lipGain + labPop * bLp2 * 0.30;

      if (fleshYield > 0.0) {
        const pPh = 0.5 * (R[jFleshPh] + L[jFleshPh]), pOr = 0.5 * (R[jFleshOr] + L[jFleshOr]);
        fleshPhar = 0.074 * pPh + 0.926 * fleshPhar; fleshSubPh = 0.025 * pPh + 0.975 * fleshSubPh;
        fleshOral = 0.074 * pOr + 0.926 * fleshOral; fleshSubOr = 0.025 * pOr + 0.975 * fleshSubOr;
        const dPh = fleshYield * (fleshPhar - fleshSubPh), dOr = fleshYield * (fleshOral - fleshSubOr);
        Rn[jFleshPh] -= dPh; Ln[jFleshPh] -= dPh;
        Rn[jFleshOr] -= dOr; Ln[jFleshOr] -= dOr;
      }
      const pPhar = 0.5 * (R[jWallPh] + L[jWallPh]);
      const wAlp = mucosalRing ? 0.029 : 0.020;
      wallLp1 += wAlp * (pPhar - wallLp1);
      wallLp2 += wAlp * (wallLp1 - wallLp2);
      let pThx = 0.0;
      if (thoraxRad > 0.0) {
        let thxExc;
        if (woodPole > 0.0) {
          const rawThx = vo * pLung * (0.88 * uGlot * uGlot);
          thxDc1 += 0.0078 * (rawThx - thxDc1);
          const acThx = rawThx - thxDc1;
          thxDc2 += 0.0078 * (acThx - thxDc2);
          thxExc = acThx - thxDc2;
        } else {
          thxExc = vo * pLung * (0.12 * wPrev + 0.88 * (uGlot * uGlot - 0.12));
        }
        const thxY0 = thxGain * thxExc + thxA1 * thxY1 + thxA2 * thxY2;
        thxY2 = thxY1; thxY1 = thxY0;
        pThx = thoraxRad * thxY0;
      }
      const voNeck = mucosalRing ? (vo * vo * vo) : vo;
      const thxGate = mucosalRing ? (vo * vo) : 1.0;
      const pWall = (stopW * 0.048 * vo + neckRad * (1.0 - stopW) * voNeck) * wallLp2 + pThx * thxGate;

      const r0 = R, l0 = L; R = Rn; Rn = r0; L = Ln; Ln = l0;

      const pTot = pRadLip + pRadNos + pWall;
      viscLp1 = viscAlpha * pTot + oneMinusVisc * viscLp1;
      viscLp2 = viscAlpha * viscLp1 + oneMinusVisc * viscLp2;
      sampleOut += 0.5 * viscLp2;
    }

    rawOut[i] = sampleOut;
  }
  return rngA;
}

function runAllpassGroup4(rawOut, b0Arr, b1Arr, base, withDc) {
  const N = rawOut.length;
  const c0 = b0Arr[base], d0 = b1Arr[base], c1 = b0Arr[base + 1], d1 = b1Arr[base + 1];
  const c2 = b0Arr[base + 2], d2 = b1Arr[base + 2], c3 = b0Arr[base + 3], d3 = b1Arr[base + 3];
  let dcX = 0.0, dcY = 0.0;
  let x0_1 = 0, x0_2 = 0, y0_1 = 0, y0_2 = 0;
  let x1_1 = 0, x1_2 = 0, y1_1 = 0, y1_2 = 0;
  let x2_1 = 0, x2_2 = 0, y2_1 = 0, y2_2 = 0;
  let x3_1 = 0, x3_2 = 0, y3_1 = 0, y3_2 = 0;
  const dcOn = withDc ? 1.0 : 0.0;
  for (let i = 0; i < N; i++) {
    const rx = rawOut[i], dcVal = rx - dcX + 0.993 * dcY;
    dcX = rx; dcY = dcVal;
    const v0 = rx + dcOn * (dcVal - rx);
    const v1 = c0 * (v0 - y0_2) + d0 * (x0_1 - y0_1) + x0_2; x0_2 = x0_1; x0_1 = v0; y0_2 = y0_1; y0_1 = v1;
    const v2 = c1 * (v1 - y1_2) + d1 * (x1_1 - y1_1) + x1_2; x1_2 = x1_1; x1_1 = v1; y1_2 = y1_1; y1_1 = v2;
    const v3 = c2 * (v2 - y2_2) + d2 * (x2_1 - y2_1) + x2_2; x2_2 = x2_1; x2_1 = v2; y2_2 = y2_1; y2_1 = v3;
    const v4 = c3 * (v3 - y3_2) + d3 * (x3_1 - y3_1) + x3_2; x3_2 = x3_1; x3_1 = v3; y3_2 = y3_1; y3_1 = v4;
    rawOut[i] = v4;
  }
}

function computeSlidingRms(rawOut, win) {
  const N = rawOut.length, rmsArr = new Float64Array(N);
  let sqSum = 0.0;
  for (let i = 0; i < N; i++) {
    const v = rawOut[i];
    sqSum += v * v;
    if (i >= win) { const old = rawOut[i - win]; sqSum -= old * old; }
    rmsArr[i] = Math.sqrt((sqSum > 0.0 ? sqSum : 0.0) / (i + 1 < win ? i + 1 : win));
  }
  return rmsArr;
}

function applyAgcGain(rawOut, rmsArr, voSm, fricSm, sighSm, n, frameStepInv, refRms, agcDepth, statsOut) {
  const N = rawOut.length;
  let gSm = 1.0, pk = 0.0, sq = 0.0;
  for (let i = 0; i < N; i++) {
    let fIdx = (i * frameStepInv) | 0;
    if (fIdx >= n) fIdx = n - 1;
    let act = voSm[fIdx] + 0.85 * fricSm[fIdx];
    if (act > 1.0) act = 1.0;
    const active = act * (1.0 - 0.72 * sighSm[fIdx]);
    let ratio = refRms / (rmsArr[i] + 0.24 * refRms);
    if (ratio > 1.65) ratio = 1.65; else if (ratio < 0.76) ratio = 0.76;
    gSm = 0.9985 * gSm + 0.0015 * (1.0 + agcDepth * active * (ratio - 1.0));
    const y = rawOut[i] * gSm;
    rawOut[i] = y;
    const a = Math.abs(y);
    if (a > pk) pk = a;
    sq += y * y;
  }
  statsOut[0] = pk; statsOut[1] = sq;
}

function applyNormAndRoom(rawOut, gNorm, roomScale, edgeFade, rngA) {
  const N = rawOut.length, out44 = new Float32Array(N);
  let roomLp1 = 0.0, roomLp2 = 0.0;
  for (let i = 0; i < N; i++) {
    rngA = (rngA + 0x6d2b79f5) | 0;
    let t = Math.imul(rngA ^ (rngA >>> 15), 1 | rngA);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const rn = -1.0 + 2.0 * (((t ^ (t >>> 14)) >>> 0) * 2.3283064365386963e-10);
    roomLp1 = 0.90 * roomLp1 + 0.10 * rn;
    roomLp2 = 0.82 * roomLp2 + 0.18 * roomLp1;
    const wRoom = i < edgeFade ? (i / edgeFade) : (N - 1 - i < edgeFade ? ((N - 1 - i) / edgeFade) : 1.0);
    out44[i] = rawOut[i] * gNorm + 0.0018 * roomScale * wRoom * roomLp2;
  }
  return out44;
}

function resampleLinear(src, N, srOut) {
  const nOut = Math.max(1, Math.round(N * srOut / SR)), samples = new Float32Array(nOut), ratio = SR / srOut;
  for (let i = 0; i < nOut; i++) {
    const p = i * ratio, k0 = p | 0, k1 = k0 + 1 < N ? k0 + 1 : N - 1;
    samples[i] = src[k0] + (src[k1] - src[k0]) * (p - k0);
  }
  return samples;
}

// Hikkoshi 三神合体 × Tsukinami (月並み / 草薙) 88.2kHz 導波管カーネル:
//   1. Yoko-Tate-Naname 質量保存引越 (glotPipe + Markov re-transport + 音素連動回転)
//   2. QKV 転置アテンション (温度 ε) + 二層空力リザーバ Qo (声門ヘッド G + 開声門ヘッド O + 声門下管 SUB_M=14)
//   3. Tsukinami 1粒声色DNA「芋判」(carveTsukinamiGrain) 質量保存畳み込み + 草薙2唇ベルヌーイ粘膜扉 + N=6本くびれ倍音彫刻
//   4. 単一ホワイトノイズ流の引き算ノミ (karuku + arakezuriT + 2段くびれ) × 6子音行ノイズゼロ × レイノルズ数比例乱流
function runHikkoshiWaveguideLoop(sc, AFlat, merged, rawOut) {
  const N = rawOut.length, n = sc.n, M_cur = sc.M_cur, extraEpi = sc.epiLen - 4;
  const pirJ = sc.pirJ, velJ = sc.velJ, sinJ = sc.sinJ;
  const { velSm, voSm, pLungSm, fricJ_tr, chiselD_tr, chiselGateSm, stopSm, sighSm, f0_fr } = sc;

  let rngA = ((merged.seed | 0) ^ 0x6d2b79f5) >>> 0;
  const wallLoss = merged.wallLoss, cheekLoss = merged.cheekLoss, epiLoss = merged.epiLoss;
  const viscAlpha = merged.viscAlpha, fleshYield = merged.fleshYield, neckRad = merged.neckRad;
  const sinOnNasal = Boolean(merged.sinOnNasal), mpLen = merged.mpLen | 0;
  const chestBody = merged.chestBody, orificeVisc = merged.orificeVisc, thoraxRad = merged.thoraxRad;

  const K_FAN = Math.max(1, Math.min(32, (merged.hikkoshiKFan ?? 10) | 0));
  const epsBase = merged.hikkoshiEps ?? 0.072;
  const hStrength = merged.hikkoshiTate ?? 0.80;
  const hRoofBase = merged.hikkoshiRoof ?? 0.96;
  const hMode = merged.hikkoshiMode || "naname";
  const useAero = merged.hikkoshiAero !== false;
  const baseDepth = merged.hikkoshiDepth ?? 0.935;
  const uSpanNow = merged.hikkoshiUSpan ?? 0.45;
  const spanNow = merged.hikkoshiGSpan ?? 0.142;
  const fcGlot = merged.hikkoshiFcGlot ?? 2420.0;
  const tsukinamiCarve = Boolean(merged.tsukinamiCarve);

  const wgSR = 2 * SR;
  const rawNoise = new Float64Array(N * 2);
  for (let s = 0; s < N * 2; s++) {
    rngA = (rngA + 0x6d2b79f5) | 0;
    let tr = Math.imul(rngA ^ (rngA >>> 15), 1 | rngA);
    tr = (tr + Math.imul(tr ^ (tr >>> 7), 61 | tr)) ^ tr;
    rawNoise[s] = -1.0 + 2.0 * (((tr ^ (tr >>> 14)) >>> 0) * 2.3283064365386963e-10);
  }

  const PIPE_N = 4096;
  const glotPipe = new Float64Array(PIPE_N);
  const attnW = new Float64Array(K_FAN), attnG = new Float64Array(K_FAN);
  let pipePtr = 0;
  let cycleRem = 0.0, curT0 = wgSR / Math.max(70.0, f0_fr[0] || merged.hz), invCurT0 = 1.0 / curT0, jitState = 0.0;
  const aGlotSm = 1.0 - Math.exp((-2.0 * Math.PI * fcGlot) / wgSR);
  let gSm1 = 0.0, gSm2 = 0.0, gSm3 = 0.0;

  // Tsukinami 1-Grain Vocal DNA ("芋判") + Kusanagi 2-Lip Door + N-Tooth Kubire Comb + O(1) Karuku/ArakezuriT
  const DUMMY_F64 = new Float64Array(1);
  const grainObj = tsukinamiCarve
    ? carveTsukinamiGrain(rawNoise, merged.tsukinamiTsubu ?? 42, merged.tsukinamiAra ?? 3, Boolean(merged.tsukinamiAblateGrain))
    : null;
  const grainMass = grainObj ? grainObj.grainMass : DUMMY_F64;
  const grainAc = grainObj ? grainObj.grainAc : DUMMY_F64;
  const gLen = grainObj ? grainObj.gLen : 0;
  const mLen = grainObj ? grainObj.mLen : 0;
  const grainPipe = new Float64Array(tsukinamiCarve ? 256 : 1);
  let grainPtr = 0;
  const kubireRing = new Float64Array(tsukinamiCarve ? 4096 : 1);
  const kubN = Math.max(2, Math.min(12, (merged.tsukinamiKubireN ?? 6) | 0)), invKubN = 1.0 / kubN;
  const kubK = new Int32Array(kubN), kubW0 = new Float64Array(kubN), kubW2 = new Float64Array(kubN);
  for (let q = 1; q < kubN; q++) {
    const d = curT0 * invKubN * q, k0 = d | 0, fr = d - k0;
    kubK[q] = k0; kubW0[q] = 0.5 * (1.0 - fr); kubW2[q] = 0.5 * fr;
  }
  const kubireGBase = merged.tsukinamiKubireG ?? 0.35;
  const doorAmt = merged.tsukinamiDoor ?? 0.86;
  const grainGain = merged.tsukinamiGrainGain ?? 1.0;
  let kubPtr = 0, kubDc = 0.0, doorLp1 = 0.0, doorLp2 = 0.0, aDoor = Math.exp(-13.5 * invCurT0);
  const karukuRing = new Float64Array(tsukinamiCarve ? 512 : 1);
  const karukuHist = new Float64Array(tsukinamiCarve ? 128 : 1);
  const ara1Ring = new Float64Array(6);
  const ara2Ring = new Float64Array(6);
  let karukuSum = 0.0, kRingPtr = 0, kHistPtr = 0, ara1Sum = 0.0, ara2Sum = 0.0, araPtr = 0;

  const SUB_M = 14;
  let subR = new Float64Array(SUB_M), subL = new Float64Array(SUB_M);
  let subRn = new Float64Array(SUB_M), subLn = new Float64Array(SUB_M);
  let R = new Float64Array(M_cur), L = new Float64Array(M_cur);
  let Rn = new Float64Array(M_cur), Ln = new Float64Array(M_cur);
  let nR = new Float64Array(MN), nL = new Float64Array(MN);
  let nRn = new Float64Array(MN), nLn = new Float64Array(MN);

  const sinDelayLen = 2 * MS - 1, sinRing = new Float64Array(sinDelayLen);
  let sinIdx = 0;
  const sinRoundGain = Math.pow(0.992, 2 * MS - 1) * 0.90;

  const pirDelayLen = 2 * mpLen - 1, pirRing = new Float64Array(pirDelayLen);
  let pirIdx = 0;
  const pStep = mpLen === 5 ? 0.935 : (mpLen > 3 ? 0.965 : 0.95);
  const pEnd = mpLen === 5 ? 0.12 : (mpLen > 3 ? 0.88 : 0.85);
  const pirRoundGain = Math.pow(pStep, 2 * mpLen - 1) * pEnd;
  const pirMouth = mpLen === 5 ? 0.008 : 0.25;

  const A = new Float64Array(M_cur), dA = new Float64Array(M_cur);
  const k = new Float64Array(M_cur - 1), kBase = new Float64Array(M_cur - 1), dk = new Float64Array(M_cur - 1), secLoss = new Float64Array(M_cur);

  let nSm = 0.33, w1 = 0.0, w2 = 0.0, bLp1 = 0.0, bLp2 = 0.0, l0Sm = 0.0;
  let radLipState = 0.0, radNosState = 0.0, nasalWake = 0, viscLp1 = 0.0, viscLp2 = 0.0;
  let wallLp1 = 0.0, wallLp2 = 0.0, bodyLow = 0.0;
  let fleshPhar = 0.0, fleshOral = 0.0, fleshSubPh = 0.0, fleshSubOr = 0.0;
  let thxY1 = 0.0, thxY2 = 0.0, thxDc = 0.0;
  const thxW0 = (2.0 * Math.PI * 138.0) / wgSR, thxR = Math.exp(-thxW0 / 2.2);
  const thxA1 = 2.0 * thxR * Math.cos(thxW0), thxA2 = -thxR * thxR;
  const thxGain = (1.0 - thxR) * Math.sqrt(1.0 - 2.0 * thxR * Math.cos(2.0 * thxW0) + thxR * thxR);
  const bodyAlpha = chestBody > 0.0 ? (1.0 - Math.exp((-2.0 * Math.PI * 365.0) / wgSR)) : 0.0;
  const nasalLoss = sinOnNasal ? 0.9780 : 0.9920;
  const frameStepInv = 1.0 / (sc.fpz * SR), oneMinusANos = 1.0 - A_NOS_CONST, oneMinusVisc = 1.0 - viscAlpha;
  const twoPiOverWg = -2.0 * Math.PI / wgSR;

  // 3-stage glottal allpass dispersion (480 / 1750 / 3600 Hz, Q=0.65)
  const makeAp = (fHz) => {
    const w0 = (2.0 * Math.PI * fHz) / wgSR, alpha = Math.sin(w0) / 1.30, a0 = 1.0 + alpha;
    return [(1.0 - alpha) / a0, (-2.0 * Math.cos(w0)) / a0];
  };
  const [g0b0, g0b1] = makeAp(480.0), [g1b0, g1b1] = makeAp(1750.0), [g2b0, g2b1] = makeAp(3600.0);
  let g0x1 = 0, g0x2 = 0, g0y1 = 0, g0y2 = 0;
  let g1x1 = 0, g1x2 = 0, g1y1 = 0, g1y2 = 0;
  let g2x1 = 0, g2x2 = 0, g2y1 = 0, g2y2 = 0;

  // Two-Head Aerodynamic Oral Reservoir State (hikkoshi_attention.md §3.3-3.5)
  let openPool = 0.0;
  const aOpenHead = 1.0 - Math.exp(-1.0 / (0.0008 * wgSR));
  let Qo = 0.0;
  const Co = 2200.0;
  let ucPrev = 0.0, burstLp = 0.0, chiselMa1 = 0.0, chiselMa2 = 0.0;
  let emEnv = 0.0, carrySm = 0.0, tractVelTarget = 0.0, tractVel = 0.0;

  let totalIn = 0.0, totalEmerged = 0.0, totalRadiatedDC = 0.0;
  let tateMovedTotal = 0.0, nanameMovedTotal = 0.0, maxColSumErr = 0.0;

  const jSplitPhar = 10 + extraEpi, jSplitOral = 24 + extraEpi;
  const jFleshPh = 8 + extraEpi, jFleshOr = 20 + extraEpi, jWallPh = 5 + extraEpi;
  const oralStartJ = velJ + 1;

  let curF0Idx = -1, rowOff = 0, sharpTract = true, minOralBase = 1.0, dMinOral = 0.0, frameTv = 0.0;
  let f0Base = 0, df0 = 0, voBase = 0, dvo = 0, pLungBase = 0, dpLung = 0, velBase = 0, dvel = 0;
  let stopBase = 0, dstop = 0, sighBase = 0, dsigh = 0, cGateBase = 1.0, dcGate = 0.0, fJ = 27, cDel = 10;
  let aRBase = 0, daR = 0, lipGainBase = 0, dlipGain = 0;

  for (let i = 0; i < N; i++) {
    const fPos = i * frameStepInv;
    let f0Idx = fPos | 0;
    if (f0Idx >= n) f0Idx = n - 1;
    const frac = fPos - f0Idx;

    if (f0Idx !== curF0Idx) {
      curF0Idx = f0Idx;
      const f1Idx = f0Idx + 1 < n ? f0Idx + 1 : n - 1;
      rowOff = f0Idx * M_cur;
      const row1Off = f1Idx * M_cur;
      sharpTract = false;
      let min0 = 99.0, min1 = 99.0;
      for (let j = 0; j < M_cur; j++) {
        const a0 = AFlat[rowOff + j], a1 = AFlat[row1Off + j], diff = a1 - a0;
        dA[j] = diff;
        if (Math.abs(diff) > 0.10 * (a0 + a1) || a0 < 0.08 || a1 < 0.08) sharpTract = true;
        if (j >= oralStartJ) {
          if (a0 < min0) min0 = a0;
          if (a1 < min1) min1 = a1;
        }
      }
      minOralBase = min0;
      dMinOral = min1 - min0;
      let tvAcc = 0.0;
      for (let j = 0; j < M_cur - 1; j++) {
        const a0a = AFlat[rowOff + j], a0b = AFlat[rowOff + j + 1];
        const a1a = AFlat[row1Off + j], a1b = AFlat[row1Off + j + 1];
        const k0 = (a0a - a0b) / (a0a + a0b), dkj = ((a1a - a1b) / (a1a + a1b)) - k0;
        kBase[j] = k0;
        dk[j] = dkj;
        tvAcc += dkj < 0 ? -dkj : dkj;
      }
      frameTv = Math.min(1.0, tvAcc * 0.35);

      const lip0 = AFlat[rowOff + M_cur - 1] > 0.015 ? AFlat[rowOff + M_cur - 1] : 0.015;
      const lip1 = AFlat[row1Off + M_cur - 1] > 0.015 ? AFlat[row1Off + M_cur - 1] : 0.015;
      lipGainBase = Math.sqrt(lip0 / 3.0);
      dlipGain = Math.sqrt(lip1 / 3.0) - lipGainBase;
      const rLip0 = Math.sqrt(lip0 / Math.PI), rLip1 = Math.sqrt(lip1 / Math.PI);
      const fRad0 = Math.min(18000.0, 4020.0 / (rLip0 > 0.24 ? rLip0 : 0.24));
      const fRad1 = Math.min(18000.0, 4020.0 / (rLip1 > 0.24 ? rLip1 : 0.24));
      aRBase = Math.exp(twoPiOverWg * fRad0);
      daR = Math.exp(twoPiOverWg * fRad1) - aRBase;

      f0Base = f0_fr[f0Idx]; df0 = f0_fr[f1Idx] - f0Base;
      voBase = voSm[f0Idx]; dvo = voSm[f1Idx] - voBase;
      pLungBase = pLungSm[f0Idx]; dpLung = pLungSm[f1Idx] - pLungBase;
      velBase = velSm[f0Idx]; dvel = velSm[f1Idx] - velBase;
      stopBase = stopSm[f0Idx]; dstop = stopSm[f1Idx] - stopBase;
      sighBase = sighSm[f0Idx]; dsigh = sighSm[f1Idx] - sighBase;
      cGateBase = chiselGateSm ? chiselGateSm[f0Idx] : 1.0;
      dcGate = chiselGateSm ? (chiselGateSm[f1Idx] - cGateBase) : 0.0;
      fJ = fricJ_tr[f0Idx];
      cDel = chiselD_tr ? chiselD_tr[f0Idx] : 10;
    }

    let minOralA = minOralBase + dMinOral * frac;
    if (sharpTract || orificeVisc > 0.0) {
      minOralA = 99.0;
      for (let j = 0; j < M_cur; j++) {
        const aj = AFlat[rowOff + j] + dA[j] * frac;
        A[j] = aj;
        if (j >= oralStartJ && aj < minOralA) minOralA = aj;
      }
      if (sharpTract) {
        for (let j = 0; j < M_cur - 1; j++) k[j] = (A[j] - A[j + 1]) / (A[j] + A[j + 1]);
      } else {
        for (let j = 0; j < M_cur - 1; j++) k[j] = kBase[j] + dk[j] * frac;
      }
      if (orificeVisc > 0.0) {
        for (let j = pirJ + 1; j < M_cur - 1; j++) {
          const baseL = (j < jSplitPhar || j > jSplitOral) ? wallLoss : cheekLoss;
          const amin = A[j] < A[j + 1] ? A[j] : A[j + 1];
          secLoss[j] = amin < 0.75 ? (baseL * (1.0 - orificeVisc * (0.75 - amin) / (amin + 0.10))) : baseL;
        }
      }
    } else {
      A[pirJ] = AFlat[rowOff + pirJ] + dA[pirJ] * frac;
      A[pirJ + 1] = AFlat[rowOff + pirJ + 1] + dA[pirJ + 1] * frac;
      A[velJ] = AFlat[rowOff + velJ] + dA[velJ] * frac;
      A[velJ + 1] = AFlat[rowOff + velJ + 1] + dA[velJ + 1] * frac;
      A[sinJ] = AFlat[rowOff + sinJ] + dA[sinJ] * frac;
      A[sinJ + 1] = AFlat[rowOff + sinJ + 1] + dA[sinJ + 1] * frac;
      for (let j = 0; j < M_cur - 1; j++) k[j] = kBase[j] + dk[j] * frac;
    }
    tractVelTarget = frameTv;

    const f0I = f0Base + df0 * frac;
    const vRaw = voBase + dvo * frac;
    const v = vRaw < 0.0 ? 0.0 : (vRaw > 1.0 ? 1.0 : vRaw);
    const pLungRaw = pLungBase + dpLung * frac;
    const stopW = clamp01(stopBase + dstop * frac);
    const sgRaw = sighBase + dsigh * frac;
    const sg = sgRaw > 0.0 ? sgRaw : 0.0;
    const cGate = tsukinamiCarve ? clamp01(cGateBase + dcGate * frac) : 1.0;
    const velA = velBase + dvel * frac;
    const velPos = velA > 0.0 ? velA : 0.0;
    const velGate = velPos < 0.12 ? (velPos / 0.12) : 1.0;

    // Aerodynamic minimum constriction area Ac & dynamic jaw compliance
    const mute = Math.min(0.985, stopW * 0.96);
    const acArea = clamp01(((minOralA - 0.008) / 1.35) * (1.0 - mute));
    const jawClose = clamp01(1.0 - minOralA / 2.2);
    const consDeg = Math.max(stopW, clamp01(1.0 - minOralA / 0.65));
    const inActiveUtt = (pLungRaw > 0.08 || stopW > 0.15 || (acArea < 0.45 && pLungRaw > 0.03));
    const phEnv = inActiveUtt ? Math.max(pLungRaw, stopW * 0.82) : Math.max(0.0, pLungRaw - 0.02);

    const aR = aRBase + daR * frac, oneMinusAR = 1.0 - aR;
    const lipGain = (lipGainBase + dlipGain * frac) * (1.0 - 0.88 * mute);
    const pirDenomInv = 2.0 / (A[pirJ] + A[pirJ + 1] + pirMouth);
    const velDenomInv = 2.0 / (A[velJ] + A[velJ + 1] + velPos);
    const sinDenomInv = 2.0 / (A[sinJ] + A[sinJ + 1] + 0.18);
    const injJ = (fJ > pirJ && fJ < M_cur - 1) ? fJ : (M_cur - 3);
    const fwdFrac = cDel <= 12 ? 0.94 : 0.74;

    const epsNow = Number.isFinite(epsBase) ? epsBase * (1.0 + 2.2 * sg) : Infinity;
    const tempRelax = Number.isFinite(epsNow) ? (1.0 / (1.0 + 0.75 * epsNow)) : 1.0;
    const depth = Math.max(0.0, baseDepth * tempRelax - 0.36 * sg) * Math.sqrt(v);
    const hStrNow = Number.isFinite(epsNow)
      ? Math.min(0.92, hStrength / (1.0 + 1.5 * epsNow) + 0.22 / (1.0 + 40.0 * epsNow))
      : hStrength;

    const gGold = i * 0.618033988749895;
    const gBase = gGold - Math.floor(gGold);
    const colErr = attnTransport(K_FAN, gBase, epsNow, attnW, attnG);
    if (colErr > maxColSumErr) maxColSumErr = colErr;

    let sampleOut = 0.0;
    for (let sub = 0; sub < 2; sub++) {
      const step = (i << 1) + sub;
      const wn = rawNoise[step];
      tractVel += 0.008 * (tractVelTarget - tractVel);

      w1 += 0.00014 * (wn - w1);
      w2 += 0.00014 * (w1 - w2);
      nSm = 0.975 * nSm + 0.025 * (wn * wn);
      bLp1 = 0.84 * bLp1 + 0.16 * wn;
      bLp2 = 0.84 * bLp2 + 0.16 * bLp1;

      let xKaruku = wn, xClean = bLp2;
      if (tsukinamiCarve) {
        karukuSum += wn - karukuRing[kRingPtr];
        karukuRing[kRingPtr] = wn;
        kRingPtr = (kRingPtr + 1) & 511;
        xKaruku = wn - karukuSum * 0.001953125;
        karukuHist[kHistPtr] = xKaruku;

        ara1Sum += xKaruku - ara1Ring[araPtr];
        ara1Ring[araPtr] = xKaruku;
        const m1 = ara1Sum * 0.16666666666666666;
        ara2Sum += m1 - ara2Ring[araPtr];
        ara2Ring[araPtr] = m1;
        const xTilt = ara2Sum * 0.16666666666666666;
        araPtr = araPtr === 5 ? 0 : araPtr + 1;
        const consSharp = clamp01(cGate * (0.45 + 0.85 * consDeg));
        xClean = xKaruku - (1.0 - consSharp) * (xKaruku - xTilt);
      }

      const CoEff = Co * (1.0 - 0.45 * jawClose);
      const Po = Qo / CoEff;
      const pEff = useAero ? Math.max(0.0, phEnv - 0.92 * Po) : (phEnv * v);

      // Value v_n: lung air parcel (never zeroed by voicing v=0 in aero mode)
      const airGrain = pEff * (0.82 + 0.46 * nSm);
      totalIn += airGrain;

      // Subglottal trachea waveguide (SUB_M = 14) + acoustic pull on glottal period T0
      subRn[0] = airGrain * 0.06 + 0.80 * subL[0];
      for (let s = 0; s < SUB_M - 1; s++) {
        const wSub = 0.04 * (subR[s] - subL[s + 1]);
        subRn[s + 1] = (subR[s] + wSub) * 0.996;
        subLn[s] = (subL[s + 1] + wSub) * 0.996;
      }

      l0Sm = 0.92 * l0Sm + 0.08 * L[0];
      if (cycleRem <= 0.0) {
        jitState = 0.84 * jitState + 0.16 * wn;
        let acousticPull = (subR[SUB_M - 1] - 0.18 * l0Sm) * 0.0026;
        if (acousticPull > 0.0055) acousticPull = 0.0055;
        else if (acousticPull < -0.0055) acousticPull = -0.0055;
        const f0Eff = Math.max(70.0, f0I * (1.0 + 0.12 * w2 + 0.0012 * jitState + acousticPull));
        curT0 = Math.max(80.0, Math.min(1800.0, wgSR / f0Eff));
        invCurT0 = 1.0 / curT0;
        if (tsukinamiCarve) {
          aDoor = Math.exp(-13.5 * invCurT0);
          const stepT = curT0 * invKubN;
          for (let q = 1; q < kubN; q++) {
            const d = stepT * q, k0 = d | 0, fr = d - k0;
            kubK[q] = k0; kubW0[q] = 0.5 * (1.0 - fr); kubW2[q] = 0.5 * fr;
          }
        }
        cycleRem += curT0;
      }

      let u = 1.0 - cycleRem * invCurT0;
      if (u < 0.0) u = 0.0; else if (u > 1.0) u = 1.0;
      cycleRem -= 1.0;

      // Two-Head Mass-Conserving Split: Glottal Head G (depth) + Open-Glottis Head O (1 - depth) === 1
      const amtOpen = airGrain * (1.0 - depth);
      const amtGlot = airGrain * depth;

      let openFlow = 0.0;
      if (useAero) {
        openPool += amtOpen;
        openFlow = openPool * aOpenHead;
        openPool -= openFlow;
      } else {
        const pos = pipePtr + curT0, i0 = pos | 0, fr = pos - i0;
        glotPipe[i0 & 4095] += amtOpen * (1.0 - fr);
        glotPipe[(i0 + 1) & 4095] += amtOpen * fr;
      }

      const uFast = u * (1.42 - 0.42 * u);
      const uPart = 0.05 + uSpanNow * Math.sqrt(u) * (0.87 + 0.13 * uFast);
      for (let m = 0; m < K_FAN; m++) {
        const gm = attnG[m];
        const bellU = uPart + spanNow * Math.sqrt(gm) * (0.86 + 0.14 * gm);
        const pos = pipePtr + (1.0 + bellU - u) * curT0, i0 = pos | 0, fr = pos - i0;
        const subAmt = amtGlot * attnW[m];
        glotPipe[i0 & 4095] += subAmt * (1.0 - fr);
        glotPipe[(i0 + 1) & 4095] += subAmt * fr;
      }

      // Emerge + Yoko / Tate / Naname Markov Re-Transport
      let emerged = glotPipe[pipePtr];
      glotPipe[pipePtr] = 0.0;
      emEnv = 0.96 * emEnv + 0.04 * emerged;

      if (hStrNow > 0.0 && emerged > 0.0) {
        const consNow = Math.min(1.0, Math.max(consDeg * 0.9, tractVel, sg * 0.55));
        const sinT = hMode === "naname" ? (1.0 - consNow) : 1.0;
        const cosT = hMode === "naname" ? consNow : 0.0;
        const dynRoof = emEnv * (0.85 + 0.55 * hRoofBase) + 0.08;
        const spike = emerged > dynRoof ? (emerged - dynRoof) * (0.75 * hStrNow) : 0.0;
        const targetCarry = (hMode === "naname" ? (0.12 + 0.40 * sinT) : 0.48) * hStrNow * (0.25 + 0.75 * v);
        carrySm += 0.003 * (targetCarry - carrySm);
        const moveUp = Math.min(emerged * 0.72, spike + (emerged - spike) * carrySm);
        if (moveUp > 0.0) {
          emerged -= moveUp;
          if (hMode === "naname" && cosT > 0.05) {
            const mVert = moveUp * sinT, mDiag = moveUp - mVert;
            const vPos = pipePtr + curT0, vi0 = vPos | 0, vfr = vPos - vi0;
            glotPipe[vi0 & 4095] += mVert * (1.0 - vfr);
            glotPipe[(vi0 + 1) & 4095] += mVert * vfr;
            const dPos = pipePtr + curT0 * (0.28 + 0.22 * sinT), di0 = dPos | 0, dfr = dPos - di0;
            glotPipe[di0 & 4095] += mDiag * (1.0 - dfr);
            glotPipe[(di0 + 1) & 4095] += mDiag * dfr;
            tateMovedTotal += mVert;
            nanameMovedTotal += mDiag;
          } else {
            const vPos = pipePtr + curT0, vi0 = vPos | 0, vfr = vPos - vi0;
            glotPipe[vi0 & 4095] += moveUp * (1.0 - vfr);
            glotPipe[(vi0 + 1) & 4095] += moveUp * vfr;
            tateMovedTotal += moveUp;
          }
        }
      }
      pipePtr = (pipePtr + 1) & 4095;
      totalEmerged += emerged;

      // Tsukinami Mass-Conserving 1-Grain ("芋判") Transport Convolution (sum(grainMass) === 1.0)
      let emergedUse = emerged;
      if (tsukinamiCarve) {
        if (emerged > 0.0) {
          for (let m = 0; m < mLen; m++) {
            grainPipe[(grainPtr + (m << 2)) & 255] += emerged * grainMass[m];
          }
        }
        emergedUse = grainPipe[grainPtr];
        grainPipe[grainPtr] = 0.0;
        grainPtr = (grainPtr + 1) & 255;
      }

      // Oral Reservoir Qo discharge -> Bernoulli flow Uc/Un -> natural burst & Reynolds time-domain chisel
      let aeroTurbDrive = 0.0;
      if (useAero) {
        Qo += emergedUse + openFlow;
        const PoNow = Qo / CoEff;
        const sqrtP = Math.sqrt(PoNow + 1e-6);
        const anClamped = velGate > 0.15 ? velGate * 0.45 : (velGate * 0.42 * acArea);
        const gOral = Math.min(0.48, 0.26 * acArea * sqrtP);
        const gNasal = Math.min(0.36, 0.22 * anClamped * sqrtP);
        const Uc = Qo * gOral, Un = Qo * gNasal;
        Qo -= (Uc + Un);
        totalRadiatedDC += (Uc + Un);

        const dUc = Uc - ucPrev;
        ucPrev = Uc;
        burstLp = 0.72 * burstLp + 0.28 * (dUc > 0.0 ? dUc : 0.0);

        const jetVel = Uc / (acArea + 0.022);
        const Re = Uc / Math.sqrt(acArea + 0.004);
        if (tsukinamiCarve) {
          if (cGate > 0.001 && (acArea < 0.32 || burstLp > 0.002)) {
            const p1 = karukuHist[(kHistPtr - cDel) & 127];
            const p2 = karukuHist[(kHistPtr - (cDel << 1)) & 127];
            const carved = (xKaruku - p1) - 0.42 * (p1 - p2);
            chiselMa1 = 0.48 * carved + 0.52 * chiselMa1;
            chiselMa2 = 0.46 * chiselMa1 + 0.54 * chiselMa2;
            if (acArea < 0.32) {
              const reGate = 1.0 / (1.0 + Math.exp(-(Re - 0.82) * 3.2));
              const rawTurb = 0.00078 * jetVel * jetVel * reGate;
              const turbAmp = rawTurb / (1.0 + rawTurb / 0.50);
              aeroTurbDrive = cGate * (turbAmp * chiselMa2 + Math.min(0.28, burstLp * 1.35) * chiselMa1);
            } else {
              aeroTurbDrive = cGate * Math.min(0.26, burstLp * 1.45) * chiselMa1;
            }
          }
        } else if (acArea < 0.32) {
          const reGate = 1.0 / (1.0 + Math.exp(-(Re - 0.82) * 3.2));
          const prevIdx = step >= cDel ? step - cDel : 0;
          const carved = wn - rawNoise[prevIdx];
          chiselMa1 = 0.46 * carved + 0.54 * chiselMa1;
          chiselMa2 = 0.46 * chiselMa1 + 0.54 * chiselMa2;
          const rawTurb = 0.00078 * jetVel * jetVel * reGate;
          const turbAmp = rawTurb / (1.0 + rawTurb / 0.50);
          aeroTurbDrive = turbAmp * chiselMa2 + Math.min(0.28, burstLp * 1.35) * chiselMa1;
        } else if (burstLp > 0.002) {
          const prevIdx = step >= cDel ? step - cDel : 0;
          const carved = wn - rawNoise[prevIdx];
          chiselMa1 = 0.50 * carved + 0.50 * chiselMa1;
          aeroTurbDrive = Math.min(0.26, burstLp * 1.45) * chiselMa1;
        }
      }
      if (tsukinamiCarve) kHistPtr = (kHistPtr + 1) & 127;

      gSm1 += aGlotSm * (emergedUse - gSm1);
      gSm2 += aGlotSm * (gSm1 - gSm2);
      gSm3 += aGlotSm * (gSm2 - gSm3);
      let uGlot = gSm3;

      if (tsukinamiCarve) {
        // Kusanagi 2-lip soft-closing Bernoulli mucosal door + bipolar 1-grain DNA + N=6 kubire_n subtractive comb
        doorLp1 = (1.0 - aDoor) * emergedUse + aDoor * doorLp1;
        doorLp2 = (1.0 - aDoor) * doorLp1 + aDoor * doorLp2;
        const uLo = doorLp1 * 1.08, uUp = doorLp2 * 1.56, dLip = uUp - uLo;
        const neck = 0.5 * (uUp + uLo - Math.sqrt(dLip * dLip + 1e-5));
        const knee = 0.062 * emEnv + 0.008;
        const uDoor = neck > 0.0 ? (neck * (neck / (neck + knee))) : 0.0;
        const uLip = (1.0 - doorAmt) * gSm3 + doorAmt * uDoor;

        let gEdge = 0.0;
        const uOpen = u * 1.55;
        if (uOpen < 1.0 && gLen > 1) {
          const gPos = uOpen * (gLen - 1), gi = gPos | 0;
          gEdge = grainAc[gi] + (grainAc[gi + 1 < gLen ? gi + 1 : gi] - grainAc[gi]) * (gPos - gi);
        }
        const uWithGrain = uLip + (0.21 * grainGain) * emEnv * v * tempRelax * (1.0 - 0.78 * sg) * gEdge;

        const acIn = uWithGrain - kubDc;
        kubDc += 0.0035 * acIn;
        let acKub = acIn;
        const gKub = kubireGBase * v * tempRelax * (1.0 - 0.88 * sg) * (1.0 - 0.60 * consDeg);
        if (gKub > 1e-4) {
          let accK = 0.0;
          for (let q = 1; q < kubN; q++) {
            const i0 = (kubPtr - kubK[q]) & 4095, i1 = (i0 - 1) & 4095, i2 = (i0 - 2) & 4095;
            accK += kubW0[q] * kubireRing[i0] + 0.5 * kubireRing[i1] + kubW2[q] * kubireRing[i2];
          }
          acKub = acIn - gKub * accK;
          if (acKub > 3.5) acKub = 3.5; else if (acKub < -3.5) acKub = -3.5;
        }
        kubireRing[kubPtr] = acKub;
        kubPtr = (kubPtr + 1) & 4095;
        uGlot = kubDc + acKub * (1.0 - 0.36 * gKub);
      }

      const whisperScale = Number.isFinite(epsBase) ? (0.4 + Math.min(3.2, epsNow * 4.5)) : 1.0;
      const epsBreath = Number.isFinite(epsBase) ? Math.min(0.65, epsNow * 0.75) : 0.0;
      const breathCarrier = tsukinamiCarve ? (0.72 * xClean + 0.28 * bLp2) : bLp2;
      const whisper = breathCarrier * ((0.016 + 0.070 * sg) * whisperScale + epsBreath) * (uGlot + 0.16 * phEnv * (sg + epsBreath) + (useAero ? openFlow * 0.22 * sg : 0.0));
      let pLoad = L[0] * 0.07;
      if (pLoad > 0.45) pLoad = 0.45; else if (pLoad < -0.45) pLoad = -0.45;
      let srcFlow = (uGlot + whisper) * (1.0 - 0.07 * pLoad);

      if (chestBody > 0.0) {
        bodyLow += bodyAlpha * (srcFlow - bodyLow);
        srcFlow += chestBody * v * (1.0 - 0.45 * stopW) * bodyLow;
      }

      {
        const y0 = g0b0 * (srcFlow - g0y2) + g0b1 * (g0x1 - g0y1) + g0x2; g0x2 = g0x1; g0x1 = srcFlow; g0y2 = g0y1; g0y1 = y0;
        const y1 = g1b0 * (y0 - g1y2) + g1b1 * (g1x1 - g1y1) + g1x2; g1x2 = g1x1; g1x1 = y0; g1y2 = g1y1; g1y1 = y1;
        const y2 = g2b0 * (y1 - g2y2) + g2b1 * (g2x1 - g2y1) + g2x2; g2x2 = g2x1; g2x1 = y1; g2y2 = g2y1; g2y1 = y2;
        srcFlow = y2;
      }

      const openRatio = uGlot * 0.9 < 1.2 ? uGlot * 0.9 : 1.2;
      const rg = 0.942 - 0.14 * v * openRatio;
      const kGlot = 0.07 * v * openRatio;
      Rn[0] = srcFlow * 0.88 + rg * L[0] + kGlot * subR[SUB_M - 1];
      subLn[SUB_M - 1] = -rg * subR[SUB_M - 1] + kGlot * L[0];

      // 4-Branch Kelly-Lochbaum Vocal Tract (Carbon's anatomical geometry!)
      for (let j = 0; j < pirJ; j++) {
        const wS = k[j] * (R[j] - L[j + 1]);
        Rn[j + 1] = (R[j] + wS) * epiLoss; Ln[j] = (L[j + 1] + wS) * epiLoss;
      }
      {
        const pa = R[pirJ], pb = L[pirJ + 1], pc = pirRing[pirIdx];
        const PJ = (A[pirJ] * pa + A[pirJ + 1] * pb + pirMouth * pc) * pirDenomInv;
        Ln[pirJ] = (PJ - pa) * wallLoss; Rn[pirJ + 1] = (PJ - pb) * wallLoss;
        pirRing[pirIdx] = (PJ - pc) * pirRoundGain;
        pirIdx++; if (pirIdx === pirDelayLen) pirIdx = 0;
      }
      if (orificeVisc > 0.0) {
        for (let j = pirJ + 1; j < velJ; j++) {
          const wS = k[j] * (R[j] - L[j + 1]), sL = secLoss[j];
          Rn[j + 1] = (R[j] + wS) * sL; Ln[j] = (L[j + 1] + wS) * sL;
        }
      } else {
        for (let j = pirJ + 1; j < velJ; j++) {
          const wS = k[j] * (R[j] - L[j + 1]), sL = j < jSplitPhar ? wallLoss : cheekLoss;
          Rn[j + 1] = (R[j] + wS) * sL; Ln[j] = (L[j + 1] + wS) * sL;
        }
      }
      {
        const pa = R[velJ], pb = L[velJ + 1], pc = nL[0];
        const PJ = (A[velJ] * pa + A[velJ + 1] * pb + velPos * pc) * velDenomInv;
        Ln[velJ] = (PJ - pa) * cheekLoss; Rn[velJ + 1] = (PJ - pb) * cheekLoss;
        nRn[0] = velGate * (PJ - pc) * nasalLoss;
      }
      if (!sinOnNasal) {
        const pa = R[sinJ], pb = L[sinJ + 1], pc = sinRing[sinIdx];
        const PJ = (A[sinJ] * pa + A[sinJ + 1] * pb + 0.18 * pc) * sinDenomInv;
        Ln[sinJ] = (PJ - pa) * cheekLoss; Rn[sinJ + 1] = (PJ - pb) * cheekLoss;
        sinRing[sinIdx] = (PJ - pc) * sinRoundGain;
        sinIdx++; if (sinIdx === sinDelayLen) sinIdx = 0;
      } else {
        const wS = k[sinJ] * (R[sinJ] - L[sinJ + 1]);
        Rn[sinJ + 1] = (R[sinJ] + wS) * cheekLoss; Ln[sinJ] = (L[sinJ + 1] + wS) * cheekLoss;
      }
      if (orificeVisc > 0.0) {
        for (let j = sinJ + 1; j < M_cur - 1; j++) {
          const wS = k[j] * (R[j] - L[j + 1]), sL = secLoss[j];
          Rn[j + 1] = (R[j] + wS) * sL; Ln[j] = (L[j + 1] + wS) * sL;
        }
      } else {
        for (let j = sinJ + 1; j < M_cur - 1; j++) {
          const wS = k[j] * (R[j] - L[j + 1]), sL = j <= jSplitOral ? cheekLoss : wallLoss;
          Rn[j + 1] = (R[j] + wS) * sL; Ln[j] = (L[j + 1] + wS) * sL;
        }
      }

      if (aeroTurbDrive !== 0.0) {
        Rn[injJ + 1] += fwdFrac * aeroTurbDrive;
        Ln[injJ] -= (1.0 - fwdFrac) * aeroTurbDrive;
      }

      let pRadNos = 0.0;
      if (velGate > 0.0) nasalWake = 2800;
      if (nasalWake > 0) {
        nasalWake--;
        if (sinOnNasal) {
          for (let q = 0; q < 6; q++) {
            const wnN = NASAL_K[q] * (nR[q] - nL[q + 1]);
            nRn[q + 1] = (nR[q] + wnN) * nasalLoss; nLn[q] = (nL[q + 1] + wnN) * nasalLoss;
          }
          {
            const pa = nR[6], pb = nL[7], pc = sinRing[sinIdx];
            const PJ = (NASAL_A[6] * pa + NASAL_A[7] * pb + 0.18 * pc) * NASAL_J6_INV;
            nLn[6] = (PJ - pa) * nasalLoss; nRn[7] = (PJ - pb) * nasalLoss;
            sinRing[sinIdx] = (PJ - pc) * sinRoundGain;
            sinIdx++; if (sinIdx === sinDelayLen) sinIdx = 0;
          }
          for (let q = 7; q < MN - 1; q++) {
            const wnN = NASAL_K[q] * (nR[q] - nL[q + 1]);
            nRn[q + 1] = (nR[q] + wnN) * nasalLoss; nLn[q] = (nL[q + 1] + wnN) * nasalLoss;
          }
        } else {
          for (let q = 0; q < MN - 1; q++) {
            const wnN = NASAL_K[q] * (nR[q] - nL[q + 1]);
            nRn[q + 1] = (nR[q] + wnN) * nasalLoss; nLn[q] = (nL[q + 1] + wnN) * nasalLoss;
          }
        }
        const nInc = nR[MN - 1];
        radNosState = oneMinusANos * nInc + A_NOS_CONST * radNosState;
        const nRefl = -0.988 * radNosState;
        nLn[MN - 1] = nRefl;
        pRadNos = (nInc + nRefl) * NOS_RAD_GAIN;
        const r1 = nR, l1 = nL; nR = nRn; nRn = r1; nL = nLn; nLn = l1;
      }

      const pInc = R[M_cur - 1];
      radLipState = oneMinusAR * pInc + aR * radLipState;
      const pRefl = -0.990 * radLipState;
      Ln[M_cur - 1] = pRefl;
      const pRadLip = (pInc + pRefl) * lipGain;

      if (fleshYield > 0.0) {
        const pPh = 0.5 * (R[jFleshPh] + L[jFleshPh]), pOr = 0.5 * (R[jFleshOr] + L[jFleshOr]);
        fleshPhar = 0.074 * pPh + 0.926 * fleshPhar; fleshSubPh = 0.025 * pPh + 0.975 * fleshSubPh;
        fleshOral = 0.074 * pOr + 0.926 * fleshOral; fleshSubOr = 0.025 * pOr + 0.975 * fleshSubOr;
        const dPh = fleshYield * (fleshPhar - fleshSubPh), dOr = fleshYield * (fleshOral - fleshSubOr);
        Rn[jFleshPh] -= dPh; Ln[jFleshPh] -= dPh;
        Rn[jFleshOr] -= dOr; Ln[jFleshOr] -= dOr;
      }

      const pPhar = 0.5 * (R[jWallPh] + L[jWallPh]);
      wallLp1 += 0.028 * (pPhar - wallLp1);
      wallLp2 += 0.028 * (wallLp1 - wallLp2);
      let pThx = 0.0;
      if (thoraxRad > 0.0) {
        const u2 = uGlot * uGlot;
        thxDc += 0.008 * (u2 - thxDc);
        const thxY0 = thxGain * (v * v * (u2 - thxDc)) + thxA1 * thxY1 + thxA2 * thxY2;
        thxY2 = thxY1; thxY1 = thxY0;
        pThx = thoraxRad * thxY0;
      }
      const pWall = (stopW * 0.048 * v + neckRad * (1.0 - stopW) * v * v) * wallLp2 + pThx;

      const tsR = subR, tsL = subL; subR = subRn; subRn = tsR; subL = subLn; subLn = tsL;
      const r0 = R, l0 = L; R = Rn; Rn = r0; L = Ln; Ln = l0;

      const pTot = pRadLip + pRadNos + pWall;
      viscLp1 = viscAlpha * pTot + oneMinusVisc * viscLp1;
      viscLp2 = viscAlpha * viscLp1 + oneMinusVisc * viscLp2;
      sampleOut += 0.5 * viscLp2;
    }

    rawOut[i] = sampleOut;
  }

  let pipeLeft = 0.0, grainLeft = 0.0;
  for (let p = 0; p < PIPE_N; p++) pipeLeft += glotPipe[p];
  if (tsukinamiCarve) for (let g = 0; g < grainPipe.length; g++) grainLeft += grainPipe[g];
  const totalAccounted = useAero ? (totalRadiatedDC + pipeLeft + grainLeft + openPool + Qo) : (totalEmerged + pipeLeft);
  const conservationErr = Math.abs(totalIn - totalAccounted);
  const hikkoshiStats = {
    totalIn,
    totalOut: totalAccounted,
    totalRadiatedDC,
    pipeLeft,
    grainPipeLeft: grainLeft,
    openPoolLeft: openPool,
    oralReservoirEnd: Qo,
    conservationErr,
    ledgerRelErr: conservationErr / Math.max(1e-12, totalIn),
    maxColSumErr,
    tateMoved: tateMovedTotal,
    nanameMoved: nanameMovedTotal,
    tsukinamiCarve,
  };
  return { rngAfter: rngA, hikkoshiStats };
}

// Tsukinami `_ap_cascade` (carve.py): 20-stage unity-gain biquad allpass cascade with arakezuri-drifting poles
function runTsukinamiDriftingAllpass(rawOut, seedVal, driftAmt = 0.085) {
  const N = rawOut.length;
  if (N === 0) return;
  const nSec = 20, lo = 240.0, hi = 5600.0, bw = 240.0, H = 32;
  const nb = (N >> 5) + 2;
  const r = Math.exp((-Math.PI * bw) / SR), a2 = r * r;
  const rng = makeRng((seedVal | 0) + 8101);
  const smBlocks = Math.max(1, Math.round((0.075 * SR) / H));
  const a1Rows = new Array(nSec);
  for (let s = 0; s < nSec; s++) {
    const a1Row = new Float64Array(nb);
    const uFreq = (s + 0.18 + 0.64 * rng.random()) / nSec;
    const fc = lo * Math.pow(hi / lo, uFreq);
    if (driftAmt > 0.0) {
      const wRaw = new Float64Array(nb);
      for (let b = 0; b < nb; b++) wRaw[b] = rng.uniform(-1.0, 1.0);
      const wSm = tsukiArakezuri(wRaw, smBlocks, 2);
      let pk = 0.0;
      for (let b = 0; b < nb; b++) { const av = Math.abs(wSm[b]); if (av > pk) pk = av; }
      const sc = driftAmt / (pk || 1.0);
      for (let b = 0; b < nb; b++) a1Row[b] = -2.0 * r * Math.cos((2.0 * Math.PI * fc * (1.0 + sc * wSm[b])) / SR);
    } else {
      a1Row.fill(-2.0 * r * Math.cos((2.0 * Math.PI * fc) / SR));
    }
    a1Rows[s] = a1Row;
  }
  for (let grp = 0; grp < 5; grp++) {
    const r0 = a1Rows[grp * 4], r1 = a1Rows[grp * 4 + 1], r2 = a1Rows[grp * 4 + 2], r3 = a1Rows[grp * 4 + 3];
    let x10 = 0.0, x20 = 0.0, y10 = 0.0, y20 = 0.0;
    let x11 = 0.0, x21 = 0.0, y11 = 0.0, y21 = 0.0;
    let x12 = 0.0, x22 = 0.0, y12 = 0.0, y22 = 0.0;
    let x13 = 0.0, x23 = 0.0, y13 = 0.0, y23 = 0.0;
    for (let i = 0; i < N; i++) {
      const b = i >> 5;
      const v0 = rawOut[i];
      const o0 = a2 * (v0 - y20) + r0[b] * (x10 - y10) + x20;
      x20 = x10; x10 = v0; y20 = y10; y10 = o0;
      const o1 = a2 * (o0 - y21) + r1[b] * (x11 - y11) + x21;
      x21 = x11; x11 = o0; y21 = y11; y11 = o1;
      const o2 = a2 * (o1 - y22) + r2[b] * (x12 - y12) + x22;
      x22 = x12; x12 = o1; y22 = y12; y12 = o2;
      const o3 = a2 * (o2 - y23) + r3[b] * (x13 - y13) + x23;
      x23 = x13; x13 = o2; y23 = y13; y13 = o3;
      rawOut[i] = o3;
    }
  }
}

export function synthKuda(text, opts = {}) {
  const merged = Object.assign({}, CANONICAL_OPTS, resolveKudaPreset(opts.preset), opts);
  const srOut = merged.srOut;
  const sc = merged._score || buildScore(text, merged);
  const n = sc.n, M_cur = sc.M_cur, N = Math.max(1, Math.trunc(n * sc.fpz * SR));

  const AFlat = new Float64Array(n * M_cur);
  for (let t = 0; t < n; t++) AFlat.set(sc.A_tr[t], t * M_cur);

  const rawOut = new Float32Array(N);
  let rngAfter = 0, hikkoshiStats = null;
  if (merged.hikkoshiEngine) {
    const hRes = runHikkoshiWaveguideLoop(sc, AFlat, merged, rawOut);
    rngAfter = hRes.rngAfter;
    hikkoshiStats = hRes.hikkoshiStats;
  } else {
    const cfg = Float64Array.of(
      merged.seed, merged.asp, merged.aspMid, merged.returnTimeScale,
      merged.wallLoss, merged.cheekLoss, merged.epiLoss, merged.rgClosed, merged.rgOpenDrop, merged.oqFloor,
      merged.jitterScale, merged.viscAlpha, merged.fleshYield, merged.neckRad,
      merged.syncAsp ? 1.0 : 0.0, merged.sinOnNasal ? 1.0 : 0.0, merged.mpLen,
      merged.mucosalRing ? 1.0 : 0.0, merged.mucosalDirect, merged.mucosalDrive, merged.mucosalFb,
      merged.mucosalCutoffHz, merged.mucosalOctave, merged.mucosalThird, merged.mucosalAttackMs,
      merged.chestBody, merged.voiceAttackMs, merged.orificeVisc, merged.mucosalDetune,
      merged.thoraxRad, merged.fluteMode, merged.fluteBias, merged.fluteChiff, merged.woodPole,
      merged.softHandoff ? 1.0 : 0.0,
    );
    rngAfter = runWaveguideLoop(sc, AFlat, cfg, getClosureLut(merged.bernS * merged.closureSharpness), rawOut);
  }
  const stats = new Float64Array(2);
  if (merged.tsukinamiCarve) {
    let dcX = 0.0, dcY = 0.0;
    for (let i = 0; i < N; i++) {
      const x = rawOut[i], y = x - dcX + 0.996 * dcY;
      dcX = x; dcY = y; rawOut[i] = y;
    }
    if ((merged.tsukinamiApDrift ?? 0.0) >= 0.0) {
      runTsukinamiDriftingAllpass(rawOut, merged.seed, merged.tsukinamiApDrift ?? 0.085);
    }
    if (merged.agcDepth > 0.0) {
      const rmsArr = computeSlidingRms(rawOut, Math.trunc(0.052 * SR));
      const vRmsList = [];
      for (let t = 0; t < n; t++) {
        if (sc.voicedBool[t] && sc.sighSm[t] < 0.2) vRmsList.push(rmsArr[Math.min(N - 1, Math.trunc((t + 0.5) * sc.fpz * SR))]);
      }
      vRmsList.sort((a, b) => a - b);
      const refRms = vRmsList.length ? vRmsList[Math.floor(vRmsList.length * 0.60)] : 0.1;
      applyAgcGain(rawOut, rmsArr, sc.voSm, sc.fricSm, sc.sighSm, n, 1.0 / (sc.fpz * SR), refRms, merged.agcDepth, stats);
    } else {
      let pk = 0.0, sq = 0.0;
      for (let i = 0; i < N; i++) {
        const y = rawOut[i], a = Math.abs(y);
        if (a > pk) pk = a;
        sq += y * y;
      }
      stats[0] = pk; stats[1] = sq;
    }
  } else if (merged.clearArtic) {
    let dcX = 0.0, dcY = 0.0, pk = 0.0, sq = 0.0;
    for (let i = 0; i < N; i++) {
      const x = rawOut[i], y = x - dcX + 0.996 * dcY;
      dcX = x; dcY = y; rawOut[i] = y;
      const a = Math.abs(y);
      if (a > pk) pk = a;
      sq += y * y;
    }
    stats[0] = pk; stats[1] = sq;
  } else {
    for (let grp = 0; grp < 5; grp++) runAllpassGroup4(rawOut, AP_B0, AP_B1, grp * 4, grp === 0);
    const rmsArr = computeSlidingRms(rawOut, Math.trunc(0.065 * SR));
    const vRmsList = [];
    for (let t = 0; t < n; t++) {
      if (sc.voicedBool[t] && sc.sighSm[t] < 0.2) vRmsList.push(rmsArr[Math.min(N - 1, Math.trunc((t + 0.5) * sc.fpz * SR))]);
    }
    vRmsList.sort((a, b) => a - b);
    const refRms = vRmsList.length ? vRmsList[Math.floor(vRmsList.length * 0.65)] : 0.1;
    applyAgcGain(rawOut, rmsArr, sc.voSm, sc.fricSm, sc.sighSm, n, 1.0 / (sc.fpz * SR), refRms, merged.agcDepth, stats);
  }
  const pk = stats[0], rawRms = Math.sqrt(stats[1] / N);
  const gNorm = pk > 1e-9 ? Math.min(0.85 / pk, 0.082 / Math.max(1e-6, rawRms)) : 0.0;
  const out44 = applyNormAndRoom(rawOut, gNorm, merged.roomScale, Math.min(Math.trunc(0.15 * SR), Math.floor(N / 4)), rngAfter);
  const samples = srOut !== SR ? resampleLinear(srOut < SR ? applyAntiAliasLpf(out44, SR, srOut * 0.46) : out44, N, srOut) : out44;

  return { samples, sr: srOut, wav: encodeWav(samples, srOut), sc, hikkoshiStats };
}

export function synthKudaStream(text, opts = {}) {
  return (function* () {
    const raw = String(text || "").trim();
    if (!raw) return;
    const clauses = [];
    for (const p of raw.split(/(?<=[。！？!?\n]+)/).map((s) => s.trim()).filter(Boolean)) {
      if (p.length <= 28) clauses.push(p);
      else {
        let acc = "";
        for (const seg of p.split(/(?<=[、，,])/).map((x) => x.trim()).filter(Boolean)) {
          if (acc.length + seg.length > 26 && acc.length >= 6) { clauses.push(acc); acc = seg; }
          else acc += seg;
        }
        if (acc) clauses.push(acc);
      }
    }
    const baseSeed = opts.seed ?? 2024;
    let lungState = opts.initialLung ?? 0.94;
    for (let i = 0; i < clauses.length; i++) {
      const clauseText = clauses[i];
      const res = synthKuda(clauseText, Object.assign({}, opts, { seed: baseSeed + i * 1009, initialLung: lungState }));
      lungState = Math.min(0.95, (res.sc?.finalLung ?? 0.72) + (/[。！？!?]$/.test(clauseText) ? 0.34 : 0.22));
      yield { index: i, total: clauses.length, text: clauseText, samples: res.samples, sr: res.sr, wav: res.wav, lungAfter: lungState, isLast: i === clauses.length - 1 };
    }
  })();
}

export function warmKuda() {
  if (warmKuda._done) return;
  warmKuda._done = true;
  for (const wp of ["Carbon", "Neon", "Hikkoshi", "Tsukinami"]) {
    const baseSc = buildScore("しゃん", Object.assign({}, CANONICAL_OPTS, KUDA_PRESETS[wp]));
    const len = Math.min(baseSc.n, 16), step = Math.max(1, Math.floor(baseSc.n / len));
    const idxAt = (k) => Math.min(baseSc.n - 1, k * step);
    const pick = (Ctor, arr) => { const o = new Ctor(len); for (let k = 0; k < len; k++) o[k] = arr[idxAt(k)]; return o; };
    const subA = Array.from({ length: len }, (_, k) => baseSc.A_tr[idxAt(k)]);
    const miniSc = {
      n: len, fpz: baseSc.fpz, M_cur: baseSc.M_cur, epiLen: baseSc.epiLen,
      pirJ: baseSc.pirJ, velJ: baseSc.velJ, sinJ: baseSc.sinJ, A_tr: subA,
      velSm: pick(Float64Array, baseSc.velSm), voSm: pick(Float64Array, baseSc.voSm), rdSm: pick(Float64Array, baseSc.rdSm),
      chinkSm: pick(Float64Array, baseSc.chinkSm), pLungSm: pick(Float64Array, baseSc.pLungSm), fricSm: pick(Float64Array, baseSc.fricSm),
      sibAlvFricSm: pick(Float64Array, baseSc.sibAlvFricSm), sibPalFricSm: pick(Float64Array, baseSc.sibPalFricSm),
      broadFricSm: pick(Float64Array, baseSc.broadFricSm), glotFricSm: pick(Float64Array, baseSc.glotFricSm),
      burstSm: pick(Float64Array, baseSc.burstSm), labPopSm: pick(Float64Array, baseSc.labPopSm),
      fricJ_tr: pick(Int32Array, baseSc.fricJ_tr), chiselD_tr: pick(Int32Array, baseSc.chiselD_tr),
      chiselGateSm: pick(Float64Array, baseSc.chiselGateSm),
      stopSm: pick(Float64Array, baseSc.stopSm), sighSm: pick(Float64Array, baseSc.sighSm),
      f0_fr: pick(Float64Array, baseSc.f0_fr), voicedBool: pick(Uint8Array, baseSc.voicedBool), events: baseSc.events,
    };
    for (let r = 0; r < 2; r++) synthKuda("しゃん", { preset: wp, srOut: 24000, _score: miniSc });
  }
}

// CLI entrypoint (zero static imports; stripped automatically when bundling player.html)
if (typeof process !== "undefined" && process.versions?.node && process.argv?.[1] && import.meta?.url) {
  const [{ fileURLToPath }, pathMod] = await Promise.all([import("node:url"), import("node:path")]);
  let isMain = false;
  try {
    const fsSync = await import("node:fs");
    isMain = fsSync.realpathSync(fileURLToPath(import.meta.url)) === fsSync.realpathSync(pathMod.resolve(process.argv[1]));
  } catch {
    isMain = fileURLToPath(import.meta.url) === pathMod.resolve(process.argv[1]);
  }
  if (isMain) {
    const fs = await import("node:fs");
    const args = process.argv.slice(2);
    let outPath = "out.wav", preset = "Carbon", srOut = 24000, seed = 2024, f0Base, hikkoshiEps, hikkoshiTate, hikkoshiMode;
    const texts = [];
    const needVal = (i, flag) => { if (i + 1 >= args.length) { console.error("Missing value for " + flag); process.exit(1); } return args[i + 1]; };
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === "-o" || a === "--out") outPath = needVal(i++, a);
      else if (a === "-p" || a === "--preset") {
        preset = needVal(i++, a);
        if (!Object.prototype.hasOwnProperty.call(KUDA_PRESETS, preset) && !Object.prototype.hasOwnProperty.call(KUDA_PRESET_LEGACY, preset)) {
          console.error(`Unknown preset: ${preset} (expected: ${Object.keys(KUDA_PRESETS).join(", ")}; legacy: ${Object.keys(KUDA_PRESET_LEGACY).join(", ")})`);
          process.exit(1);
        }
      } else if (a === "--sr") srOut = Number(needVal(i++, a));
      else if (a === "--seed") seed = Number(needVal(i++, a));
      else if (a === "--f0") f0Base = Number(needVal(i++, a));
      else if (a === "--eps") { const v = needVal(i++, a); hikkoshiEps = v === "inf" || v === "Infinity" ? Infinity : Number(v); }
      else if (a === "--tate") hikkoshiTate = Number(needVal(i++, a));
      else if (a === "--hikkoshi-mode") hikkoshiMode = needVal(i++, a);
      else if (a === "-h" || a === "--help") {
        console.log("Usage: node kuda.mjs [--preset Carbon|Neon|Astra|Hikkoshi|Tsukinami] [-o out.wav] [--sr 24000] [--seed 2024] [--f0 Hz] [--eps N] [--tate N] <text>");
        console.log("  Default: Carbon (main voice). Experimental presets: Astra, Hikkoshi, Tsukinami (Hikkoshi×Tsukinami). Legacy: clear, kawaii, amae, genki.");
        process.exit(0);
      } else if (a.startsWith("-")) { console.error(`Unknown option: ${a}`); process.exit(1); }
      else texts.push(a);
    }
    const text = texts.join(" ").trim() || "わたし、にほんご、ちょっとしゃべれます";
    const opts = { preset, srOut, seed };
    if (Number.isFinite(f0Base)) opts.hz = f0Base;
    if (hikkoshiEps !== undefined && !Number.isNaN(hikkoshiEps)) opts.hikkoshiEps = hikkoshiEps;
    if (Number.isFinite(hikkoshiTate)) opts.hikkoshiTate = hikkoshiTate;
    if (hikkoshiMode) opts.hikkoshiMode = hikkoshiMode;
    const res = synthKuda(text, opts);
    fs.writeFileSync(outPath, res.wav);
    const ledgerNote = res.hikkoshiStats ? `, ledgerErr=${res.hikkoshiStats.ledgerRelErr.toExponential(2)}` : "";
    console.log(`Wrote ${outPath} (${(res.samples.length / res.sr).toFixed(2)}s, ${res.sr} Hz, preset=${preset}${ledgerNote})`);
  }
}
