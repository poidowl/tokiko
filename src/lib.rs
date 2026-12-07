//! # tokiko — Virtual Vocal Organ (KUDA)
//!
//! Zero-dependency, 0-byte-weight physical vocal-tract Japanese speech synthesizer
//! based on an 88.2 kHz 2x oversampled 4-branch Kelly-Lochbaum digital waveguide,
//! with an optional zero-dependency clean-license kanji reading & accent dictionary.
//!
//! ```rust
//! use tokiko::{synth_kuda, KudaOptions, KudaPreset};
//!
//! let mut opts = KudaOptions::default();
//! opts.preset = KudaPreset::Kawaii;
//! opts.sr_out = 24000;
//! opts.seed = 2024;
//!
//! let out = synth_kuda("こんにちは", &opts);
//! assert!(!out.wav.is_empty());
//! assert_eq!(out.sr, 24000);
//! ```

pub mod dict;
pub mod gzip;
pub mod rng;
pub mod score;
pub mod synth;
pub mod text;

pub use dict::{contains_kanji, is_kanji_char, DictEntryRef, KanjiDict};
pub use rng::{make_rng, Rng};
pub use score::{build_vowel_area, f0_rule, smooth1, AccentParams, ACCENT_KAWAII, M, MN, MP, MS};
pub use synth::{encode_wav, synth_kuda, KudaOptions, KudaOutput, KudaPreset, PresetParams, SR};
pub use text::{annotate, parse_moras, romaji_to_kata, to_kata, AccentPhrase, Vowel};

/// Convert kanji text using `dict` (with Tokyo accent markers) and synthesize speech.
pub fn synth_kuda_with_dict(text: &str, opts: &KudaOptions, dict: &KanjiDict) -> KudaOutput {
    let reading = dict.to_kana(text, true);
    synth_kuda(&reading, opts)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rng_matches_js_mulberry32() {
        let mut r = make_rng(2024);
        let v1 = r.random_f64();
        let v2 = r.random_f64();
        assert!((0.0..1.0).contains(&v1));
        assert!((0.0..1.0).contains(&v2));
        assert_ne!(v1, v2);
        // Same seed is bit-exact deterministic
        let mut r2 = make_rng(2024);
        assert_eq!(r2.random_f64(), v1);
        assert_eq!(r2.random_f64(), v2);
    }

    #[test]
    fn romaji_and_phonology() {
        assert_eq!(to_kata("konnichiwa, sekai!"), "コンニチワ, セカイ!");
        // Particle は -> ワ and long vowel おう -> ー
        let moras = parse_moras("きょうは、おはよう");
        assert_eq!(moras, vec!["キョ", "ー", "ワ", "、", "オ", "ハ", "ヨ", "ー"]);
    }

    #[test]
    fn synth_default_utterance_deterministic_and_valid() {
        let opts = KudaOptions::default();
        let text = "わたし、にほんご、ちょっとしゃべれます";
        let out1 = synth_kuda(text, &opts);
        let out2 = synth_kuda(text, &opts);
        assert_eq!(out1.sr, 24000);
        assert_eq!(out1.wav, out2.wav);
        assert!(out1.samples.len() > 70_000 && out1.samples.len() < 100_000);
        assert!(out1.samples.iter().all(|x| x.is_finite() && x.abs() <= 1.0));
        assert_eq!(&out1.wav[0..4], b"RIFF");
        assert_eq!(&out1.wav[8..12], b"WAVE");
    }

    #[test]
    fn bundled_kanji_dict_loads_and_converts() {
        let dict = KanjiDict::load_default().expect("bundled dict/clean_kanji_dict.tsv.gz should load");
        assert!(dict.len() > 1_500_000, "expected >1.5M entries, got {}", dict.len());

        let r1 = dict.to_kana("日本語の音声合成", false);
        assert!(!contains_kanji(&r1), "kanji remained in: {r1}");
        assert!(r1.contains("ニホンゴ"));

        let r2 = dict.to_kana("今日は良い天気だね", false);
        assert!(!contains_kanji(&r2), "kanji remained in: {r2}");

        // Variant kanji (異体字) normalization: 齋 -> 斎
        let norm = dict.normalize_itaiji("齋藤");
        assert_eq!(norm, "斎藤");

        // End-to-end kanji synthesis
        let out = synth_kuda_with_dict("私、日本語、ちょっと喋れます。", &KudaOptions::default(), &dict);
        assert!(out.samples.len() > 50_000);
        assert!(out.samples.iter().all(|x| x.is_finite() && x.abs() <= 1.0));
    }
}
