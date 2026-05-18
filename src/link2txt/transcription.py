from __future__ import annotations

import json
import mimetypes
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Iterable
from urllib.parse import urlparse

from .text_utils import normalize_text


OPENAI_TRANSCRIPTIONS_URL = "https://api.openai.com/v1/audio/transcriptions"
SILICONFLOW_TRANSCRIPTIONS_URL = "https://api.siliconflow.cn/v1/audio/transcriptions"
OPENAI_DEFAULT_MODEL = "gpt-4o-mini-transcribe"
SILICONFLOW_DEFAULT_MODEL = "FunAudioLLM/SenseVoiceSmall"


class TranscriptionConfigError(RuntimeError):
    pass


class TranscriptionAPIError(RuntimeError):
    pass


@dataclass(frozen=True)
class ProviderConfig:
    name: str
    api_key: str
    base_url: str
    model: str


def build_provider_config(
    provider: str,
    model: str | None = None,
    base_url: str | None = None,
    api_key: str | None = None,
) -> ProviderConfig:
    normalized = provider.lower().strip()
    if normalized == "openai":
        resolved_key = api_key or os.environ.get("OPENAI_API_KEY")
        if not resolved_key:
            raise TranscriptionConfigError("缺少 OPENAI_API_KEY。可以放到 .env.local，也可以运行时加 --ask-api-key 手动输入。")
        return ProviderConfig(
            name="openai",
            api_key=resolved_key,
            base_url=normalize_transcription_url(base_url or OPENAI_TRANSCRIPTIONS_URL),
            model=model or OPENAI_DEFAULT_MODEL,
        )

    if normalized == "siliconflow":
        resolved_key = api_key or os.environ.get("SILICONFLOW_API_KEY")
        if not resolved_key:
            raise TranscriptionConfigError("缺少 SILICONFLOW_API_KEY。可以放到 .env.local，也可以运行时加 --ask-api-key 手动输入。")
        return ProviderConfig(
            name="siliconflow",
            api_key=resolved_key,
            base_url=normalize_transcription_url(base_url or SILICONFLOW_TRANSCRIPTIONS_URL),
            model=model or SILICONFLOW_DEFAULT_MODEL,
        )

    raise TranscriptionConfigError("provider 只能是 openai 或 siliconflow。")


def normalize_transcription_url(url: str) -> str:
    cleaned = url.strip().rstrip("/")
    if cleaned.endswith("/audio/transcriptions"):
        return cleaned

    parsed = urlparse(cleaned)
    if not parsed.scheme or not parsed.netloc:
        return cleaned
    if parsed.path.rstrip("/") == "/v1":
        return f"{cleaned}/audio/transcriptions"
    if parsed.path in {"", "/"}:
        return f"{cleaned}/v1/audio/transcriptions"
    return cleaned


class APITranscriber:
    def __init__(
        self,
        provider: str = "openai",
        model: str | None = None,
        base_url: str | None = None,
        api_key: str | None = None,
        api_key_provider: Callable[[], str] | None = None,
        config: ProviderConfig | None = None,
    ):
        self.provider = provider
        self.model = model
        self.base_url = base_url
        self.api_key = api_key
        self.api_key_provider = api_key_provider
        self._config = config

    @property
    def config(self) -> ProviderConfig:
        if self._config is None:
            api_key = self.api_key
            if not api_key and self.api_key_provider is not None:
                api_key = self.api_key_provider().strip()
                if not api_key:
                    raise TranscriptionConfigError("没有输入 API Key，无法进行音频转写。")
            self._config = build_provider_config(self.provider, self.model, self.base_url, api_key=api_key)
        return self._config

    def transcribe(self, audio_paths: Iterable[Path], language: str | None = None) -> str:
        parts = [self._transcribe_one(Path(path), language=language) for path in audio_paths]
        return normalize_text("\n".join(part for part in parts if part.strip()))

    def _transcribe_one(self, audio_path: Path, language: str | None = None) -> str:
        try:
            import requests
        except ImportError as exc:
            raise TranscriptionConfigError("缺少 requests 依赖，请先运行 pip install -e .") from exc

        config = self.config
        mime_type = mimetypes.guess_type(audio_path.name)[0] or "application/octet-stream"
        data = {
            "model": config.model,
            "response_format": "json",
        }
        if language:
            data["language"] = language

        with audio_path.open("rb") as file_obj:
            files = {"file": (audio_path.name, file_obj, mime_type)}
            try:
                response = requests.post(
                    config.base_url,
                    headers={"Authorization": f"Bearer {config.api_key}"},
                    data=data,
                    files=files,
                    timeout=(30, 900),
                )
            except requests.RequestException as exc:
                raise TranscriptionAPIError(f"转写请求失败：{exc}") from exc

        if response.status_code >= 400:
            detail = response.text[:500].strip()
            raise TranscriptionAPIError(f"{config.name} 转写失败，HTTP {response.status_code}：{detail}")

        return _extract_text_from_response(response.text)


def _extract_text_from_response(body: str) -> str:
    try:
        payload = json.loads(body)
    except json.JSONDecodeError:
        return normalize_text(body)

    if isinstance(payload, dict):
        text = payload.get("text")
        if isinstance(text, str):
            return normalize_text(text)
        choices = payload.get("choices")
        if isinstance(choices, list):
            values = []
            for choice in choices:
                if isinstance(choice, dict):
                    value = choice.get("text") or choice.get("message", {}).get("content")
                    if isinstance(value, str):
                        values.append(value)
            return normalize_text("\n".join(values))
    raise TranscriptionAPIError("转写接口返回了结果，但里面没有找到 text 字段。")
