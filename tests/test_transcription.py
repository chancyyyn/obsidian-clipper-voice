import os
import unittest

from link2txt.transcription import (
    ProviderConfig,
    TranscriptionConfigError,
    build_provider_config,
)


class TranscriptionConfigTest(unittest.TestCase):
    def setUp(self):
        self.old_openai_key = os.environ.get("OPENAI_API_KEY")
        self.old_siliconflow_key = os.environ.get("SILICONFLOW_API_KEY")

    def tearDown(self):
        if self.old_openai_key is None:
            os.environ.pop("OPENAI_API_KEY", None)
        else:
            os.environ["OPENAI_API_KEY"] = self.old_openai_key
        if self.old_siliconflow_key is None:
            os.environ.pop("SILICONFLOW_API_KEY", None)
        else:
            os.environ["SILICONFLOW_API_KEY"] = self.old_siliconflow_key

    def test_build_openai_provider_uses_default_model(self):
        os.environ["OPENAI_API_KEY"] = "test-key"

        config = build_provider_config("openai")

        self.assertEqual(
            config,
            ProviderConfig(
                name="openai",
                api_key="test-key",
                base_url="https://api.openai.com/v1/audio/transcriptions",
                model="gpt-4o-mini-transcribe",
            ),
        )

    def test_build_siliconflow_provider_uses_default_model(self):
        os.environ["SILICONFLOW_API_KEY"] = "test-key"

        config = build_provider_config("siliconflow")

        self.assertEqual(
            config,
            ProviderConfig(
                name="siliconflow",
                api_key="test-key",
                base_url="https://api.siliconflow.cn/v1/audio/transcriptions",
                model="FunAudioLLM/SenseVoiceSmall",
            ),
        )

    def test_build_provider_config_raises_clear_error_without_key(self):
        os.environ.pop("OPENAI_API_KEY", None)

        with self.assertRaisesRegex(TranscriptionConfigError, "OPENAI_API_KEY"):
            build_provider_config("openai")

    def test_build_provider_config_accepts_runtime_key_and_base_url(self):
        os.environ.pop("OPENAI_API_KEY", None)

        config = build_provider_config(
            "openai",
            model="custom-model",
            base_url="https://example.com/v1/audio/transcriptions",
            api_key="runtime-key",
        )

        self.assertEqual(
            config,
            ProviderConfig(
                name="openai",
                api_key="runtime-key",
                base_url="https://example.com/v1/audio/transcriptions",
                model="custom-model",
            ),
        )

    def test_build_provider_config_accepts_base_api_url_without_transcription_path(self):
        os.environ["SILICONFLOW_API_KEY"] = "test-key"

        config = build_provider_config("siliconflow", base_url="https://api.siliconflow.cn/v1")

        self.assertEqual(config.base_url, "https://api.siliconflow.cn/v1/audio/transcriptions")


if __name__ == "__main__":
    unittest.main()
