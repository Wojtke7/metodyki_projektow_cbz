"""AI service layer — calls the Google Gemini API and returns structured responses.

The API key is read from the application settings (server-side environment
variable only). It is never placed in source code or exposed to the frontend.

Compatible with google-genai >= 1.0 (tested on 3.0.0).
"""

from collections.abc import Sequence
import logging
from pathlib import Path
import time

import google.genai as genai
import google.genai.types as types
from pydantic import BaseModel, field_validator

from app.config import settings
from app.pii import redact_pii, redact_pii_with_details
from app.schemas import (
    AskHistoryItem,
    AskResponse,
    ExplainResponse,
    MaskedDataInfo,
    coerce_string_list,
)
from app.urgency import determine_urgency

logger = logging.getLogger(__name__)

# Result of the last AI connectivity check, reused for a short time so that frequent
# monitoring calls do not send a request to Gemini every time.
_AI_CHECK_TTL_SECONDS = 60.0
_AI_CHECK_TIMEOUT_MS = 5000
_ai_check_cache: tuple[float, bool] | None = None


def check_ai_connection() -> bool:
    """Return True if the Gemini API accepts our key and knows the configured model.

    Uses a metadata request (``models.get``): it does not generate text, so it does not use
    the generation quota, and it never sends any letter content. The result is cached.
    """
    global _ai_check_cache
    now = time.monotonic()
    if _ai_check_cache is not None and now - _ai_check_cache[0] < _AI_CHECK_TTL_SECONDS:
        return _ai_check_cache[1]

    try:
        client = genai.Client(
            api_key=settings.gemini_api_key,
            http_options=types.HttpOptions(timeout=_AI_CHECK_TIMEOUT_MS),
        )
        client.models.get(model=settings.gemini_model)
        ok = True
    except Exception as exc:
        logger.error("AI health check failed (%s)", type(exc).__name__)
        ok = False

    _ai_check_cache = (now, ok)
    return ok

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

_NOT_IN_LETTER_INDICATORS: dict[str, tuple[str, ...]] = {
    "pl": (
        "nie ma w piśmie",
        "nie ma tego w piśmie",
        "nie ma tej informacji w piśmie",
        "w piśmie nie ma",
        "w tym piśmie nie ma",
        "pismo nie zawiera",
        "pismo nie podaje",
        "pismo nie wspomina",
        "pismo nie określa",
        "nie podano w piśmie",
        "nie wspomniano w piśmie",
        "nie wskazano w piśmie",
        "nie określono w piśmie",
        "brak informacji w piśmie",
        "brak w piśmie",
        "nie wynika z pisma",
        "nie znajduje się w piśmie",
        "nie dotyczy treści pisma",
    ),
    "en": (
        "not in the letter",
        "isn't in the letter",
        "is not in the letter",
        "does not mention",
        "doesn't mention",
        "does not contain",
        "doesn't contain",
        "does not state",
        "doesn't state",
        "does not specify",
        "doesn't specify",
        "does not include",
        "doesn't include",
        "not mentioned in the letter",
        "not stated in the letter",
        "not specified in the letter",
        "no information in the letter",
        "missing in the letter",
        "missing from the letter",
    ),
    "uk": (
        "немає в листі",
        "у листі немає",
        "в листі немає",
        "лист не містить",
        "у листі не вказано",
        "в листі не вказано",
        "у листі не зазначено",
        "в листі не зазначено",
        "у листі не згадується",
        "в листі не згадується",
        "відсутнє в листі",
        "немає інформації в листі",
        "не зазначено в листі",
    ),
}

_DEFAULT_QA_HISTORY_MAX_MESSAGES = 10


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
        f"Gdy odpowiedzi nie ma w piśmie, ustaw found_in_letter=false i source_passages=[]. "
        f"Na początku pola answer wyraźnie zaznacz brak tej informacji w piśmie "
        f"(np. używając zwrotu „{missing_phrase}” lub jego naturalnego odpowiednika w tym języku), "
        f"a jeśli wiedza ogólna może realnie pomóc użytkownikowi zrozumieć sytuację, dopisz krótkie, "
        f"jasno oddzielone wyjaśnienie ogólne bez zmyślania brakujących danych."
    )


def _is_missing_answer(answer: str) -> bool:
    normalized = " ".join(answer.strip().lower().rstrip(".!;:").split())
    return not normalized or normalized in _MISSING_ANSWER_SENTINELS


def _answer_states_not_in_letter(answer: str, language: str) -> bool:
    normalized = " ".join(answer.strip().lower().split())
    indicators = _NOT_IN_LETTER_INDICATORS.get(language, ())
    return any(phrase in normalized for phrase in indicators)


def _format_qa_history(
    history: Sequence[AskHistoryItem | dict[str, str]] | None,
) -> str:
    max_messages = int(
        getattr(settings, "qa_history_max_messages", _DEFAULT_QA_HISTORY_MAX_MESSAGES)
    )
    max_turns = max_messages // 2
    if not history or max_turns <= 0:
        return ""

    turns: list[str] = []
    for item in list(history)[-max_turns:]:
        if isinstance(item, AskHistoryItem):
            raw_q, raw_a = item.question, item.answer
        elif isinstance(item, dict):
            raw_q = str(item.get("question", ""))
            raw_a = str(item.get("answer", ""))
        else:
            continue

        clean_q = redact_pii(raw_q).strip()
        clean_a = redact_pii(raw_a).strip()
        if clean_q and clean_a:
            turns.append(f"Użytkownik: {clean_q}\nAsystent: {clean_a}")

    if not turns:
        return ""
    return "--- WCZEŚNIEJSZA ROZMOWA / CONVERSATION HISTORY ---\n" + "\n\n".join(turns) + "\n\n"


# ---------------------------------------------------------------------------
# Pydantic schemas passed to Gemini for guaranteed structured JSON output
# ---------------------------------------------------------------------------


class _GeminiExplanation(BaseModel):
    document_type: str = "other"
    summary: str = ""
    explanation: str
    payment_info: str = "Brak informacji w piśmie"
    consequences: str = "Brak informacji w piśmie"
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


def _system_instruction_for_language(language: str | None) -> str:
    instruction = get_system_instruction()
    lang = (language or "pl").strip().lower()
    language_instructions = {
        "pl": "Odpowiedz w języku polskim.",
        "en": (
            "Respond in English. Entire response MUST be written in plain English. "
            "Translate summary, explanation, action checklist, document type, payment info, "
            "consequences, and disclaimer into clear, plain English. "
            "If no action is required, output in action checklist: ['No action required']. "
            "If no deadline is present, output: ['No deadline in the letter']. "
            "If no amount is present, output: 'No amount in the letter'. "
            "If payment info is absent, output: 'Missing in the letter'. "
            "If consequences are absent, output: 'Missing in the letter'. "
            "Crucial requirement: keep the exact amount, currency, and deadline dates / terms "
            "identical to what is stated in the original document (do not alter amounts or dates). "
            "Keep literal quotes in source_passages in their original language."
        ),
        "uk": (
            "Відповідай українською мовою. Вся відповідь ОБОВ'ЯЗКОВО має бути написана простою українською мовою. "
            "Переклади резюме, пояснення, план дій, тип документа, інформацію про оплату, наслідки та застереження. "
            "Якщо дій не потрібно, виведи у списку дій: ['Немає необхідних дій']. "
            "Якщо термін відсутній, виведи: ['Немає терміну в листі']. "
            "Якщо сума відсутня, виведи: 'Немає суми в листі'. "
            "Якщо інформація про оплату відсутня, виведи: 'Немає інформації в листі'. "
            "Якщо наслідки відсутні, виведи: 'Немає інформації в листі'. "
            "Важлива вимога: збережи точну суму, валюту та дати/строки виконання такими самими, "
            "як в оригінальному документі (не змінюй суми та дати). "
            "Збережи точні цитати в source_passages мовою оригіналу."
        ),
    }

    if lang not in language_instructions:
        raise ValueError("Unsupported response language. Allowed values: pl, en, uk.")

    return f"{instruction}\n\n{language_instructions[lang]}"
def explain_letter(text: str, language: str | None = None) -> ExplainResponse:
    """Send *text* to the Gemini API and return a structured ExplainResponse.

    Raises:
        ValueError: if *text* is empty or language is unsupported.
        RuntimeError: if the Gemini API call fails after retries or returns an unparseable response.
    """
    if not text or not text.strip():
        raise ValueError("Letter text must not be empty.")

    redaction = redact_pii_with_details(text)
    redacted_text = redaction.text
    timeout_ms = int(getattr(settings, "gemini_timeout_seconds", 30.0) * 1000)
    http_opts = types.HttpOptions(timeout=timeout_ms) if hasattr(types, "HttpOptions") else None
    client_kwargs = {"api_key": settings.gemini_api_key}
    if http_opts:
        client_kwargs["http_options"] = http_opts

    client = genai.Client(**client_kwargs)
    system_instruction = _system_instruction_for_language(language)

    max_retries = getattr(settings, "gemini_max_retries", 3)
    response = None
    last_exc: Exception | None = None

    for attempt in range(1, max_retries + 1):
        try:
            response = client.models.generate_content(
                model=settings.gemini_model,
                contents=redacted_text,
                config=types.GenerateContentConfig(
                    system_instruction=system_instruction,
                    response_mime_type="application/json",
                    response_schema=_GeminiExplanation,
                ),
            )
            if response and response.text:
                break
        except Exception as exc:
            last_exc = exc
            logger.warning("Gemini API call attempt %d failed", attempt)
            if attempt < max_retries:
                time.sleep(0.5 * (2 ** (attempt - 1)))
            continue

    if response is None or not response.text:
        logger.error("Gemini API call failed after retries")
        raise RuntimeError("The AI service did not respond. Please try again later.") from last_exc

    raw = response.text
    try:
        data = _GeminiExplanation.model_validate_json(raw)
    except Exception as exc:
        # Never log raw letter or response content to protect user privacy (US-41)
        logger.error("Could not parse Gemini response (JSON validation failed)")
        raise RuntimeError("The AI service returned an unreadable response.") from exc

    urgency = determine_urgency(
        deadlines=data.deadlines,
        consequences=data.consequences,
        letter_text=redacted_text,
        language=language,
    )

    return ExplainResponse(
        document_type=data.document_type,
        summary=data.summary,
        explanation=data.explanation,
        payment_info=data.payment_info,
        consequences=data.consequences,
        source_passages=data.source_passages,
        action_checklist=data.action_checklist,
        deadlines=data.deadlines,
        amount=data.amount,
        disclaimer=data.disclaimer,
        masked_data=MaskedDataInfo(
            hidden=redaction.hidden,
            entities=redaction.masked_entities,
            placeholders=redaction.placeholders,
            count=redaction.masked_count,
            redacted_text=redacted_text if redaction.hidden else None,
        ),
        urgency=urgency,
    )


def answer_question(
    text: str,
    question: str,
    language: str = "pl",
    history: Sequence[AskHistoryItem | dict[str, str]] | None = None,
) -> AskResponse:
    """Answer *question* about the provided letter *text* in plain language.

    Personal data in the letter, question, and any prior conversation history is
    masked via ``redact_pii`` before being sent to Gemini.
    """
    if not text or not text.strip():
        raise ValueError("Letter text must not be empty.")
    if not question or not question.strip():
        raise ValueError("Question must not be empty.")

    normalized_language = language.strip().lower() if language else "pl"
    instruction = get_qa_instruction(normalized_language)
    text = redact_pii(text)
    question = redact_pii(question)
    history_block = _format_qa_history(history)

    contents = (
        f"--- TREŚĆ PISMA / LETTER TEXT ---\n{text.strip()}\n\n"
        f"{history_block}"
        f"--- PYTANIE UŻYTKOWNIKA / USER QUESTION ---\n{question.strip()}"
    )

    timeout_ms = int(getattr(settings, "gemini_timeout_seconds", 30.0) * 1000)
    http_opts = types.HttpOptions(timeout=timeout_ms) if hasattr(types, "HttpOptions") else None
    client_kwargs = {"api_key": settings.gemini_api_key}
    if http_opts:
        client_kwargs["http_options"] = http_opts

    client = genai.Client(**client_kwargs)

    max_retries = getattr(settings, "gemini_max_retries", 3)
    response = None
    last_exc: Exception | None = None

    for attempt in range(1, max_retries + 1):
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
            if response and response.text:
                break
        except Exception as exc:
            last_exc = exc
            # Log only the error type: provider messages can echo parts of the request (US-41).
            logger.warning(
                "Gemini Q&A API call attempt %d failed (%s)",
                attempt,
                type(exc).__name__,
            )
            if attempt < max_retries:
                time.sleep(0.5 * (2 ** (attempt - 1)))
            continue

    if response is None or not response.text:
        logger.error(
            "Gemini Q&A API call failed after retries (%s)",
            type(last_exc).__name__ if last_exc else "empty response",
        )
        raise RuntimeError("The AI service did not respond. Please try again later.") from last_exc

    raw = response.text
    try:
        data = _GeminiAnswer.model_validate_json(raw)
    except Exception as exc:
        # Never log raw letter or response content to protect user privacy (US-41)
        logger.error("Could not parse Gemini response (JSON validation failed)")
        raise RuntimeError("The AI service returned an unreadable response.") from exc

    cleaned_answer = data.answer.strip()

    if not data.found_in_letter:
        if _is_missing_answer(cleaned_answer):
            final_answer = NOT_IN_LETTER_MESSAGES[normalized_language]
        elif _answer_states_not_in_letter(cleaned_answer, normalized_language):
            final_answer = cleaned_answer
        else:
            final_answer = f"{NOT_IN_LETTER_MESSAGES[normalized_language]}. {cleaned_answer}"
        return AskResponse(
            answer=final_answer,
            found_in_letter=False,
            source_passages=[],
        )

    if _is_missing_answer(cleaned_answer):
        return AskResponse(
            answer=NOT_IN_LETTER_MESSAGES[normalized_language],
            found_in_letter=False,
            source_passages=[],
        )

    return AskResponse(
        answer=cleaned_answer,
        found_in_letter=True,
        source_passages=[p.strip() for p in data.source_passages if p.strip()],
    )
