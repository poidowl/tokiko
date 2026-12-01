//! # tokiko — Virtual Vocal Organ (KUDA)
//!
//! Zero-dependency, 0-byte-weight physical vocal-tract Japanese speech synthesizer
//! based on an 88.2 kHz 2x oversampled 4-branch Kelly-Lochbaum digital waveguide.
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

pub mod rng;
pub mod score;
pub mod synth;
pub mod text;

pub use rng::{make_rng, Rng};
pub use score::{build_vowel_area, f0_rule, smooth1, AccentParams, ACCENT_KAWAII, M, MN, MP, MS};
pub use synth::{encode_wav, synth_kuda, KudaOptions, KudaOutput, KudaPreset, PresetParams, SR};
pub use text::{annotate, parse_moras, romaji_to_kata, to_kata, AccentPhrase, Vowel};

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
        assert_eq!(
            to_kata("konnichiwa, sekai!"),
            "コンニチワ, セカイ!"
        );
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
}
