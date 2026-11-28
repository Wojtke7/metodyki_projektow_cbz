"""AI service layer — calls the Google Gemini API and returns structured responses.

The API key is read from the application settings (server-side environment
variable only). It is never placed in source code or exposed to the frontend.

Compatible with google-genai >= 1.0 (tested on 3.0.0).
"""

import logging
from pathlib import Path

import google.genai as genai
import google.genai.types as types
from pydantic import BaseModel, field_validator

from app.config import settings
from app.pii import redact_pii
from app.schemas import AskResponse, ExplainResponse, coerce_string_list

logger = logging.getLogger(__name__)

# Path to system prompt in prompts/ directory
_PROMPTS_DIR = Path(__file__).resolve().parent.parent.parent / "prompts"
_PROMPT_PATH = _PROMPTS_DIR / "system_prompt.txt"
_QA_PROMPT_PATH = _PROMPTS_DIR / "qa_prompt.txt"

NOT_IN_LETTER_MESSAGES: dict[str, str] = {
    "pl": "Nie ma w piśmie",
    "en": "Not in the letter",
    "uk": "Немає в листі",
}

_LANGUAGE_NAMES: dict[str, str] = {
    "pl": "Polish (język polski)",
    "en": "English",
    "uk": "Ukrainian (українська мова)",
}

_MISSING_ANSWER_SENTINELS = {
    "nie ma w piśmie",
    "brak w piśmie",
    "brak informacji w piśmie",
    "not in the letter",
    "missing in the letter",
    "not mentioned in the letter",
    "немає в листі",
    "відсутнє в листі",
}


def get_system_instruction() -> str:
    """Load system prompt from prompts/ directory or fallback to plain default."""
    if _PROMPT_PATH.exists():
        return _PROMPT_PATH.read_text(encoding="utf-8").strip()
    return (
        "Jesteś asystentem aplikacji ProsteFakty. Wyjaśniaj trudne pisma urzędowe "
        "krótkimi, prostymi zdaniami, bez żargonu prawniczego. Nie zmyślaj faktów."
    )


def get_qa_instruction(language: str = "pl") -> str:
    """Load the Q&A system prompt and append strict target-language instructions."""
    normalized_language = language.strip().lower()
    if normalized_language not in NOT_IN_LETTER_MESSAGES:
        raise ValueError("Unsupported response language. Allowed values: pl, en, uk.")

    base_prompt = (
        _QA_PROMPT_PATH.read_text(encoding="utf-8").strip()
        if _QA_PROMPT_PATH.exists()
        else (
            "Jesteś asystentem aplikacji ProsteFakty. Odpowiadaj na pytania wyłącznie "
            "na podstawie treści przesłanego pisma. Jeśli brak odpowiedzi, napisz: "
            "Nie ma w piśmie."
        )
    )
    lang_label = _LANGUAGE_NAMES[normalized_language]
    missing_phrase = NOT_IN_LETTER_MESSAGES[normalized_language]
    return (
        f"{base_prompt}\n\n"
        f"WYBRANY JĘZYK ODPOWIEDZI: {lang_label} (kod: {normalized_language}).\n"
        f"Jeśli odpowiedzi nie ma w piśmie, ustaw found_in_letter=false i w polu answer "
        f"wpisz dokładnie: \"{missing_phrase}\"."
    )


def _is_missing_answer(answer: str) -> bool:
    normalized = " ".join(answer.strip().lower().rstrip(".!;:").split())
    return not normalized or normalized in _MISSING_ANSWER_SENTINELS


# ---------------------------------------------------------------------------
# Pydantic schemas passed to Gemini for guaranteed structured JSON output
# ---------------------------------------------------------------------------


class _GeminiExplanation(BaseModel):
    summary: str = ""
    explanation: str
    source_passages: list[str] = []
    action_checklist: list[str] = []
    deadlines: list[str] = []
    amount: str = ""
    disclaimer: str = (
        "To wyjaśnienie ma charakter pomocniczy i nie jest poradą prawną. "
        "W razie wątpliwości skontaktuj się z nadawcą pisma."
    )

    @field_validator("source_passages", "action_checklist", "deadlines", mode="before")
    @classmethod
    def ensure_list(cls, v):
        return coerce_string_list(v)


class _GeminiAnswer(BaseModel):
    answer: str
    found_in_letter: bool = True
    source_passages: list[str] = []

    @field_validator("source_passages", mode="before")
    @classmethod
    def ensure_list(cls, v):
        return coerce_string_list(v)


def explain_letter(text: str, language: str | None = None) -> ExplainResponse:
    """Send *text* to the Gemini API and return a structured ExplainResponse.

    Raises:
        ValueError: if *text* is empty (caller should validate before this point).
        RuntimeError: if the Gemini API call fails or returns an unparseable response.
    """
    if not text or not text.strip():
        raise ValueError("Letter text must not be empty.")

    text = redact_pii(text)
    client = genai.Client(api_key=settings.gemini_api_key)
    system_instruction = _system_instruction_for_language(language)

    try:
        response = client.models.generate_content(
            model=settings.gemini_model,
            contents=text,
            config=types.GenerateContentConfig(
                system_instruction=system_instruction,
                response_mime_type="application/json",
                response_schema=_GeminiExplanation,
            ),
        )
    except Exception as exc:
        logger.error("Gemini API call failed: %s", exc)
        raise RuntimeError("The AI service did not respond. Please try again later.") from exc

    raw = response.text
    if not raw:
        raise RuntimeError("The AI service returned an empty response.")

    try:
        data = _GeminiExplanation.model_validate_json(raw)
    except Exception as exc:
        logger.error("Could not parse Gemini response: %s", raw[:200])
        raise RuntimeError("The AI service returned an unreadable response.") from exc

    return ExplainResponse(
        summary=data.summary,
        explanation=data.explanation,
        source_passages=data.source_passages,
        action_checklist=data.action_checklist,
        deadlines=data.deadlines,
        amount=data.amount,
        disclaimer=data.disclaimer,
    )


def answer_question(
    text: str,
    question: str,
    language: str = "pl",
) -> AskResponse:
    """Answer *question* strictly using the provided letter *text*."""
    if not text or not text.strip():
        raise ValueError("Letter text must not be empty.")
    if not question or not question.strip():
        raise ValueError("Question must not be empty.")

    normalized_language = language.strip().lower() if language else "pl"
    instruction = get_qa_instruction(normalized_language)
    text = redact_pii(text)
    question = redact_pii(question)

    contents = (
        f"--- TREŚĆ PISMA / LETTER TEXT ---\n{text.strip()}\n\n"
        f"--- PYTANIE UŻYTKOWNIKA / USER QUESTION ---\n{question.strip()}"
    )

    client = genai.Client(api_key=settings.gemini_api_key)

    try:
        response = client.models.generate_content(
            model=settings.gemini_model,
            contents=contents,
            config=types.GenerateContentConfig(
                system_instruction=instruction,
                response_mime_type="application/json",
                response_schema=_GeminiAnswer,
            ),
        )
    except Exception as exc:
        logger.error("Gemini API call failed: %s", exc)
        raise RuntimeError("The AI service did not respond. Please try again later.") from exc

    raw = response.text
    if not raw:
        raise RuntimeError("The AI service returned an empty response.")

    try:
        data = _GeminiAnswer.model_validate_json(raw)
    except Exception as exc:
        logger.error("Could not parse Gemini response: %s", raw[:200])
        raise RuntimeError("The AI service returned an unreadable response.") from exc

    if not data.found_in_letter or _is_missing_answer(data.answer):
        return AskResponse(
            answer=NOT_IN_LETTER_MESSAGES[normalized_language],
            found_in_letter=False,
            source_passages=[],
        )

    return AskResponse(
        answer=data.answer.strip(),
        found_in_letter=True,
        source_passages=[p.strip() for p in data.source_passages if p.strip()],
    )


def _system_instruction_for_language(language: str | None) -> str:
    instruction = get_system_instruction()
    language_names = {"pl": "polskim", "en": "angielskim", "uk": "ukraińskim"}
    if language is not None:
        if language not in language_names:
            raise ValueError("Unsupported response language.")
        instruction += f"\nOdpowiedz w języku {language_names[language]}."
    return instruction
