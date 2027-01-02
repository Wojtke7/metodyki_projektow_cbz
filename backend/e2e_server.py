"""Test-only FastAPI server that records Gemini payloads without calling Gemini."""

import json
import os
from pathlib import Path
from types import SimpleNamespace

os.environ.setdefault("GEMINI_API_KEY", "e2e-dummy-key")

from app import ai_service


EXPLANATION = {
    "document_type": "Pismo testowe",
    "summary": "Przedawnia się zobowiązanie podatkowe.",
    "explanation": "Urząd informuje o płatności i wskazuje termin wykonania działania.",
    "payment_info": "Kwota do zapłaty wynosi 430,50 zł.",
    "consequences": "Po 30 listopada 2026 roku urząd uruchomi windykację.",
    "source_passages": ["Termin płatności upływa 30 listopada 2026 roku."],
    "action_checklist": [
        "Zapłać 430,50 zł do 30 listopada 2026 roku.",
        "Zachowaj potwierdzenie przelewu.",
    ],
    "deadlines": ["30 listopada 2026 roku"],
    "amount": "430,50 zł",
    "disclaimer": "To wyjaśnienie ma charakter informacyjny i nie jest poradą prawną.",
}


class FakeModels:
    def generate_content(self, *, model, contents, config):
        payload_log = os.environ.get("E2E_AI_PAYLOAD_LOG")
        if payload_log:
            Path(payload_log).parent.mkdir(parents=True, exist_ok=True)
            with open(payload_log, "a", encoding="utf-8") as handle:
                handle.write(json.dumps({"contents": contents}, ensure_ascii=False) + "\n")

        if "PYTANIE UŻYTKOWNIKA" in contents:
            payload = {
                "answer": "Termin płatności to 30 listopada 2026 roku.",
                "found_in_letter": True,
                "source_passages": [
                    "Termin płatności upływa 30 listopada 2026 roku."
                ],
            }
        else:
            payload = EXPLANATION
        return SimpleNamespace(text=json.dumps(payload, ensure_ascii=False))


class FakeClient:
    def __init__(self, **kwargs):
        self.models = FakeModels()


ai_service.genai.Client = FakeClient

from app.main import app
from fastapi.middleware.cors import CORSMiddleware

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://127.0.0.1:4173", "http://localhost:4173"],
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8001)
