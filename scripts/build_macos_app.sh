#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
mkdir -p "$ROOT_DIR/.build/module-cache" "$ROOT_DIR/.build/clang-cache"

xcrun swiftc \
  -module-cache-path "$ROOT_DIR/.build/module-cache" \
  -Xcc "-fmodules-cache-path=$ROOT_DIR/.build/clang-cache" \
  "$ROOT_DIR/macos/Link2TXT/main.swift" \
  -o "$ROOT_DIR/文案提取.app/Contents/MacOS/文案提取"

chmod +x "$ROOT_DIR/文案提取.app/Contents/MacOS/文案提取"
echo "Built 文案提取.app"
