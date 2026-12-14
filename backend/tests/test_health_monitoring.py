"""Tests for GET /health/ai and for keeping letter content out of the logs (US-41)."""

import logging
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app import ai_service
from app.main import app

client = TestClient(app)


@pytest.fixture(autouse=True)
def _reset_ai_check_cache():
    ai_service._ai_check_cache = None
    yield
    ai_service._ai_check_cache = None


@patch("app.ai_service.genai.Client")
def test_health_ai_ok(mock_client_cls):
    response = client.get("/health/ai")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "ai": "ok"}
    mock_client_cls.return_value.models.get.assert_called_once()


@patch("app.ai_service.genai.Client")
def test_health_ai_returns_503_when_ai_fails(mock_client_cls):
    mock_client_cls.return_value.models.get.side_effect = RuntimeError("401 invalid key sk-secret")
    response = client.get("/health/ai")
    assert response.status_code == 503
    assert response.json() == {"status": "degraded", "ai": "error"}
    # No error details (and no key) are exposed.
    assert "sk-secret" not in response.text


@patch("app.ai_service.genai.Client")
def test_health_ai_result_is_cached(mock_client_cls):
    client.get("/health/ai")
    client.get("/health/ai")
    assert mock_client_cls.return_value.models.get.call_count == 1


@patch("app.ai_service.genai.Client")
def test_plain_health_does_not_call_ai(mock_client_cls):
    assert client.get("/health").json() == {"status": "ok"}
    mock_client_cls.assert_not_called()


@patch("app.ai_service.genai.Client")
def test_logs_do_not_contain_letter_text_when_ai_fails(mock_client_cls, caplog):
    secret = "Jan Kowalski mieszka przy ulicy Tajnej 7 i dluzy 1200 zl"
    # Providers sometimes echo the request in their error message.
    mock_client_cls.return_value.models.generate_content.side_effect = RuntimeError(f"bad request: {secret}")

    with caplog.at_level(logging.DEBUG), pytest.raises(RuntimeError):
        ai_service.answer_question(secret, "Ile musze zaplacic?")

    assert "Tajnej" not in caplog.text
    assert "Kowalski" not in caplog.text
    assert "bad request" not in caplog.text
