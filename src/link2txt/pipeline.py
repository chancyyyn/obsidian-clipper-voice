from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Callable, Iterable, Protocol
from urllib.parse import urlparse

from .audio import prepare_audio_segments
from .text_utils import (
    ensure_trailing_newline,
    is_useful_text,
    normalize_text,
    safe_filename,
    title_from_url,
)


@dataclass
class PipelineResult:
    text: str = ""
    title: str | None = None
    source: str = ""
    output_path: Path | None = None


class ArticleExtractorProtocol(Protocol):
    def extract(self, url: str) -> PipelineResult:
        ...


class VideoExtractorProtocol(Protocol):
    def get_subtitles(self, url: str, language: str | None = None) -> PipelineResult:
        ...

    def download_audio(self, url: str, workdir: Path) -> tuple[Path, str | None]:
        ...


class TranscriberProtocol(Protocol):
    def transcribe(self, audio_paths: Iterable[Path], language: str | None = None) -> str:
        ...


AudioPreparer = Callable[[Path, Path], list[Path]]


class LinkToTextPipeline:
    def __init__(
        self,
        article_extractor: ArticleExtractorProtocol,
        video_extractor: VideoExtractorProtocol,
        transcriber: TranscriberProtocol,
        min_chars: int = 120,
        keep_temp: bool = False,
        audio_preparer: AudioPreparer | None = None,
    ):
        self.article_extractor = article_extractor
        self.video_extractor = video_extractor
        self.transcriber = transcriber
        self.min_chars = min_chars
        self.keep_temp = keep_temp
        self.audio_preparer = audio_preparer or prepare_audio_segments

    def run(self, url: str, output: str | Path, language: str | None = None) -> PipelineResult:
        output_path = Path(output).expanduser()

        if is_video_page_url(url):
            return self._run_video_flow(url, output_path, language=language)

        article = self.article_extractor.extract(url)
        if is_useful_text(article.text, self.min_chars):
            return self._write_result(article, output_path, fallback_title=title_from_url(url))

        return self._run_video_flow(url, output_path, language=language, article=article)

    def _run_video_flow(
        self,
        url: str,
        output_path: Path,
        language: str | None = None,
        article: PipelineResult | None = None,
    ) -> PipelineResult:
        subtitles = self.video_extractor.get_subtitles(url, language=language)
        if is_useful_text(subtitles.text, self.min_chars):
            fallback_title = article.title if article and article.title else title_from_url(url)
            return self._write_result(subtitles, output_path, fallback_title=fallback_title)

        with TemporaryDirectory(prefix="link2txt-") as tmp:
            workdir = Path(tmp)
            audio_path, title = self.video_extractor.download_audio(url, workdir / "download")
            segments = self.audio_preparer(audio_path, workdir / "segments")
            text = self.transcriber.transcribe(segments, language=language)
            result = PipelineResult(
                text=normalize_text(text),
                title=title or subtitles.title or (article.title if article else None),
                source="transcription",
            )
            written = self._write_result(result, output_path, fallback_title=title_from_url(url))

            if self.keep_temp:
                keep_dir = output_path if output_path.suffix == "" else output_path.parent / f"{output_path.stem}_temp"
                keep_dir.mkdir(parents=True, exist_ok=True)
                for path in [audio_path, *segments]:
                    target = keep_dir / path.name
                    target.write_bytes(path.read_bytes())
            return written

    def _write_result(self, result: PipelineResult, output: Path, fallback_title: str) -> PipelineResult:
        target = resolve_output_path(output, title=result.title, fallback_title=fallback_title)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(ensure_trailing_newline(normalize_text(result.text)), encoding="utf-8")
        result.output_path = target
        return result


def resolve_output_path(output: Path, title: str | None = None, fallback_title: str = "link2txt") -> Path:
    if output.exists() and output.is_dir():
        return output / f"{safe_filename(title, fallback=fallback_title)}.md"
    if output.suffix.lower() in {".md", ".markdown"}:
        return output
    if output.suffix:
        return output
    return output.with_suffix(".md")


def is_video_page_url(url: str) -> bool:
    parsed = urlparse(url)
    host = parsed.netloc.lower()
    if host.startswith("www."):
        host = host[4:]
    path = parsed.path.lower()

    if host.endswith("bilibili.com"):
        return path.startswith(("/video/", "/bangumi/play/", "/medialist/play/"))
    if host == "b23.tv":
        return True
    if host in {"youtu.be", "youtube.com", "m.youtube.com"}:
        return True
    if host.endswith("xiaoyuzhoufm.com"):
        return path.startswith(("/episode/", "/podcast/"))
    if host.endswith("xiaoyuzhoufm.cn"):
        return path.startswith(("/episode/", "/podcast/"))
    return False
