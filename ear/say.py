# /// script
# requires-python = ">=3.10"
# dependencies = ["piper-tts==1.9.0"]
# ///
# One Piper voice reads many lines: ear/say.ts runs one of these per voice. Reads JSON lines
# {"text": ..., "out": ...} on stdin and writes each as a WAV at the voice's own rate. Prints
# nothing; the texts can be the operator's words.
import json
import os
import sys
import wave

import onnxruntime

# Two threads a voice, not every core: bob is shared, and five voices run at once.
_session = onnxruntime.InferenceSession


def _few_threads(path, sess_options=None, **kw):
    options = sess_options or onnxruntime.SessionOptions()
    options.intra_op_num_threads = int(os.environ.get("SAY_THREADS", "2"))
    options.inter_op_num_threads = 1
    return _session(path, sess_options=options, **kw)


onnxruntime.InferenceSession = _few_threads

from piper import PiperVoice  # noqa: E402

voice = PiperVoice.load(sys.argv[1])
for line in sys.stdin:
    job = json.loads(line)
    try:
        with wave.open(job["out"], "wb") as w:
            voice.synthesize_wav(job["text"], w)
    except Exception:
        # A line the voice cannot say (no phonemes) becomes a tenth of a second of silence, so one
        # odd word never stops a build; the recogniser hears nothing, and the probe counts a miss.
        with wave.open(job["out"], "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(voice.config.sample_rate)
            w.writeframes(b"\0\0" * (voice.config.sample_rate // 10))
