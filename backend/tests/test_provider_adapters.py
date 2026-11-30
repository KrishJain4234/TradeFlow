import base64
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app import agent, providers


class ProviderAdapterTests(unittest.TestCase):
    def test_nivesh_sends_audio_and_language_to_modal(self):
        audio = "UklGR" + base64.b64encode(b"audio-bytes").decode()
        response = MagicMock()
        response.json.return_value = {"text": "Buy 10 shares of Reliance", "language": "en"}
        with patch.dict(os.environ, {
            "NIVESH_TRANSCRIBE_URL": "https://nivesh.modal.run",
            "MODAL_PROXY_TOKEN_ID": "modal-id",
            "MODAL_PROXY_TOKEN_SECRET": "modal-secret",
        }), patch("app.providers.httpx.post", return_value=response) as post:
            result = providers.nivesh_transcribe(audio, "auto", {"my Reliance": "RELIANCE"})
        self.assertEqual(result["provider"], "Nivesh")
        self.assertEqual(result["text"], "Buy 10 shares of Reliance")
        call = post.call_args
        self.assertEqual(call.args[0], "https://nivesh.modal.run")
        self.assertEqual(call.kwargs["headers"]["Modal-Key"], "modal-id")
        self.assertEqual(call.kwargs["headers"]["Modal-Secret"], "modal-secret")
        self.assertEqual(call.kwargs["json"], {"audio": audio, "language": "auto", "dictionary": {"my Reliance": "RELIANCE"}})

    def test_nivesh_requires_modal_configuration_and_wav(self):
        with patch.dict(os.environ, {"NIVESH_TRANSCRIBE_URL": ""}, clear=True):
            with self.assertRaises(RuntimeError):
                providers.nivesh_transcribe("UklGRg==", "en", {})
        with patch.dict(os.environ, {"NIVESH_TRANSCRIBE_URL": "https://nivesh.modal.run"}):
            with self.assertRaises(ValueError):
                providers.nivesh_transcribe("d2VibQ==", "en", {})

    def test_sarvam_uses_saaras_to_detect_language(self):
        audio_bytes = b"RIFF-wav-audio"
        audio = base64.b64encode(audio_bytes).decode()
        response = MagicMock()
        response.json.return_value = {"language_code": "hi-IN"}
        with patch.dict(os.environ, {"SARVAM_API_KEY": "server-only", "SARVAM_STT_MODEL": "saaras:v4"}), patch(
            "app.providers.httpx.post", return_value=response
        ) as post:
            language = providers.sarvam_detect_language(audio)

        self.assertEqual(language, "hi")
        self.assertEqual(post.call_args.args[0], "https://api.sarvam.ai/speech-to-text")
        self.assertEqual(post.call_args.kwargs["headers"]["api-subscription-key"], "server-only")
        self.assertEqual(
            post.call_args.kwargs["data"],
            {"model": "saaras:v4", "language_code": "unknown", "mode": "transcribe"},
        )
        self.assertEqual(post.call_args.kwargs["files"]["file"][1], audio_bytes)

    def test_sarvam_detects_auto_language_before_nivesh_transcription(self):
        audio = "UklGR" + base64.b64encode(b"audio-bytes").decode()
        with patch("app.providers.sarvam_detect_language", return_value="hi") as detect, patch(
            "app.providers.nivesh_transcribe",
            return_value={"text": "खरीदो", "language": "hi", "provider": "Nivesh"},
        ) as transcribe:
            result = providers.transcribe_audio(audio, "auto", {"मेरी कंपनी": "INFY"})

        detect.assert_called_once_with(audio)
        transcribe.assert_called_once_with(audio, "hi", {"मेरी कंपनी": "INFY"})
        self.assertEqual(result["provider"], "Nivesh")
        self.assertEqual(result["language"], "hi")
        self.assertEqual(result["language_detection_provider"], "sarvam")

    def test_sarvam_detection_failure_falls_back_to_nivesh_auto_detection(self):
        audio = "UklGR" + base64.b64encode(b"audio-bytes").decode()
        expected = {"text": "खरीदो", "language": "hi", "provider": "Nivesh"}
        with patch("app.providers.sarvam_detect_language", side_effect=RuntimeError("detection unavailable")), patch(
            "app.providers.nivesh_transcribe", return_value=expected
        ) as transcribe:
            result = providers.transcribe_audio(audio, "auto", {})
        transcribe.assert_called_once_with(audio, "auto", {})
        self.assertEqual(result, expected)

    def test_invalid_audio_does_not_fall_back_to_nivesh(self):
        with patch("app.providers.sarvam_detect_language", side_effect=ValueError("invalid WAV")), patch(
            "app.providers.nivesh_transcribe"
        ) as transcribe:
            with self.assertRaisesRegex(ValueError, "invalid WAV"):
                providers.transcribe_audio("not-wav", "auto", {})
        transcribe.assert_not_called()

    def test_manual_language_skips_sarvam_detection(self):
        audio = "UklGR" + base64.b64encode(b"audio-bytes").decode()
        expected = {"text": "Buy 10 shares", "language": "en", "provider": "Nivesh"}
        with patch("app.providers.sarvam_detect_language") as detect, patch(
            "app.providers.nivesh_transcribe", return_value=expected
        ) as transcribe:
            result = providers.transcribe_audio(audio, "en", {})
        detect.assert_not_called()
        transcribe.assert_called_once_with(audio, "en", {})
        self.assertEqual(result, expected)

    def test_sarvam_translation_uses_private_key_and_selected_target(self):
        response = MagicMock()
        response.json.return_value = {"translated_text": "Why is Reliance falling today?", "source_language_code": "hi-IN"}
        with patch.dict(os.environ, {"SARVAM_API_KEY": "server-only"}), patch("app.providers.httpx.post", return_value=response) as post:
            translated = providers.translate_text("Reliance kyun gir raha hai?", target="en", source="auto")
        self.assertEqual(translated["text"], "Why is Reliance falling today?")
        self.assertEqual(post.call_args.kwargs["headers"]["api-subscription-key"], "server-only")
        self.assertEqual(post.call_args.kwargs["json"]["target_language_code"], "en-IN")

    def test_pollinations_agent_runs_with_key_and_tools(self):
        response = MagicMock()
        response.json.return_value = {"choices": [{"message": {"content": "Reliance is trading near ₹2,500."}}]}
        with patch.dict(os.environ, {"POLLINATIONS_API_KEY": "server-only"}), patch("app.agent.httpx.post", return_value=response) as post:
            result = agent.run_agent("Why is Reliance falling today?", "en", {})
        self.assertEqual(result["message"], "Reliance is trading near ₹2,500.")
        self.assertEqual(post.call_args.kwargs["headers"]["Authorization"], "Bearer server-only")

    def test_local_dictionary_and_keywords_skip_inbound_translation(self):
        from types import SimpleNamespace
        from app.ai_voice import AssistantRequest, assistant

        req = SimpleNamespace(client=SimpleNamespace(host="test-local-first"))
        with patch("app.ai_voice.enforce_rate_limit"), patch("app.ai_voice.providers.translate_text", return_value=None) as translate_mock:
            result = assistant(
                AssistantRequest(
                    text="दस शेयर मेरी कंपनी खरीदो",
                    language="hi",
                    dictionary={"मेरी कंपनी": "INFY"},
                    input_method="speech",
                ),
                req,
            )
        self.assertEqual(result["intent"], "TRADE_ORDER")
        self.assertEqual(result["action_payload"], {"symbol": "INFY", "side": "BUY", "quantity": 10})
        self.assertEqual(result["translation_path"], "local-keyword-mapping")
        # Inbound translation was skipped; only outbound translation of the English reply was attempted.
        self.assertEqual(translate_mock.call_count, 1)
        self.assertEqual(translate_mock.call_args.kwargs["target"], "hi")

    def test_sarvam_speech_decodes_provider_audio(self):
        encoded=base64.b64encode(b"mock-mp3").decode()
        response=MagicMock();response.json.return_value={"audios":[encoded]}
        with patch.dict(os.environ,{"SARVAM_API_KEY":"server-only"}), patch("app.providers.httpx.post",return_value=response):
            result=providers.sarvam_speech("नमस्ते","hi")
        self.assertEqual(result,(b"mock-mp3","audio/mpeg"))

    def test_windows_tts_is_second_choice_and_browser_remains_final_fallback(self):
        with patch("app.providers.sarvam_speech",side_effect=RuntimeError("provider offline")), patch("app.providers.windows_speech",return_value=(b"wav","audio/wav")):
            self.assertEqual(providers.synthesize("hello","en"),(b"wav","audio/wav","windows"))
        with patch("app.providers.sarvam_speech",return_value=None), patch("app.providers.windows_speech",return_value=None):
            self.assertIsNone(providers.synthesize("hello","en"))

    def test_agent_is_demo_without_key_and_order_tool_never_submits(self):
        with patch.dict(os.environ,{},clear=True):
            self.assertIsNone(agent.run_agent("show me a stock","en",{}))
        result=agent._run_tool("prepare_order",{"symbol":"INFY","side":"BUY","quantity":3},{})
        self.assertTrue(result["requires_approval"])
        self.assertFalse(result["submitted"])

    def test_indian_market_news_parses_rss_and_deduplicates(self):
        sample_xml = """<?xml version="1.0" encoding="UTF-8"?>
        <rss version="2.0"><channel><title>Google News</title>
          <item>
            <title>Nifty 50 hits fresh high on IT rally - Economic Times</title>
            <link>https://example.com/nifty-high</link>
            <pubDate>Sat, 28 Nov 2026 09:00:00 GMT</pubDate>
            <source url="https://economictimes.indiatimes.com">Economic Times</source>
          </item>
          <item>
            <title>Nifty 50 hits fresh high on IT rally - Economic Times</title>
            <link>https://example.com/nifty-high</link>
            <pubDate>Sat, 28 Nov 2026 09:00:00 GMT</pubDate>
            <source url="https://economictimes.indiatimes.com">Economic Times</source>
          </item>
        </channel></rss>"""
        rss_resp = MagicMock()
        rss_resp.text = sample_xml
        with patch("app.providers.httpx.get", return_value=rss_resp) as get_mock:
            result = providers.indian_market_news("Nifty 50", limit=5)
        self.assertTrue(result["available"])
        self.assertEqual(len(result["articles"]), 1)
        self.assertEqual(result["articles"][0]["title"], "Nifty 50 hits fresh high on IT rally")
        self.assertEqual(result["articles"][0]["publisher"], "Economic Times")
        self.assertIn("news.google.com/rss/search", get_mock.call_args_list[0].args[0])

    def test_agent_search_indian_market_news_tool_returns_sources(self):
        mock_news = {
            "available": True,
            "query": "RBI policy",
            "articles": [{"title": "RBI holds repo rate steady", "publisher": "LiveMint", "url": "https://example.com/rbi", "published_at": "Sat, 28 Nov 2026 08:00:00 GMT"}],
        }
        with patch("app.providers.indian_market_news", return_value=mock_news):
            result = agent._run_tool("search_indian_market_news", {"query": "RBI policy"}, {})
        self.assertTrue(result["available"])
        self.assertEqual(result["sources"][0]["label"], "LiveMint")
        self.assertEqual(result["sources"][0]["url"], "https://example.com/rbi")

    def test_market_news_falls_back_to_indian_rss_when_yfinance_fails(self):
        mock_rss = {
            "available": True,
            "articles": [{"title": "Reliance expands retail footprint", "publisher": "Moneycontrol", "url": "https://example.com/ril", "published_at": "Sat, 28 Nov 2026 07:00:00 GMT"}],
        }
        with patch("app.providers._yahoo_ticker", side_effect=RuntimeError("offline")), patch("app.providers.indian_market_news", return_value=mock_rss):
            result = providers.market_news("RELIANCE", limit=3)
        self.assertTrue(result["available"])
        self.assertEqual(result["articles"][0]["publisher"], "Moneycontrol")
        self.assertIn("Indian financial RSS", result["data_label"])

    def test_market_quotes_do_not_expose_provider_exception_details(self):
        with patch("app.providers.market_snapshot", side_effect=RuntimeError("private provider response")):
            result = providers.market_quotes(["TCS"])

        self.assertEqual(
            result["errors"],
            [{"symbol": "TCS", "message": "Market data is currently unavailable."}],
        )

    def test_agent_navigate_to_page_tool_resolves_hdfc_flexi_cap(self):
        result = agent._run_tool("navigate_to_page", {"page": "mutual_fund_detail", "fund_name": "HDFC flexi cap mutual fund"}, {})
        self.assertTrue(result["navigated"])
        self.assertEqual(result["ui_action"], "NAVIGATE")
        self.assertEqual(result["route_target"], "/mutual-funds/hdfc-flexi-cap")

    def test_transcribe_audio_uses_nivesh_as_its_server_provider(self):
        wav = "UklGR" + base64.b64encode(b"audio-bytes").decode()
        expected = {"text": "Buy HDFC", "language": "en", "provider": "Nivesh"}
        with patch("app.providers.nivesh_transcribe", return_value=expected) as nivesh_mock:
            result = providers.transcribe_audio(wav, "en", {})
        self.assertEqual(result, expected)
        nivesh_mock.assert_called_once_with(wav, "en", {})

    def test_transcribe_audio_falls_back_to_sarvam_when_nivesh_fails(self):
        wav = "UklGR" + base64.b64encode(b"audio-bytes").decode()
        sarvam_resp = MagicMock()
        sarvam_resp.json.return_value = {"transcript": "Buy 5 TCS", "language_code": "en-IN"}
        with patch("app.providers.nivesh_transcribe", side_effect=RuntimeError("modal cold start timeout")), \
             patch.dict(os.environ, {"SARVAM_API_KEY": "server-only"}), \
             patch("app.providers.httpx.post", return_value=sarvam_resp) as post_mock:
            result = providers.transcribe_audio(wav, "en", {})
        self.assertEqual(result["provider"], "sarvam")
        self.assertEqual(result["text"], "Buy 5 TCS")
        self.assertEqual(post_mock.call_args.args[0], "https://api.sarvam.ai/speech-to-text")


if __name__ == "__main__":
    unittest.main()
