from __future__ import annotations

import argparse
import getpass
import os
import sys
from pathlib import Path

from . import __version__
from .extractors import ArticleExtractor, ExtractionError, VideoExtractor
from .pipeline import LinkToTextPipeline
from .transcription import APITranscriber, TranscriptionAPIError, TranscriptionConfigError


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    maybe_load_env_files()

    pipeline = LinkToTextPipeline(
        article_extractor=ArticleExtractor(),
        video_extractor=VideoExtractor(),
        transcriber=APITranscriber(
            provider=args.provider,
            model=args.model,
            base_url=args.base_url,
            api_key=args.api_key,
            api_key_provider=prompt_api_key(args.provider) if args.ask_api_key else None,
        ),
        keep_temp=args.keep_temp,
    )

    try:
        result = pipeline.run(args.url, args.output, language=args.language)
    except (ExtractionError, TranscriptionAPIError, TranscriptionConfigError, OSError) as exc:
        print(f"失败：{exc}", file=sys.stderr)
        return 1

    print(f"完成：{result.output_path}（来源：{source_label(result.source)}）")
    return 0


def maybe_load_env_files() -> None:
    if os.environ.get("LINK2TXT_SKIP_ENV") == "1":
        return
    try:
        load_env_files(Path.cwd())
    except OSError:
        return


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="link2txt",
        description="把网页正文、视频字幕或视频音频转写成 Markdown 文件。",
    )
    parser.add_argument("url", help="公开可访问的网页或视频链接")
    parser.add_argument("-o", "--output", required=True, help="输出 Markdown 文件路径，或输出目录")
    parser.add_argument(
        "--provider",
        choices=["openai", "siliconflow"],
        default="openai",
        help="音频转写服务，默认 openai",
    )
    parser.add_argument("--model", help="转写模型；不填时使用 provider 默认模型")
    parser.add_argument("--base-url", help="转写接口地址；不填时使用 provider 默认地址")
    parser.add_argument("--api-key", help="运行时传入 API Key；更推荐用 --ask-api-key，避免进入命令历史")
    parser.add_argument("--ask-api-key", action="store_true", help="需要转写时隐藏输入 API Key，不写入文件")
    parser.add_argument("--language", help="语言提示，例如 zh 或 en")
    parser.add_argument("--keep-temp", action="store_true", help="保留下载和切分后的临时音频")
    parser.add_argument("--version", action="version", version=f"%(prog)s {__version__}")
    return parser


def prompt_api_key(provider: str):
    def _prompt() -> str:
        label = "OpenAI" if provider == "openai" else "SiliconFlow"
        return getpass.getpass(f"请输入 {label} API Key（不会显示，也不会写入文件）：")

    return _prompt


def load_env_files(cwd: Path) -> None:
    for name in (".env.local", ".env"):
        path = cwd / name
        if path.exists() and path.is_file():
            load_env_file(path)


def load_env_file(path: Path) -> None:
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip("'\"")
        if key and key not in os.environ:
            os.environ[key] = value


def source_label(source: str) -> str:
    labels = {
        "article": "网页正文",
        "subtitles": "字幕",
        "transcription": "音频转写",
    }
    return labels.get(source, source or "未知")
