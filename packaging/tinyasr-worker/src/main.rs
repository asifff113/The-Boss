//! Standalone worker and benchmark CLI for TinyASR.
//!
//! Server mode (no CLI arguments): reads tab-separated commands from stdin and
//! writes one JSON line per response to stdout. Exits when stdin closes.
//!
//!   PING
//!   LOAD\t<threads>\t<tzf_path>\t<vad_path>\t<para_path_or_empty>
//!   READ\t<num_samples>\t<lang>\t<beam>\t<context_phrases_pipe_separated>
//!     (followed immediately by <num_samples * 2> raw little-endian PCM16 bytes)
//!   QUIT
//!
//! Benchmark mode:
//!   tinyasr-worker --bench <tzf> <vad> [para|-] [--threads N] [--lang en] [--beam 4] <wav>...

#![forbid(unsafe_code)]

use std::io::{self, BufRead, BufReader, Read, Write};
use std::path::Path;
use std::time::Instant;
use tinyasr::{Models, Transcription, Word};

fn json_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 2);
    out.push('"');
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                use std::fmt::Write as _;
                let _ = write!(out, "\\u{:04x}", c as u32);
            }
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

fn json_error(msg: &str) -> String {
    format!("{{\"ok\":false,\"error\":{}}}", json_escape(msg))
}

fn join_words(words: &[Word]) -> String {
    let mut out = String::new();
    for w in words {
        if !out.is_empty() && !w.join && !w.text.starts_with('\n') && !out.ends_with('\n') {
            out.push(' ');
        }
        out.push_str(&w.text);
    }
    out.trim().to_string()
}

fn transcribe_samples(
    models: &Models,
    samples: &[f32],
    lang: &str,
    beam: usize,
    phrases: &[&str],
) -> Result<(String, f64), String> {
    let started = Instant::now();
    let mut tr = Transcription::new(models, lang, beam)?;
    if !phrases.is_empty() {
        tr.set_context_phrases(phrases, 0.0);
    }
    tr.push(samples);
    tr.finish();
    let mut words = Vec::new();
    for piece in tr {
        words.extend(piece);
    }
    let took_ms = started.elapsed().as_secs_f64() * 1000.0;
    Ok((join_words(&words), took_ms))
}

fn load_models(
    tzf: &str,
    vad: &str,
    para: &str,
    threads: usize,
) -> Result<(Models, f64, f64), String> {
    let started = Instant::now();
    let mut models = Models::load_file(Path::new(tzf), Path::new(vad)).map_err(|e| e.to_string())?;
    if !para.is_empty() && para != "-" {
        models
            .set_para_file(Some(Path::new(para)))
            .map_err(|e| e.to_string())?;
    }
    models.set_threads(threads.max(1));
    let load_ms = started.elapsed().as_secs_f64() * 1000.0;

    // Warm up on 1 second of silence so the first real command is quick.
    let warm_lang = models
        .langs()
        .into_iter()
        .find(|l| l.eq_ignore_ascii_case("en"))
        .unwrap_or_else(|| models.langs().into_iter().next().unwrap_or("en"))
        .to_string();
    let warm_started = Instant::now();
    let silence = vec![0.0f32; 16_000];
    let _ = transcribe_samples(&models, &silence, &warm_lang, 1, &[])?;
    let warm_ms = warm_started.elapsed().as_secs_f64() * 1000.0;
    Ok((models, load_ms, warm_ms))
}

fn read_wav_f32(path: &str) -> Result<(Vec<f32>, u32), String> {
    let data = std::fs::read(path).map_err(|e| format!("cannot read {path}: {e}"))?;
    if data.len() < 44 || &data[0..4] != b"RIFF" || &data[8..12] != b"WAVE" {
        return Err(format!("{path}: not a WAV file"));
    }
    let mut pos = 12;
    let mut channels = 0u16;
    let mut sample_rate = 0u32;
    let mut bits_per_sample = 0u16;
    let mut audio_format = 0u16;
    let mut pcm: Option<&[u8]> = None;
    while pos + 8 <= data.len() {
        let id = &data[pos..pos + 4];
        let size = u32::from_le_bytes(data[pos + 4..pos + 8].try_into().unwrap()) as usize;
        pos += 8;
        let end = pos.saturating_add(size).min(data.len());
        if id == b"fmt " && end - pos >= 16 {
            audio_format = u16::from_le_bytes(data[pos..pos + 2].try_into().unwrap());
            channels = u16::from_le_bytes(data[pos + 2..pos + 4].try_into().unwrap());
            sample_rate = u32::from_le_bytes(data[pos + 4..pos + 8].try_into().unwrap());
            bits_per_sample = u16::from_le_bytes(data[pos + 14..pos + 16].try_into().unwrap());
        } else if id == b"data" {
            pcm = Some(&data[pos..end]);
            break;
        }
        pos = end + (size & 1);
    }
    let pcm = pcm.ok_or_else(|| format!("{path}: missing data chunk"))?;
    if channels != 1 || sample_rate != 16_000 {
        return Err(format!(
            "{path}: expected mono 16 kHz WAV (got {channels} ch, {sample_rate} Hz)"
        ));
    }
    let samples = match (audio_format, bits_per_sample) {
        (1, 16) => pcm
            .chunks_exact(2)
            .map(|b| i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.0)
            .collect(),
        (3, 32) => pcm
            .chunks_exact(4)
            .map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]))
            .collect(),
        _ => {
            return Err(format!(
                "{path}: unsupported WAV format={audio_format} bits={bits_per_sample}"
            ));
        }
    };
    Ok((samples, sample_rate))
}

fn run_bench(args: &[String]) -> i32 {
    if args.len() < 3 {
        eprintln!(
            "Usage: tinyasr-worker --bench <tzf> <vad> [para|-] [--threads N] [--lang en] [--beam 4] <wav>..."
        );
        return 2;
    }
    let tzf = &args[0];
    let vad = &args[1];
    let mut idx = 2;
    let mut para = "";
    if idx < args.len() && !args[idx].starts_with("--") && !args[idx].ends_with(".wav") {
        para = &args[idx];
        idx += 1;
    }
    let mut threads = 4usize;
    let mut lang = "en".to_string();
    let mut beam = tinyasr::DEFAULT_BEAM;
    let mut wavs = Vec::new();
    while idx < args.len() {
        match args[idx].as_str() {
            "--threads" if idx + 1 < args.len() => {
                threads = args[idx + 1].parse().unwrap_or(threads);
                idx += 2;
            }
            "--lang" if idx + 1 < args.len() => {
                lang = args[idx + 1].clone();
                idx += 2;
            }
            "--beam" if idx + 1 < args.len() => {
                beam = args[idx + 1].parse().unwrap_or(beam);
                idx += 2;
            }
            other => {
                wavs.push(other.to_string());
                idx += 1;
            }
        }
    }
    let (models, load_ms, warm_ms) = match load_models(tzf, vad, para, threads) {
        Ok(v) => v,
        Err(e) => {
            println!("{}", json_error(&e));
            return 1;
        }
    };
    let langs = models
        .langs()
        .iter()
        .map(|l| json_escape(l))
        .collect::<Vec<_>>()
        .join(",");
    println!(
        "{{\"event\":\"loaded\",\"version\":{},\"threads\":{},\"beam\":{},\"langs\":[{langs}],\"load_ms\":{load_ms:.1},\"warm_ms\":{warm_ms:.1}}}",
        tinyasr::version(),
        threads,
        beam
    );
    for wav in &wavs {
        match read_wav_f32(wav) {
            Ok((samples, rate)) => {
                let audio_s = samples.len() as f64 / rate as f64;
                match transcribe_samples(&models, &samples, &lang, beam, &[]) {
                    Ok((text, took_ms)) => {
                        let rtf = if audio_s > 0.0 {
                            (took_ms / 1000.0) / audio_s
                        } else {
                            0.0
                        };
                        println!(
                            "{{\"file\":{},\"audio_s\":{audio_s:.3},\"took_ms\":{took_ms:.1},\"rtf\":{rtf:.4},\"text\":{}}}",
                            json_escape(wav),
                            json_escape(&text)
                        );
                    }
                    Err(e) => println!(
                        "{{\"file\":{},\"ok\":false,\"error\":{}}}",
                        json_escape(wav),
                        json_escape(&e)
                    ),
                }
            }
            Err(e) => println!(
                "{{\"file\":{},\"ok\":false,\"error\":{}}}",
                json_escape(wav),
                json_escape(&e)
            ),
        }
    }
    0
}

fn reply(out: &mut impl Write, line: &str) -> io::Result<()> {
    writeln!(out, "{line}")?;
    out.flush()
}

fn run_server() -> i32 {
    let stdin = io::stdin();
    let mut reader = BufReader::new(stdin.lock());
    let stdout = io::stdout();
    let mut out = stdout.lock();
    let mut models: Option<Models> = None;
    let mut line = String::new();
    let mut pcm_buf: Vec<u8> = Vec::new();
    let mut samples: Vec<f32> = Vec::new();

    loop {
        line.clear();
        let n = match reader.read_line(&mut line) {
            Ok(n) => n,
            Err(_) => break,
        };
        if n == 0 {
            break;
        }
        let cmd = line.trim_end_matches(&['\r', '\n'][..]);
        if cmd.is_empty() {
            continue;
        }
        let mut parts = cmd.split('\t');
        let op = parts.next().unwrap_or("");
        let response = match op {
            "QUIT" => {
                let _ = reply(&mut out, "{\"ok\":true}");
                break;
            }
            "PING" => format!("{{\"ok\":true,\"version\":{}}}", tinyasr::version()),
            "LOAD" => {
                let threads = parts
                    .next()
                    .and_then(|s| s.parse::<usize>().ok())
                    .unwrap_or(4);
                let tzf = parts.next().unwrap_or("");
                let vad = parts.next().unwrap_or("");
                let para = parts.next().unwrap_or("");
                if tzf.is_empty() || vad.is_empty() {
                    json_error("LOAD requires model and vad paths.")
                } else {
                    match load_models(tzf, vad, para, threads) {
                        Ok((m, load_ms, warm_ms)) => {
                            let langs = m
                                .langs()
                                .iter()
                                .map(|l| json_escape(l))
                                .collect::<Vec<_>>()
                                .join(",");
                            let chunk_ms = m.chunk_ms();
                            models = Some(m);
                            format!(
                                "{{\"ok\":true,\"version\":{},\"chunk_ms\":{chunk_ms},\"langs\":[{langs}],\"load_ms\":{load_ms:.1},\"warm_ms\":{warm_ms:.1}}}",
                                tinyasr::version()
                            )
                        }
                        Err(e) => json_error(&e),
                    }
                }
            }
            "READ" => {
                let num_samples = match parts.next().and_then(|s| s.parse::<usize>().ok()) {
                    Some(v) if v <= 16_000 * 600 => v,
                    _ => {
                        let _ = reply(&mut out, &json_error("Invalid sample count."));
                        break;
                    }
                };
                let lang = parts.next().unwrap_or("en");
                let beam = parts
                    .next()
                    .and_then(|s| s.parse::<usize>().ok())
                    .unwrap_or(tinyasr::DEFAULT_BEAM);
                let raw_phrases = parts.next().unwrap_or("");
                let byte_len = num_samples * 2;
                pcm_buf.resize(byte_len, 0);
                if let Err(e) = reader.read_exact(&mut pcm_buf) {
                    let _ = reply(&mut out, &json_error(&format!("Failed reading audio: {e}")));
                    break;
                }
                match models.as_ref() {
                    None => json_error("Model is not loaded."),
                    Some(m) => {
                        samples.clear();
                        samples.reserve(num_samples);
                        for chunk in pcm_buf.chunks_exact(2) {
                            samples.push(i16::from_le_bytes([chunk[0], chunk[1]]) as f32 / 32768.0);
                        }
                        let phrases: Vec<&str> = raw_phrases
                            .split('|')
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .collect();
                        match transcribe_samples(m, &samples, lang, beam, &phrases) {
                            Ok((text, took_ms)) => format!(
                                "{{\"ok\":true,\"text\":{},\"took_ms\":{took_ms:.1}}}",
                                json_escape(&text)
                            ),
                            Err(e) => json_error(&e),
                        }
                    }
                }
            }
            other => json_error(&format!("Unknown command: {other}")),
        };
        if reply(&mut out, &response).is_err() {
            break;
        }
    }
    0
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let code = if args.first().map(String::as_str) == Some("--bench") {
        run_bench(&args[1..])
    } else {
        run_server()
    };
    std::process::exit(code);
}
