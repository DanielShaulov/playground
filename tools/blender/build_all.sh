#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

blender --background --python tools/blender/build_arch.py
blender --background --python tools/blender/build_props.py
blender --background --python tools/blender/build_chars.py
blender --background --python tools/blender/build_fractures.py
node tools/blender/verify_assets.mjs
