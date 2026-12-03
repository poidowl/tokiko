# tokiko

**Virtual Vocal Organ — KUDA (`kuda.mjs`)**

学習済み重み 0 バイト・外部依存 0・静的 `import` 0 の、単一ファイル純 JavaScript（約 69 KB）による **4 分岐ケリー・ロックバウム物理声道管** 日本語音声合成エンジンです。

Node.js / ブラウザの両方でそのまま動作し、発声器官の全ソースコードをローカル LLM のコンテキストに丸ごと収容できるサイズに保っています。

- **ライブデモ（X 正方形プレイヤーカード）**：[https://poidowl.github.io/tokiko/](https://poidowl.github.io/tokiko/) （再生成: `node tools/build_player.mjs`）

## clear ブランチの試聴

`player.html` の kawaii と clear で同じ文を合成できます。clear は kawaii の声門波形を平滑化する二つの時定数を 0.10 倍、声門閉鎖曲線の指数を 8 倍にした実験です。CLI でも `--preset clear` で選べます。

[比較音源](assets/clear-ab.wav) は「あー」「いー」「あおいそら、さかながおよぐ」を各 kawaii → clear で収録。seed 2024、各テイクの実効音量を統一。単独母音は 300 Hz 指定です。

[声道の比較音源](assets/clear-vowels.wav) は「あ・い・う・え・お」を各2回。1回目は強め版 clear、2回目は同じ声門設定で口腔の広い部分と狭い部分の差を強調（中立断面積に対する比を 1.75 乗）。各テイクの実効音量を統一。再生成は `node tools/compare_vowels.mjs`。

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
  preset: "kawaii", // "kawaii" | "amae" | "genki" | "clear"
  srOut: 24000,     // 24000 | 44100
  seed: 2024,       // 同一テキスト＋同一シードでビット単位に再現
});
```

入力テキストはひらがな・カタカナ・ローマ字（Romaji）を受け付けます。`'` でアクセント核、`/` で句境界、読点 `、` で小休止を指定できます。

人間向けの物理背景・コード対応表・参考文献は [README4HUMAN.md](./README4HUMAN.md) にまとめています。

## ライセンス

[MIT License](./LICENSE)
