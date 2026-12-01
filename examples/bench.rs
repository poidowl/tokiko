use std::time::Instant;
use tokiko::{synth_kuda, KudaOptions};

fn main() {
    let text = "わたし、にほんご、ちょっとしゃべれます";
    let opts = KudaOptions::default();

    // Cold / first run
    let t0 = Instant::now();
    let res = synth_kuda(text, &opts);
    let cold_ms = t0.elapsed().as_secs_f64() * 1000.0;
    let audio_s = (res.samples.len() as f64) / (res.sr as f64);

    // Warm runs
    let runs = 20;
    let mut times = Vec::with_capacity(runs);
    for _ in 0..runs {
        let s = Instant::now();
        let out = synth_kuda(text, &opts);
        let ms = s.elapsed().as_secs_f64() * 1000.0;
        std::hint::black_box(&out.wav);
        times.push(ms);
    }
    times.sort_by(|a, b| a.total_cmp(b));
    let median_ms = times[runs / 2];
    let min_ms = times[0];
    let rtf = (audio_s * 1000.0) / median_ms;

    println!("Audio duration : {:.3} s ({} samples @ {} Hz)", audio_s, res.samples.len(), res.sr);
    println!("First run      : {:.2} ms", cold_ms);
    println!("Warm median    : {:.2} ms ({:.1}x realtime)", median_ms, rtf);
    println!("Warm min       : {:.2} ms ({:.1}x realtime)", min_ms, (audio_s * 1000.0) / min_ms);
}
