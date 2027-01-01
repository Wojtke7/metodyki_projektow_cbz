"""Shared fixtures and test configuration for backend integration tests."""

from __future__ import annotations

from pathlib import Path
from typing import Iterator

from fastapi.testclient import TestClient
import pytest

from app import ai_service
from app.config import settings
from app.main import app
from app.rate_limiter import rate_limiter

from .fake_ai import FakeGeminiBackend

REPO_ROOT = Path(__file__).resolve().parents[3]
SAMPLES_DIR = REPO_ROOT / "samples"
PROMPTS_DIR = REPO_ROOT / "prompts"

TEST_API_KEY = "integration-test-fake-key"
TEST_MODEL = "gemini-integration-test"
TEST_TIMEOUT_SECONDS = 2.0
TEST_MAX_RETRIES = 2
TEST_MAX_TEXT_LENGTH = 50_000
TEST_RATE_LIMIT_PER_MINUTE = 50
TEST_QA_HISTORY_MAX_MESSAGES = 10


@pytest.fixture
def sleep_calls(monkeypatch: pytest.MonkeyPatch) -> list[float]:
    """Capture retry backoff delays without actually sleeping during tests."""
    delays: list[float] = []
    monkeypatch.setattr(ai_service.time, "sleep", delays.append)
    return delays


@pytest.fixture(autouse=True)
def integration_test_config(
    monkeypatch: pytest.MonkeyPatch, sleep_calls: list[float]
) -> Iterator[None]:
    """Apply an explicit, isolated test configuration for every integration test."""
    monkeypatch.setattr(settings, "gemini_api_key", TEST_API_KEY)
    monkeypatch.setattr(settings, "gemini_model", TEST_MODEL)
    monkeypatch.setattr(settings, "gemini_timeout_seconds", TEST_TIMEOUT_SECONDS)
    monkeypatch.setattr(settings, "gemini_max_retries", TEST_MAX_RETRIES)
    monkeypatch.setattr(settings, "max_text_length", TEST_MAX_TEXT_LENGTH)
    monkeypatch.setattr(settings, "rate_limit_per_minute", TEST_RATE_LIMIT_PER_MINUTE)
    monkeypatch.setattr(
        settings, "qa_history_max_messages", TEST_QA_HISTORY_MAX_MESSAGES
    )
    monkeypatch.setattr(
        rate_limiter, "requests_per_minute", TEST_RATE_LIMIT_PER_MINUTE
    )

    rate_limiter.reset()
    ai_service._ai_check_cache = None
    try:
        yield
    finally:
        rate_limiter.reset()
        ai_service._ai_check_cache = None


@pytest.fixture
def fake_ai(monkeypatch: pytest.MonkeyPatch) -> FakeGeminiBackend:
    """Replace only the external Gemini SDK client with the recorded fake backend."""
    backend = FakeGeminiBackend()
    monkeypatch.setattr(ai_service.genai, "Client", backend.client_factory)
    return backend


@pytest.fixture
def api_client(fake_ai: FakeGeminiBackend) -> Iterator[TestClient]:
    """FastAPI TestClient running the real backend endpoints with test config."""
    with TestClient(app) as client:
        yield client


@pytest.fixture
def sample_letters() -> dict[str, Path]:
    """Paths to fictitious sample letters stored in the repository's samples/ directory."""
    return {
        "tax_txt": SAMPLES_DIR / "01_urzad_skarbowy_upomnienie.txt",
        "zus_txt": SAMPLES_DIR / "02_zus_zawiadomienie_o_niedoplacie.txt",
        "bank_txt": SAMPLES_DIR / "03_bank_zmiana_regulaminu.txt",
        "summons_pdf": SAMPLES_DIR / "przykładowe_wezwanie.pdf",
        "summons_docx": SAMPLES_DIR / "wezwanie_do_zaplaty_test.docx",
        "scan_png": SAMPLES_DIR / "10_skan_wezwanie.png",
    }
