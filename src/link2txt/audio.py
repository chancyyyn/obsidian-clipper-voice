from __future__ import annotations

import subprocess
from pathlib import Path


class AudioError(RuntimeError):
    pass


def prepare_audio_segments(
    audio_path: Path,
    workdir: Path,
    segment_seconds: int = 600,
) -> list[Path]:
    workdir.mkdir(parents=True, exist_ok=True)
    output_pattern = workdir / "segment_%03d.mp3"
    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
        str(audio_path),
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-b:a",
        "64k",
        "-f",
        "segment",
        "-segment_time",
        str(segment_seconds),
        "-reset_timestamps",
        "1",
        str(output_pattern),
    ]
    try:
        subprocess.run(cmd, check=True, capture_output=True, text=True)
    except FileNotFoundError as exc:
        raise AudioError("找不到 ffmpeg，请先安装 ffmpeg。") from exc
    except subprocess.CalledProcessError as exc:
        detail = (exc.stderr or exc.stdout or "").strip()
        raise AudioError(f"音频转换失败：{detail or exc}") from exc

    segments = sorted(workdir.glob("segment_*.mp3"))
    if not segments:
        raise AudioError("音频转换完成了，但没有生成可上传的音频片段。")
    return segments
