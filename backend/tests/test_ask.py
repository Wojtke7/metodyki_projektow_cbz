"""Tests for POST /ask route and Q&A grounding logic.

No real AI calls are made — the Gemini client is mocked via unittest.mock.patch.
Written with unittest.TestCase so both pytest (CI) and unittest (local) can run it.
"""

import json
import os
import sys
import unittest
from io import BytesIO
from unittest.mock import MagicMock, patch

import fitz
from docx import Document

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault("GEMINI_API_KEY", "test-key-not-real")

from fastapi.testclient import TestClient

from app.main import app
from app.documents import MAX_UPLOAD_SIZE_BYTES

client = TestClient(app)


def _pdf_bytes(text: str) -> bytes:
    document = fitz.open()
    page = document.new_page()
    page.insert_text((72, 72), text)
    content = document.tobytes()
    document.close()
    return content


def _docx_bytes(text: str) -> bytes:
    document = Document()
    document.add_paragraph(text)
    output = BytesIO()
    document.save(output)
    return output.getvalue()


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
    def test_ask_masks_personal_data_from_letter_question_and_history(self, mock_client_cls):
        mock_client_cls.return_value.models.generate_content.return_value = (
            _fake_gemini_response(
                {
                    "answer": "PESEL [PESEL] i NIP [NIP] są widoczne w piśmie.",
                    "found_in_letter": True,
                    "source_passages": ["PESEL: [PESEL]"],
                }
            )
        )

        response = client.post(
            "/ask",
            json={
                "text": "Dane klienta. PESEL: 85041200019, NIP: 5261040828, Dowód: ABC123456",
                "question": "Czy PESEL: 85041200019 oraz NIP: 5261040828 są podane?",
                "history": [
                    {
                        "question": "Sprawdź mój PESEL 85041200019",
                        "answer": "W piśmie jest numer 44051401359.",
                    }
                ],
            },
        )

        self.assertEqual(response.status_code, 200)
        contents = mock_client_cls.return_value.models.generate_content.call_args.kwargs[
            "contents"
        ]
        self.assertNotIn("85041200019", contents)
        self.assertNotIn("44051401359", contents)
        self.assertNotIn("5261040828", contents)
        self.assertNotIn("ABC123456", contents)
        self.assertEqual(contents.count("[PESEL]"), 4)
        self.assertEqual(contents.count("[NIP]"), 2)
        self.assertEqual(contents.count("[ID CARD]"), 1)

    @patch("app.ai_service.genai.Client")
    def test_ask_does_not_log_unparseable_model_response(self, mock_client_cls):
        mock_client_cls.return_value.models.generate_content.return_value = (
            _fake_gemini_response({"private": "SENSITIVE_LETTER_CONTENT"})
        )

        with self.assertLogs("app.ai_service", level="ERROR") as captured:
            response = client.post(
                "/ask",
                json={"text": "Treść pisma.", "question": "O co chodzi?"},
            )

        self.assertEqual(response.status_code, 502)
        self.assertNotIn("SENSITIVE_LETTER_CONTENT", "\n".join(captured.output))

    @patch("app.ai_service.genai.Client")
    def test_ask_not_in_letter_localized_bare_fallback(self, mock_client_cls):
        expected_by_language = {
            "pl": "Nie ma w piśmie",
            "en": "Not in the letter",
            "uk": "Немає в листі",
        }

        for lang, expected_msg in expected_by_language.items():
            mock_client_cls.return_value.models.generate_content.return_value = (
                _fake_gemini_response(
                    {
                        "answer": "",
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
    def test_ask_preserves_helpful_general_guidance_when_not_in_letter(self, mock_client_cls):
        helpful_answer = (
            "W tym piśmie nie ma informacji o rozłożeniu płatności na raty. "
            "Ogólnie jednak możesz złożyć w urzędzie wniosek o raty — najlepiej skontaktować się z nadawcą pisma."
        )
        mock_client_cls.return_value.models.generate_content.return_value = (
            _fake_gemini_response(
                {
                    "answer": helpful_answer,
                    "found_in_letter": False,
                    "source_passages": ["should be cleared"],
                }
            )
        )

        response = client.post(
            "/ask",
            json={
                "text": "Wzywamy do zapłaty 1 308,00 zł w terminie 7 dni.",
                "question": "Czy mogę zapłacić w ratach?",
                "language": "pl",
            },
        )
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertFalse(data["found_in_letter"])
        self.assertEqual(data["answer"], helpful_answer)
        self.assertEqual(data["source_passages"], [])

    @patch("app.ai_service.genai.Client")
    def test_ask_prepends_localized_not_in_letter_notice_if_model_omits_it(self, mock_client_cls):
        expected_prefixes = {
            "pl": "Nie ma w piśmie. ",
            "en": "Not in the letter. ",
            "uk": "Немає в листі. ",
        }

        for lang, prefix in expected_prefixes.items():
            mock_client_cls.return_value.models.generate_content.return_value = (
                _fake_gemini_response(
                    {
                        "answer": "You can usually contact the sender directly.",
                        "found_in_letter": False,
                        "source_passages": ["irrelevant"],
                    }
                )
            )
            response = client.post(
                "/ask",
                json={
                    "text": "Wzywamy do zapłaty 500 zł.",
                    "question": "Can I pay in installments?",
                    "language": lang,
                },
            )
            self.assertEqual(response.status_code, 200)
            data = response.json()
            self.assertFalse(data["found_in_letter"])
            self.assertTrue(data["answer"].startswith(prefix))
            self.assertIn("You can usually contact the sender directly.", data["answer"])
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

    @patch("app.ai_service.time.sleep")
    @patch("app.ai_service.genai.Client")
    def test_ask_ai_failure_returns_502(self, mock_client_cls, _mock_sleep):
        mock_client_cls.return_value.models.generate_content.side_effect = RuntimeError("boom")
        response = client.post(
            "/ask",
            json={"text": "Treść pisma.", "question": "O co chodzi?"},
        )
        self.assertEqual(response.status_code, 502)

    @patch("app.ai_service.genai.Client")
    def test_ask_limits_history_to_configured_max_messages(self, mock_client_cls):
        mock_client_cls.return_value.models.generate_content.return_value = (
            _fake_gemini_response(
                {
                    "answer": "Do 30.11.2026.",
                    "found_in_letter": True,
                    "source_passages": ["Termin płatności: 30.11.2026"],
                }
            )
        )

        history = [
            {"question": "Pytanie 1 (najstarsze)", "answer": "Odpowiedź 1"},
            {"question": "Pytanie 2", "answer": "Odpowiedź 2"},
            {"question": "Pytanie 3", "answer": "Odpowiedź 3"},
            {"question": "Pytanie 4 (najnowsze)", "answer": "Odpowiedź 4"},
        ]

        # Limit of 4 messages = last 2 Q&A turns (turns 3 and 4 only)
        with patch("app.ai_service.settings.qa_history_max_messages", 4):
            response = client.post(
                "/ask",
                json={
                    "text": "Termin płatności: 30.11.2026. Kwota: 1200 zł.",
                    "question": "A do kiedy?",
                    "language": "pl",
                    "history": history,
                },
            )

        self.assertEqual(response.status_code, 200)
        contents = mock_client_cls.return_value.models.generate_content.call_args.kwargs[
            "contents"
        ]
        self.assertNotIn("Pytanie 1 (najstarsze)", contents)
        self.assertNotIn("Pytanie 2", contents)
        self.assertIn("Pytanie 3", contents)
        self.assertIn("Odpowiedź 3", contents)
        self.assertIn("Pytanie 4 (najnowsze)", contents)
        self.assertIn("Odpowiedź 4", contents)
        self.assertIn("A do kiedy?", contents)

        # Limit of 0 messages disables sending history entirely
        with patch("app.ai_service.settings.qa_history_max_messages", 0):
            response = client.post(
                "/ask",
                json={
                    "text": "Termin płatności: 30.11.2026.",
                    "question": "A do kiedy?",
                    "language": "pl",
                    "history": history,
                },
            )

        self.assertEqual(response.status_code, 200)
        contents_disabled = mock_client_cls.return_value.models.generate_content.call_args.kwargs[
            "contents"
        ]
        self.assertNotIn("WCZEŚNIEJSZA ROZMOWA", contents_disabled)
        self.assertNotIn("Pytanie 4 (najnowsze)", contents_disabled)

    @patch("app.ai_service.genai.Client")
    def test_ask_file_passes_masked_conversation_history(self, mock_client_cls):
        mock_client_cls.return_value.models.generate_content.return_value = (
            _fake_gemini_response(
                {
                    "answer": "Łącznie musisz zapłacić 1 308,00 zł.",
                    "found_in_letter": True,
                    "source_passages": ["Łączna kwota do zapłaty wynosi: 1 308,00 zł"],
                }
            )
        )

        response = client.post(
            "/ask/file",
            files={"files": ("letter.txt", b"Laczna kwota do zaplaty wynosi: 1 308,00 zl.", "text/plain")},
            data={
                "question": "A ile w sumie?",
                "language": "pl",
                "history": json.dumps(
                    [
                        {
                            "question": "Czego dotyczy pismo dla PESEL 85041200019?",
                            "answer": "Chodzi o zaległy podatek.",
                        }
                    ]
                ),
            },
        )

        self.assertEqual(response.status_code, 200)
        contents = mock_client_cls.return_value.models.generate_content.call_args.kwargs[
            "contents"
        ]
        self.assertIn("WCZEŚNIEJSZA ROZMOWA", contents)
        self.assertNotIn("85041200019", contents)
        self.assertIn("[PESEL]", contents)

    def test_ask_file_rejects_invalid_history_json(self):
        response = client.post(
            "/ask/file",
            files={"files": ("letter.txt", b"Tresc pisma.", "text/plain")},
            data={
                "question": "O czym jest pismo?",
                "history": "not-valid-json",
            },
        )
        self.assertEqual(response.status_code, 422)

    @patch("app.ai_service.genai.Client")
    def test_ask_file_uses_original_text_from_multiple_uploads(
        self, mock_client_cls
    ):
        mock_client_cls.return_value.models.generate_content.return_value = (
            _fake_gemini_response(
                {
                    "answer": "Termin to 30.11.2026.",
                    "found_in_letter": True,
                    "source_passages": ["Termin płatności: 30.11.2026."],
                }
            )
        )

        pdf = _pdf_bytes("Termin platnosci: 30.11.2026.")
        docx = _docx_bytes("Kwota do zaplaty: 1200 zl.")
        response = client.post(
            "/ask/file",
            files=[
                ("files", ("letter.pdf", pdf, "application/pdf")),
                (
                    "files",
                    (
                        "letter.docx",
                        docx,
                        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                    ),
                ),
            ],
            data={"question": "Jaki jest termin płatności?", "language": "pl"},
        )

        self.assertEqual(response.status_code, 200)
        contents = mock_client_cls.return_value.models.generate_content.call_args.kwargs[
            "contents"
        ]
        self.assertIn("Termin platnosci: 30.11.2026.", contents)
        self.assertIn("Kwota do zaplaty: 1200 zl.", contents)
        self.assertNotIn("AI summary", contents)

    def test_ask_file_rejects_oversized_upload(self):
        response = client.post(
            "/ask/file",
            files={
                "files": (
                    "large.txt",
                    b"a" * (MAX_UPLOAD_SIZE_BYTES + 1),
                    "text/plain",
                )
            },
            data={"question": "O czym jest pismo?"},
        )

        self.assertEqual(response.status_code, 413)


if __name__ == "__main__":
    unittest.main()
