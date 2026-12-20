# Backend Tests

Automated unit and integration tests for the ProsteFakty FastAPI backend. No real Gemini API calls or real personal data are used — only fake sample letters from [`samples/`](../../samples/) and mocked or recorded AI responses.

## Structure

- [`integration/`](integration/) — End-to-end backend integration tests calling the real FastAPI endpoints (`GET /health`, `GET /health/ai`, `POST /explain`, `POST /documents/extract-text`, `POST /explain/file`, `POST /ask`, `POST /ask/file`) with an isolated test configuration and recorded AI responses (`fake_ai.py`, `recorded_ai_responses.json`). Covers happy paths and error cases (AI timeout, AI error, empty/too large input, disallowed file types, rate limiting).
- `test_routes.py`, `test_ask.py`, `test_hardening.py`, `test_health_monitoring.py`, `test_documents_ocr.py`, `test_pii.py` — Focused unit and route tests.

## Running

From `backend/`:

```bash
pip install -r requirements.txt pytest httpx

# Integration tests only
python -m pytest tests/integration/ -v

# Unit tests only
python -m pytest tests/ --ignore=tests/test_prompts.py --ignore=tests/integration

# All backend tests (unit + integration)
python -m pytest tests/ --ignore=tests/test_prompts.py
```

All tests run automatically on every pull request in [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml).
