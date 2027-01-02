"""Tests for AI service timeout, retries, plain-Polish errors, and safe logging (US-63).

No real AI calls are made — the Gemini client and retry sleep are mocked.
"""

import json
import logging
import os
import sys
import unittest
from unittest.mock import MagicMock, patch

import google.genai.errors as genai_errors
import httpx
from pydantic import ValidationError

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault("GEMINI_API_KEY", "test-key-not-real")

from fastapi.testclient import TestClient

from app import ai_service
from app.ai_service import (
    AI_INVALID_RESPONSE_USER_MESSAGE,
    AI_TIMEOUT_USER_MESSAGE,
    AI_UNAVAILABLE_USER_MESSAGE,
)
from app.config import Settings
from app.main import app
from app.rate_limiter import rate_limiter

client = TestClient(app)

_VALID_EXPLAIN_PAYLOAD = {
    "document_type": "upomnienie",
    "summary": "Urząd wzywa do zapłaty 1200 zł.",
    "explanation": "Masz zapłacić 1200 zł do 30.11.2026.",
    "payment_info": "Wpłać 1200 zł na konto podane w piśmie.",
    "consequences": "Brak informacji w piśmie",
    "source_passages": ["wzywamy do zapłaty kwoty 1200 zł"],
    "action_checklist": ["Zapłać 1200 zł do 30.11.2026."],
    "deadlines": ["30.11.2026"],
    "amount": "1200 zł",
    "disclaimer": "To wyjaśnienie ma charakter pomocniczy i nie jest poradą prawną.",
}

_VALID_ASK_PAYLOAD = {
    "answer": "Masz zapłacić 1200 zł.",
    "found_in_letter": True,
    "source_passages": ["wzywamy do zapłaty kwoty 1200 zł"],
}

_FORBIDDEN_TECHNICAL_FRAGMENTS = (
    "timeout",
    "readtimeout",
    "timeouterror",
    "exception",
    "traceback",
    "gemini",
    "httpx",
    "json",
    "pydantic",
    "validationerror",
    "servererror",
    "clienterror",
    "502",
    "503",
    "504",
    "401",
    "api key",
    "http",
)


def _fake_gemini_response(payload: dict) -> MagicMock:
    mock_response = MagicMock()
    mock_response.text = json.dumps(payload)
    return mock_response


class TestAIConfiguration(unittest.TestCase):
    """US-63: Timeouts and retry limits live in application settings and are validated."""

    def test_default_timeout_and_retry_settings(self):
        cfg = Settings(_env_file=None, gemini_api_key="fake-key")
        self.assertEqual(cfg.gemini_timeout_seconds, 30.0)
        self.assertEqual(cfg.gemini_health_timeout_seconds, 5.0)
        self.assertEqual(cfg.gemini_max_retries, 2)
        self.assertEqual(cfg.gemini_retry_backoff_seconds, 0.5)

    def test_custom_timeout_and_retry_settings(self):
        cfg = Settings(
            _env_file=None,
            gemini_api_key="fake-key",
            gemini_timeout_seconds=12.5,
            gemini_health_timeout_seconds=3.0,
            gemini_max_retries=2,
            gemini_retry_backoff_seconds=0.25,
        )
        self.assertEqual(cfg.gemini_timeout_seconds, 12.5)
        self.assertEqual(cfg.gemini_health_timeout_seconds, 3.0)
        self.assertEqual(cfg.gemini_max_retries, 2)
        self.assertEqual(cfg.gemini_retry_backoff_seconds, 0.25)

    def test_invalid_timeout_or_retry_settings_rejected(self):
        with self.assertRaises(ValidationError):
            Settings(_env_file=None, gemini_api_key="fake-key", gemini_timeout_seconds=0)
        with self.assertRaises(ValidationError):
            Settings(_env_file=None, gemini_api_key="fake-key", gemini_health_timeout_seconds=-1)
        with self.assertRaises(ValidationError):
            Settings(_env_file=None, gemini_api_key="fake-key", gemini_max_retries=-1)
        with self.assertRaises(ValidationError):
            Settings(_env_file=None, gemini_api_key="fake-key", gemini_retry_backoff_seconds=-0.1)


class TestAITimeoutConfigurationPassedToClient(unittest.TestCase):
    """US-63: Every call to the AI service passes the configured timeout."""

    def setUp(self):
        rate_limiter.reset()
        ai_service._ai_check_cache = None

    def tearDown(self):
        rate_limiter.reset()
        ai_service._ai_check_cache = None

    @patch("app.ai_service.genai.Client")
    def test_explain_uses_configured_timeout(self, mock_client_cls):
        mock_client_cls.return_value.models.generate_content.return_value = (
            _fake_gemini_response(_VALID_EXPLAIN_PAYLOAD)
        )
        with patch.object(ai_service.settings, "gemini_timeout_seconds", 17.5):
            response = client.post("/explain", json={"text": "Treść pisma urzędowego."})

        self.assertEqual(response.status_code, 200)
        http_options = mock_client_cls.call_args.kwargs["http_options"]
        self.assertEqual(http_options.timeout, 17500)

    @patch("app.ai_service.genai.Client")
    def test_ask_uses_configured_timeout(self, mock_client_cls):
        mock_client_cls.return_value.models.generate_content.return_value = (
            _fake_gemini_response(_VALID_ASK_PAYLOAD)
        )
        with patch.object(ai_service.settings, "gemini_timeout_seconds", 12.0):
            response = client.post(
                "/ask",
                json={"text": "Treść pisma urzędowego.", "question": "Ile mam zapłacić?"},
            )

        self.assertEqual(response.status_code, 200)
        http_options = mock_client_cls.call_args.kwargs["http_options"]
        self.assertEqual(http_options.timeout, 12000)

    @patch("app.ai_service.genai.Client")
    def test_health_ai_uses_configured_health_timeout(self, mock_client_cls):
        with patch.object(ai_service.settings, "gemini_health_timeout_seconds", 3.5):
            response = client.get("/health/ai")

        self.assertEqual(response.status_code, 200)
        http_options = mock_client_cls.call_args.kwargs["http_options"]
        self.assertEqual(http_options.timeout, 3500)


class TestAIRetriesAndClearPolishErrors(unittest.TestCase):
    """US-63: Failed AI calls retry a bounded number of times and return simple Polish errors."""

    def setUp(self):
        rate_limiter.reset()

    def tearDown(self):
        rate_limiter.reset()

    def _assert_plain_polish_error(self, detail: str, expected_message: str):
        self.assertEqual(detail, expected_message)
        self.assertIn("Spróbuj ponownie za chwilę", detail)
        lowered = detail.lower()
        for fragment in _FORBIDDEN_TECHNICAL_FRAGMENTS:
            self.assertNotIn(
                fragment,
                lowered,
                f"User-facing error must not contain technical term '{fragment}': {detail}",
            )

    @patch("app.ai_service.time.sleep")
    @patch("app.ai_service.genai.Client")
    def test_explain_timeout_retries_configured_times_and_returns_504_polish_message(
        self, mock_client_cls, mock_sleep
    ):
        mock_generate = mock_client_cls.return_value.models.generate_content
        mock_generate.side_effect = httpx.ReadTimeout("timed out reading from upstream socket")

        with (
            patch.object(ai_service.settings, "gemini_max_retries", 2),
            patch.object(ai_service.settings, "gemini_retry_backoff_seconds", 0.5),
        ):
            response = client.post("/explain", json={"text": "Treść pisma."})

        self.assertEqual(response.status_code, 504)
        self._assert_plain_polish_error(response.json()["detail"], AI_TIMEOUT_USER_MESSAGE)
        # 1 initial call + 2 retries = 3 total attempts; 2 backoff sleeps between attempts.
        self.assertEqual(mock_generate.call_count, 3)
        self.assertEqual([c.args[0] for c in mock_sleep.call_args_list], [0.5, 1.0])

    @patch("app.ai_service.time.sleep")
    @patch("app.ai_service.genai.Client")
    def test_explain_builtin_timeout_error_returns_504(self, mock_client_cls, mock_sleep):
        mock_generate = mock_client_cls.return_value.models.generate_content
        mock_generate.side_effect = TimeoutError("socket timed out after 30s")

        with patch.object(ai_service.settings, "gemini_max_retries", 2):
            response = client.post("/explain", json={"text": "Treść pisma."})

        self.assertEqual(response.status_code, 504)
        self._assert_plain_polish_error(response.json()["detail"], AI_TIMEOUT_USER_MESSAGE)
        self.assertEqual(mock_generate.call_count, 3)

    @patch("app.ai_service.time.sleep")
    @patch("app.ai_service.genai.Client")
    def test_explain_gemini_504_api_error_returns_504(self, mock_client_cls, mock_sleep):
        mock_generate = mock_client_cls.return_value.models.generate_content
        mock_generate.side_effect = genai_errors.ServerError(
            504,
            {"error": {"code": 504, "message": "Deadline exceeded", "status": "DEADLINE_EXCEEDED"}},
        )

        with patch.object(ai_service.settings, "gemini_max_retries", 2):
            response = client.post("/explain", json={"text": "Treść pisma."})

        self.assertEqual(response.status_code, 504)
        self._assert_plain_polish_error(response.json()["detail"], AI_TIMEOUT_USER_MESSAGE)
        self.assertEqual(mock_generate.call_count, 3)

    @patch("app.ai_service.time.sleep")
    @patch("app.ai_service.genai.Client")
    def test_explain_recovers_when_retry_succeeds_after_timeout(
        self, mock_client_cls, mock_sleep
    ):
        mock_generate = mock_client_cls.return_value.models.generate_content
        mock_generate.side_effect = [
            httpx.ReadTimeout("slow upstream"),
            _fake_gemini_response(_VALID_EXPLAIN_PAYLOAD),
        ]

        with (
            patch.object(ai_service.settings, "gemini_max_retries", 2),
            patch.object(ai_service.settings, "gemini_retry_backoff_seconds", 0.5),
        ):
            response = client.post("/explain", json={"text": "Treść pisma."})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["explanation"], _VALID_EXPLAIN_PAYLOAD["explanation"])
        self.assertEqual(mock_generate.call_count, 2)
        self.assertEqual(mock_sleep.call_count, 1)

    @patch("app.ai_service.time.sleep")
    @patch("app.ai_service.genai.Client")
    def test_explain_ai_server_error_retries_and_returns_502_polish_message(
        self, mock_client_cls, mock_sleep
    ):
        mock_generate = mock_client_cls.return_value.models.generate_content
        mock_generate.side_effect = genai_errors.ServerError(
            503,
            {"error": {"code": 503, "message": "Backend unavailable", "status": "UNAVAILABLE"}},
        )

        with patch.object(ai_service.settings, "gemini_max_retries", 2):
            response = client.post("/explain", json={"text": "Treść pisma."})

        self.assertEqual(response.status_code, 502)
        self._assert_plain_polish_error(response.json()["detail"], AI_UNAVAILABLE_USER_MESSAGE)
        self.assertEqual(mock_generate.call_count, 3)
        self.assertEqual(mock_sleep.call_count, 2)

    @patch("app.ai_service.time.sleep")
    @patch("app.ai_service.genai.Client")
    def test_explain_empty_response_retries_and_returns_502_polish_message(
        self, mock_client_cls, mock_sleep
    ):
        empty_resp = MagicMock()
        empty_resp.text = "   "
        mock_generate = mock_client_cls.return_value.models.generate_content
        mock_generate.return_value = empty_resp

        with patch.object(ai_service.settings, "gemini_max_retries", 2):
            response = client.post("/explain", json={"text": "Treść pisma."})

        self.assertEqual(response.status_code, 502)
        self._assert_plain_polish_error(response.json()["detail"], AI_UNAVAILABLE_USER_MESSAGE)
        self.assertEqual(mock_generate.call_count, 3)

    @patch("app.ai_service.genai.Client")
    def test_explain_invalid_json_returns_502_polish_message_without_technical_details(
        self, mock_client_cls
    ):
        bad_resp = MagicMock()
        bad_resp.text = "{not-valid-json"
        mock_client_cls.return_value.models.generate_content.return_value = bad_resp

        response = client.post("/explain", json={"text": "Treść pisma."})

        self.assertEqual(response.status_code, 502)
        self._assert_plain_polish_error(
            response.json()["detail"], AI_INVALID_RESPONSE_USER_MESSAGE
        )

    @patch("app.ai_service.time.sleep")
    @patch("app.ai_service.genai.Client")
    def test_zero_retries_makes_single_attempt(self, mock_client_cls, mock_sleep):
        mock_generate = mock_client_cls.return_value.models.generate_content
        mock_generate.side_effect = RuntimeError("upstream failure")

        with patch.object(ai_service.settings, "gemini_max_retries", 0):
            response = client.post("/explain", json={"text": "Treść pisma."})

        self.assertEqual(response.status_code, 502)
        self._assert_plain_polish_error(response.json()["detail"], AI_UNAVAILABLE_USER_MESSAGE)
        self.assertEqual(mock_generate.call_count, 1)
        mock_sleep.assert_not_called()

    @patch("app.ai_service.time.sleep")
    @patch("app.ai_service.genai.Client")
    def test_permanent_client_error_does_not_waste_retries_and_hides_details(
        self, mock_client_cls, mock_sleep
    ):
        mock_generate = mock_client_cls.return_value.models.generate_content
        mock_generate.side_effect = genai_errors.ClientError(
            401,
            {"error": {"code": 401, "message": "API key invalid: sk-secret-123"}},
        )

        with patch.object(ai_service.settings, "gemini_max_retries", 2):
            response = client.post("/explain", json={"text": "Treść pisma."})

        self.assertEqual(response.status_code, 502)
        self._assert_plain_polish_error(response.json()["detail"], AI_UNAVAILABLE_USER_MESSAGE)
        self.assertNotIn("sk-secret-123", response.text)
        self.assertEqual(mock_generate.call_count, 1)
        mock_sleep.assert_not_called()

    @patch("app.ai_service.time.sleep")
    @patch("app.ai_service.genai.Client")
    def test_rate_limit_429_client_error_is_retried(self, mock_client_cls, mock_sleep):
        mock_generate = mock_client_cls.return_value.models.generate_content
        mock_generate.side_effect = [
            genai_errors.ClientError(
                429, {"error": {"code": 429, "message": "Resource exhausted"}}
            ),
            _fake_gemini_response(_VALID_EXPLAIN_PAYLOAD),
        ]

        with patch.object(ai_service.settings, "gemini_max_retries", 2):
            response = client.post("/explain", json={"text": "Treść pisma."})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(mock_generate.call_count, 2)
        self.assertEqual(mock_sleep.call_count, 1)

    @patch("app.ai_service.time.sleep")
    @patch("app.ai_service.genai.Client")
    def test_ask_timeout_and_error_return_polish_messages(self, mock_client_cls, mock_sleep):
        mock_generate = mock_client_cls.return_value.models.generate_content
        mock_generate.side_effect = TimeoutError("read timeout")

        with patch.object(ai_service.settings, "gemini_max_retries", 2):
            timeout_resp = client.post(
                "/ask",
                json={"text": "Treść pisma.", "question": "Ile mam zapłacić?"},
            )

        self.assertEqual(timeout_resp.status_code, 504)
        self._assert_plain_polish_error(
            timeout_resp.json()["detail"], AI_TIMEOUT_USER_MESSAGE
        )
        self.assertEqual(mock_generate.call_count, 3)

        mock_generate.reset_mock()
        mock_generate.side_effect = RuntimeError("internal upstream error")

        with patch.object(ai_service.settings, "gemini_max_retries", 2):
            error_resp = client.post(
                "/ask",
                json={"text": "Treść pisma.", "question": "Ile mam zapłacić?"},
            )

        self.assertEqual(error_resp.status_code, 502)
        self._assert_plain_polish_error(
            error_resp.json()["detail"], AI_UNAVAILABLE_USER_MESSAGE
        )
        self.assertEqual(mock_generate.call_count, 3)

    @patch("app.ai_service.time.sleep")
    @patch("app.ai_service.genai.Client")
    def test_file_endpoints_return_504_on_ai_timeout_and_502_on_ai_error(
        self, mock_client_cls, mock_sleep
    ):
        mock_generate = mock_client_cls.return_value.models.generate_content

        with patch.object(ai_service.settings, "gemini_max_retries", 1):
            mock_generate.side_effect = httpx.ReadTimeout("timeout")
            explain_file_resp = client.post(
                "/explain/file",
                files={"file": ("letter.txt", "Treść pisma.".encode(), "text/plain")},
            )
            self.assertEqual(explain_file_resp.status_code, 504)
            self._assert_plain_polish_error(
                explain_file_resp.json()["detail"], AI_TIMEOUT_USER_MESSAGE
            )

            mock_generate.side_effect = RuntimeError("upstream error")
            ask_file_resp = client.post(
                "/ask/file",
                files={"files": ("letter.txt", "Treść pisma.".encode(), "text/plain")},
                data={"question": "O co chodzi?", "language": "pl"},
            )
            self.assertEqual(ask_file_resp.status_code, 502)
            self._assert_plain_polish_error(
                ask_file_resp.json()["detail"], AI_UNAVAILABLE_USER_MESSAGE
            )

    @patch("app.ai_service.genai.Client")
    def test_client_init_failure_returns_502_without_leaking_technical_details(
        self, mock_client_cls
    ):
        mock_client_cls.side_effect = ValueError(
            "No API key was provided. Visit https://aistudio.google.com/app/apikey"
        )

        response = client.post("/explain", json={"text": "Treść pisma."})

        self.assertEqual(response.status_code, 502)
        self._assert_plain_polish_error(
            response.json()["detail"], AI_UNAVAILABLE_USER_MESSAGE
        )
        self.assertNotIn("aistudio", response.text)


class TestAIErrorLoggingPrivacy(unittest.TestCase):
    """US-63: Errors and timeouts are logged without letter text or personal data."""

    def setUp(self):
        rate_limiter.reset()

    def tearDown(self):
        rate_limiter.reset()

    @patch("app.ai_service.time.sleep")
    @patch("app.ai_service.genai.Client")
    def test_timeout_logs_never_contain_letter_text_or_personal_data(
        self, mock_client_cls, mock_sleep
    ):
        secret_name = "Anna Nowak-Sekretna"
        secret_pesel = "85041200019"
        secret_address = "ul. Poufna 99, 00-001 Warszawa"
        secret_body = (
            f"Wezwanie dla {secret_name}, PESEL {secret_pesel}, "
            f"zam. {secret_address}, kwota 4567,89 zł."
        )
        # Simulate an error message that echoes parts of the letter / PII.
        mock_client_cls.return_value.models.generate_content.side_effect = (
            httpx.ReadTimeout(f"Timeout while sending: {secret_body}")
        )

        with (
            patch.object(ai_service.settings, "gemini_max_retries", 2),
            self.assertLogs("app.ai_service", level=logging.WARNING) as captured,
        ):
            response = client.post("/explain", json={"text": secret_body})

        self.assertEqual(response.status_code, 504)
        combined_logs = "\n".join(captured.output)
        self.assertIn("ReadTimeout", combined_logs)
        self.assertIn("failed after 3 attempt(s)", combined_logs)
        for sensitive in (secret_name, secret_pesel, secret_address, "4567,89", "Wezwanie dla"):
            self.assertNotIn(sensitive, combined_logs)
            self.assertNotIn(sensitive, response.text)

    @patch("app.ai_service.time.sleep")
    @patch("app.ai_service.genai.Client")
    def test_ai_error_logs_on_ask_never_contain_letter_question_or_personal_data(
        self, mock_client_cls, mock_sleep
    ):
        secret_letter = "Jan Kowalski, PESEL 44051401359, tajna treść pisma 999888."
        secret_question = "Czy Jan Kowalski z PESEL 44051401359 musi zapłacić?"
        mock_client_cls.return_value.models.generate_content.side_effect = (
            genai_errors.ServerError(
                503,
                {
                    "error": {
                        "code": 503,
                        "message": f"Upstream failed for {secret_letter} / {secret_question}",
                    }
                },
            )
        )

        with (
            patch.object(ai_service.settings, "gemini_max_retries", 2),
            self.assertLogs("app.ai_service", level=logging.WARNING) as captured,
        ):
            response = client.post(
                "/ask",
                json={"text": secret_letter, "question": secret_question},
            )

        self.assertEqual(response.status_code, 502)
        combined_logs = "\n".join(captured.output)
        self.assertIn("ServerError(code=503)", combined_logs)
        self.assertIn("failed after 3 attempt(s)", combined_logs)
        for sensitive in ("Kowalski", "44051401359", "999888", "tajna treść"):
            self.assertNotIn(sensitive, combined_logs)
            self.assertNotIn(sensitive, response.text)


if __name__ == "__main__":
    unittest.main()
