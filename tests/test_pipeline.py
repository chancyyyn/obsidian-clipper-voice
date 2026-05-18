from pathlib import Path
import unittest

from link2txt.pipeline import LinkToTextPipeline, PipelineResult, is_video_page_url


class FakeArticleExtractor:
    def __init__(self, text="", title="Article Title"):
        self.text = text
        self.title = title

    def extract(self, url):
        return PipelineResult(text=self.text, title=self.title, source="article")


class FakeVideoExtractor:
    def __init__(self, subtitles="", audio_path=None, title="Video Title"):
        self.subtitles = subtitles
        self.audio_path = audio_path
        self.title = title

    def get_subtitles(self, url, language=None):
        return PipelineResult(text=self.subtitles, title=self.title, source="subtitles")

    def download_audio(self, url, workdir):
        return self.audio_path or Path(workdir) / "audio.m4a", self.title


class FakeTranscriber:
    def __init__(self, text):
        self.text = text
        self.calls = []

    def transcribe(self, audio_paths, language=None):
        self.calls.append((list(audio_paths), language))
        return self.text


class PipelineTest(unittest.TestCase):
    def test_pipeline_prefers_article_text(self):
        import tempfile

        with tempfile.TemporaryDirectory() as temp_dir:
            tmp_path = Path(temp_dir)
            output = tmp_path / "out.md"
            pipeline = LinkToTextPipeline(
                article_extractor=FakeArticleExtractor(text="This is a long enough article body."),
                video_extractor=FakeVideoExtractor(subtitles="This subtitle should not be used."),
                transcriber=FakeTranscriber("Transcribed text"),
                min_chars=20,
            )

            result = pipeline.run("https://example.com/post", output)

            self.assertEqual(result.output_path, output)
            self.assertEqual(output.read_text(encoding="utf-8"), "This is a long enough article body.\n")
            self.assertEqual(result.source, "article")

    def test_pipeline_uses_subtitles_before_audio(self):
        import tempfile

        with tempfile.TemporaryDirectory() as temp_dir:
            tmp_path = Path(temp_dir)
            output_dir = tmp_path / "texts"
            output_dir.mkdir()
            pipeline = LinkToTextPipeline(
                article_extractor=FakeArticleExtractor(text="too short"),
                video_extractor=FakeVideoExtractor(subtitles="These subtitles are long enough to use."),
                transcriber=FakeTranscriber("Transcribed text"),
                min_chars=20,
            )

            result = pipeline.run("https://example.com/video", output_dir)

            self.assertEqual(result.output_path, output_dir / "Video Title.md")
            self.assertEqual(result.output_path.read_text(encoding="utf-8"), "These subtitles are long enough to use.\n")
            self.assertEqual(result.source, "subtitles")

    def test_pipeline_adds_markdown_extension_for_bare_output_file(self):
        import tempfile

        with tempfile.TemporaryDirectory() as temp_dir:
            tmp_path = Path(temp_dir)
            pipeline = LinkToTextPipeline(
                article_extractor=FakeArticleExtractor(text="This is a long enough article body."),
                video_extractor=FakeVideoExtractor(subtitles=""),
                transcriber=FakeTranscriber("Transcribed text"),
                min_chars=20,
            )

            result = pipeline.run("https://example.com/post", tmp_path / "notes")

            self.assertEqual(result.output_path, tmp_path / "notes.md")
            self.assertEqual(result.output_path.read_text(encoding="utf-8"), "This is a long enough article body.\n")

    def test_pipeline_falls_back_to_transcription(self):
        import tempfile

        with tempfile.TemporaryDirectory() as temp_dir:
            tmp_path = Path(temp_dir)
            audio = tmp_path / "audio.m4a"
            audio.write_bytes(b"fake audio")
            transcriber = FakeTranscriber("Transcribed fallback text")
            pipeline = LinkToTextPipeline(
                article_extractor=FakeArticleExtractor(text=""),
                video_extractor=FakeVideoExtractor(subtitles="", audio_path=audio),
                transcriber=transcriber,
                min_chars=20,
                audio_preparer=lambda audio_path, workdir: [audio_path],
            )

            result = pipeline.run("https://example.com/video", tmp_path / "out.md", language="zh")

            self.assertEqual(result.source, "transcription")
            self.assertEqual(result.output_path.read_text(encoding="utf-8"), "Transcribed fallback text\n")
            self.assertEqual(transcriber.calls, [([audio], "zh")])

    def test_bilibili_video_skips_webpage_article_and_falls_back_to_transcription(self):
        import tempfile

        with tempfile.TemporaryDirectory() as temp_dir:
            tmp_path = Path(temp_dir)
            audio = tmp_path / "audio.m4a"
            audio.write_bytes(b"fake audio")
            transcriber = FakeTranscriber("Real video transcription")
            pipeline = LinkToTextPipeline(
                article_extractor=FakeArticleExtractor(
                    text="This is a long Bilibili webpage text, but it is not the actual video subtitle."
                ),
                video_extractor=FakeVideoExtractor(subtitles="", audio_path=audio),
                transcriber=transcriber,
                min_chars=20,
                audio_preparer=lambda audio_path, workdir: [audio_path],
            )

            result = pipeline.run("https://www.bilibili.com/video/BV1234567890", tmp_path / "out.md")

            self.assertEqual(result.source, "transcription")
            self.assertEqual(result.output_path.read_text(encoding="utf-8"), "Real video transcription\n")

    def test_xiaoyuzhou_episode_skips_shownotes_and_falls_back_to_transcription(self):
        import tempfile

        with tempfile.TemporaryDirectory() as temp_dir:
            tmp_path = Path(temp_dir)
            audio = tmp_path / "audio.m4a"
            audio.write_bytes(b"fake audio")
            transcriber = FakeTranscriber("Actual podcast transcript")
            pipeline = LinkToTextPipeline(
                article_extractor=FakeArticleExtractor(
                    text="These are long shownotes, links, timeline and references, not the actual spoken content."
                ),
                video_extractor=FakeVideoExtractor(subtitles="", audio_path=audio, title="Podcast Episode"),
                transcriber=transcriber,
                min_chars=20,
                audio_preparer=lambda audio_path, workdir: [audio_path],
            )

            result = pipeline.run("https://www.xiaoyuzhoufm.com/episode/abc123", tmp_path / "out.md")

            self.assertEqual(result.source, "transcription")
            self.assertEqual(result.output_path.read_text(encoding="utf-8"), "Actual podcast transcript\n")

    def test_xiaoyuzhou_urls_are_media_pages(self):
        self.assertTrue(is_video_page_url("https://www.xiaoyuzhoufm.com/episode/abc123"))
        self.assertTrue(is_video_page_url("https://www.xiaoyuzhoufm.com/podcast/abc123"))


if __name__ == "__main__":
    unittest.main()
