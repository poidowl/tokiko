# tokiko

**Virtual Vocal Organ — KUDA (`kuda.mjs`)**

学習済み重み 0 バイト・外部依存 0・静的 `import` 0 の、単一ファイル純 JavaScript（約 69 KB）による **4 分岐ケリー・ロックバウム物理声道管** 日本語音声合成エンジンです。

Node.js / ブラウザの両方でそのまま動作し、発声器官の全ソースコードをローカル LLM のコンテキストに丸ごと収容できるサイズに保っています。

- **ライブデモ（X 正方形プレイヤーカード）**：[https://poidowl.github.io/tokiko/](https://poidowl.github.io/tokiko/) （再生成: `node tools/build_player.mjs`）

## 特徴

- **0 バイト重み・0 依存・0 EQ**：録音サンプルもニューラル重みも持たず、物理モデルのみから波形を生成
- **4 分岐声道デジタルウェーブガイド**（88.2 kHz 2 倍速散乱格子）
  - 主声道管 `M=31`（L = 12.4 cm）
  - 鼻腔管 `MN=23` ＋ 連続軟口蓋ゲート
  - 閉端副鼻腔側枝 `MS=10`
  - 梨状窩側枝 `MP=3`
- **声門音源・空力乱流・日本語音韻規則**
  - 声門流（Fant-LF 滑らかリターン相 ＋ 粘膜揺らぎ ＋ 後部声門間隙気息）
  - 4 系統分離ダイポール乱流（歯茎歯擦・硬口蓋歯擦・場所別破裂音・声門気息）
  - 日本語アクセント規則・助詞「は」→ワ・長音・狭母音無声化・決定論シード (`seed`)

## クイックスタート

### CLI（Node.js）

```bash
node kuda.mjs -o out.wav "わたし、にほんご、ちょっとしゃべれます"
node kuda.mjs -o romaji.wav "konnichiwa, sekai! JavaScript de shabette ma-su!"
node kuda.mjs --preset genki -o genki.wav "しじゅほ'ーしょー、げ'っと/す'っぞ！"
node kuda.mjs --preset amae --sr 44100 -o amae.wav "おはよう、きょうは、いいてんきだね"
```

`--seed N`（既定 2024、同じ seed なら同じ波形）も使えます。知らないオプションはテキストとして読まずにエラー終了します。

### ESM（Node.js / ブラウザ共通）

```js
import { synthKuda, KUDA_PRESETS } from "./kuda.mjs";

const { wav, samples, sr } = synthKuda("だいじょうぶ、きっと、うまく、いくよ", {
  preset: "kawaii", // "kawaii" | "amae" | "genki"
  srOut: 24000,     // 24000 | 44100
  seed: 2024,       // 同一テキスト＋同一シードでビット単位に再現
});
```

入力テキストはひらがな・カタカナ・ローマ字（Romaji）を受け付けます。`'` でアクセント核、`/` で句境界、読点 `、` で小休止を指定できます。

### Rust（`rust` ブランチ — ゼロ依存クレート & CLI）

外部クレート依存 0 の純 Rust 実装（[`src/lib.rs`](./src/lib.rs) / [`src/main.rs`](./src/main.rs)）です。`kuda.mjs` と同一の 4 分岐物理声道モデルを保ちつつ、以下の最適化を組み込んでいます。

- 声道配列の 32 バイト境界スタック固定長化（`[f32; 32]` / `[f32; 24]`）＋ 主声道 2 ポート散乱の一括 SIMD 化（3 分岐点 `PIR_J=4` / `VEL_J=14` / `SIN_J=15` のみ 3 ポート接合で上書き）
- 反射係数 `k[j]` の 200 Hz フレーム事前計算（44.1 kHz ループ内の除算をゼロ化）
- 不変な `exp` のホイスト、声門周期ラップ時のみの `aTa1`/`aTa2` 再計算、および `sin`/`cos`/`tanh`/`pow` の軽量多項式・有理式近似
- 2 次オールパスの係数対称性（`b2 = 1`, `a1 = b1`, `a2 = b0`）による乗算削減 ＋ L1 ブロック処理
- x86_64 での FTZ/DAZ ガードによる無音減衰時の `f32` デノーマル失速回避

```bash
# ビルド & CLI 実行（kuda.mjs と同一オプション + 漢字辞書対応）
RUSTFLAGS="-C target-cpu=native" cargo build --release
./target/release/tokiko -o out.wav "わたし、にほんご、ちょっとしゃべれます"
./target/release/tokiko --show-reading -o kanji.wav "今日は良い天気だね！日本語の音声合成を実験しています。"
./target/release/tokiko --preset genki -o genki.wav "しじゅほ'ーしょー、げ'っと/す'っぞ！"

# ベンチマーク & テスト
RUSTFLAGS="-C target-cpu=native" cargo run --release --example bench
cargo test --release
```

他の Rust プロジェクトからライブラリとして直接組み込む例：

```rust
use tokiko::{synth_kuda, synth_kuda_with_dict, KanjiDict, KudaOptions, KudaPreset};

let opts = KudaOptions {
    preset: KudaPreset::Kawaii,
    sr_out: 24000,
    seed: 2024,
    ..KudaOptions::default()
};
// かな・ローマ字のみ（辞書ロードなし・ゼロオーバーヘッド）
let out = synth_kuda("だいじょうぶ、きっと、うまく、いくよ", &opts);

// 漢字混じり文（同梱 dict/clean_kanji_dict.tsv.gz をゼロ依存 gzip デコーダで展開）
let dict = KanjiDict::load_default().unwrap();
let out_kanji = synth_kuda_with_dict("私、日本語、ちょっと喋れます。", &opts, &dict);
// out_kanji.samples: Vec<f32>, out_kanji.wav: Vec<u8>
```

#### 同梱漢字辞書（`dict/`）

- 収録: **1,840,882 語**（`pyopenjtalk-plus` Modified BSD + `SudachiDict` Full Apache-2.0 + `Unihan` Unicode License v3 + 異体字マップ MIT、`--kanji-only --gzip` で約 20.3 MiB）
- CLI は入力に漢字が含まれる場合のみ自動で `dict/clean_kanji_dict.tsv.gz` を読み込みます（かな・ローマ字のみの入力では辞書を読み込まず 0 ms オーバーヘッド）。`--dict PATH` / `--no-dict` / `--show-reading` オプション対応。
- 辞書の再生成: `python3 tools/build_clean_kanji_dict.py --download --sudachi-edition full --kanji-only --gzip --out-dir ./dict`
- 上流データソースのライセンス全文は [dict/THIRD_PARTY_LICENSES.txt](./dict/THIRD_PARTY_LICENSES.txt) を参照してください。

人間向けの物理背景・コード対応表・参考文献は [README4HUMAN.md](./README4HUMAN.md) にまとめています。

## ライセンス

[MIT License](./LICENSE)（同梱辞書データのライセンスは [dict/THIRD_PARTY_LICENSES.txt](./dict/THIRD_PARTY_LICENSES.txt)）


