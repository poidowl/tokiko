use std::env;
use std::fs;
use std::path::PathBuf;
use std::process;

use tokiko::{contains_kanji, synth_kuda, KanjiDict, KudaOptions, KudaPreset};

const USAGE: &str = "使い方: tokiko [--preset kawaii|amae|genki] [--sr 24000|44100] [--flat Hz] [--seed N] [--dict PATH] [--no-dict] [--show-reading] -o out.wav [--] \"テキスト\"";

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let mut out_path = String::from("kuda_out.wav");
    let mut preset = KudaPreset::Kawaii;
    let mut sr_out: u32 = 24000;
    let mut flat_hz: Option<f64> = None;
    let mut seed: i64 = 2024;
    let mut dict_path: Option<PathBuf> = None;
    let mut no_dict = false;
    let mut show_reading = false;
    let mut text_parts: Vec<String> = Vec::new();
    let mut opts_done = false;

    let mut i = 0;
    while i < args.len() {
        let a = args[i].as_str();
        if opts_done || !a.starts_with('-') || a == "-" {
            text_parts.push(args[i].clone());
            i += 1;
            continue;
        }
        if a == "--" {
            opts_done = true;
            i += 1;
            continue;
        }
        if a == "-h" || a == "--help" {
            println!("{USAGE}");
            process::exit(0);
        }
        if a == "--no-dict" {
            no_dict = true;
            i += 1;
            continue;
        }
        if a == "--show-reading" {
            show_reading = true;
            i += 1;
            continue;
        }
        if !matches!(
            a,
            "-o" | "--out" | "--preset" | "--sr" | "--flat" | "--seed" | "--dict"
        ) {
            eprintln!("tokiko: 未知のオプション {a}\n{USAGE}");
            process::exit(2);
        }
        let Some(val) = args.get(i + 1) else {
            eprintln!("tokiko: {a} に値がありません\n{USAGE}");
            process::exit(2);
        };
        i += 2;
        match a {
            "-o" | "--out" => out_path = val.clone(),
            "--preset" => {
                preset = KudaPreset::from_name(val).unwrap_or_else(|| {
                    eprintln!("tokiko: 未知のプリセット {val} (kawaii|amae|genki)\n{USAGE}");
                    process::exit(2);
                });
            }
            "--sr" => {
                sr_out = val
                    .parse::<u32>()
                    .ok()
                    .filter(|&v| v > 0)
                    .unwrap_or(24000);
            }
            "--flat" => {
                flat_hz = val.parse::<f64>().ok().filter(|&v| v.is_finite() && v > 0.0);
            }
            "--seed" => {
                seed = val.parse::<i64>().unwrap_or(2024);
            }
            "--dict" => {
                dict_path = Some(PathBuf::from(val));
            }
            _ => unreachable!(),
        }
    }

    let raw_text = if text_parts.is_empty() {
        String::from("わたし、にほんご、ちょっとしゃべれます")
    } else {
        text_parts.join(" ")
    };

    // Only load the kanji dictionary when the input actually contains kanji (0 ms overhead for kana/Romaji!)
    let synth_text = if !no_dict && contains_kanji(&raw_text) {
        let dict_res = match &dict_path {
            Some(p) if p.is_dir() => KanjiDict::load_from_dir(p),
            Some(p) => KanjiDict::load_from_files(p, None),
            None => KanjiDict::load_default(),
        };
        match dict_res {
            Ok(dict) => {
                let converted = dict.to_kana(&raw_text, true);
                if show_reading {
                    println!("Reading: {converted}");
                }
                converted
            }
            Err(err) => {
                eprintln!("tokiko: 辞書の読み込みに失敗しました ({err})");
                if dict_path.is_some() {
                    process::exit(1);
                }
                raw_text
            }
        }
    } else {
        if show_reading {
            println!("Reading: {raw_text}");
        }
        raw_text
    };

    let opts = KudaOptions {
        preset,
        sr_out,
        flat_hz,
        seed,
        ..KudaOptions::default()
    };

    let res = synth_kuda(&synth_text, &opts);
    if let Err(err) = fs::write(&out_path, &res.wav) {
        eprintln!("tokiko: 書き出しに失敗しました ({out_path}): {err}");
        process::exit(1);
    }

    let dur_s = (res.samples.len() as f64) / (res.sr as f64);
    println!(
        "KUDA ({}, {}Hz): wrote {} ({} bytes, {:.2}s)",
        preset.as_str(),
        res.sr,
        out_path,
        res.wav.len(),
        dur_s
    );
}
