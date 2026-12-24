#!/bin/bash
# Sets up the local voice for the Ontology page: a Python environment and the Kokoro model, about 500 MB.
set -euo pipefail
cd "$(dirname "$0")/.."
DEST="$HOME/Library/Application Support/com.gregbanks.hippo/voice"
BASE="https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1"

if ! command -v uv >/dev/null; then
  echo "This needs uv. Install it from https://docs.astral.sh/uv/ and run npm run voice again."
  exit 1
fi

matches() {
  echo "$2  $1" | shasum -a 256 -c --status 2>/dev/null
}

fetch() {
  local name="$1" sum="$2"
  if matches "$DEST/$name" "$sum"; then return; fi
  echo "Downloading $name"
  curl -fL --progress-bar -o "$DEST/$name.part" "$BASE/$name"
  if ! matches "$DEST/$name.part" "$sum"; then
    echo "$name doesn't match its checksum, so it wasn't installed. Try again."
    exit 1
  fi
  mv "$DEST/$name.part" "$DEST/$name"
}

mkdir -p "$DEST"
fetch voices-v1.0.bin bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d
fetch kokoro-v1.0.onnx beb0d1848dee9a49da392cc3df26958d46cfa35d321edf434f52949153f0df3a
uv venv -q --allow-existing -p 3.12 "$DEST/venv"
uv pip sync -q -p "$DEST/venv/bin/python" src-tauri/voice/requirements.txt
echo "The voice is ready. Open Ontology in Hippo and press Listen."
