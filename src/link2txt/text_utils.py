from __future__ import annotations

import json
import re
from pathlib import Path
from urllib.parse import urlparse


TIMESTAMP_RE = re.compile(
    r"^\s*(?:\d+\s+)?\d{1,2}:\d{2}(?::\d{2})?[,.]\d{1,3}\s*-->\s*"
)
HTML_TAG_RE = re.compile(r"<[^>]+>")
UNSAFE_FILENAME_RE = re.compile(r'[\\/:*?"<>|\x00-\x1f]+')


def normalize_text(text: str) -> str:
    lines = []
    for line in text.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        cleaned = re.sub(r"\s+", " ", line).strip()
        if cleaned:
            lines.append(cleaned)
    return "\n".join(lines)


def clean_subtitle_text(raw: str) -> str:
    json3_text = _clean_json3_subtitle(raw)
    if json3_text:
        return json3_text
    bilibili_text = _clean_bilibili_bcc_subtitle(raw)
    if bilibili_text:
        return bilibili_text

    cleaned_lines: list[str] = []
    previous = None

    for original_line in raw.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        line = original_line.strip()
        if not line:
            continue
        upper = line.upper()
        if upper in {"WEBVTT", "WEBVTT FILE"}:
            continue
        if upper.startswith(("NOTE", "STYLE", "REGION", "KIND:", "LANGUAGE:")):
            continue
        if line.isdigit():
            continue
        if TIMESTAMP_RE.match(line):
            continue

        line = HTML_TAG_RE.sub("", line)
        line = re.sub(r"\{\\.*?\}", "", line)
        line = re.sub(r"\s+", " ", line).strip()
        if not line or line == previous:
            continue
        cleaned_lines.append(line)
        previous = line

    return "\n".join(cleaned_lines)


def _clean_json3_subtitle(raw: str) -> str:
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError:
        return ""
    if not isinstance(payload, dict):
        return ""

    lines: list[str] = []
    for event in payload.get("events") or []:
        if not isinstance(event, dict):
            continue
        segs = event.get("segs") or []
        text = "".join(seg.get("utf8", "") for seg in segs if isinstance(seg, dict))
        text = re.sub(r"\s+", " ", text).strip()
        if text:
            lines.append(text)
    return "\n".join(lines)


def _clean_bilibili_bcc_subtitle(raw: str) -> str:
    try:
        payload = json.loads(raw)
    except json.JSONDecodeError:
        return ""
    if not isinstance(payload, dict):
        return ""

    lines: list[str] = []
    for item in payload.get("body") or []:
        if not isinstance(item, dict):
            continue
        content = item.get("content")
        if isinstance(content, str):
            text = re.sub(r"\s+", " ", content).strip()
            if text:
                lines.append(text)
    return "\n".join(lines)


def is_useful_text(text: str | None, min_chars: int = 120) -> bool:
    if not text:
        return False
    compact = re.sub(r"\s+", "", text)
    return len(compact) >= min_chars


def safe_filename(value: str | None, fallback: str = "link2txt") -> str:
    if not value:
        return fallback
    value = UNSAFE_FILENAME_RE.sub("_", value)
    value = re.sub(r"\s+", " ", value).strip(" ._")
    return value[:120] or fallback


def title_from_url(url: str) -> str:
    parsed = urlparse(url)
    name = Path(parsed.path).stem or parsed.netloc or "link2txt"
    return safe_filename(name, fallback="link2txt")


def ensure_trailing_newline(text: str) -> str:
    return text.rstrip() + "\n"
