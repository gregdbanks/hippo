"""Reads one JSON request per line, answers with a JSON header line and then that many bytes of WAV."""
import io
import json
import os
import select
import sys
import wave

IDLE_SECONDS = 600

out = os.fdopen(os.dup(1), "wb")
os.dup2(2, 1)

import numpy as np
from kokoro_onnx import Kokoro


def to_wav(samples, rate):
    data = io.BytesIO()
    with wave.open(data, "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(rate)
        f.writeframes((np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes())
    return data.getvalue()


def reply(header, body=b""):
    out.write(json.dumps(header).encode() + b"\n" + body)
    out.flush()


def main():
    model, voices, voice = sys.argv[1:4]
    kokoro = Kokoro(model, voices)
    while select.select([sys.stdin], [], [], IDLE_SECONDS)[0]:
        line = sys.stdin.buffer.readline()
        if not line:
            return
        try:
            wav = to_wav(*kokoro.create(json.loads(line)["text"], voice=voice, lang="en-us"))
        except Exception as e:
            reply({"error": str(e)})
        else:
            reply({"bytes": len(wav)}, wav)


main()
