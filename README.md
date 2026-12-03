# tokiko

**Virtual Vocal Organ — KUDA (`kuda.mjs`)**

学習済み重み 0 バイト・外部依存 0・静的 `import` 0 の、単一ファイル純 JavaScript（約 69 KB）による **4 分岐ケリー・ロックバウム物理声道管** 日本語音声合成エンジンです。

Node.js / ブラウザの両方でそのまま動作し、発声器官の全ソースコードをローカル LLM のコンテキストに丸ごと収容できるサイズに保っています。

- **ライブデモ（X 正方形プレイヤーカード）**：[https://poidowl.github.io/tokiko/](https://poidowl.github.io/tokiko/) （再生成: `node tools/build_player.mjs`）

## clear ブランチの試聴

`player.html` の `kawaii` と `clear` で同じ文を合成できます（CLI でも `--preset clear` で選択可能）。EQ は一切使わず、以下の 4 つの声道・声門物理によって透明な響きを実現しています。

1. **88.2 kHz 解剖学スケールの喉頭管カラー（6 段 = 2.4 cm）＋ 梨状窩（5 段 = 2.0 cm）**：`5.5–6.2 kHz` に上ずっていた喉頭管 1/4 波長共鳴を本来の `2.8–3.8 kHz`（Speaker's / Singer's Ring）へ降ろし、`4.7–5.2 kHz` に梨状窩の反共振谷を形成
2. **副鼻腔側枝の鼻腔管結合**：主口腔管ではなく鼻道管側に副鼻腔を接続し、口母音（軟口蓋閉鎖時）の不要なリークを解消
3. **周波数依存の軟組織壁アドミタンス**：受動 RC 壁モデルにより `F1` 帯（`< 700 Hz`）の箱鳴りを抑えつつ、`F2・F3` 帯（`1.5–4.5 kHz`）の減衰を解放
4. **エイリアスフリーな声門閉鎖 ＋ 微細ゆらぎ適正化**：高域折り返し雑音を出さずに倍音励振を高め、後部声門間隙の息漏れと過剰な周期ジッタを整えて中域 HNR を約 `+4〜+5 dB` 改善
5. **子音の純物理明瞭化（`clearArtic`）**：両唇音 `/p,b,m/` での舌背母音先行共調音（ひびき・みみ）、破擦音 `/ch,ts,j/` の完全無音閉鎖＋開口流量ゲートによる逆向き平滑リーク遮断（ちょっと・ちいさな・じつげん）、後舌母音前の軟口蓋音 `/k,g/` の円唇保持と舌背ピンチ（にほんご・ものがたり・さかなが）

[比較音源](assets/clear-ab.wav) は「あー」「いー」「あおいそら、さかながおよぐ」「こえのくりあなひびき、じつげんす'っぞ！」を各 `kawaii` → `clear` で収録（seed 2024、実効音量統一、単独母音は 300 Hz 指定）。

[5母音の比較音源](assets/clear-vowels.wav) は「あ・い・う・え・お」を各 `kawaii` → `clear` で収録（再生成: `node tools/compare_vowels.mjs`）。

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
