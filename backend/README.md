# Backend

The ProsteFakty service: a Python + FastAPI REST API that accepts official letter text or supported document files and returns a plain-language explanation, powered by Google Gemini.

See [backend technology stack](../docs/tech-stack/backend.md) and [AI technology stack](../docs/tech-stack/ai.md) for technology decisions and rationale.

## Folder structure

```
backend/
├── app/
│   ├── __init__.py
│   ├── main.py        # FastAPI application, CORS, router registration
│   ├── documents.py   # Temporary PDF, DOCX, TXT extraction and local OCR
│   ├── routes.py      # GET /health, explain, and ask endpoints
│   ├── schemas.py     # Pydantic request / response models
│   ├── ai_service.py  # Gemini API client and PII masking entry point
│   ├── urgency.py     # Deterministic letter urgency rules (US-81)
│   ├── pii.py         # Local Presidio detection and anonymization
│   └── config.py      # Settings read from environment variables / .env
└── requirements.txt
```

## Routes

| Method | Path                      | Description |
|--------|---------------------------|-------------|
| GET    | `/health`                 | Returns `{"status": "ok"}` — confirms the server is up. |
| POST   | `/explain`                | Accepts `{"text": "…"}` for pasted text. |
| POST   | `/explain/file`           | Accepts a multipart `file` and optional `language`; returns the same structured explanation. |
| POST   | `/documents/extract-text` | Accepts a multipart `file` and returns extracted text for review/correction. |
| POST   | `/ask`                    | Accepts `{"text": "…", "question": "…", "language": "pl"}` for pasted text. |
| POST   | `/ask/file`               | Accepts one or more multipart `files`, a `question`, and optional `language`; extracts original text before answering. |

Uploads are limited to 10 MB and detected from their content, not their
filename or declared MIME type. Supported types are PDF, DOCX, UTF-8 TXT, JPG,
JPEG, and PNG. PyMuPDF extracts text from digital PDFs; scanned PDF pages and
images use local Tesseract OCR. PDFs are limited to 10 pages, and OCR has a
bounded processing time. Original uploads are processed temporarily and are
not stored permanently.

Full interactive documentation is available at **`/docs`** (Swagger UI) and **`/redoc`** (ReDoc) when the server is running.

### Example request

```bash
curl -X POST http://localhost:8000/explain \
     -H "Content-Type: application/json" \
     -d '{"text": "Szanowny Panie, wzywamy Pana do zapłaty kwoty 1200 zł do dnia 30.11.2024."}'
```

For a document upload:

```bash
curl -X POST http://localhost:8000/explain/file \
     -F "file=@pismo.pdf" \
     -F "language=pl"
```

For questions about uploaded documents:

```bash
curl -X POST http://localhost:8000/ask/file \
     -F "files=@pismo.pdf" \
     -F "files=@zalacznik.docx" \
     -F "question=Jaki jest termin płatności?" \
     -F "language=pl"
```

### Example response

```json
{
  "explanation": "Urząd wzywa Pana do zapłaty 1200 zł.",
  "source_passages": [
    "wzywamy Pana do zapłaty kwoty 1200 zł do dnia 30.11.2024"
  ],
  "action_checklist": [
    "Zapłacić 1200 zł do 30 listopada 2024"
  ],
  "deadlines": [
    "30.11.2024"
  ],
  "urgency": {
    "level": "high",
    "reason": "Termin wskazany w piśmie (30.11.2024) już minął, dlatego sprawa jest pilna.",
    "deadline": "30.11.2024"
  }
}
```

### Letter urgency calculation (US-81)

The `urgency` field (`level`, one-sentence `reason`, and `deadline`) is computed deterministically in [`app/urgency.py`](app/urgency.py) from the letter's extracted deadlines and consequences:

1. **No deadline -> `unknown`** (`deadline: null`) — nothing is guessed when the letter does not give a deadline.
2. **Overdue (`< 0` days), deadline within `7` days (`0–7` days), or enforcement / fine in the letter or consequences -> `high`**.
3. **Deadline in `8–30` days (without enforcement or fine) -> `medium`**.
4. **Deadline later than `30` days (without enforcement or fine) -> `low`**.
5. **Unparseable deadline phrase without enforcement or fine -> `unknown`** (no guessing).

When multiple deadlines exist, the earliest parseable deadline determines the level. Both concrete calendar dates (`DD.MM.YYYY`, `YYYY-MM-DD`, Polish/English/Ukrainian month names) and relative durations (`7 dni`, `14 dni`, weeks, months) are parsed in code.

## Setup

### 1. Copy and fill in the environment file

```bash
cp .env.example .env
# Open .env and set GEMINI_API_KEY to your Google AI Studio key.
# Never commit .env — it is listed in .gitignore.
```

Get a free API key at <https://aistudio.google.com/app/apikey>.

### 2. Create a virtual environment and install dependencies

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

### 3. Install the OCR engine

Install [Tesseract 5 for Windows](https://github.com/UB-Mannheim/tesseract/wiki) separately from Python packages. Include the Polish (`pol`) and orientation (`osd`) language data, and make sure `tesseract.exe` is on `PATH`. If it is installed elsewhere, set `TESSERACT_CMD` in the environment of the backend process to the full executable path. The Python package `pytesseract` is only a wrapper; it does not install the Tesseract engine or language files.

### 4. Start the development server

```bash
uvicorn app.main:app --reload
```

The API will be available at `http://127.0.0.1:8000`.
The OCR endpoints accept TXT, DOCX, PDF, JPG, JPEG, and PNG files up to 10 MB. PDFs are limited to 10 pages; scanned pages use local Tesseract OCR with a per-operation timeout. Originals are processed in memory and the upload handle is closed after success or failure.

`POST /documents/extract-text` returns `{"text": "..."}` for a review/correction workflow. `POST /explain/file` preserves the current frontend upload flow by passing extracted text straight to Gemini.

## Running tests

Tests replace the Gemini client with mocks or recorded responses — no real `GEMINI_API_KEY`, real AI calls, or real personal data are used in CI or locally.

```bash
# From the backend/ directory:
pip install -r requirements.txt pytest httpx

# Run backend integration tests (real endpoints, test config, recorded AI responses, fake sample letters):
python -m pytest tests/integration/ -v

# Run backend unit tests only:
python -m pytest tests/ --ignore=tests/test_prompts.py --ignore=tests/integration

# Run all backend tests (unit + integration):
python -m pytest tests/ --ignore=tests/test_prompts.py
```

After installing Tesseract 5 with `pol` and `osd`, run the real sample OCR smoke test:

```bash
python -m pytest tests/test_documents_ocr.py -k real_tesseract -q
```

## Security notes

- `GEMINI_API_KEY` is read **only** from the server-side environment.  It is never placed in source code, returned in any response, or sent to the browser.
- Presidio detects and replaces supported personal identifiers locally before text is sent to Gemini. The configured recognizers cover Polish identifiers plus credit cards, IP/MAC addresses and cryptocurrency addresses. They use regex and checksum validation without loading an NLP model.
- The `.env` file is listed in `.gitignore` and must never be committed.
- Empty or invalid `text` returns a `422 Unprocessable Entity` with a clear error message.
- If the AI service fails or returns an unreadable answer after configured retries (`GEMINI_MAX_RETRIES`), the server returns `502 Bad Gateway` with a plain-Polish message (`Spróbuj ponownie za chwilę`) and no technical details.
- If the AI service exceeds the configured timeout (`GEMINI_TIMEOUT_SECONDS`) after retries, the server returns `504 Gateway Timeout` with a plain-Polish message (`Odpowiedź trwa zbyt długo. Spróbuj ponownie za chwilę.`).
- Error logs record only safe metadata (operation name, attempt counters, exception type / numeric status code) — never letter text, personal data, or raw AI output.
