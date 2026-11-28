"""Tests for POST /ask route and Q&A grounding logic.

No real AI calls are made — the Gemini client is mocked via unittest.mock.patch.
Written with unittest.TestCase so both pytest (CI) and unittest (local) can run it.
"""

import json
import os
import sys
import unittest
from unittest.mock import MagicMock, patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault("GEMINI_API_KEY", "test-key-not-real")

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def _fake_gemini_response(payload: dict) -> MagicMock:
    mock_response = MagicMock()
    mock_response.text = json.dumps(payload)
    return mock_response


class TestAskEndpoint(unittest.TestCase):
    @patch("app.ai_service.genai.Client")
    def test_ask_returns_grounded_answer(self, mock_client_cls):
        mock_client_cls.return_value.models.generate_content.return_value = (
            _fake_gemini_response(
                {
                    "answer": "Masz zapłacić 1200 zł do 30.11.2024.",
                    "found_in_letter": True,
                    "source_passages": ["wzywamy Pana do zapłaty kwoty 1200 zł do dnia 30.11.2024"],
                }
            )
        )

        response = client.post(
            "/ask",
            json={
                "text": "Szanowny Panie, wzywamy Pana do zapłaty kwoty 1200 zł do dnia 30.11.2024.",
                "question": "Ile muszę zapłacić?",
                "language": "pl",
            },
        )

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertTrue(data["found_in_letter"])
        self.assertEqual(data["answer"], "Masz zapłacić 1200 zł do 30.11.2024.")
        self.assertEqual(
            data["source_passages"],
            ["wzywamy Pana do zapłaty kwoty 1200 zł do dnia 30.11.2024"],
        )

        call_kwargs = mock_client_cls.return_value.models.generate_content.call_args.kwargs
        self.assertIn("WYŁĄCZNIE", call_kwargs["config"].system_instruction)
        self.assertIn("Ile muszę zapłacić?", call_kwargs["contents"])

    @patch("app.ai_service.genai.Client")
    def test_ask_not_in_letter_localized_messages(self, mock_client_cls):
        expected_by_language = {
            "pl": "Nie ma w piśmie",
            "en": "Not in the letter",
            "uk": "Немає в листі",
        }

        for lang, expected_msg in expected_by_language.items():
            mock_client_cls.return_value.models.generate_content.return_value = (
                _fake_gemini_response(
                    {
                        "answer": "Whatever the model wrote",
                        "found_in_letter": False,
                        "source_passages": ["irrelevant"],
                    }
                )
            )
            response = client.post(
                "/ask",
                json={
                    "text": "Wzywamy do zapłaty 500 zł.",
                    "question": "Jaki jest numer telefonu do kuriera?",
                    "language": lang,
                },
            )
            self.assertEqual(response.status_code, 200)
            data = response.json()
            self.assertFalse(data["found_in_letter"])
            self.assertEqual(data["answer"], expected_msg)
            self.assertEqual(data["source_passages"], [])

    @patch("app.ai_service.genai.Client")
    def test_ask_normalizes_missing_sentinel_even_if_found_flag_true(self, mock_client_cls):
        mock_client_cls.return_value.models.generate_content.return_value = (
            _fake_gemini_response(
                {
                    "answer": "nie ma w piśmie.",
                    "found_in_letter": True,
                    "source_passages": [],
                }
            )
        )

        response = client.post(
            "/ask",
            json={
                "text": "Informujemy o zmianie regulaminu.",
                "question": "Jaka jest kwota?",
                "language": "en",
            },
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertFalse(data["found_in_letter"])
        self.assertEqual(data["answer"], "Not in the letter")

    def test_ask_validation_errors(self):
        self.assertEqual(
            client.post("/ask", json={"text": "", "question": "Co?"}).status_code,
            422,
        )
        self.assertEqual(
            client.post("/ask", json={"text": "Treść", "question": ""}).status_code,
            422,
        )
        self.assertEqual(
            client.post("/ask", json={"text": "Treść", "question": "   "}).status_code,
            422,
        )
        self.assertEqual(
            client.post(
                "/ask",
                json={"text": "Treść", "question": "Co?", "language": "de"},
            ).status_code,
            422,
        )

    @patch("app.ai_service.genai.Client")
    def test_ask_ai_failure_returns_502(self, mock_client_cls):
        mock_client_cls.return_value.models.generate_content.side_effect = RuntimeError("boom")
        response = client.post(
            "/ask",
            json={"text": "Treść pisma.", "question": "O co chodzi?"},
        )
        self.assertEqual(response.status_code, 502)


if __name__ == "__main__":
    unittest.main()
