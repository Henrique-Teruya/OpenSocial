#!/usr/bin/env python3
"""Offline speech transcription and segment-aligned PT-BR / EN dubbing."""
import argparse
import json
import math
from pathlib import Path
import subprocess
import tempfile

MODELS = Path("/opt/voice")


def transcribe(source):
    from faster_whisper import WhisperModel

    model = WhisperModel(str(MODELS / "whisper"), device="cpu", compute_type="int8")
    segments, info = model.transcribe(source, word_timestamps=True, vad_filter=True)
    return {"language": info.language, "segments": [
        {"start": s.start, "end": s.end, "text": s.text, "words": [
            {"start": w.start, "end": w.end, "word": w.word} for w in (s.words or [])
        ]} for s in segments
    ]}


def ffmpeg(*args):
    subprocess.run(["ffmpeg", "-nostdin", "-y", "-loglevel", "error", *map(str, args)], check=True)


def dub(source, translations, language, output):
    import numpy as np
    import soundfile as sf
    from kokoro_onnx import Kokoro
    from openvoice.api import ToneColorConverter

    segments = json.loads(Path(translations).read_text(encoding="utf-8"))
    base = Kokoro(str(MODELS / "kokoro.onnx"), str(MODELS / "voices.bin"))
    checkpoint = MODELS / "checkpoints_v2/converter"
    converter = ToneColorConverter(str(checkpoint / "config.json"), device="cpu")
    converter.load_ckpt(str(checkpoint / "checkpoint.pth"))
    if not segments:
        raise ValueError("A tradução precisa de pelo menos um segmento.")
    rate = 24000
    with tempfile.TemporaryDirectory() as work:
        tmp = Path(work)
        ref, clean, converted, aligned = [tmp / (name + ".wav") for name in ["ref", "clean", "converted", "aligned"]]
        duration = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", source], text=True).strip())
        samples = np.zeros(math.ceil(duration * rate), dtype=np.float32)
        # Select an actual speech interval, skipping any silent introduction.
        first = segments[0]
        ffmpeg("-ss", first["start"], "-i", source, "-t", min(12, first["end"]-first["start"]), "-vn", "-ac", 1, "-ar", rate, ref)
        target = converter.extract_se(str(ref))
        for s in segments:
            start, end = float(s["start"]), float(s["end"])
            if not 0 <= start < end <= duration + 0.1 or not s["text"].strip():
                raise ValueError("Revise os tempos e a tradução dos segmentos.")
            lang, voice = ("pt-br", "pf_dora") if language == "pt-BR" else ("en-us", "af_heart")
            wave, sr = base.create(s["text"], voice=voice, lang=lang)
            sf.write(clean, wave, sr)
            converter.convert(str(clean), converter.extract_se(str(clean)), target, str(converted), message="OSOC")
            seconds = sf.info(converted).duration
            factor = seconds / (end-start)
            # Cascade small tempo changes to retain pitch and avoid skipping samples.
            steps = max(1, math.ceil(abs(math.log2(factor))))
            tempo = ",".join([f"atempo={factor ** (1/steps):.8f}"] * steps)
            ffmpeg("-i", converted, "-af", tempo, "-ar", rate, "-ac", 1, aligned)
            speech, _ = sf.read(aligned, dtype="float32")
            a = round(start*rate)
            n = min(len(speech), round((end-start)*rate), len(samples)-a)
            samples[a:a+n] += speech[:n]
        sf.write(output, np.clip(samples, -1, 1), rate)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("transcribe").add_argument("source")
    dubbing = commands.add_parser("dub")
    for arg in ["source", "translations"]:
        dubbing.add_argument(arg)
    dubbing.add_argument("language", choices=["pt-BR", "en"])
    dubbing.add_argument("output")
    args = parser.parse_args()
    if args.command == "transcribe":
        print(json.dumps(transcribe(args.source), ensure_ascii=False))
    else:
        dub(args.source, args.translations, args.language, args.output)
