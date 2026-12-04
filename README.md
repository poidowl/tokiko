# tokiko

**Virtual Vocal Organ — KUDA (`kuda.mjs`)**

学習済み重み 0 バイト・外部依存 0・静的 `import` 0 の、単一ファイル純 JavaScript（約 97 KB）による **4 分岐ケリー・ロックバウム物理声道管** 日本語音声合成エンジンです。

Node.js / ブラウザの両方でそのまま動作し、発声器官の全ソースコードをローカル LLM のコンテキストに丸ごと収容できるサイズに保っています。

- **ライブデモ（X 正方形プレイヤーカード）**：[https://poidowl.github.io/tokiko/](https://poidowl.github.io/tokiko/) （再生成: `node tools/build_player.mjs`）

## 声プリセット

デモのボタンは `Carbon` と `Neon` だけです。`Carbon` がメインの声（API / CLI の既定）です。

| 名前 | 内容 |
| --- | --- |
| `Carbon` | メインの声。旧名 `clear` と同一パラメータ（ビット一致） |
| `Neon` | 旧名 `kawaii` と同一パラメータ（ビット一致） |
| `Astra` | 予約名。独立した声パラメータは未定（TBD）。`KUDA_PRESETS.Astra` は `Carbon` オブジェクトそのもの（コピーではない）。デモでは「予定」として選択不可 |

`synthKuda(text, { preset })` と `--preset` は旧名 `clear`・`kawaii`・`amae`・`genki` も受け付けます（`KUDA_PRESET_LEGACY`）。数値は変えていません。デモのボタンには出しません。

## Carbon（メインの声）

`player.html` の `Carbon` と `Neon` で同じ文を合成できます（CLI でも `--preset Carbon`）。EQ は一切使わず、以下の 6 つの声道・声門物理（後掛けEQ・特定文字パッチ 0）によって透明な響きを実現しています。

1. **7:1 咽頭開大 × 円錐ホーン喉頭管カラー（6 段 = 2.4 cm, `epiFlare`）＋ 梨状窩（6 段 = 2.4 cm）**：下咽頭開大（`pharOpen`）と喉頭室→披裂喉頭蓋ヒダ出口の円錐フレア（`epiFlare: 0.43`）によってインピーダンス急変の過剰ノッチ（`F70`）を抑え、`2.8–3.8 kHz` のベル共鳴と自然な梨状窩谷を両立
2. **副鼻腔側枝の鼻腔管結合**：主口腔管ではなく鼻道管側に副鼻腔を接続し、口母音（軟口蓋閉鎖時）の不要なリークを解消
3. **基音保持バンドパス軟組織壁 ＋ 頸部・138 Hz 胸骨壁放射（`neckRad` / `thoraxRad`）**：`350 Hz` 以下の基音 `H1` と声門下動圧に駆動される `138 Hz` 胸壁共鳴の温かみを保ちつつ、`480–1,050 Hz` の箱鳴り帯だけをピンポイント制振して高次フォルマントを解放
4. **声門閉鎖期同期気息ゲート ＋ 肺圧・アクセント共通原因結合**：閉鎖期の気息リークを遮断（`syncAsp`）して倍音純度を高めつつ、ピッチアクセントと肺圧・声門内転を単一の呼吸駆動（`accentLung`）へ結合（`yata` Core-6 全通過）
5. **周期記憶粘膜波ループ（`mucosalRing`）＋ 声門下 510 Hz 気管胸声共鳴（`chestBody`）＋ 74 ms 声帯内転ソフト起声（`voiceAttackMs`）**：声道入口 `Rn[0]` の手前で前周期の振動履歴（`0.996 T0` ＋ `2F0`/`3F0` モード結合・`2350 Hz` 組織粘性減衰）と女性声門下第1共鳴（`510 Hz`）を結合し、無声閉鎖時の声門外転リセットを伴う起声ランプによって全五十音で生身の声帯の粘りと自然な立ち上がりを再現
6. **子音の純物理明瞭化・C¹ベル調音軌道・3D胸郭頭蓋回折（`clearArtic`）**：両唇音の舌背先行共調音、破擦音の完全無音閉鎖＋開口流量ゲート、後舌軟口蓋音の円唇保持に加え、2段畳み込み `C¹` ベル調音軌道・狭搾部粘性減衰（`orificeVisc`）・振幅 `0.00 dB` 不変の全域3D胸郭頭蓋回折（`195–5600 Hz` オールパス位相分散）で連続有声の立ち上がり（`F66`）まで滑らかに再現

[比較音源](assets/clear-ab.wav) は「あー」「いー」「あのね、ちょっときいて」「ときこです、よろしくね」「あおいそら、さかながおよぐ」「こえのくりあなひびき、じつげんす'っぞ！」を各 `Neon` → `Carbon`（収録時の名は `kawaii` → `clear`。同一パラメータ）で収録したものです（seed 2024、実効音量統一、単独母音は 300 Hz 指定。ファイル名はそのまま）。

[5母音の比較音源](assets/clear-vowels.wav) は「あ・い・う・え・お」を各 `Neon` → `Carbon` で収録（再生成: `node tools/compare_vowels.mjs`。ファイル名はそのまま）。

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
node kuda.mjs --preset Neon -o neon.wav "しじゅほ'ーしょー、げ'っと/す'っぞ！"
node kuda.mjs --preset Carbon --sr 44100 -o carbon.wav "おはよう、きょうは、いいてんきだね"
```

既定プリセットは `Carbon` です。`--preset` は `Carbon` / `Neon` のほか、予約名 `Astra`（TBD・実体は `Carbon` の別名）と、旧名 `clear` / `kawaii` / `amae` / `genki` を受け付けます。`--seed N`（既定 2024、同じ seed なら同じ波形）も使えます。知らないオプションはテキストとして読まずにエラー終了します。

### ESM（Node.js / ブラウザ共通）

```js
import { synthKuda, KUDA_PRESETS } from "./kuda.mjs";

const { wav, samples, sr } = synthKuda("だいじょうぶ、きっと、うまく、いくよ", {
  preset: "Carbon", // "Carbon" | "Neon"。 "Astra" は TBD（Carbon の別名）。旧名 "clear" | "kawaii" | "amae" | "genki" も可
  srOut: 24000,     // 24000 | 44100
  seed: 2024,       // 同一テキスト＋同一シードでビット単位に再現
});
```

入力テキストはひらがな・カタカナ・ローマ字（Romaji）を受け付けます。`'` でアクセント核、`/` で句境界、読点 `、` で小休止を指定できます。

人間向けの物理背景・コード対応表・参考文献は [README4HUMAN.md](./README4HUMAN.md) にまとめています。

## ライセンス

[MIT License](./LICENSE)
