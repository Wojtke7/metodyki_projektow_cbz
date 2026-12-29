"""Pydantic schemas for /explain and /ask request and response bodies."""

from typing import Literal

from pydantic import BaseModel, Field, field_validator

MAX_TEXT_LENGTH = 50_000
SupportedLanguage = Literal["pl", "en", "uk"]
UrgencyLevel = Literal["high", "medium", "low", "unknown"]


class UrgencyInfo(BaseModel):
    """Deterministic urgency assessment calculated from letter facts (US-81)."""

    level: UrgencyLevel = Field(
        default="unknown",
        description="Urgency level calculated in code from deadline and consequences: high, medium, low, or unknown.",
    )
    reason: str = Field(
        default="W piśmie nie podano terminu, więc nie można określić pilności sprawy.",
        description="One-sentence plain-language explanation of why this urgency level was assigned.",
    )
    deadline: str | None = Field(
        default=None,
        description="The deadline from the letter that the urgency level is based on, or null when no deadline is present.",
    )


def coerce_string_list(value):
    """Coerce a single string value into a one-element list for resilient AI parsing."""
    if isinstance(value, str):
        return [value.strip()] if value.strip() else []
    return value


class ExplainRequest(BaseModel):
    """Body sent by the frontend to POST /explain."""

    text: str = Field(
        ...,
        min_length=1,
        description="The full text of the official letter or document to explain.",
        examples=["Szanowny Panie, wzywamy Pana do zapłaty kwoty 1200 zł do dnia 30.11.2024."],
    )
    language: Literal["pl", "en", "uk"] | None = Field(
        default="pl",
        description="Target language for the explanation (pl, en, uk).",
    )

    @field_validator("language", mode="before")
    @classmethod
    def normalize_language(cls, v):
        if v is None:
            return "pl"
        if isinstance(v, str):
            v_clean = v.strip().lower()
            if v_clean in ("pl", "en", "uk"):
                return v_clean
        raise ValueError("Unsupported response language. Allowed values: pl, en, uk.")


class MaskedDataInfo(BaseModel):
    """Summary of personal data replaced with placeholders before AI processing."""

    hidden: bool = Field(
        default=False,
        description="True only when at least one personal identifier was replaced with a placeholder.",
    )
    entities: list[str] = Field(
        default_factory=list,
        description="Types of personal identifiers hidden (e.g. PESEL, NIP, ID_CARD, PASSPORT).",
    )
    placeholders: list[str] = Field(
        default_factory=list,
        description="Placeholders inserted into the text sent to the AI (e.g. [PESEL], [NIP]).",
    )
    count: int = Field(
        default=0,
        ge=0,
        description="Total number of personal data occurrences replaced with placeholders.",
    )
    redacted_text: str | None = Field(
        default=None,
        description="Redacted letter text sent to the AI, populated only when personal data was hidden.",
    )


class ExplainResponse(BaseModel):
    """Structured explanation returned by POST /explain and POST /explain/file."""

    document_type: str = Field(
        default="other",
        description="Type of the document, e.g. reminder, summons, decision, information, other.",
    )
    summary: str = Field(
        default="",
        description="Plain-language summary of what the document is about in 2-3 short sentences.",
    )
    explanation: str = Field(
        description="Plain-language explanation of what the document says.",
    )
    payment_info: str = Field(
        default="Brak informacji w piśmie",
        description="Information on how to pay: account number, amount, payment method.",
    )
    consequences: str = Field(
        default="Brak informacji w piśmie",
        description="Consequences of inaction only if explicitly mentioned in the letter.",
    )
    source_passages: list[str] = Field(
        default_factory=list,
        description="Verbatim quotes from the original text that the explanation is based on.",
    )
    action_checklist: list[str] = Field(
        default_factory=list,
        description="List of actions the reader should take.",
    )
    deadlines: list[str] = Field(
        default_factory=list,
        description="Important dates or deadlines mentioned in the document.",
    )
    amount: str = Field(
        default="",
        description="Amount to pay or settlement amount, or 'Brak kwoty w piśmie'.",
    )
    disclaimer: str = Field(
        default="To wyjaśnienie ma charakter pomocniczy i nie jest poradą prawną. W razie wątpliwości skontaktuj się z nadawcą pisma.",
        description="Informational disclaimer.",
    )
    masked_data: MaskedDataInfo = Field(
        default_factory=MaskedDataInfo,
        description="Information about personal data masked before sending the letter to the AI.",
    )
    urgency: UrgencyInfo = Field(
        default_factory=UrgencyInfo,
        description="Deterministic urgency level, one-sentence reason, and the deadline it is based on (US-81).",
    )

    @field_validator("source_passages", "action_checklist", "deadlines", mode="before")
    @classmethod
    def ensure_list(cls, v):
        return coerce_string_list(v)


class ExtractedDocumentText(BaseModel):
    """Text extracted from an uploaded document for user review."""

    text: str = Field(description="Extracted text, ready for user review or correction.")


class AskHistoryItem(BaseModel):
    """Single prior Q&A exchange passed as conversation context."""

    question: str = Field(
        ...,
        min_length=1,
        description="Previous user question in the conversation.",
    )
    answer: str = Field(
        ...,
        min_length=1,
        description="Previous assistant answer in the conversation.",
    )


class AskRequest(BaseModel):
    """Body sent to POST /ask to ask a question about a letter."""

    text: str = Field(
        ...,
        min_length=1,
        description="The full text of the official letter or document.",
    )
    question: str = Field(
        ...,
        min_length=1,
        description="The question about the letter.",
    )
    language: SupportedLanguage = Field(
        default="pl",
        description="Target response language: pl, en, or uk.",
    )
    history: list[AskHistoryItem] = Field(
        default_factory=list,
        description="Optional prior Q&A turns for conversational follow-up questions.",
    )


class AskResponse(BaseModel):
    """Structured Q&A answer returned by POST /ask and POST /ask/file."""

    answer: str = Field(
        description=(
            "Plain-language answer grounded in the letter. When the specific answer is not "
            "in the letter, clearly states so and may include brief, clearly separated general context."
        ),
    )
    found_in_letter: bool = Field(
        default=True,
        description="Whether the answer (or explained term) is grounded in the uploaded letter.",
    )
    source_passages: list[str] = Field(
        default_factory=list,
        description="Verbatim quotes from the letter supporting the answer.",
    )

    @field_validator("source_passages", mode="before")
    @classmethod
    def ensure_list(cls, v):
        return coerce_string_list(v)
