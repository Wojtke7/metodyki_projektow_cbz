"""Tests for deterministic letter urgency rules and API contract (US-81).

Verifies:
- Rules run in backend code from extracted facts (deadlines, consequences, letter text).
- Exact thresholds: <= 7 days or overdue or enforcement/fine = high, 8-30 days = medium, > 30 days = low.
- No deadline in the letter = unknown (nothing guessed, deadline is null).
- API responses from POST /explain and POST /explain/file include the ``urgency`` object
  with ``level``, a single-sentence ``reason``, and ``deadline``.
- Tested across 11 sample letters from ``samples/`` (including Sprint 4 review PDF/DOCX/OCR letters).

No real AI calls are made — Gemini responses are mocked.
"""

from datetime import date
import json
import os
from pathlib import Path
import re
import sys
import unittest
from unittest.mock import MagicMock, patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
os.environ.setdefault("GEMINI_API_KEY", "test-key-not-real")

from fastapi.testclient import TestClient

from app.documents import extract_document_text
from app.main import app
from app.rate_limiter import rate_limiter
from app.urgency import (
    determine_urgency,
    parse_calendar_date,
    parse_deadline_days,
    parse_relative_days,
)

client = TestClient(app)
SAMPLES_DIR = Path(__file__).resolve().parents[2] / "samples"


def _fake_gemini_response(payload: dict) -> MagicMock:
    mock_resp = MagicMock()
    mock_resp.text = json.dumps(payload)
    return mock_resp


def _assert_single_sentence(test_case: unittest.TestCase, reason: str) -> None:
    """Assert that *reason* is a single plain sentence (not multiple sentences)."""
    cleaned = reason.strip()
    test_case.assertTrue(cleaned, "Urgency reason must not be empty.")
    test_case.assertTrue(cleaned.endswith("."), f"Urgency reason should end with a period: {cleaned}")
    # Remove abbreviations / dates / parenthesized deadlines before checking sentence splits.
    without_parens = re.sub(r"\([^)]*\)", "", cleaned)
    sentence_breaks = re.findall(r"[.!?]+\s+[A-ZĄĆĘŁŃÓŚŹŻА-ЯЇІЄ]", without_parens)
    test_case.assertEqual(
        sentence_breaks,
        [],
        f"Urgency reason must be one sentence, got: {cleaned}",
    )


class TestUrgencyDateAndDurationParsing(unittest.TestCase):
    """Low-level parsing of calendar dates and relative durations."""

    def test_parses_calendar_dates_in_multiple_formats(self):
        self.assertEqual(parse_calendar_date("2026-11-30"), date(2026, 11, 30))
        self.assertEqual(parse_calendar_date("30.11.2026"), date(2026, 11, 30))
        self.assertEqual(parse_calendar_date("Do 30 listopada 2026 r."), date(2026, 11, 30))
        self.assertEqual(parse_calendar_date("15 grudnia 2026 r."), date(2026, 12, 15))
        self.assertEqual(parse_calendar_date("December 15, 2026"), date(2026, 12, 15))
        self.assertEqual(parse_calendar_date("30 листопада 2026"), date(2026, 11, 30))

    def test_parses_relative_deadlines(self):
        self.assertEqual(parse_relative_days("7 dni od dnia doręczenia"), 7)
        self.assertEqual(parse_relative_days("w ciągu 14 dni od otrzymania"), 14)
        self.assertEqual(parse_relative_days("30 dni"), 30)
        self.assertEqual(parse_relative_days("2 tygodnie"), 14)
        self.assertEqual(parse_relative_days("w ciągu tygodnia"), 7)
        self.assertEqual(parse_relative_days("2 miesiące"), 60)
        self.assertEqual(parse_relative_days("48 godzin"), 2)
        self.assertEqual(parse_relative_days("niezwłocznie"), 0)

    def test_does_not_misread_ordinal_day_of_month_as_duration(self):
        self.assertIsNone(parse_relative_days("do 15 dnia każdego miesiąca"))

    def test_parse_deadline_days_prefers_calendar_date(self):
        ref = date(2026, 11, 20)
        self.assertEqual(parse_deadline_days("do 30.11.2026", ref), 10)
        self.assertEqual(parse_deadline_days("7 dni od doręczenia", ref), 7)
        self.assertIsNone(parse_deadline_days("po rozpatrzeniu sprawy", ref))


class TestUrgencyRules(unittest.TestCase):
    """US-81 rule table verification (high, medium, low, unknown)."""

    REF = date(2026, 11, 10)

    def test_no_deadline_returns_unknown_and_guesses_nothing(self):
        for deadlines in (
            [],
            ["Brak terminu w piśmie"],
            ["No deadline in the letter"],
            ["Немає терміну в листі"],
            ["  "],
        ):
            result = determine_urgency(
                deadlines=deadlines,
                consequences="Brak informacji w piśmie",
                reference_date=self.REF,
            )
            self.assertEqual(result.level, "unknown")
            self.assertIsNone(result.deadline)
            _assert_single_sentence(self, result.reason)

    def test_no_deadline_stays_unknown_even_if_consequences_exist(self):
        result = determine_urgency(
            deadlines=["Brak terminu w piśmie"],
            consequences="Wszczęcie postępowania egzekucyjnego.",
            reference_date=self.REF,
        )
        self.assertEqual(result.level, "unknown")
        self.assertIsNone(result.deadline)

    def test_deadline_within_7_days_is_high(self):
        for deadline in ("17.11.2026", "10.11.2026", "7 dni od doręczenia", "3 dni robocze", "niezwłocznie"):
            result = determine_urgency(
                deadlines=[deadline],
                consequences="Brak informacji w piśmie",
                reference_date=self.REF,
            )
            self.assertEqual(result.level, "high", f"Expected high for {deadline}")
            self.assertEqual(result.deadline, deadline)
            _assert_single_sentence(self, result.reason)

    def test_overdue_deadline_is_high(self):
        result = determine_urgency(
            deadlines=["05.11.2026"],
            consequences="Brak informacji w piśmie",
            reference_date=self.REF,
        )
        self.assertEqual(result.level, "high")
        self.assertEqual(result.deadline, "05.11.2026")
        self.assertIn("minął", result.reason)
        _assert_single_sentence(self, result.reason)

    def test_deadline_8_to_30_days_is_medium(self):
        for deadline in ("18.11.2026", "10.12.2026", "14 dni od otrzymania", "30 dni"):
            result = determine_urgency(
                deadlines=[deadline],
                consequences="Naliczenie ustawowych odsetek za opóźnienie.",
                reference_date=self.REF,
            )
            self.assertEqual(result.level, "medium", f"Expected medium for {deadline}")
            self.assertEqual(result.deadline, deadline)
            _assert_single_sentence(self, result.reason)

    def test_deadline_over_30_days_is_low(self):
        for deadline in ("11.12.2026", "15 stycznia 2027 r.", "45 dni", "2 miesiące"):
            result = determine_urgency(
                deadlines=[deadline],
                consequences="Brak informacji w piśmie",
                reference_date=self.REF,
            )
            self.assertEqual(result.level, "low", f"Expected low for {deadline}")
            self.assertEqual(result.deadline, deadline)
            _assert_single_sentence(self, result.reason)

    def test_enforcement_escalates_later_deadline_to_high(self):
        result = determine_urgency(
            deadlines=["20.12.2026"],  # 40 days away -> would be low without enforcement
            consequences="W razie braku wpłaty sprawę przejmie komornik i zajmie konto bankowe.",
            reference_date=self.REF,
        )
        self.assertEqual(result.level, "high")
        self.assertEqual(result.deadline, "20.12.2026")
        self.assertIn("egzekuc", result.reason.lower())
        _assert_single_sentence(self, result.reason)

    def test_fine_escalates_later_deadline_to_high(self):
        result = determine_urgency(
            deadlines=["30.11.2026"],  # 20 days away -> would be medium without fine
            consequences="Za niedopełnienie obowiązku grozi kara pieniężna lub grzywna.",
            reference_date=self.REF,
        )
        self.assertEqual(result.level, "high")
        self.assertEqual(result.deadline, "30.11.2026")
        self.assertIn("karze lub grzywnie", result.reason.lower())
        _assert_single_sentence(self, result.reason)

    def test_negated_fine_or_enforcement_does_not_escalate(self):
        result = determine_urgency(
            deadlines=["20.12.2026"],  # 40 days away
            consequences="Brak informacji w piśmie",
            letter_text="Pismo informuje, że w tej sprawie nie grozi grzywna ani egzekucja.",
            reference_date=self.REF,
        )
        self.assertEqual(result.level, "low")
        self.assertEqual(result.deadline, "20.12.2026")

    def test_multiple_deadlines_picks_most_urgent(self):
        result = determine_urgency(
            deadlines=["20.12.2026", "15.11.2026", "01.12.2026"],
            consequences="Brak informacji w piśmie",
            reference_date=self.REF,
        )
        self.assertEqual(result.level, "high")
        self.assertEqual(result.deadline, "15.11.2026")

    def test_unparseable_deadline_without_severe_consequences_is_unknown(self):
        result = determine_urgency(
            deadlines=["po otrzymaniu osobnego zawiadomienia"],
            consequences="Brak informacji w piśmie",
            reference_date=self.REF,
        )
        self.assertEqual(result.level, "unknown")
        self.assertEqual(result.deadline, "po otrzymaniu osobnego zawiadomienia")
        _assert_single_sentence(self, result.reason)

    def test_localized_reasons_in_pl_en_uk(self):
        for lang, expected_fragment in (
            ("pl", "pilności"),
            ("en", "urgency"),
            ("uk", "терміновість"),
        ):
            res_unknown = determine_urgency(
                deadlines=["Brak terminu w piśmie"],
                language=lang,
                reference_date=self.REF,
            )
            self.assertEqual(res_unknown.level, "unknown")
            self.assertIn(expected_fragment, res_unknown.reason.lower())
            _assert_single_sentence(self, res_unknown.reason)

            res_medium = determine_urgency(
                deadlines=["14 dni od otrzymania"],
                language=lang,
                reference_date=self.REF,
            )
            self.assertEqual(res_medium.level, "medium")
            _assert_single_sentence(self, res_medium.reason)


class TestUrgencyOnSampleLetters(unittest.TestCase):
    """US-81 DoD: Tested on >= 5 sample letters (all 11 samples, incl. Sprint 4 review letters)."""

    # Fixed reference date matching the November 2026 issue period of the sample letters.
    SAMPLE_REF_DATE = date(2026, 11, 8)

    def setUp(self):
        rate_limiter.reset()

    def tearDown(self):
        rate_limiter.reset()

    def _load_sample_text(self, filename: str) -> str:
        path = SAMPLES_DIR / filename
        self.assertTrue(path.exists(), f"Sample letter missing: {path}")
        if path.suffix.lower() == ".txt":
            return path.read_text(encoding="utf-8")
        return extract_document_text(path.read_bytes())

    def test_all_sample_letters_produce_expected_urgency_levels(self):
        cases = [
            # 1. Urząd Skarbowy — 7 dni od doręczenia + egzekucja administracyjna
            {
                "file": "01_urzad_skarbowy_upomnienie.txt",
                "deadlines": ["7 dni od dnia doręczenia"],
                "consequences": "Wszczęcie postępowania egzekucyjnego, zajęcie konta bankowego lub pensji.",
                "expected_level": "high",
                "expected_deadline": "7 dni od dnia doręczenia",
            },
            # 2. ZUS — 30.11.2026 (22 dni) + wszczęcie procedury egzekucyjnej
            {
                "file": "02_zus_zawiadomienie_o_niedoplacie.txt",
                "deadlines": ["30.11.2026"],
                "consequences": "Odsetki ustawowe, odmowa zaświadczenia oraz wszczęcie procedury egzekucyjnej.",
                "expected_level": "high",
                "expected_deadline": "30.11.2026",
            },
            # 3. Bank — brak terminu, pismo informacyjne
            {
                "file": "03_bank_zmiana_regulaminu.txt",
                "deadlines": ["Brak terminu w piśmie"],
                "consequences": "Brak informacji w piśmie",
                "expected_level": "unknown",
                "expected_deadline": None,
            },
            # 4. Faktura za energię — 15 grudnia 2026 r. (37 dni od 8.11.2026), bez egzekucji/kary
            {
                "file": "04_faktura_energia.txt",
                "deadlines": ["15 grudnia 2026 r."],
                "consequences": "Brak informacji w piśmie",
                "expected_level": "low",
                "expected_deadline": "15 grudnia 2026 r.",
            },
            # 5. Zaległość czynszowa — 1 grudnia 2026 r. (23 dni od 8.11.2026), bez egzekucji/kary
            {
                "file": "05_zaleglosc_czynszowa.txt",
                "deadlines": ["1 grudnia 2026 r."],
                "consequences": "Brak informacji w piśmie",
                "expected_level": "medium",
                "expected_deadline": "1 grudnia 2026 r.",
            },
            # 6. Decyzja ubezpieczeniowa — 14 dni od otrzymania decyzji
            {
                "file": "06_decyzja_ubezpieczeniowa.txt",
                "deadlines": ["14 dni od otrzymania tej decyzji"],
                "consequences": "Brak informacji w piśmie",
                "expected_level": "medium",
                "expected_deadline": "14 dni od otrzymania tej decyzji",
            },
            # 7. Opłata parkingowa — 7 dni od doręczenia wezwania
            {
                "file": "07_oplata_parkingowa.txt",
                "deadlines": ["7 dni od doręczenia tego wezwania"],
                "consequences": "Brak informacji w piśmie",
                "expected_level": "high",
                "expected_deadline": "7 dni od doręczenia tego wezwania",
            },
            # 8. Informacja operatora — brak terminu
            {
                "file": "08_informacja_operatora.txt",
                "deadlines": ["Brak terminu w piśmie"],
                "consequences": "Brak informacji w piśmie",
                "expected_level": "unknown",
                "expected_deadline": None,
            },
            # 9. Skan / transkrypcja OCR (Sprint 4) — 14 dni od otrzymania
            {
                "file": "09_skan_wniosek_ocr.txt",
                "deadlines": ["14 dni od otrzymania tego pisma"],
                "consequences": "Brak informacji w piśmie",
                "expected_level": "medium",
                "expected_deadline": "14 dni od otrzymania tego pisma",
            },
            # 10. Sprint 4 PDF — ostateczne przedsądowe wezwanie (7 dni / 30.11.2026 + komornik)
            {
                "file": "przykładowe_wezwanie.pdf",
                "deadlines": ["7 dni od daty doręczenia", "30.11.2026"],
                "consequences": "Skierowanie sprawy do sądu, egzekucja komornicza, zajęcie wynagrodzenia lub konta, wpis do BIG.",
                "expected_level": "high",
                "expected_deadline": "7 dni od daty doręczenia",
            },
            # 11. Sprint 4 DOCX — ostateczne przedsądowe wezwanie (29.11.2026 / 7 dni + egzekucja)
            {
                "file": "wezwanie_do_zaplaty_test.docx",
                "deadlines": ["do dnia 29.11.2026 r."],
                "consequences": "Postępowanie sądowe, egzekucja komornicza oraz przekazanie danych do BIG.",
                "expected_level": "high",
                "expected_deadline": "do dnia 29.11.2026 r.",
            },
        ]

        for case in cases:
            with self.subTest(sample=case["file"]):
                letter_text = self._load_sample_text(case["file"])
                urgency = determine_urgency(
                    deadlines=case["deadlines"],
                    consequences=case["consequences"],
                    letter_text=letter_text,
                    language="pl",
                    reference_date=self.SAMPLE_REF_DATE,
                )
                self.assertEqual(urgency.level, case["expected_level"])
                self.assertEqual(urgency.deadline, case["expected_deadline"])
                _assert_single_sentence(self, urgency.reason)


class TestUrgencyInExplainEndpoints(unittest.TestCase):
    """End-to-end verification that /explain and /explain/file return the urgency object."""

    def setUp(self):
        rate_limiter.reset()

    def tearDown(self):
        rate_limiter.reset()

    @patch("app.ai_service.genai.Client")
    def test_explain_returns_urgency_object_computed_in_code(self, mock_client_cls):
        # Note: mocked Gemini payload has NO "urgency" field — backend must compute it in code.
        mock_client_cls.return_value.models.generate_content.return_value = (
            _fake_gemini_response(
                {
                    "document_type": "upomnienie",
                    "summary": "Urząd Skarbowy wzywa do zapłaty 1 308,00 zł.",
                    "explanation": "Masz zaległy podatek. Zapłać w ciągu 7 dni.",
                    "payment_info": "Wpłać 1 308,00 zł na mikrorachunek.",
                    "consequences": "Wszczęcie postępowania egzekucyjnego i zajęcie rachunku bankowego.",
                    "source_passages": ["w terminie 7 dni od dnia doręczenia"],
                    "action_checklist": ["Zapłać 1 308,00 zł w ciągu 7 dni."],
                    "deadlines": ["7 dni od dnia doręczenia"],
                    "amount": "1 308,00 zł",
                    "disclaimer": "To wyjaśnienie ma charakter pomocniczy i nie jest poradą prawną.",
                }
            )
        )
        letter = (SAMPLES_DIR / "01_urzad_skarbowy_upomnienie.txt").read_text(encoding="utf-8")

        response = client.post("/explain", json={"text": letter, "language": "pl"})

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertIn("urgency", data)
        self.assertEqual(set(data["urgency"].keys()), {"level", "reason", "deadline"})
        self.assertEqual(data["urgency"]["level"], "high")
        self.assertEqual(data["urgency"]["deadline"], "7 dni od dnia doręczenia")
        _assert_single_sentence(self, data["urgency"]["reason"])

    @patch("app.ai_service.genai.Client")
    def test_explain_returns_unknown_when_letter_has_no_deadline(self, mock_client_cls):
        mock_client_cls.return_value.models.generate_content.return_value = (
            _fake_gemini_response(
                {
                    "document_type": "informacja",
                    "summary": "Bank informuje o zmianie regulaminu.",
                    "explanation": "Zmiany wchodzą automatycznie. Nie musisz nic robić.",
                    "payment_info": "Brak informacji w piśmie",
                    "consequences": "Brak informacji w piśmie",
                    "source_passages": ["nie musisz podejmować żadnych czynności"],
                    "action_checklist": ["Brak wymaganych działań"],
                    "deadlines": ["Brak terminu w piśmie"],
                    "amount": "Brak kwoty w piśmie",
                    "disclaimer": "To wyjaśnienie ma charakter pomocniczy i nie jest poradą prawną.",
                }
            )
        )
        letter = (SAMPLES_DIR / "03_bank_zmiana_regulaminu.txt").read_text(encoding="utf-8")

        response = client.post("/explain", json={"text": letter, "language": "pl"})

        self.assertEqual(response.status_code, 200)
        urgency = response.json()["urgency"]
        self.assertEqual(urgency["level"], "unknown")
        self.assertIsNone(urgency["deadline"])
        _assert_single_sentence(self, urgency["reason"])

    @patch("app.ai_service.genai.Client")
    def test_explain_file_returns_urgency_for_uploaded_sample_pdf(self, mock_client_cls):
        mock_client_cls.return_value.models.generate_content.return_value = (
            _fake_gemini_response(
                {
                    "document_type": "wezwanie",
                    "summary": "Kancelaria wzywa do spłaty 4 523,62 PLN.",
                    "explanation": "Musisz spłacić dług w ciągu 7 dni.",
                    "payment_info": "Wpłać 4 523,62 PLN na wskazany rachunek.",
                    "consequences": "Sprawa trafi do sądu i komornika.",
                    "source_passages": ["w nieprzekraczalnym terminie 7 dni od daty doręczenia"],
                    "action_checklist": ["Wpłać 4 523,62 PLN w ciągu 7 dni."],
                    "deadlines": ["7 dni od daty doręczenia"],
                    "amount": "4 523,62 PLN",
                    "disclaimer": "To wyjaśnienie ma charakter pomocniczy i nie jest poradą prawną.",
                }
            )
        )
        pdf_bytes = (SAMPLES_DIR / "przykładowe_wezwanie.pdf").read_bytes()

        response = client.post(
            "/explain/file",
            files={"file": ("przykładowe_wezwanie.pdf", pdf_bytes, "application/pdf")},
            data={"language": "pl"},
        )

        self.assertEqual(response.status_code, 200)
        urgency = response.json()["urgency"]
        self.assertEqual(urgency["level"], "high")
        self.assertEqual(urgency["deadline"], "7 dni od daty doręczenia")
        _assert_single_sentence(self, urgency["reason"])


if __name__ == "__main__":
    unittest.main()
