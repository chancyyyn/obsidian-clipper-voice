import io
import unittest
from contextlib import redirect_stdout
from unittest.mock import patch

from link2txt import cli
from link2txt.pipeline import PipelineResult


class CliTest(unittest.TestCase):
    def test_cli_passes_runtime_api_options_to_transcriber(self):
        captured = {}

        class FakePipeline:
            def __init__(self, article_extractor, video_extractor, transcriber, keep_temp):
                captured["transcriber"] = transcriber
                captured["keep_temp"] = keep_temp

            def run(self, url, output, language=None):
                captured["run"] = (url, output, language)
                return PipelineResult(source="article", output_path="out.md")

        with patch.object(cli, "LinkToTextPipeline", FakePipeline), redirect_stdout(io.StringIO()):
            exit_code = cli.main(
                [
                    "https://example.com/video",
                    "-o",
                    "out.md",
                    "--provider",
                    "siliconflow",
                    "--base-url",
                    "https://api.siliconflow.com/v1",
                    "--api-key",
                    "runtime-key",
                    "--language",
                    "zh",
                ]
            )

        self.assertEqual(exit_code, 0)
        transcriber = captured["transcriber"]
        self.assertEqual(transcriber.provider, "siliconflow")
        self.assertEqual(transcriber.base_url, "https://api.siliconflow.com/v1")
        self.assertEqual(transcriber.api_key, "runtime-key")
        self.assertEqual(captured["run"], ("https://example.com/video", "out.md", "zh"))

    def test_ask_api_key_provider_is_lazy(self):
        transcriber = cli.APITranscriber(
            provider="openai",
            api_key_provider=lambda: (_ for _ in ()).throw(AssertionError("prompted too early")),
        )

        self.assertEqual(transcriber.provider, "openai")

    def test_cli_continues_when_current_directory_is_not_allowed(self):
        captured = {}

        class FakePipeline:
            def __init__(self, article_extractor, video_extractor, transcriber, keep_temp):
                pass

            def run(self, url, output, language=None):
                captured["run"] = (url, output, language)
                return PipelineResult(source="article", output_path="out.md")

        with (
            patch.object(cli.Path, "cwd", side_effect=PermissionError("blocked")),
            patch.object(cli, "LinkToTextPipeline", FakePipeline),
            redirect_stdout(io.StringIO()),
        ):
            exit_code = cli.main(["https://example.com", "-o", "out.md"])

        self.assertEqual(exit_code, 0)
        self.assertEqual(captured["run"], ("https://example.com", "out.md", None))


if __name__ == "__main__":
    unittest.main()
