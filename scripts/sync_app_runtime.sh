#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_PYTHON_DIR="$ROOT_DIR/文案提取.app/Contents/Resources/python"
APP_SRC_DIR="$APP_PYTHON_DIR/src"
APP_SITE_PACKAGES="$APP_PYTHON_DIR/site-packages"
VENV_SITE_PACKAGES="$ROOT_DIR/.venv/lib/python3.14/site-packages"

if [[ ! -d "$VENV_SITE_PACKAGES" ]]; then
  echo "Missing .venv dependencies. Run: python3 -m venv .venv && .venv/bin/python -m pip install -e ." >&2
  exit 1
fi

rm -rf "$APP_SRC_DIR/link2txt" "$APP_SITE_PACKAGES"
mkdir -p "$APP_SRC_DIR" "$APP_SITE_PACKAGES"

cp -R "$ROOT_DIR/src/link2txt" "$APP_SRC_DIR/link2txt"

for name in \
  requests trafilatura yt_dlp charset_normalizer idna urllib3 certifi \
  courlan htmldate justext lxml lxml_html_clean dateparser dateparser_data \
  dateparser_cli dateparser_scripts dateutil pytz regex tld babel tzlocal
do
  if [[ -e "$VENV_SITE_PACKAGES/$name" ]]; then
    cp -R "$VENV_SITE_PACKAGES/$name" "$APP_SITE_PACKAGES/$name"
  fi
done

if [[ -e "$VENV_SITE_PACKAGES/six.py" ]]; then
  cp "$VENV_SITE_PACKAGES/six.py" "$APP_SITE_PACKAGES/six.py"
fi

find "$VENV_SITE_PACKAGES" -maxdepth 1 -name "*.dist-info" -exec cp -R {} "$APP_SITE_PACKAGES/" \;
find "$VENV_SITE_PACKAGES" -maxdepth 1 -name "*__mypyc*.so" -exec cp {} "$APP_SITE_PACKAGES/" \;

chmod +x "$ROOT_DIR/文案提取.app/Contents/MacOS/文案提取"
echo "Synced app runtime into 文案提取.app"
