"""Tests for POST /ask and POST /ask/file routes and Q&A grounding logic.

No real AI calls are made — the Gemini client is mocked via unittest.mock.patch.
Written with unittest.TestCase so both pytest (CI) and unittest (local) can run it.
"""

from io import BytesIO
import json
import os
import sys
import unittest
from unittest.mock import MagicMock, patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault("GEMINI_API_KEY", "test-key-not-real")

import pymupdf
from docx import Document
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


class TestAskFileEndpoint(unittest.TestCase):
    @patch("app.ai_service.genai.Client")
    def test_ask_file_txt_happy_path(self, mock_client_cls):
        mock_client_cls.return_value.models.generate_content.return_value = (
            _fake_gemini_response(
                {
                    "answer": "You have 7 days to pay.",
                    "found_in_letter": True,
                    "source_passages": ["Prosimy o wpłatę w terminie 7 dni."],
                }
            )
        )

        response = client.post(
            "/ask/file",
            files=[("files", ("letter.txt", b"Prosimy o wplate w terminie 7 dni.", "text/plain"))],
            data={"question": "How many days do I have?", "language": "en"},
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertTrue(data["found_in_letter"])
        self.assertEqual(data["answer"], "You have 7 days to pay.")

    @patch("app.ai_service.genai.Client")
    def test_ask_file_pdf_happy_path(self, mock_client_cls):
        pdf_doc = pymupdf.open()
        page = pdf_doc.new_page()
        page.insert_text((72, 72), "Termin platnosci: 15.12.2026. Kwota: 250 zl.")
        pdf_bytes = pdf_doc.tobytes()
        pdf_doc.close()

        mock_client_cls.return_value.models.generate_content.return_value = (
            _fake_gemini_response(
                {
                    "answer": "Termin płatności to 15.12.2026.",
                    "found_in_letter": True,
                    "source_passages": ["Termin platnosci: 15.12.2026."],
                }
            )
        )

        response = client.post(
            "/ask/file",
            files=[("files", ("letter.pdf", pdf_bytes, "application/pdf"))],
            data={"question": "Do kiedy zapłacić?", "language": "pl"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["answer"], "Termin płatności to 15.12.2026.")
        call_kwargs = mock_client_cls.return_value.models.generate_content.call_args.kwargs
        self.assertIn("15.12.2026", call_kwargs["contents"])

    @patch("app.ai_service.genai.Client")
    def test_ask_file_docx_happy_path(self, mock_client_cls):
        doc = Document()
        doc.add_paragraph("Nadawca: Urząd Miasta Krakowa.")
        buf = BytesIO()
        doc.save(buf)

        mock_client_cls.return_value.models.generate_content.return_value = (
            _fake_gemini_response(
                {
                    "answer": "Pismo wysłał Urząd Miasta Krakowa.",
                    "found_in_letter": True,
                    "source_passages": ["Nadawca: Urząd Miasta Krakowa."],
                }
            )
        )

        response = client.post(
            "/ask/file",
            files=[
                (
                    "files",
                    (
                        "letter.docx",
                        buf.getvalue(),
                        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    ),
                )
            ],
            data={"question": "Kto wysłał pismo?", "language": "pl"},
        )
        self.assertEqual(response.status_code, 200)
        call_kwargs = mock_client_cls.return_value.models.generate_content.call_args.kwargs
        self.assertIn("Urząd Miasta Krakowa", call_kwargs["contents"])

    @patch("app.ai_service.genai.Client")
    def test_ask_file_png_image_happy_path(self, mock_client_cls):
        png_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde"
        mock_client_cls.return_value.models.generate_content.return_value = (
            _fake_gemini_response(
                {
                    "answer": "Nie ma w piśmie",
                    "found_in_letter": False,
                    "source_passages": [],
                }
            )
        )

        response = client.post(
            "/ask/file",
            files=[("files", ("scan.png", png_bytes, "image/png"))],
            data={"question": "Jaki jest numer konta?", "language": "pl"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["answer"], "Nie ma w piśmie")

    def test_ask_file_invalid_inputs(self):
        response = client.post(
            "/ask/file",
            files=[("files", ("letter.txt", b"Tekst", "text/plain"))],
            data={"question": "   ", "language": "pl"},
        )
        self.assertEqual(response.status_code, 422)

        response = client.post(
            "/ask/file",
            files=[("files", ("letter.txt", b"Tekst", "text/plain"))],
            data={"question": "Pytanie?", "language": "fr"},
        )
        self.assertEqual(response.status_code, 422)

        response = client.post(
            "/ask/file",
            files=[("files", ("bad.bin", b"\x00\x01\x02\x03", "application/octet-stream"))],
            data={"question": "Pytanie?", "language": "pl"},
        )
        self.assertEqual(response.status_code, 415)


class TestExplainFileEndpoint(unittest.TestCase):
    @patch("app.ai_service.genai.Client")
    def test_explain_file_pdf_happy_path(self, mock_client_cls):
        pdf_doc = pymupdf.open()
        page = pdf_doc.new_page()
        page.insert_text((72, 72), "Wezwanie do zaplaty kwoty 500 zl do 31.12.2026.")
        pdf_bytes = pdf_doc.tobytes()
        pdf_doc.close()

        mock_client_cls.return_value.models.generate_content.return_value = (
            _fake_gemini_response(
                {
                    "summary": "Masz zapłacić 500 zł.",
                    "explanation": "Urząd wzywa do zapłaty 500 zł.",
                    "source_passages": ["Wezwanie do zaplaty kwoty 500 zl"],
                    "action_checklist": ["Zapłać 500 zł"],
                    "deadlines": ["31.12.2026"],
                    "amount": "500 zł",
                }
            )
        )

        response = client.post(
            "/explain/file",
            files={"file": ("letter.pdf", pdf_bytes, "application/pdf")},
            data={"language": "pl"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["summary"], "Masz zapłacić 500 zł.")

    @patch("app.ai_service.genai.Client")
    def test_falls_back_when_configured_model_returns_404(self, mock_client_cls):
        mock_client_cls.return_value.models.generate_content.side_effect = [
            Exception("404 NOT_FOUND: models/gemini-flash-lite-latest is not found"),
            _fake_gemini_response(
                {
                    "answer": "Termin to 15.12.2026.",
                    "found_in_letter": True,
                    "source_passages": ["Termin: 15.12.2026"],
                }
            ),
        ]

        response = client.post(
            "/ask",
            json={
                "text": "Termin: 15.12.2026.",
                "question": "Jaki jest termin?",
                "language": "pl",
            },
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["answer"], "Termin to 15.12.2026.")
        self.assertEqual(mock_client_cls.return_value.models.generate_content.call_count, 2)


if __name__ == "__main__":
    unittest.main()
