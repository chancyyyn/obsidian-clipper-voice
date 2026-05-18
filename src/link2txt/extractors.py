from __future__ import annotations

import json
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any
import re

from .pipeline import PipelineResult
from .text_utils import clean_subtitle_text, normalize_text


class ExtractionError(RuntimeError):
    pass


class ArticleExtractor:
    def extract(self, url: str) -> PipelineResult:
        try:
            import trafilatura
        except ImportError:
            return PipelineResult(text="", title=None, source="article")

        downloaded = trafilatura.fetch_url(url)
        if not downloaded:
            return PipelineResult(text="", title=None, source="article")

        extracted = trafilatura.extract(
            downloaded,
            url=url,
            output_format="json",
            include_comments=False,
            include_tables=False,
        )
        if not extracted:
            return PipelineResult(text="", title=None, source="article")

        try:
            payload = json.loads(extracted)
        except json.JSONDecodeError:
            return PipelineResult(text=normalize_text(extracted), title=None, source="article")

        return PipelineResult(
            text=normalize_text(payload.get("text") or ""),
            title=payload.get("title"),
            source="article",
        )


class VideoExtractor:
    def __init__(self, quiet: bool = True):
        self.quiet = quiet

    def _ydl_opts(self) -> dict[str, Any]:
        return {
            "quiet": self.quiet,
            "no_warnings": self.quiet,
            "noplaylist": True,
            "retries": 10,
            "fragment_retries": 10,
            "file_access_retries": 5,
            "extractor_retries": 5,
            "socket_timeout": 30,
            "http_chunk_size": 1024 * 1024,
            "nocheckcertificate": True,
        }

    def get_subtitles(self, url: str, language: str | None = None) -> PipelineResult:
        try:
            from yt_dlp import YoutubeDL
        except ImportError:
            return PipelineResult(text="", title=None, source="subtitles")

        try:
            with YoutubeDL({**self._ydl_opts(), "skip_download": True}) as ydl:
                info = ydl.extract_info(url, download=False)
        except Exception:
            return PipelineResult(text="", title=None, source="subtitles")

        title = info.get("title")
        subtitle_url = self._select_subtitle_url(info, language=language)
        if not subtitle_url:
            return PipelineResult(text="", title=title, source="subtitles")

        try:
            import requests
        except ImportError:
            return PipelineResult(text="", title=title, source="subtitles")

        try:
            response = requests.get(subtitle_url, timeout=30)
            response.raise_for_status()
        except requests.RequestException:
            return PipelineResult(text="", title=title, source="subtitles")

        return PipelineResult(
            text=clean_subtitle_text(response.text),
            title=title,
            source="subtitles",
        )

    def download_audio(self, url: str, workdir: Path) -> tuple[Path, str | None]:
        try:
            from yt_dlp import YoutubeDL
        except ImportError as exc:
            raise ExtractionError("缺少 yt-dlp 依赖，请先运行 pip install -e .") from exc

        workdir.mkdir(parents=True, exist_ok=True)
        before = set(workdir.iterdir())
        opts = {
            **self._ydl_opts(),
            "format": "bestaudio/best",
            "outtmpl": str(workdir / "%(title).120B.%(ext)s"),
            "postprocessors": [
                {
                    "key": "FFmpegExtractAudio",
                    "preferredcodec": "mp3",
                    "preferredquality": "96",
                }
            ],
        }

        try:
            with YoutubeDL(opts) as ydl:
                info = ydl.extract_info(url, download=True)
        except Exception as exc:
            detail = str(exc)
            if is_ssl_eof_error(detail):
                raise ExtractionError(
                    "音频下载失败：下载连接被网站或网络中断了。"
                    "我已经启用了重试和分片下载；如果仍失败，通常是当前网络、代理、站点限流或证书拦截导致。"
                    "可以换网络/代理后重试，或换一个视频链接测试。"
                ) from exc
            raise ExtractionError(f"音频下载失败：{exc}") from exc

        after = [path for path in workdir.iterdir() if path not in before and path.is_file()]
        audio_files = sorted(
            [path for path in after if path.suffix.lower() in {".mp3", ".m4a", ".wav", ".webm", ".opus"}],
            key=lambda path: path.stat().st_mtime,
            reverse=True,
        )
        if not audio_files:
            raise ExtractionError("音频下载完成了，但没有找到生成的音频文件。")
        return audio_files[0], info.get("title")

    def _select_subtitle_url(self, info: dict[str, Any], language: str | None = None) -> str | None:
        subtitles = info.get("subtitles") or {}
        automatic = info.get("automatic_captions") or {}
        for tracks in (subtitles, automatic):
            url = _select_track_from_map(tracks, language=language)
            if url:
                return url
        return None


def _select_track_from_map(tracks: dict[str, list[dict[str, Any]]], language: str | None = None) -> str | None:
    if not tracks:
        return None

    languages = _language_candidates(tracks, language=language)
    for lang in languages:
        formats = tracks.get(lang) or []
        url = _select_format_url(formats)
        if url:
            return url
    return None


def _language_candidates(tracks: dict[str, Any], language: str | None = None) -> list[str]:
    keys = [key for key in tracks.keys() if _is_video_subtitle_language(key)]
    if not language:
        return keys

    normalized = language.lower()
    exact = [key for key in keys if key.lower() == normalized]
    prefix = [key for key in keys if key.lower().startswith(normalized + "-")]
    remaining = [key for key in keys if key not in exact and key not in prefix]
    return exact + prefix + remaining


def _select_format_url(formats: list[dict[str, Any]]) -> str | None:
    preferred_exts = ["vtt", "srt", "ass", "ssa", "ttml", "json", "json3", "srv3", "srv2", "srv1"]
    for ext in preferred_exts:
        for item in formats:
            if item.get("ext") == ext and item.get("url"):
                return item["url"]
    return None


def _is_video_subtitle_language(value: str) -> bool:
    normalized = value.lower().strip()
    if not normalized:
        return False
    blocked = (
        "danmaku",
        "comment",
        "comments",
        "live_chat",
        "live-chat",
        "chat",
        "storyboard",
        "description",
        "metadata",
    )
    if any(token in normalized for token in blocked):
        return False

    if re.match(r"^[a-z]{2,3}([_-][a-z0-9]+)*$", normalized):
        return True
    return normalized in {"chinese", "english", "japanese", "korean"}


def is_ssl_eof_error(value: str) -> bool:
    normalized = value.lower()
    return "unexpected_eof_while_reading" in normalized or "eof occurred in violation of protocol" in normalized


def make_temp_dir(prefix: str = "link2txt-") -> TemporaryDirectory[str]:
    return TemporaryDirectory(prefix=prefix)
