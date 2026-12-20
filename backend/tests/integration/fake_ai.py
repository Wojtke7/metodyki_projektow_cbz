"""Fake Gemini client backed by recorded JSON responses for integration tests.

Replaces only the external ``google.genai.Client`` boundary so that the real
FastAPI routes, file extractors, PII redaction, prompt loading, retry logic,
and response validation all execute together without real network or AI calls.
"""

from __future__ import annotations

from dataclasses import dataclass
import json
from pathlib import Path
from typing import Any

_FIXTURES_PATH = Path(__file__).resolve().parent / "recorded_ai_responses.json"


@dataclass
class RecordedAICall:
    """Metadata captured for each call reaching the fake AI boundary."""

    operation: str
    api_key: str | None
    timeout_ms: int | None
    model: str
    contents: str | None = None
    system_instruction: str | None = None
    response_mime_type: str | None = None
    response_schema_name: str | None = None


@dataclass
class FakeGenerateContentResponse:
    """Minimal response object matching google-genai's ``response.text`` contract."""

    text: str


class FakeGeminiBackend:
    """Deterministic fake AI provider driven by recorded JSON fixtures."""

    def __init__(self, fixtures_path: Path = _FIXTURES_PATH) -> None:
        self.recorded: dict[str, dict[str, dict[str, Any]]] = json.loads(
            fixtures_path.read_text(encoding="utf-8")
        )
        self.calls: list[RecordedAICall] = []
        self._override_raw_text: str | None = None
        self._failure_exc: Exception | None = None
        self._failure_attempts_remaining: int | None = None
        self._health_failure_exc: Exception | None = None

    def reset(self) -> None:
        """Reset recorded calls and any custom response/error overrides."""
        self.calls.clear()
        self._override_raw_text = None
        self._failure_exc = None
        self._failure_attempts_remaining = None
        self._health_failure_exc = None

    def set_response(self, payload: dict[str, Any]) -> None:
        """Force the next generate_content calls to return *payload* as JSON."""
        self._override_raw_text = json.dumps(payload, ensure_ascii=False)

    def set_raw_response(self, raw_text: str) -> None:
        """Force the next generate_content calls to return raw *raw_text*."""
        self._override_raw_text = raw_text

    def fail_with_timeout(self, attempts: int | None = None) -> None:
        """Simulate an AI request timeout on all attempts or the next *attempts* calls."""
        self.fail_with_error(
            TimeoutError("Simulated Gemini API timeout"),
            attempts=attempts,
        )

    def fail_with_error(self, exc: Exception, attempts: int | None = None) -> None:
        """Simulate an AI provider error on all attempts or the next *attempts* calls."""
        self._failure_exc = exc
        self._failure_attempts_remaining = attempts

    def fail_health_check(self, exc: Exception) -> None:
        """Simulate an error on ``models.get`` for ``GET /health/ai``."""
        self._health_failure_exc = exc

    def client_factory(self, **kwargs: Any) -> _FakeGeminiClient:
        """Drop-in replacement for ``google.genai.Client(...)``."""
        api_key = kwargs.get("api_key")
        http_options = kwargs.get("http_options")
        timeout_ms = getattr(http_options, "timeout", None)
        return _FakeGeminiClient(self, api_key=api_key, timeout_ms=timeout_ms)

    def _handle_models_get(
        self,
        *,
        api_key: str | None,
        timeout_ms: int | None,
        model: str,
    ) -> dict[str, str]:
        self.calls.append(
            RecordedAICall(
                operation="models.get",
                api_key=api_key,
                timeout_ms=timeout_ms,
                model=model,
            )
        )
        if self._health_failure_exc is not None:
            raise self._health_failure_exc
        return {"name": model}

    def _handle_generate_content(
        self,
        *,
        api_key: str | None,
        timeout_ms: int | None,
        model: str,
        contents: str,
        config: Any,
    ) -> FakeGenerateContentResponse:
        system_instruction = getattr(config, "system_instruction", None)
        response_mime_type = getattr(config, "response_mime_type", None)
        response_schema = getattr(config, "response_schema", None)
        schema_name = getattr(response_schema, "__name__", None)

        self.calls.append(
            RecordedAICall(
                operation="generate_content",
                api_key=api_key,
                timeout_ms=timeout_ms,
                model=model,
                contents=contents,
                system_instruction=system_instruction,
                response_mime_type=response_mime_type,
                response_schema_name=schema_name,
            )
        )

        if self._failure_exc is not None:
            if self._failure_attempts_remaining is None:
                raise self._failure_exc
            if self._failure_attempts_remaining > 0:
                self._failure_attempts_remaining -= 1
                raise self._failure_exc

        if self._override_raw_text is not None:
            return FakeGenerateContentResponse(text=self._override_raw_text)

        payload = self._select_recorded_payload(
            schema_name=schema_name,
            contents=contents,
            system_instruction=system_instruction or "",
        )
        return FakeGenerateContentResponse(
            text=json.dumps(payload, ensure_ascii=False)
        )

    def _select_recorded_payload(
        self,
        *,
        schema_name: str | None,
        contents: str,
        system_instruction: str,
    ) -> dict[str, Any]:
        if schema_name == "_GeminiAnswer":
            return self._select_ask_payload(contents, system_instruction)
        return self._select_explain_payload(contents, system_instruction)

    def _select_explain_payload(
        self, contents: str, system_instruction: str
    ) -> dict[str, Any]:
        explain_fixtures = self.recorded["explain"]
        lowered = contents.casefold()

        if "zus dra" in lowered or "430,50" in lowered:
            if "Respond in English" in system_instruction:
                return explain_fixtures["zus_en"]
            if "Відповідай українською мовою" in system_instruction:
                return explain_fixtures["zus_uk"]
            return explain_fixtures["zus_en"]
        if "fikcyjny bank polski" in lowered:
            return explain_fixtures["bank_info_pl"]
        if "lex-finanse" in lowered or "4 523,62" in lowered:
            return explain_fixtures["pdf_summons_pl"]
        if "fintech nova" in lowered or "up/2025/09/4412" in lowered:
            return explain_fixtures["docx_summons_pl"]
        if "14 dni od otrzymania" in lowered:
            return explain_fixtures["scan_pl"]
        return explain_fixtures["tax_office_pl"]

    def _select_ask_payload(
        self, contents: str, system_instruction: str
    ) -> dict[str, Any]:
        ask_fixtures = self.recorded["ask"]
        lowered = contents.casefold()

        if "ratach" in lowered or "installments" in lowered or "розстрочку" in lowered:
            if "(kod: en)" in system_instruction:
                return ask_fixtures["not_in_letter_without_notice_en"]
            if "(kod: uk)" in system_instruction:
                return ask_fixtures["not_in_letter_bare_uk"]
            return ask_fixtures["not_in_letter_with_guidance_pl"]
        if "lex-finanse" in lowered and "fintech nova" in lowered:
            return ask_fixtures["combined_files_pl"]
        if "wcześniejsza rozmowa" in lowered and "lex-finanse" in lowered:
            return ask_fixtures["pdf_followup_pl"]
        if "lex-finanse" in lowered:
            return ask_fixtures["pdf_deadline_pl"]
        return ask_fixtures["tax_amount_pl"]


class _FakeModelsAPI:
    def __init__(
        self,
        backend: FakeGeminiBackend,
        *,
        api_key: str | None,
        timeout_ms: int | None,
    ) -> None:
        self._backend = backend
        self._api_key = api_key
        self._timeout_ms = timeout_ms

    def get(self, *, model: str) -> dict[str, str]:
        return self._backend._handle_models_get(
            api_key=self._api_key,
            timeout_ms=self._timeout_ms,
            model=model,
        )

    def generate_content(
        self,
        *,
        model: str,
        contents: str,
        config: Any,
    ) -> FakeGenerateContentResponse:
        return self._backend._handle_generate_content(
            api_key=self._api_key,
            timeout_ms=self._timeout_ms,
            model=model,
            contents=contents,
            config=config,
        )


class _FakeGeminiClient:
    def __init__(
        self,
        backend: FakeGeminiBackend,
        *,
        api_key: str | None,
        timeout_ms: int | None,
    ) -> None:
        self.models = _FakeModelsAPI(
            backend,
            api_key=api_key,
            timeout_ms=timeout_ms,
        )
