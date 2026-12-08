# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy<3", "scipy<2", "soundfile<1"]
# ///
"""The real-speech stand-in for scripts/ear-bench.ts until the operator records their own.

Real human speech from two public datasets, read through the Hugging Face datasets server so only
the clips used are downloaded:

  VCTK (CC-BY 4.0): read sentences, close mic, speakers of many English accents.
  EdAcc (CC-BY-SA 4.0): conversations between speakers of about 40 accents of English.

Each clip is written twice: as recorded, and "noisy" (room echo with RT60 0.4 s and the direct sound
6 dB above the echo, then babble from four other clips of the corpus at 10 dB SNR). A fixed seed
picks the same clips and noise each run. With an index.json already in out-dir, it remixes the
noisy clips from the clean ones on disk instead of downloading again.

  uv run scripts/ear-public.py [out-dir]     default ~/.local/share/t3ven-ear/public

Writes <out>/index.json in the shape ear-bench.ts reads: file, text, seconds, set, speaker, accent.
"""

import io
import json
import os
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import fftconvolve, resample_poly

RATE = 16000
ROWS = "https://datasets-server.huggingface.co/rows"
SEED = 20261208


def fetch(url: str) -> bytes:
    """The datasets server answers 429 past a few requests a second, so pace and back off."""
    for attempt in range(8):
        time.sleep(1.0)
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                return r.read()
        except Exception as e:
            print(f"  {e}, retrying", file=sys.stderr)
            time.sleep(15 * (attempt + 1))
    raise RuntimeError(f"fetch failed: {url[:120]}")


def rows(dataset: str, config: str, split: str, offset: int, length: int) -> list[dict]:
    q = urllib.parse.urlencode({"dataset": dataset, "config": config, "split": split, "offset": offset, "length": length})
    return [x["row"] for x in json.loads(fetch(f"{ROWS}?{q}"))["rows"]]


def audio(src: str) -> np.ndarray:
    data, rate = sf.read(io.BytesIO(fetch(src)), dtype="float32", always_2d=True)
    mono = data.mean(axis=1)
    g = np.gcd(rate, RATE)
    return resample_poly(mono, RATE // g, rate // g).astype(np.float32)


def plain(text: str) -> bool:
    return all(c.isalpha() or c in " '" for c in text)


def vctk(n: int) -> list[dict]:
    total, per = 88156, 88156 // n
    out, seen_text = [], set()
    for i in range(n):
        for row in rows("sanchit-gandhi/vctk", "default", "train", i * per + 37, 12):
            # text ids 001-024 are the elicitation paragraph every speaker reads; skip repeats
            if row["text"] in seen_text or int(row["text_id"]) <= 24:
                continue
            seen_text.add(row["text"])
            out.append({"source": "vctk", "speaker": row["speaker_id"], "accent": row["accent"] or "unknown", "text": row["text"], "src": row["audio"][0]["src"]})
            break
    return out


def edacc(n: int) -> list[dict]:
    total, pages = 9289, n // 2
    out = []
    for i in range(pages):
        picked = 0
        for row in rows("edinburghcstr/edacc", "default", "test", i * (total // pages) + 11, 60):
            words = row["text"].split()
            if picked == 2 or len(words) < 5 or not plain(row["text"]):
                continue
            out.append({"source": "edacc", "speaker": row["speaker"], "accent": row["accent"], "text": row["text"].lower(), "src": row["audio"][0]["src"]})
            picked += 1
    return out


def room(rng: np.random.Generator, rt60: float = 0.4, drr_db: float = 6.0) -> np.ndarray:
    """A synthetic room impulse response: the direct path, then exponentially decaying noise whose
    energy sits drr_db below it. A head-worn mic is close to the mouth, so the direct path dominates."""
    t = np.arange(int(rt60 * RATE)) / RATE
    tail = rng.standard_normal(t.size) * np.exp(-6.9 * t / rt60)
    tail[: int(0.005 * RATE)] = 0
    tail *= np.sqrt(10 ** (-drr_db / 10) / (tail**2).sum())
    tail[0] = 1.0
    return tail.astype(np.float32)


def noisy(clean: np.ndarray, others: list[np.ndarray], rng: np.random.Generator, snr_db: float = 10.0) -> np.ndarray:
    wet = fftconvolve(clean, room(rng))[: clean.size]
    wet *= np.sqrt((clean**2).mean() / max((wet**2).mean(), 1e-12))
    babble = np.zeros_like(clean)
    for o in others:
        start = rng.integers(0, max(1, o.size - clean.size)) if o.size > clean.size else 0
        piece = np.resize(o[start : start + clean.size], clean.size)
        babble += piece / max(np.sqrt((piece**2).mean()), 1e-6)
    speech_power = (wet**2).mean()
    babble *= np.sqrt(speech_power / max((babble**2).mean(), 1e-12) / 10 ** (snr_db / 10))
    out = wet + babble
    peak = np.abs(out).max()
    return out / peak * 0.9 if peak > 0.99 else out


def pad(x: np.ndarray) -> np.ndarray:
    """250 ms of silence before and 300 ms after, as in scripts/ear-corpus.ts: release lands at the end."""
    return np.concatenate([np.zeros(4000, np.float32), x, np.zeros(4800, np.float32)])


def main() -> None:
    out = Path(sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser("~/.local/share/t3ven-ear/public"))
    out.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(SEED)
    clips = []
    if (out / "index.json").exists():
        for e in json.loads((out / "index.json").read_text()):
            if e["set"].endswith("-clean"):
                x, _ = sf.read(e["file"], dtype="float32")
                clips.append({"source": e["set"].removesuffix("-clean"), "speaker": e["speaker"], "accent": e["accent"], "text": e["text"], "samples": x[4000:-4800]})
    else:
        picks = vctk(48) + edacc(48)
        for i, p in enumerate(picks):
            x = audio(p["src"])
            if not 1.5 <= x.size / RATE <= 12:
                continue
            clips.append({**p, "samples": x})
            print(f"{i + 1}/{len(picks)} {p['source']} {p['accent']}", file=sys.stderr)
    index = []
    for i, c in enumerate(clips):
        others = [clips[j]["samples"] for j in rng.choice([j for j in range(len(clips)) if clips[j]["speaker"] != c["speaker"]], 4, replace=False)]
        for cond, x in (("clean", c["samples"]), ("noisy", noisy(c["samples"], others, rng))):
            file = out / f"{c['source']}-{i:03d}-{cond}.wav"
            sf.write(file, pad(x), RATE, subtype="PCM_16")
            index.append({"file": str(file), "text": c["text"], "seconds": round((x.size + 8800) / RATE, 3), "set": f"{c['source']}-{cond}", "speaker": c["speaker"], "accent": c["accent"]})
    (out / "index.json").write_text(json.dumps(index, indent=1))
    print(f"{len(index)} clips in {out}")


if __name__ == "__main__":
    main()
