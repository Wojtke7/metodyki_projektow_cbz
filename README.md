# ProsteFakty

ProsteFakty is an application designed to make difficult official documents easier to understand. It turns letters, contracts, and administrative decisions into clear explanations of what they mean, what the reader may need to do, and which deadlines they should note.

Users can paste text or provide a photograph or supported file. The application is intended to extract the document's text, explain it in plain language, show relevant original passages alongside the explanation, and help the user create an action checklist and deadline reminder.

## Why ProsteFakty?

Official documents can be difficult to understand and may require action by a specific date. ProsteFakty aims to make that information more accessible, especially for older people and people with disabilities.

The planned experience includes:

- Large, adjustable text and high-contrast presentation.
- Keyboard and screen-reader accessibility.
- Text-to-speech support for listening to explanations.
- A plain-language summary, suggested next steps, and identified deadlines.
- Original document passages shown alongside the related explanation, so users can check the source.
- A clear notice that AI-generated explanations are informational and are not legal advice.
- Temporary document processing without permanent storage of document images or originals.

AI-generated explanations can be incomplete or incorrect. Users should check the original document and contact the issuing authority or a qualified professional when they need certainty.

## Planned user flow

1. The user pastes text or uploads a supported document or photograph.
2. The backend extracts text from the input, using OCR when necessary.
3. The application prepares a plain-language explanation, relevant source passages, possible actions, and dates for the user to review.
4. The user reviews the explanation and can create a reminder for a deadline.
5. Temporary document files are removed after processing; only information needed for features such as reminders may be retained.

This is an initial project description. The exact AI provider, supported file formats, account model, and reminder-delivery channels remain to be confirmed.

## Technology direction

The project notes currently describe the following planned stack:

- **Frontend:** Progressive Web App (PWA) using React and Vite.
- **Backend:** Python and FastAPI, with a modular REST API.
- **Data:** PostgreSQL and SQLAlchemy for persistent application data such as settings and reminders.
- **Document processing:** PyMuPDF for text-based PDFs; PaddleOCR for scanned documents and images; OpenCV and Pillow for image preprocessing.
- **Long-running processing:** Celery and Redis for background document-analysis jobs.
- **Reminders:** APScheduler with PostgreSQL-backed reminder data.
- **Accessibility:** Browser-native speech synthesis, responsive text sizing, keyboard support, and screen-reader-friendly UI components.

These are planned technologies, not a claim that every feature has already been implemented. See [Frontend technology stack](docs/tech-stack/frontend.md) and [Backend technology stack](docs/tech-stack/backend.md) for the comparison and rationale.

## Repository structure

```text
.
├── .github/    GitHub configuration: workflows and agent skills
├── docs/       project documentation
├── frontend/   React + Vite PWA
├── backend/    FastAPI service
├── prompts/    AI prompts and output schemas
├── tests/      automated tests
├── docker-compose.yml  whole application (backend + web); see docs/deployment.md
├── deploy/     Caddyfile and server scripts
├── .env.example      template for local configuration (copy to .env, never commit .env)
├── .gitignore        files Git must not track
├── .dockerignore     files excluded from Docker builds
├── .gitattributes    line-ending normalisation
├── .editorconfig     shared editor settings
├── CONTRIBUTING.md   how we work: pull requests and Trello flow
└── README.md
```

| Folder | Purpose |
| :--- | :--- |
| [`.github/`](.github/) | GitHub Actions workflows (CI/CD) and agent skills. |
| [`docs/`](docs/) | Project documentation: architecture, product catalog, and technology stack decisions. |
| [`frontend/`](frontend/) | The React + Vite PWA client. |
| [`backend/`](backend/) | The FastAPI service: API, document processing (PDF text, OCR), AI integration, background jobs, and reminders. |
| [`prompts/`](prompts/) | Prompts and output schemas for the AI integration. |
| [`tests/`](tests/) | Automated tests (backend, frontend, end-to-end), using mocks instead of real AI calls. |

Each folder holds a short README so that it is visible on GitHub. Inside `frontend/` and `backend/`, the team chooses the internal layout when implementation starts.

## Running the application with Docker

The whole application (backend and frontend) starts with one command. You need [Docker](https://docs.docker.com/get-docker/) with Compose.

```bash
cp .env.example .env      # then set GEMINI_API_KEY in .env (never commit this file)
docker compose up --build
```

Open http://localhost/. Stop with `Ctrl+C`, or `docker compose down` if it runs in the background (`up -d`).

| Image | Built from | Contents |
| :--- | :--- | :--- |
| `backend` | [`backend/Dockerfile`](backend/Dockerfile) | FastAPI with Tesseract (OCR). Not published outside the Compose network. |
| `web` | [`frontend/Dockerfile`](frontend/Dockerfile) | The built React PWA served by Caddy, which also proxies the API ([`deploy/Caddyfile`](deploy/Caddyfile)). |

- **Configuration and secrets** come from environment variables in `.env`. They are not copied into the images.
- **Build the images only:** `docker compose build`.
- **Production:** the pipeline builds both images, pushes them to GitHub Container Registry and deploys them to the server. See [docs/deployment.md](docs/deployment.md).

## Running tests

All automated tests run offline with a fake/recorded AI service and fake sample letters from [`samples/`](samples/) — no real `GEMINI_API_KEY`, paid API calls, or real personal data are needed. The full test suite runs automatically on every pull request in [`.github/workflows/ci.yml`](.github/workflows/ci.yml).

### Backend integration tests

The integration tests in [`backend/tests/integration/`](backend/tests/integration/) exercise the real FastAPI endpoints (`GET /health`, `GET /health/ai`, `POST /explain`, `POST /documents/extract-text`, `POST /explain/file`, `POST /ask`, `POST /ask/file`) together with document extraction, PII redaction, prompt loading, retries, and response validation using an isolated test configuration and recorded AI responses ([`recorded_ai_responses.json`](backend/tests/integration/recorded_ai_responses.json)). They cover happy paths (pasted text, TXT/PDF/DOCX/PNG uploads, multilingual responses, multi-turn Q&A) and error cases (AI timeout, AI error, unreadable/empty AI response, empty or too large input, disallowed file types, unsupported language, rate limiting).

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt pytest httpx

# Run backend integration tests
python -m pytest tests/integration/ -v

# Run all backend tests (unit + integration)
python -m pytest tests/ --ignore=tests/test_prompts.py
```

### Prompt & sample letter tests

```bash
# From the repository root (with backend/.venv activated)
python -m pytest tests/
```

### Frontend tests

```bash
cd frontend
bun install --frozen-lockfile
bun test
```

## Monitoring and logs

**Health endpoints**

| Endpoint | Meaning |
| :--- | :--- |
| `GET /health` | The server is running (`{"status":"ok"}`). Used by Docker and by the deploy workflow. |
| `GET /health/ai` | The server is running **and** the AI service accepts our key and model. Returns `200 {"status":"ok","ai":"ok"}` or `503 {"status":"degraded","ai":"error"}`. The result is cached for 60 s and the check never sends letter content. |

**External check and alerts (UptimeRobot)**

1. Create a free account at [uptimerobot.com](https://uptimerobot.com) (one shared team account).
2. **Add New Monitor**: type *HTTP(s)*, URL `https://prostefakty.duckdns.org/health/ai`, interval **5 minutes**. No keyword is needed (keyword monitors are a paid feature): `/health/ai` answers `503` when the AI service fails, and UptimeRobot treats any non-2xx answer as "down". Do not use the pages suggested by the onboarding wizard (`/pricing`, `/cart`, ...): the app answers `200` for every path, so they would always be "up".
3. **Alert contacts**: add the team e-mail addresses and a *Microsoft Teams* integration (a Teams Workflows webhook that posts to the team channel). Assign them to the monitor, for both "down" and "up" events.

**Reading the logs on the server**

```bash
ssh -i ~/.ssh/prostefakty_deploy ubuntu@<EC2_HOST>
cd /opt/prostefakty
docker compose logs -f --tail 100 backend     # API and AI errors
docker compose logs --tail 100 web            # HTTPS and access problems
```

Logs rotate automatically (3 files of 10 MB per container). The backend never writes letter text, questions or AI answers to the logs; errors contain only the error type. A test (`backend/tests/test_health_monitoring.py`) checks this.

**Testing the alert** (do it at a time agreed with the team, because the site is down for a few minutes)

1. `docker compose stop backend` on the server.
2. Within 5 to 10 minutes a "Down" e-mail and a Teams message should arrive. `https://prostefakty.duckdns.org/health/ai` returns 502.
3. `docker compose start backend`. An "Up" notification should arrive.

## Security scanning

| What | Tool | When | Fails on |
| :--- | :--- | :--- | :--- |
| Backend dependencies | `pip-audit` | every pull request, weekly | any known vulnerability |
| Frontend dependencies | `bun audit` | every pull request, weekly | high and critical |
| Docker images | Trivy (`scripts/scan-image.sh`) | every pull request, weekly, before each deploy | high and critical that have a fix |

Workflows: [`security.yml`](.github/workflows/security.yml) and the "Scan the images" step of [`deploy.yml`](.github/workflows/deploy.yml). The scans look for vulnerabilities only (no secret scanning) and get no application secrets, so nothing secret is printed.

**Where to see the findings:** the red check on the pull request, the run in the Actions tab (the job summary of the image scan lists every high and critical finding, also those without a fix). When the weekly run fails, a message is posted to Teams if the repository secret `TEAMS_WEBHOOK_URL` is set.

**What to do with a finding**

1. Fix it: `bun audit fix` in `frontend/`, a higher minimum version in `backend/requirements.txt`, or a newer base image in the `Dockerfile`.
2. If it cannot be fixed yet, describe it on a Trello card and add it to [`.trivyignore.yaml`](.trivyignore.yaml) with the reason and an expiry date.

Run locally: `docker compose build && scripts/scan-image.sh ghcr.io/wojtke7/prostefakty-backend:latest`.

## Letter urgency rules

`POST /explain` and `POST /explain/file` return an `urgency` object calculated deterministically in backend code ([`backend/app/urgency.py`](backend/app/urgency.py)) from the facts found in the letter (`deadlines`, `consequences`, and letter text) — not from AI opinion alone:

```json
"urgency": {
  "level": "high",
  "reason": "Termin jest krótki (7 dni od dnia doręczenia), a pismo wspomina o egzekucji lub działaniach przymusowych.",
  "deadline": "7 dni od dnia doręczenia"
}
```

| Level | Rule (evaluated in order) |
| :--- | :--- |
| **`unknown`** | The letter gives **no actionable deadline** (empty or `"Brak terminu w piśmie"` / equivalent). Nothing is guessed (`deadline` is `null`). Also returned if a deadline phrase contains no parseable date or day count and there is no enforcement or fine. |
| **`high`** | The deadline has **already passed** (`< 0` days), is **within 7 days** (`0–7` days, including relative deadlines like `"7 dni od doręczenia"` or `"niezwłocznie"`), **or** the letter / consequences mention **enforcement** (e.g. egzekucja, komornik, zajęcie konta/wynagrodzenia, postępowanie sądowe, windykacja) or a **fine** (e.g. grzywna, mandat, kara pieniężna). |
| **`medium`** | The earliest deadline is **8–30 days** away (calendar date or relative duration such as `"14 dni od otrzymania"`) and no enforcement or fine is present. |
| **`low`** | The earliest deadline is **more than 30 days** away and no enforcement or fine is present. |

When a letter contains multiple deadlines, the backend bases `urgency` on the earliest (most urgent) parseable deadline. The `reason` is always a single plain-language sentence in the requested response language (`pl`, `en`, or `uk`).

## Privacy and safety principles

- Process document originals and images temporarily; do not retain them as a permanent document archive.
- Avoid putting document content in application logs.
- Validate uploaded file types and sizes, and clean up temporary files.
- Protect connections with HTTPS and manage secrets outside source control.
- If accounts are introduced, use an appropriate authentication mechanism and retain only data needed to provide the requested features.
- Assess any external AI provider for privacy, retention, and GDPR/RODO requirements before sending document content to it.
- Present AI output as assistance, not as a substitute for legal advice or professional judgment.

## Accessibility goals

The interface should support adjustable text, strong contrast, clear focus indicators, keyboard navigation, screen readers, and reading content aloud. Accessibility should be tested with people using assistive technologies and against applicable WCAG guidance as the project develops.

## Repository status

This repository is at an early stage. The folder structure is agreed (see [Repository structure](#repository-structure)), but there is no application code yet. Implementation details, supported languages and file formats, deployment instructions, and automated tests will be documented as they are established.

## Product scope

The [product catalog](docs/project-catalog/) lists all planned features with MoSCoW priorities. The first version (MVP) is built from the **Must** features. **Should** and **Could** features are added if time allows. **Won't** features are out of scope on purpose.

- **Must (MVP):** paste letter text, plain-language explanation, action plan (what to do, by when, how much to pay), key facts box, loading and error messages, phone and desktop layout, a rule that the app says "not in the letter" instead of guessing.
- **Should:** sensitive data masking (PESEL, ID numbers), consequences of not acting (only if the letter states them), large font mode, read aloud.
- **Could:** high contrast mode, photo or scan upload (OCR), calendar reminder.
- **Won't:** user accounts and history, legal advice, storing letter content.
  
## Documentation

- [Frontend technology stack](docs/tech-stack/frontend.md) — options considered, evaluation criteria, and the proposed frontend selection (Sprint 1).
- [Backend technology stack](docs/tech-stack/backend.md) — options considered, evaluation criteria, and the proposed backend selection (Sprint 1).
- [CI/CD technology stack](docs/tech-stack/ci-cd.md) — pipeline options considered, the proposed choice, and the proposed pipeline (Sprint 1).
- [AI technology stack](docs/tech-stack/ai.md) — options considered, evaluation criteria, and the proposed AI selection (Sprint 1).
- [Product catalog and priorities](docs/project-catalog/product_catalog.xlsx) — all planned features with MoSCoW priorities (Sprint 1).
- [Feature ideas](docs/project-catalog/functions_ideas.pdf) — the raw idea list the catalog was built from (Sprint 1).
- [Contributing guide](CONTRIBUTING.md) — pull request flow, Trello task flow, and repository rules.
