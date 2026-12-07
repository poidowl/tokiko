#!/usr/bin/env python3
"""クリーンライセンス日本語読み・アクセント軽量辞書ビルダ（Python 標準ライブラリのみ）.

以下のクリーンな公開データソースのみを取得・統合し、重複除去した上で
「表層形・コスト・読み・アクセント核」の4列 TSV 辞書と異体字マップを生成します。

1. pyopenjtalk-plus 辞書 CSV 群 (Modified BSD License)
   - naist-jdic.csv / unidic-csj.csv / fillers.csv / rare_syllables.csv / heteronyms.csv
2. WorksApplications/SudachiDict 生 CSV 群 (Apache License 2.0)
   - small_lex.zip / core_lex.zip / notcore_lex.zip (V1 / V0 両フォーマット対応)
   - LeftId / RightId が -1 の分割専用仮想形態素（cost=0 の「- -> カラ」等の誤読原因）を自動除外
3. pyopenjtalk-plus 単漢字・異体字テーブル
   - _unihan_readings_map.py (Unihan kJapanese 由来 / Unicode License v3)
   - _itaiji_map.py (異体字→通用字体マップ / MIT License)

外部パッケージへの依存は一切ありません（Python 3.10+ 標準ライブラリのみで動作）。

使用例:
  # Web から最新ソースを自動取得し、Core 構成（pyopenjtalk-plus + Sudachi Core + Unihan）で生成
  python3 build_clean_kanji_dict.py --download --out-dir ./dist_dict

  # 漢字を含む語のみに絞ってさらに軽量化し、gzip 圧縮版も同時出力
  python3 build_clean_kanji_dict.py --download --sudachi-edition core --kanji-only --gzip --out-dir ./dist_dict

  # Sudachi Full (notcore_lex) まで含めた最大語彙構成で生成
  python3 build_clean_kanji_dict.py --download --sudachi-edition full --out-dir ./dist_dict
"""

from __future__ import annotations

import argparse
import ast
import csv
import gzip
import io
import json
from dataclasses import dataclass
from pathlib import Path
import re
import sys
import time
import urllib.request
import zipfile

DEFAULT_USER_AGENT = (
    "Mozilla/5.0 (compatible; Google-Agent; "
    "+https://developers.google.com/crawling/docs/crawlers-fetchers/google-agent)"
)

PYOPENJTALK_RAW_BASE = (
    "https://raw.githubusercontent.com/tsukumijima/pyopenjtalk-plus/master"
)
PYOPENJTALK_CSVS: tuple[str, ...] = (
    "naist-jdic.csv",
    "unidic-csj.csv",
    "fillers.csv",
    "rare_syllables.csv",
    "heteronyms.csv",
)
PYOPENJTALK_UNIHAN_PATH = "pyopenjtalk/_unihan_readings_map.py"
PYOPENJTALK_ITAIJI_PATH = "pyopenjtalk/_itaiji_map.py"
PYOPENJTALK_COPYING_PATH = "pyopenjtalk/dictionary/COPYING"

SUDACHI_RAW_V1_INDEX = (
    "http://sudachi.s3-website-ap-northeast-1.amazonaws.com/sudachidict-raw/v1/index.html"
)
SUDACHI_RAW_V1_BASE = (
    "http://sudachi.s3-website-ap-northeast-1.amazonaws.com/sudachidict-raw/v1"
)

# 拗音・外来音で先行モーラに結合する小書き仮名（ヵ・ヶは単独モーラとして扱う）
_SMALL_COMBINING_KANA = frozenset("ァィゥェォャュョヮ")

# 有効なカタカナ読みとして許容する文字集合
_VALID_KATAKANA_RE = re.compile(r"^[ァ-ヴー・]+$")

# 漢字（CJK統合漢字・拡張A〜I・互換漢字・踊り字・〆・ヶ）を含むかの判定
_HAS_KANJI_RE = re.compile(
    r"[\u3005\u3006\u30f5\u30f6\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff"
    r"\U00020000-\U000323af]"
)

# 語尾伸ばし「ありがとう〜」「ありがとうー」等で誤読を引き起こす波ダッシュ・長音系の除外ペア
_NOISY_SYMBOL_READINGS: frozenset[tuple[str, str]] = frozenset(
    {
        ("〜", "カラ"),
        ("～", "カラ"),
        ("ー", "カラ"),
        ("-", "カラ"),
        ("−", "カラ"),
        ("―", "カラ"),
    }
)

# カタカナ母音行マップ（表記読み→発音形カナへの長音変換用）
_VOWEL_OF_KANA: dict[str, str] = {}
for _chars, _v in (
    ("アァカガサザタダナハバパマヤャラワヮヵ", "a"),
    ("イィキギシジチヂニヒビピミリヰ", "i"),
    ("ウゥヴクグスズツヅヌフブプムユュル", "u"),
    ("エェケゲセゼテデネヘベペメレヱヶ", "e"),
    ("オォコゴソゾトドノホボポモヨョロヲ", "o"),
):
    for _ch in _chars:
        _VOWEL_OF_KANA[_ch] = _v


@dataclass(slots=True)
class DictEntry:
    """軽量辞書の1レコード."""

    surface: str
    cost: int
    reading: str
    accent: int
    tier: int  # 1: pyopenjtalk-plus, 2: SudachiDict, 3: Unihan単漢字


def fetch_bytes(url: str, user_agent: str, timeout: int = 60) -> bytes:
    """指定URLからバイト列を取得する."""
    req = urllib.request.Request(url, headers={"User-Agent": user_agent})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def ensure_downloaded(
    url: str, dest: Path, user_agent: str, force: bool = False
) -> Path:
    """キャッシュディレクトリにファイルが無ければダウンロードする."""
    if dest.is_file() and dest.stat().st_size > 0 and not force:
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    print(f"[download] {url} -> {dest}", file=sys.stderr)
    data = fetch_bytes(url, user_agent=user_agent)
    tmp = dest.with_suffix(dest.suffix + ".part")
    tmp.write_bytes(data)
    tmp.replace(dest)
    return dest


def resolve_latest_sudachi_v1_release(user_agent: str) -> str:
    """SudachiDict S3 インデックスから最新のリリース日付 (YYYYMMDD) を取得する."""
    html = fetch_bytes(SUDACHI_RAW_V1_INDEX, user_agent=user_agent).decode(
        "utf-8", errors="replace"
    )
    dates = sorted(set(re.findall(r"(\d{8})/small_lex\.zip", html)), reverse=True)
    if not dates:
        raise RuntimeError(
            f"SudachiDict のリリース日付を {SUDACHI_RAW_V1_INDEX} から検出できませんでした。"
        )
    return dates[0]


def extract_python_dict_literal(py_source: str, var_name: str) -> dict[str, str]:
    """Python ソースを実行せず AST 解析のみで辞書リテラルを安全に抽出する."""
    tree = ast.parse(py_source)
    for node in tree.body:
        target_name: str | None = None
        value_node: ast.AST | None = None
        if isinstance(node, ast.Assign):
            for t in node.targets:
                if isinstance(t, ast.Name) and t.id == var_name:
                    target_name = t.id
                    value_node = node.value
                    break
        elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):
            if node.target.id == var_name:
                target_name = node.target.id
                value_node = node.value

        if target_name == var_name and value_node is not None:
            raw = ast.literal_eval(value_node)
            if not isinstance(raw, dict):
                raise ValueError(f"{var_name} が dict リテラルではありません。")
            return {str(k): str(v) for k, v in raw.items()}

    raise KeyError(f"変数 {var_name} がソース内に見つかりませんでした。")


def hira_to_kata(text: str) -> str:
    """ひらがなをカタカナに正規化し、OpenJTalk 特有の補助記号を除去する."""
    out: list[str] = []
    for ch in text:
        code = ord(ch)
        if 0x3041 <= code <= 0x3096:
            out.append(chr(code + 0x60))
        elif ch in ("’", "'", " "):
            continue
        else:
            out.append(ch)
    return "".join(out)


def ortho_to_phonetic_kana(reading: str) -> str:
    """表記カタカナ読み（例: トウキョウ, ガッコウ, オオサカ）を発音カナ（トーキョー等）へ変換する."""
    kana = hira_to_kata(reading)
    if len(kana) <= 1:
        return kana

    chars = list(kana)
    out: list[str] = [chars[0]]
    for i in range(1, len(chars)):
        cur = chars[i]
        prev = chars[i - 1]
        prev_v = _VOWEL_OF_KANA.get(prev)
        if prev_v == "o" and cur in ("ウ", "オ"):
            out.append("ー")
        elif prev_v == "a" and cur == "ア":
            out.append("ー")
        elif prev_v == "i" and cur == "イ":
            out.append("ー")
        elif prev_v == "u" and cur == "ウ":
            out.append("ー")
        elif prev_v == "e" and cur == "エ":
            out.append("ー")
        else:
            out.append(cur)
    return "".join(out)


def normalize_reading(
    raw_reading: str, reading_mode: str, is_already_phonetic: bool
) -> str:
    """指定された出力モード ('pron' または 'read') に合わせて読みを正規化する."""
    cleaned = hira_to_kata(raw_reading.strip()).replace("・", "")
    if not cleaned or cleaned == "*":
        return ""
    if reading_mode == "pron" and not is_already_phonetic:
        cleaned = ortho_to_phonetic_kana(cleaned)
    if not _VALID_KATAKANA_RE.match(cleaned):
        return ""
    if cleaned[0] in _SMALL_COMBINING_KANA or cleaned[0] == "ー":
        return ""
    return cleaned


def count_moras(kana: str) -> int:
    """カタカナ文字列のモーラ数を数える."""
    moras = 0
    for i, ch in enumerate(kana):
        if ch in _SMALL_COMBINING_KANA and i > 0:
            continue
        moras += 1
    return moras


def parse_openjtalk_accent(acc_field: str, total_moras: int) -> int:
    """OpenJTalk の '4/7' や複合語 '1/3:2/4' から代表アクセント核位置 (0..total_moras) を算出する."""
    field = acc_field.strip()
    if not field or field == "*":
        return 0

    offset = 0
    for part in field.split(":"):
        part = part.strip()
        if not part or part == "*":
            continue
        pieces = part.split("/")
        try:
            acc = int(pieces[0])
        except ValueError:
            continue
        part_mora = 0
        if len(pieces) >= 2:
            try:
                part_mora = int(pieces[1])
            except ValueError:
                part_mora = 0
        if acc > 0:
            resolved = offset + acc
            return resolved if resolved <= max(total_moras, resolved) else 0
        offset += part_mora
    return 0


def estimate_default_tokyo_accent(moras: int, pos1: str, pos2: str) -> int:
    """アクセント情報を持たない SudachiDict / Unihan 語彙向けの東京式デフォルト核位置推定."""
    if moras <= 1:
        return 0
    if pos1 in ("動詞", "形容詞"):
        return max(1, moras - 1)
    if pos2 == "固有名詞":
        if moras <= 2:
            return 1
        if moras <= 4:
            return 0
        return max(1, moras - 2)
    if moras == 2:
        return 1
    if moras <= 4:
        return 0
    return max(1, moras - 2)


def is_usable_surface(surface: str, kanji_only: bool, keep_symbols: bool) -> bool:
    """辞書キーとして有効な表層形かを判定する."""
    if not surface or any(c in surface for c in ("\t", "\r", "\n")):
        return False
    if surface.strip() == "":
        return False
    if kanji_only and not _HAS_KANJI_RE.search(surface):
        return False
    if not keep_symbols:
        # ASCII 記号単体や半角数字のみのトークンは G2P 側の数値・記号正規化と衝突するため除外
        if surface.isascii() and (
            surface.isdigit() or all(not c.isalnum() for c in surface)
        ):
            return False
    return True


def clamp_cost(cost: int) -> int:
    """16-bit 符号付き整数範囲にコストを収める."""
    return max(-32768, min(32767, cost))


class CleanDictMerger:
    """複数ソースの優先度付きマージと重複除去を行うビルダ."""

    def __init__(
        self,
        reading_mode: str = "pron",
        kanji_only: bool = False,
        keep_heteronyms: bool = False,
        keep_symbols: bool = False,
        sudachi_cost_offset: int = 0,
        unihan_cost: int = 11000,
    ) -> None:
        self.reading_mode = reading_mode
        self.kanji_only = kanji_only
        self.keep_heteronyms = keep_heteronyms
        self.keep_symbols = keep_symbols
        self.sudachi_cost_offset = sudachi_cost_offset
        self.unihan_cost = unihan_cost

        self._entries: dict[str | tuple[str, str], DictEntry] = {}
        self._tier1_surfaces: set[str] = set()
        self._tier2_surfaces: set[str] = set()
        self.stats: dict[str, int] = {
            "openjtalk_rows": 0,
            "openjtalk_kept": 0,
            "sudachi_rows": 0,
            "sudachi_skipped_virtual": 0,
            "sudachi_skipped_dup": 0,
            "sudachi_kept": 0,
            "unihan_kept": 0,
        }

    def _upsert(self, entry: DictEntry) -> bool:
        key: str | tuple[str, str] = (
            (entry.surface, entry.reading) if self.keep_heteronyms else entry.surface
        )
        existing = self._entries.get(key)
        if existing is None:
            self._entries[key] = entry
            return True
        if entry.tier < existing.tier or (
            entry.tier == existing.tier and entry.cost < existing.cost
        ):
            self._entries[key] = entry
            return True
        return False

    def load_openjtalk_csv(self, csv_path: Path) -> None:
        """pyopenjtalk-plus 形式（15列 CSV）を読み込む."""
        with csv_path.open("r", encoding="utf-8", newline="") as f:
            reader = csv.reader(f)
            for row in reader:
                if len(row) < 14:
                    continue
                self.stats["openjtalk_rows"] += 1
                surface = row[0]
                if not is_usable_surface(
                    surface, kanji_only=self.kanji_only, keep_symbols=self.keep_symbols
                ):
                    continue
                if row[1] == "-1" or row[2] == "-1":
                    continue
                pos = row[4]
                if pos == "記号" and row[5] == "空白":
                    continue
                try:
                    cost = clamp_cost(int(row[3]))
                except ValueError:
                    continue

                raw_read = row[11]
                raw_pron = row[12] if row[12] and row[12] != "*" else raw_read
                if self.reading_mode == "pron":
                    reading = normalize_reading(
                        raw_pron, reading_mode="pron", is_already_phonetic=True
                    )
                else:
                    reading = normalize_reading(
                        raw_read, reading_mode="read", is_already_phonetic=False
                    )
                if not reading:
                    continue
                if not self.keep_symbols and (surface, reading) in _NOISY_SYMBOL_READINGS:
                    continue

                moras = count_moras(reading)
                accent = parse_openjtalk_accent(row[13], moras)
                if accent > moras:
                    accent = 0

                entry = DictEntry(
                    surface=surface,
                    cost=cost,
                    reading=reading,
                    accent=accent,
                    tier=1,
                )
                if self._upsert(entry):
                    self.stats["openjtalk_kept"] += 1
                self._tier1_surfaces.add(surface)

    def _consume_sudachi_stream(self, text_stream: io.TextIOBase) -> None:
        reader = csv.reader(text_stream)
        for row_idx, row in enumerate(reader):
            if len(row) < 12:
                continue
            if row_idx == 0 and row[0] == "IndexForm" and row[3] == "Cost":
                continue
            self.stats["sudachi_rows"] += 1

            # SudachiDict で LeftId / RightId が -1 の行は SplitA / SplitB 参照専用の仮想形態素であり、
            # ラティス非登録かつ cost=0 のダミー値（「- -> カラ」等）を持つため必ず除外する
            if row[1] == "-1" or row[2] == "-1":
                self.stats["sudachi_skipped_virtual"] += 1
                continue

            headword = row[4].strip()
            surface = headword if (headword and headword != "*") else row[0]
            if not is_usable_surface(
                surface, kanji_only=self.kanji_only, keep_symbols=self.keep_symbols
            ):
                continue

            pos1, pos2 = row[5], row[6]
            if pos1 in ("空白", "補助記号", "記号"):
                continue

            if surface in self._tier1_surfaces:
                self.stats["sudachi_skipped_dup"] += 1
                continue

            try:
                raw_cost = int(row[3])
            except ValueError:
                continue
            cost = clamp_cost(raw_cost + self.sudachi_cost_offset)

            reading = normalize_reading(
                row[11], reading_mode=self.reading_mode, is_already_phonetic=False
            )
            if not reading:
                continue
            if not self.keep_symbols and (surface, reading) in _NOISY_SYMBOL_READINGS:
                continue

            moras = count_moras(reading)
            accent = estimate_default_tokyo_accent(moras, pos1=pos1, pos2=pos2)

            entry = DictEntry(
                surface=surface,
                cost=cost,
                reading=reading,
                accent=accent,
                tier=2,
            )
            if self._upsert(entry):
                self.stats["sudachi_kept"] += 1
            self._tier2_surfaces.add(surface)

    def load_sudachi_path(self, path: Path) -> None:
        """SudachiDict の .zip または .csv ファイルを読み込む."""
        if zipfile.is_zipfile(path):
            with zipfile.ZipFile(path, "r") as zf:
                for name in zf.namelist():
                    if name.endswith(".csv"):
                        with zf.open(name, "r") as raw_f:
                            wrapper = io.TextIOWrapper(
                                raw_f, encoding="utf-8", errors="replace", newline=""
                            )
                            self._consume_sudachi_stream(wrapper)
        else:
            with path.open("r", encoding="utf-8", errors="replace", newline="") as f:
                self._consume_sudachi_stream(f)

    def load_unihan_map(self, unihan_map: dict[str, str]) -> None:
        """Unihan 単漢字読みマップから未知単漢字フォールバック行を追加する."""
        for kanji, raw_reading in unihan_map.items():
            if not is_usable_surface(
                kanji, kanji_only=self.kanji_only, keep_symbols=self.keep_symbols
            ):
                continue
            if kanji in self._tier1_surfaces or kanji in self._tier2_surfaces:
                continue
            reading = normalize_reading(
                raw_reading, reading_mode=self.reading_mode, is_already_phonetic=False
            )
            if not reading:
                continue
            moras = count_moras(reading)
            accent = 1 if moras >= 2 else 0
            entry = DictEntry(
                surface=kanji,
                cost=clamp_cost(self.unihan_cost),
                reading=reading,
                accent=accent,
                tier=3,
            )
            if self._upsert(entry):
                self.stats["unihan_kept"] += 1

    def sorted_entries(self) -> list[DictEntry]:
        """二分探索や Double-Array / Trie 構築にそのまま使えるよう表層形・コスト順でソートして返す."""
        return sorted(
            self._entries.values(),
            key=lambda e: (e.surface, e.cost, e.reading),
        )


def write_third_party_licenses(out_path: Path, pyopenjtalk_copying: str) -> None:
    """公開リポジトリ同梱時に必要な全上流データソースの著作権表示・ライセンス全文を出力する."""
    content = f"""THIRD-PARTY DICTIONARY DATA LICENSES
================================================================================
This lightweight dictionary bundle is generated exclusively from clean,
permissively licensed upstream open-source lexical resources:

1. pyopenjtalk-plus Dictionary CSVs (naist-jdic / UniDic-CSJ / Open JTalk)
   - Source: https://github.com/tsukumijima/pyopenjtalk-plus
   - License: Modified BSD License (see full notice below)

2. pyopenjtalk-plus Variant Kanji Map (_itaiji_map.py)
   - Source: https://github.com/tsukumijima/pyopenjtalk-plus
   - License: MIT License
   - Copyright (c) 2018 Ryuichi Yamamoto and pyopenjtalk-plus contributors

3. Unicode Unihan Database Readings (_unihan_readings_map.py / kJapanese)
   - Source: https://www.unicode.org/Public/UCD/latest/ucd/Unihan.zip
   - License: Unicode License v3 (https://www.unicode.org/license.txt)
   - Copyright (c) 1991-2026 Unicode, Inc. All rights reserved.

4. SudachiDict (WorksApplications/SudachiDict)
   - Source: https://github.com/WorksApplications/SudachiDict
   - License: Apache License, Version 2.0 (http://www.apache.org/licenses/LICENSE-2.0)
   - Copyright (c) 2017-2026 Works Applications Co., Ltd.
   - Includes entries derived from UniDic (Modified BSD) and mecab-ipadic-NEologd
     (Copyright (c) 2015-2019 Toshinori Sato (@overlast), Apache License 2.0).

--------------------------------------------------------------------------------
[pyopenjtalk-plus / NAIST-jdic / UniDic-CSJ / Open JTalk Notices]
--------------------------------------------------------------------------------
{pyopenjtalk_copying.strip()}
"""
    out_path.write_text(content + "\n", encoding="utf-8")


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=(
            "pyopenjtalk-plus (Modified BSD) + SudachiDict (Apache-2.0) + "
            "Unihan/異体字マップを統合し、4列軽量辞書 TSV を生成します。"
        )
    )
    parser.add_argument(
        "--download",
        action="store_true",
        help="必要な上流 CSV / マップをキャッシュディレクトリへ自動ダウンロードする",
    )
    parser.add_argument(
        "--force-download",
        action="store_true",
        help="既存キャッシュを無視して再ダウンロードする",
    )
    parser.add_argument(
        "--cache-dir",
        type=Path,
        default=Path("./dict_cache"),
        help="ダウンロードした上流ファイルの保存先 (デフォルト: ./dict_cache)",
    )
    parser.add_argument(
        "--out-dir",
        type=Path,
        default=Path("./dist_dict"),
        help="生成した軽量辞書とライセンス表記の出力先 (デフォルト: ./dist_dict)",
    )
    parser.add_argument(
        "--sudachi-edition",
        choices=("none", "small", "core", "full"),
        default="core",
        help="自動取得・統合する SudachiDict の範囲 (デフォルト: core)",
    )
    parser.add_argument(
        "--sudachi-release",
        type=str,
        default="latest",
        help="SudachiDict V1 のリリース日付 (例: 20261015、デフォルト: latest)",
    )
    parser.add_argument(
        "--openjtalk-csv",
        type=Path,
        nargs="*",
        default=[],
        help="ローカルの OpenJTalk 15列 CSV ファイルを追加または手動指定する",
    )
    parser.add_argument(
        "--sudachi-file",
        type=Path,
        nargs="*",
        default=[],
        help="ローカルの SudachiDict CSV / ZIP ファイルを追加または手動指定する",
    )
    parser.add_argument(
        "--unihan-py",
        type=Path,
        default=None,
        help="ローカルの _unihan_readings_map.py パス",
    )
    parser.add_argument(
        "--itaiji-py",
        type=Path,
        default=None,
        help="ローカルの _itaiji_map.py パス",
    )
    parser.add_argument(
        "--reading-mode",
        choices=("pron", "read"),
        default="pron",
        help="読み列の形式: 'pron'=TTS向け発音カナ(トーキョー), 'read'=表記カナ(トウキョウ)",
    )
    parser.add_argument(
        "--kanji-only",
        action="store_true",
        help="表層形に漢字（または踊り字・〆・ヶ）を含むエントリのみに絞って容量を削減する",
    )
    parser.add_argument(
        "--keep-heteronyms",
        action="store_true",
        help="同一表層形でも読みが異なる候補（同形異音語）を別行として残す",
    )
    parser.add_argument(
        "--keep-symbols",
        action="store_true",
        help="ASCII 記号・数字単体や波ダッシュ読みも除外せず残す",
    )
    parser.add_argument(
        "--sudachi-cost-offset",
        type=int,
        default=0,
        help="SudachiDict 由来エントリに加算する生起コスト補正値 (デフォルト: 0)",
    )
    parser.add_argument(
        "--unihan-cost",
        type=int,
        default=11000,
        help="Unihan 単漢字フォールバック行に付与する生起コスト (デフォルト: 11000)",
    )
    parser.add_argument(
        "--include-header",
        action="store_true",
        help="TSV の1行目に 'surface\\tcost\\treading\\taccent' ヘッダを出力する",
    )
    parser.add_argument(
        "--gzip",
        action="store_true",
        help="clean_kanji_dict.tsv に加えて clean_kanji_dict.tsv.gz も出力する",
    )
    parser.add_argument(
        "--user-agent",
        type=str,
        default=DEFAULT_USER_AGENT,
        help="HTTP ダウンロード時に使用する User-Agent ヘッダ",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    t0 = time.monotonic()

    openjtalk_csv_paths: list[Path] = list(args.openjtalk_csv)
    sudachi_paths: list[Path] = list(args.sudachi_file)
    unihan_py_path: Path | None = args.unihan_py
    itaiji_py_path: Path | None = args.itaiji_py
    copying_text = (
        "Modified BSD License (NAIST / UniDic Consortium / Nagoya Institute of Technology)"
    )

    if args.download:
        ojt_cache = args.cache_dir / "pyopenjtalk-plus"
        for csv_name in PYOPENJTALK_CSVS:
            url = f"{PYOPENJTALK_RAW_BASE}/pyopenjtalk/dictionary/{csv_name}"
            openjtalk_csv_paths.append(
                ensure_downloaded(
                    url,
                    ojt_cache / csv_name,
                    user_agent=args.user_agent,
                    force=args.force_download,
                )
            )
        if unihan_py_path is None:
            unihan_py_path = ensure_downloaded(
                f"{PYOPENJTALK_RAW_BASE}/{PYOPENJTALK_UNIHAN_PATH}",
                ojt_cache / "_unihan_readings_map.py",
                user_agent=args.user_agent,
                force=args.force_download,
            )
        if itaiji_py_path is None:
            itaiji_py_path = ensure_downloaded(
                f"{PYOPENJTALK_RAW_BASE}/{PYOPENJTALK_ITAIJI_PATH}",
                ojt_cache / "_itaiji_map.py",
                user_agent=args.user_agent,
                force=args.force_download,
            )
        copying_path = ensure_downloaded(
            f"{PYOPENJTALK_RAW_BASE}/{PYOPENJTALK_COPYING_PATH}",
            ojt_cache / "COPYING",
            user_agent=args.user_agent,
            force=args.force_download,
        )
        copying_text = copying_path.read_text(encoding="utf-8", errors="replace")

        if args.sudachi_edition != "none":
            rel = (
                resolve_latest_sudachi_v1_release(args.user_agent)
                if args.sudachi_release == "latest"
                else args.sudachi_release
            )
            zips_to_get = ["small_lex.zip"]
            if args.sudachi_edition in ("core", "full"):
                zips_to_get.append("core_lex.zip")
            if args.sudachi_edition == "full":
                zips_to_get.append("notcore_lex.zip")

            sudachi_cache = args.cache_dir / f"sudachidict-{rel}"
            for zname in zips_to_get:
                url = f"{SUDACHI_RAW_V1_BASE}/{rel}/{zname}"
                sudachi_paths.append(
                    ensure_downloaded(
                        url,
                        sudachi_cache / zname,
                        user_agent=args.user_agent,
                        force=args.force_download,
                    )
                )

    if not openjtalk_csv_paths and not sudachi_paths and unihan_py_path is None:
        print(
            "エラー: 入力ソースが指定されていません。--download を付けるかローカルファイルを指定してください。",
            file=sys.stderr,
        )
        return 1

    merger = CleanDictMerger(
        reading_mode=args.reading_mode,
        kanji_only=args.kanji_only,
        keep_heteronyms=args.keep_heteronyms,
        keep_symbols=args.keep_symbols,
        sudachi_cost_offset=args.sudachi_cost_offset,
        unihan_cost=args.unihan_cost,
    )

    for p in openjtalk_csv_paths:
        print(f"[parse:openjtalk] {p}", file=sys.stderr)
        merger.load_openjtalk_csv(p)

    for p in sudachi_paths:
        print(f"[parse:sudachi]   {p}", file=sys.stderr)
        merger.load_sudachi_path(p)

    if unihan_py_path is not None and unihan_py_path.is_file():
        print(f"[parse:unihan]    {unihan_py_path}", file=sys.stderr)
        unihan_map = extract_python_dict_literal(
            unihan_py_path.read_text(encoding="utf-8"), "UNIHAN_READINGS"
        )
        merger.load_unihan_map(unihan_map)

    itaiji_map: dict[str, str] = {}
    if itaiji_py_path is not None and itaiji_py_path.is_file():
        print(f"[parse:itaiji]    {itaiji_py_path}", file=sys.stderr)
        itaiji_map = extract_python_dict_literal(
            itaiji_py_path.read_text(encoding="utf-8"), "ITAIJI_MAP"
        )

    entries = merger.sorted_entries()
    args.out_dir.mkdir(parents=True, exist_ok=True)

    tsv_path = args.out_dir / "clean_kanji_dict.tsv"
    with tsv_path.open("w", encoding="utf-8", newline="\n") as out_f:
        if args.include_header:
            out_f.write("surface\tcost\treading\taccent\n")
        for e in entries:
            out_f.write(f"{e.surface}\t{e.cost}\t{e.reading}\t{e.accent}\n")

    gz_path: Path | None = None
    if args.gzip:
        gz_path = args.out_dir / "clean_kanji_dict.tsv.gz"
        with gzip.open(
            gz_path, "wt", encoding="utf-8", compresslevel=9, newline="\n"
        ) as gz_f:
            if args.include_header:
                gz_f.write("surface\tcost\treading\taccent\n")
            for e in entries:
                gz_f.write(f"{e.surface}\t{e.cost}\t{e.reading}\t{e.accent}\n")

    if itaiji_map:
        itaiji_out = args.out_dir / "itaiji_map.json"
        itaiji_out.write_text(
            json.dumps(itaiji_map, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
            encoding="utf-8",
        )

    write_third_party_licenses(
        args.out_dir / "THIRD_PARTY_LICENSES.txt", pyopenjtalk_copying=copying_text
    )

    elapsed = time.monotonic() - t0
    tsv_mb = tsv_path.stat().st_size / (1024 * 1024)
    msg = f"[done] {len(entries):,} entries -> {tsv_path} ({tsv_mb:.2f} MiB, {elapsed:.1f}s)"
    if gz_path is not None:
        gz_mb = gz_path.stat().st_size / (1024 * 1024)
        msg += f" / gzip: {gz_mb:.2f} MiB"
    print(msg, file=sys.stderr)
    print(f"[stats] {json.dumps(merger.stats, ensure_ascii=False)}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())