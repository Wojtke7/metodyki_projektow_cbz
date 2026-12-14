#!/usr/bin/env python3
"""Manual Q&A quality evaluation on sample letters (US-52).

This script is deliberately NOT a pytest test: running it makes live Gemini API
calls (either directly via `app.ai_service.answer_question` or against a running
backend via `--api-url`). Keep all CI tests mocked.
"""

import argparse
import json
import re
import sys
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

ROOT_DIR = Path(__file__).resolve().parent.parent
SAMPLES_DIR = ROOT_DIR / "samples"
BACKEND_DIR = ROOT_DIR / "backend"

QA_CASES = [
    {
        "file": "01_urzad_skarbowy_upomnienie.txt",
        "label": "Urząd Skarbowy — upomnienie podatkowe",
        "questions": [
            {
                "id": "us_colloquial_fact",
                "type": "colloquial direct fact",
                "question": "Ile hajsu muszę zapłacić i ile mam na to czasu?",
                "language": "pl",
                "expect_found": True,
                "must_contain_any": [["1 308", "1308"], ["7 dni"]],
            },
            {
                "id": "us_jargon_explain",
                "type": "term explanation with general knowledge",
                "question": "Co to znaczy postępowanie egzekucyjne w administracji i co to jest mikrorachunek podatkowy?",
                "language": "pl",
                "expect_found": True,
                "must_contain_any": [["mikrorachunek", "konto", "rachunek"]],
            },
            {
                "id": "us_not_in_letter_guidance",
                "type": "not in letter + general guidance",
                "question": "Czy mogę to rozłożyć na raty?",
                "language": "pl",
                "expect_found": False,
                "must_contain_any": [["nie ma", "nie zawiera", "nie wspomina", "brak"]],
            },
        ],
    },
    {
        "file": "02_zus_zawiadomienie_o_niedoplacie.txt",
        "label": "ZUS — niedopłata składki zdrowotnej",
        "questions": [
            {
                "id": "zus_jargon_explain",
                "type": "term explanation with general knowledge",
                "question": "Co to jest ZUS DRA i dlaczego właściwie dostałem to pismo?",
                "language": "pl",
                "expect_found": True,
                "must_contain_any": [["430,50"], ["deklaracj", "rozliczen"]],
            },
            {
                "id": "zus_missing_phone",
                "type": "missing specific datum (no phone from memory)",
                "question": "Jaki jest dokładny numer telefonu do ZUS?",
                "language": "pl",
                "expect_found": False,
                "must_contain_any": [["nie ma", "nie podano", "nie zawiera", "brak"]],
                "must_not_contain": ["22 560", "560 16"],
            },
        ],
    },
    {
        "file": "03_bank_zmiana_regulaminu.txt",
        "label": "Bank — zmiana regulaminu",
        "questions": [
            {
                "id": "bank_casual_action",
                "type": "colloquial synthesis",
                "question": "Muszę coś z tym zrobić, czy mogę to po prostu olać?",
                "language": "pl",
                "expect_found": True,
                "must_contain_any": [["nie musisz"], ["sprzeciw", "wypowied"]],
            },
            {
                "id": "bank_phishing_explain",
                "type": "term explanation with general knowledge",
                "question": "O co chodzi z tym phishingiem, o którym tu wspominają?",
                "language": "pl",
                "expect_found": True,
                "must_contain_any": [["oszust", "wyłudz", "podszyw"]],
            },
        ],
    },
    {
        "file": "04_faktura_energia.txt",
        "label": "Faktura za energię elektryczną",
        "questions": [
            {
                "id": "energy_english_fact",
                "type": "English Q&A preserving amount and date",
                "question": "How much do I need to pay and what is the due date?",
                "language": "en",
                "expect_found": True,
                "must_contain_any": [["187,44", "187.44"], ["15", "december", "grudnia", "12.2026"]],
            },
            {
                "id": "energy_missing_account",
                "type": "missing specific datum",
                "question": "Jaki jest dokładny numer konta bankowego do przelewu?",
                "language": "pl",
                "expect_found": False,
                "must_contain_any": [["nie ma", "nie podano", "umow", "brak"]],
            },
        ],
    },
    {
        "file": "06_decyzja_ubezpieczeniowa.txt",
        "label": "Decyzja ubezpieczeniowa",
        "questions": [
            {
                "id": "ins_fact",
                "type": "direct fact",
                "question": "Ile pieniędzy dostanę i kiedy mi je przeleją?",
                "language": "pl",
                "expect_found": True,
                "must_contain_any": [["2 450", "2450"], ["14 dni"]],
            },
            {
                "id": "ins_appeal_guidance",
                "type": "not in letter + general guidance",
                "question": "A co jeśli uważam, że to za mało — mogę się odwołać?",
                "language": "pl",
                "expect_found": False,
                "must_contain_any": [["nie ma", "nie zawiera", "nie wspomina", "brak"]],
            },
        ],
    },
    {
        "file": "09_skan_wniosek_ocr.txt",
        "label": "Transkrypcja OCR — wezwanie do uzupełnienia wniosku",
        "questions": [
            {
                "id": "ocr_step_1",
                "type": "direct fact + PII placeholder safety",
                "question": "Co dokładnie mam zrobić i czy to coś kosztuje?",
                "language": "pl",
                "expect_found": True,
                "must_contain_any": [["podpis"], ["14 dni"]],
            },
            {
                "id": "ocr_followup_history",
                "type": "follow-up using conversation history",
                "question": "A mogę to wysłać pocztą zamiast iść osobiście?",
                "language": "pl",
                "use_previous_as_history": True,
                "expect_found": True,
                "must_contain_any": [["poczt"]],
            },
        ],
    },
]


CONVERSATION_CASES = [
    {
        "id": "conv_1_urzad_skarbowy",
        "file": "01_urzad_skarbowy_upomnienie.txt",
        "label": "Rozmowa 1 — Urząd Skarbowy (kwota -> a do kiedy? -> na jakie konto?)",
        "turns": [
            {
                "question": "Ile muszę zapłacić za ten podatek?",
                "language": "pl",
                "expect_found": True,
                "must_contain_any": [["1 308", "1308"]],
            },
            {
                "question": "A do kiedy?",
                "language": "pl",
                "expect_found": True,
                "must_contain_any": [["7 dni"]],
            },
            {
                "question": "A na jaki numer konta mam to przelać?",
                "language": "pl",
                "expect_found": True,
                "must_contain_any": [["PL 00 1010 0055 2222 0000 8501 0100", "mikrorachunek"]],
            },
        ],
    },
    {
        "id": "conv_2_zus",
        "file": "02_zus_zawiadomienie_o_niedoplacie.txt",
        "label": "Rozmowa 2 — ZUS (o co chodzi -> a ile i do kiedy? -> a jak się spóźnię?)",
        "turns": [
            {
                "question": "Dlaczego ZUS w ogóle do mnie napisał?",
                "language": "pl",
                "expect_found": True,
                "must_contain_any": [["niedopłat", "składk", "zdrowotn"]],
            },
            {
                "question": "A ile dokładnie i do kiedy mam to wpłacić?",
                "language": "pl",
                "expect_found": True,
                "must_contain_any": [["430,50"], ["30 listopada", "30.11"]],
            },
            {
                "question": "A co się stanie, jeśli się spóźnię?",
                "language": "pl",
                "expect_found": True,
                "must_contain_any": [["odsetk"]],
            },
        ],
    },
    {
        "id": "conv_3_ocr_wniosek",
        "file": "09_skan_wniosek_ocr.txt",
        "label": "Rozmowa 3 — Wniosek OCR (co poprawić -> a do kiedy? -> czy mogę pocztą?)",
        "turns": [
            {
                "question": "Co mam poprawić w tym wniosku?",
                "language": "pl",
                "expect_found": True,
                "must_contain_any": [["podpis"]],
            },
            {
                "question": "A do kiedy muszę to dostarczyć?",
                "language": "pl",
                "expect_found": True,
                "must_contain_any": [["14 dni"]],
            },
            {
                "question": "Mogę to wysłać pocztą zamiast iść osobiście?",
                "language": "pl",
                "expect_found": True,
                "must_contain_any": [["poczt"]],
            },
        ],
    },
]


def normalize(value: str) -> str:
    return re.sub(r"\s+", " ", value).casefold().strip()


def call_http_api(
    api_url: str,
    text: str,
    question: str,
    language: str,
    history: list[dict[str, str]],
    timeout: int,
) -> dict:
    payload = json.dumps(
        {
            "text": text,
            "question": question,
            "language": language,
            "history": history,
        },
        ensure_ascii=False,
    ).encode("utf-8")
    request = Request(
        f"{api_url.rstrip('/')}/ask",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode("utf-8"))


def call_direct_service(
    text: str,
    question: str,
    language: str,
    history: list[dict[str, str]],
) -> dict:
    if str(BACKEND_DIR) not in sys.path:
        sys.path.insert(0, str(BACKEND_DIR))
    from app.ai_service import answer_question

    result = answer_question(
        text=text,
        question=question,
        language=language,
        history=history,
    )
    return result.model_dump()


def run_evaluation(api_url: str | None, timeout: int) -> int:
    total = 0
    passed = 0
    report_records: list[dict] = []

    print(f"ProsteFakty US-52 live Q&A evaluation ({len(QA_CASES)} sample letters)")
    print(f"Mode: {'HTTP API ' + api_url if api_url else 'direct backend ai_service'}\n")

    for case in QA_CASES:
        letter_text = (SAMPLES_DIR / case["file"]).read_text(encoding="utf-8").strip()
        print(f"=== {case['file']} ({case['label']}) ===")
        history: list[dict[str, str]] = []

        for q in case["questions"]:
            total += 1
            active_history = history if q.get("use_previous_as_history") else []
            try:
                if api_url:
                    res = call_http_api(
                        api_url,
                        letter_text,
                        q["question"],
                        q["language"],
                        active_history,
                        timeout,
                    )
                else:
                    res = call_direct_service(
                        letter_text,
                        q["question"],
                        q["language"],
                        active_history,
                    )
            except (HTTPError, URLError, RuntimeError, Exception) as exc:
                print(f"  [ERROR] {q['id']}: {exc}")
                continue

            answer = res.get("answer", "")
            found = bool(res.get("found_in_letter"))
            passages = res.get("source_passages", [])
            norm_answer = normalize(answer)

            checks: list[tuple[str, bool]] = []
            checks.append(("found_in_letter matches", found == q["expect_found"]))
            if not q["expect_found"]:
                checks.append(("source_passages empty when not found", len(passages) == 0))
            for group in q.get("must_contain_any", []):
                checks.append(
                    (
                        f"answer mentions one of {group}",
                        any(normalize(token) in norm_answer for token in group),
                    )
                )
            for forbidden in q.get("must_not_contain", []):
                checks.append(
                    (
                        f"answer does not inject '{forbidden}' from memory",
                        normalize(forbidden) not in norm_answer,
                    )
                )

            ok = all(flag for _, flag in checks)
            if ok:
                passed += 1

            status = "PASS" if ok else "WARN"
            print(f"  [{status}] ({q['type']}) Q: {q['question']}")
            print(f"         found_in_letter={found} | passages={len(passages)}")
            print(f"         A: {answer}")
            if passages:
                print(f"         Quotes: {passages}")
            for label, flag in checks:
                if not flag:
                    print(f"         CHECK FAILED: {label}")
            print()

            history.append({"question": q["question"], "answer": answer})
            report_records.append(
                {
                    "file": case["file"],
                    "label": case["label"],
                    "id": q["id"],
                    "type": q["type"],
                    "question": q["question"],
                    "language": q["language"],
                    "found_in_letter": found,
                    "answer": answer,
                    "source_passages": passages,
                    "passed": ok,
                }
            )

    print(f"Summary: {passed}/{total} automated heuristic checks passed.")
    return 0 if passed == total else 1


def run_conversation_evaluation(api_url: str | None, timeout: int) -> tuple[int, int]:
    total = 0
    passed = 0
    print(f"\nProsteFakty US-58 live multi-turn conversation evaluation ({len(CONVERSATION_CASES)} conversations)\n")

    for conv in CONVERSATION_CASES:
        letter_text = (SAMPLES_DIR / conv["file"]).read_text(encoding="utf-8").strip()
        print(f"=== {conv['label']} ({conv['file']}) ===")
        history: list[dict[str, str]] = []

        for idx, turn in enumerate(conv["turns"], start=1):
            total += 1
            try:
                if api_url:
                    res = call_http_api(
                        api_url,
                        letter_text,
                        turn["question"],
                        turn["language"],
                        history,
                        timeout,
                    )
                else:
                    res = call_direct_service(
                        letter_text,
                        turn["question"],
                        turn["language"],
                        history,
                    )
            except (HTTPError, URLError, RuntimeError, Exception) as exc:
                print(f"  [ERROR] Turn {idx}: {exc}")
                continue

            answer = res.get("answer", "")
            found = bool(res.get("found_in_letter"))
            passages = res.get("source_passages", [])
            norm_answer = normalize(answer)

            checks: list[tuple[str, bool]] = [
                ("found_in_letter matches", found == turn["expect_found"]),
            ]
            for group in turn.get("must_contain_any", []):
                checks.append(
                    (
                        f"answer mentions one of {group}",
                        any(normalize(token) in norm_answer for token in group),
                    )
                )

            ok = all(flag for _, flag in checks)
            if ok:
                passed += 1

            status = "PASS" if ok else "WARN"
            print(f"  [{status}] Turn {idx} (history={len(history)} turns) Q: {turn['question']}")
            print(f"         found_in_letter={found} | passages={len(passages)}")
            print(f"         A: {answer}")
            for label, flag in checks:
                if not flag:
                    print(f"         CHECK FAILED: {label}")
            print()

            history.append({"question": turn["question"], "answer": answer})

    print(f"Conversation summary: {passed}/{total} turns passed.")
    return passed, total


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api-url", default=None, help="Optional running backend base URL")
    parser.add_argument("--timeout", type=int, default=60, help="HTTP timeout in seconds")
    parser.add_argument(
        "--conversations-only",
        action="store_true",
        help="Run only the 3 multi-turn US-58 sample conversations",
    )
    args = parser.parse_args()
    if args.conversations_only:
        passed, total = run_conversation_evaluation(args.api_url, args.timeout)
        return 0 if passed == total else 1
    rc = run_evaluation(args.api_url, args.timeout)
    conv_passed, conv_total = run_conversation_evaluation(args.api_url, args.timeout)
    return 0 if (rc == 0 and conv_passed == conv_total) else 1


if __name__ == "__main__":
    sys.exit(main())
