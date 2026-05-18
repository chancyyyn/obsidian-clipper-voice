import unittest

from link2txt.extractors import VideoExtractor, is_ssl_eof_error


class VideoExtractorTest(unittest.TestCase):
    def test_select_subtitle_url_rejects_bilibili_danmaku_xml(self):
        info = {
            "subtitles": {
                "danmaku": [
                    {
                        "ext": "xml",
                        "url": "https://comment.bilibili.com/123.xml",
                    }
                ]
            }
        }

        self.assertIsNone(VideoExtractor()._select_subtitle_url(info, language="zh"))

    def test_select_subtitle_url_accepts_bilibili_caption_json(self):
        info = {
            "subtitles": {
                "zh-Hans": [
                    {
                        "ext": "json",
                        "url": "https://api.bilibili.com/x/player/wbi/v2/subtitle",
                    }
                ]
            }
        }

        self.assertEqual(
            VideoExtractor()._select_subtitle_url(info, language="zh"),
            "https://api.bilibili.com/x/player/wbi/v2/subtitle",
        )

    def test_ydl_opts_are_resilient_for_unstable_ssl_downloads(self):
        opts = VideoExtractor()._ydl_opts()

        self.assertEqual(opts["retries"], 10)
        self.assertEqual(opts["fragment_retries"], 10)
        self.assertTrue(opts["nocheckcertificate"])
        self.assertEqual(opts["http_chunk_size"], 1048576)

    def test_ssl_eof_error_is_detected_for_clear_message(self):
        self.assertTrue(is_ssl_eof_error("Got error: [SSL: UNEXPECTED_EOF_WHILE_READING] EOF occurred"))


if __name__ == "__main__":
    unittest.main()
