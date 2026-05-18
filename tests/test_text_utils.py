import unittest

from link2txt.text_utils import clean_subtitle_text, is_useful_text, safe_filename


class TextUtilsTest(unittest.TestCase):
    def test_clean_subtitle_text_removes_vtt_timestamps_and_duplicate_lines(self):
        raw = """WEBVTT

00:00:01.000 --> 00:00:03.000
Hello world

00:00:03.000 --> 00:00:05.000
Hello world
This is useful.

1
00:00:05,000 --> 00:00:07,000
This is useful.
"""

        self.assertEqual(clean_subtitle_text(raw), "Hello world\nThis is useful.")

    def test_clean_subtitle_text_extracts_youtube_json3_events(self):
        raw = """{
          "events": [
            {"segs": [{"utf8": "Hello "}, {"utf8": "world"}]},
            {"segs": [{"utf8": "\\n"}]},
            {"segs": [{"utf8": "Second line"}]}
          ]
        }"""

        self.assertEqual(clean_subtitle_text(raw), "Hello world\nSecond line")

    def test_clean_subtitle_text_extracts_bilibili_bcc_body(self):
        raw = """{
          "body": [
            {"from": 0.1, "to": 1.2, "content": "第一句字幕"},
            {"from": 1.2, "to": 2.5, "content": "第二句字幕"}
          ]
        }"""

        self.assertEqual(clean_subtitle_text(raw), "第一句字幕\n第二句字幕")

    def test_safe_filename_removes_unsafe_path_characters(self):
        self.assertEqual(safe_filename(' A/B:C*D?"E<>| '), "A_B_C_D_E")

    def test_is_useful_text_requires_meaningful_length(self):
        self.assertFalse(is_useful_text("short text", min_chars=20))
        self.assertTrue(is_useful_text("A useful paragraph with enough content.", min_chars=20))


if __name__ == "__main__":
    unittest.main()
