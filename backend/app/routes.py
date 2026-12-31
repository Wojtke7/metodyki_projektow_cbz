"""FastAPI route definitions for the ProsteFakty backend.

Routes
------
GET  /health       – liveness check; confirms the server is running.
GET  /health/ai    – readiness check; also confirms that the AI service accepts our key and model.
POST /explain      – accepts letter text and language, calls the AI service, returns explanation.
POST /ask          – accepts letter text, question, and language; answers from letter only.
POST /explain/file – extracts and explains a PDF, DOCX, or TXT upload in the chosen language.
POST /ask/file     – extracts and answers questions about uploaded PDF, DOCX, or TXT files.
"""

import json
import logging
from typing import Literal, NoReturn

from fastapi import APIRouter, File, Form, HTTPException, Request, Response, UploadFile, status
from pydantic import TypeAdapter, ValidationError
from starlette.concurrency import run_in_threadpool

from app.ai_service import (
    AI_UNAVAILABLE_USER_MESSAGE,
    AIServiceError,
    AIServiceTimeoutError,
    answer_question,
    check_ai_connection,
    explain_letter,
)
from app.config import settings
from app.documents import (
    DocumentTooLargeError,
    DocumentTypeError,
    MAX_UPLOAD_SIZE_MB,
    MAX_UPLOAD_SIZE_BYTES,
    NoDocumentTextError,
    OCRProcessingError,
    OCRTimeoutError,
    OCRUnavailableError,
    extract_document_text,
)
from app.rate_limiter import check_rate_limit
from app.schemas import (
    AskHistoryItem,
    AskRequest,
    AskResponse,
    ExplainRequest,
    ExplainResponse,
    ExtractedDocumentText,
)

router = APIRouter()
logger = logging.getLogger(__name__)
_ASK_HISTORY_ADAPTER = TypeAdapter(list[AskHistoryItem])


def _raise_ai_http_error(exc: RuntimeError, endpoint: str) -> NoReturn:
    """Map AI service exceptions to HTTP 504 / 502 with plain-Polish user messages."""
    if isinstance(exc, AIServiceTimeoutError):
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail=str(exc),
        ) from exc
    if isinstance(exc, AIServiceError):
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc
    logger.error("Unexpected AI runtime error on %s (%s)", endpoint, type(exc).__name__)
    raise HTTPException(
        status_code=status.HTTP_502_BAD_GATEWAY,
        detail=AI_UNAVAILABLE_USER_MESSAGE,
    ) from exc


def _parse_ask_history(raw_history: str | None) -> list[AskHistoryItem]:
    if raw_history is None or not raw_history.strip():
        return []
    try:
        parsed = json.loads(raw_history)
        return _ASK_HISTORY_ADAPTER.validate_python(parsed)
    except (json.JSONDecodeError, ValidationError) as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid conversation history format.",
        ) from exc


async def _extract_uploaded_text(file: UploadFile) -> str:
    try:
        content = await file.read(MAX_UPLOAD_SIZE_BYTES + 1)
        if len(content) > MAX_UPLOAD_SIZE_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"The uploaded file exceeds the {MAX_UPLOAD_SIZE_MB} MB size limit.",
            )
        try:
            text = await run_in_threadpool(extract_document_text, content)
        except DocumentTooLargeError as exc:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=str(exc),
            ) from exc
        except DocumentTypeError as exc:
            raise HTTPException(
                status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
                detail=str(exc),
            ) from exc
        except NoDocumentTextError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=str(exc),
            ) from exc
        except OCRUnavailableError as exc:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=str(exc),
            ) from exc
        except OCRTimeoutError as exc:
            raise HTTPException(
                status_code=status.HTTP_504_GATEWAY_TIMEOUT,
                detail=str(exc),
            ) from exc
        except OCRProcessingError as exc:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=str(exc),
            ) from exc

        if len(text) > settings.max_text_length:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail=f"The extracted text exceeds the maximum allowed length of {settings.max_text_length} characters.",
            )
        return text
    finally:
        await file.close()


# ---------------------------------------------------------------------------
# GET /health
# ---------------------------------------------------------------------------


@router.get(
    "/health",
    summary="Health check",
    description="Returns a simple status message confirming the server is running.",
    tags=["Monitoring"],
)
def health() -> dict[str, str]:
    """Liveness endpoint.

    The frontend (or any monitoring tool) can call this to confirm that the
    server is up before sending a document.
    """
    return {"status": "ok"}


@router.get(
    "/health/ai",
    summary="Health check including the AI service",
    description=(
        "Returns 200 when the server is running and the AI service accepts our key and model, "
        "and 503 when the AI service cannot be reached. Used by the external uptime monitor."
    ),
    tags=["Monitoring"],
)
def health_ai(response: Response) -> dict[str, str]:
    """Readiness endpoint. No details are returned, so it is safe to expose publicly."""
    if check_ai_connection():
        return {"status": "ok", "ai": "ok"}
    response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    return {"status": "degraded", "ai": "error"}


# ---------------------------------------------------------------------------
# POST /explain
# ---------------------------------------------------------------------------


@router.post(
    "/explain",
    response_model=ExplainResponse,
    summary="Explain a letter",
    description=(
        "Send the full text of an official letter or document. "
        "The server forwards it to the AI service (Gemini) and returns a "
        "plain-language explanation, document type, payment info, consequences, "
        "relevant source passages, an action checklist, and deadlines in the chosen language. "
        "**The AI key is never exposed to the client.**"
    ),
    tags=["Explanation"],
    responses={
        413: {
            "description": "The submitted letter text exceeds the maximum allowed length.",
        },
        422: {
            "description": "The request body is missing, the `text` field is empty, or the language is unsupported.",
        },
        429: {
            "description": "Rate limit exceeded for the client IP address.",
        },
        502: {
            "description": "The AI service failed or returned an unreadable answer.",
        },
        504: {
            "description": "The AI service did not respond within the configured timeout.",
        },
    },
)
def explain(body: ExplainRequest, request: Request) -> ExplainResponse:
    """Explain the letter text using the AI service.

    - **text**: The full text of the letter (max length enforced).
    - **language**: Optional target language (pl, en, uk). Default: pl.

    Returns a structured JSON object with plain language explanation,
    document type, action checklist, deadlines, amounts, payment info, and consequences.
    """
    # Enforce rate limiting per client IP (US-41)
    check_rate_limit(request)

    # Enforce maximum text length limit (US-41)
    if len(body.text) > settings.max_text_length:
        raise HTTPException(
            status_code=413,
            detail=f"The submitted letter exceeds the maximum allowed length of {settings.max_text_length} characters.",
        )

    try:
        return explain_letter(body.text, language=body.language)
    except ValueError as exc:
        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc
    except RuntimeError as exc:
        _raise_ai_http_error(exc, "/explain")


# ---------------------------------------------------------------------------
# POST /documents/extract-text
# ---------------------------------------------------------------------------


@router.post(
    "/documents/extract-text",
    response_model=ExtractedDocumentText,
    summary="Extract text from a document",
    description=(
        "Extracts text from PDF, DOCX, TXT, JPG, or PNG files. Scanned pages "
        "and photos use local OCR. Returns text for review or correction."
    ),
    tags=["Documents"],
    responses={
        413: {"description": "Upload, page, image, or extracted-text limit exceeded."},
        415: {"description": "The file content is not a supported document type."},
        422: {"description": "The document is invalid, encrypted, or contains no readable text."},
        429: {"description": "Rate limit exceeded for the client IP address."},
        503: {"description": "Tesseract or required language data is unavailable."},
        504: {"description": "OCR exceeded its processing time limit."},
    },
)
async def extract_document(request: Request, file: UploadFile = File(...)) -> ExtractedDocumentText:
    check_rate_limit(request)
    text = await _extract_uploaded_text(file)
    return ExtractedDocumentText(text=text)


# ---------------------------------------------------------------------------
# POST /ask
# ---------------------------------------------------------------------------


@router.post(
    "/ask",
    response_model=AskResponse,
    summary="Ask a question about a letter",
    description=(
        "Ask a question about a letter. The AI answers in plain language based on "
        "the letter in the requested language (`pl`, `en`, `uk`), explaining terms from the letter "
        "and clearly stating when an answer is not in the letter."
    ),
    tags=["Q&A"],
    responses={
        status.HTTP_413_REQUEST_ENTITY_TOO_LARGE: {
            "description": "The submitted letter text exceeds the maximum allowed length.",
        },
        status.HTTP_422_UNPROCESSABLE_ENTITY: {
            "description": "The letter text, question, or language is invalid or empty.",
        },
        status.HTTP_502_BAD_GATEWAY: {
            "description": "The AI service failed or returned an unreadable answer.",
        },
        status.HTTP_504_GATEWAY_TIMEOUT: {
            "description": "The AI service did not respond within the configured timeout.",
        },
    },
)
def ask(body: AskRequest) -> AskResponse:
    """Answer a question about the provided letter text."""
    if len(body.text) > settings.max_text_length:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"The submitted letter exceeds the maximum allowed length of {settings.max_text_length} characters.",
        )
    try:
        return answer_question(
            text=body.text,
            question=body.question,
            language=body.language,
            history=body.history,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    except RuntimeError as exc:
        _raise_ai_http_error(exc, "/ask")


@router.post(
    "/ask/file",
    response_model=AskResponse,
    summary="Ask a question about uploaded letters",
    description=(
        "Upload one or more PDF, DOCX, TXT, JPG, or PNG documents as `files`. "
        "The AI answers in plain language using text extracted from the original documents."
    ),
    tags=["Q&A"],
    responses={
        status.HTTP_413_REQUEST_ENTITY_TOO_LARGE: {
            "description": "An uploaded file or its extracted contents exceeds a size limit.",
        },
        status.HTTP_415_UNSUPPORTED_MEDIA_TYPE: {
            "description": "A file is not a supported document type.",
        },
        status.HTTP_422_UNPROCESSABLE_ENTITY: {
            "description": "The question is empty, history is invalid, or no readable text could be extracted.",
        },
        status.HTTP_502_BAD_GATEWAY: {
            "description": "OCR or the AI service failed or returned an unreadable answer.",
        },
        status.HTTP_504_GATEWAY_TIMEOUT: {
            "description": "OCR or the AI service exceeded its processing time limit.",
        },
    },
)
async def ask_file(
    files: list[UploadFile] = File(...),
    question: str = Form(..., min_length=1),
    language: Literal["pl", "en", "uk"] = Form(default="pl"),
    history: str | None = Form(default=None),
) -> AskResponse:
    """Extract original text from uploaded files and answer a question about it."""
    parsed_history = _parse_ask_history(history)
    try:
        if not files:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="At least one document must be uploaded.",
            )
        texts = [await _extract_uploaded_text(file) for file in files]
        try:
            return await run_in_threadpool(
                answer_question,
                text="\n\n".join(texts),
                question=question,
                language=language,
                history=parsed_history,
            )
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=str(exc),
            ) from exc
        except RuntimeError as exc:
            _raise_ai_http_error(exc, "/ask/file")
    finally:
        for file in files:
            await file.close()


# ---------------------------------------------------------------------------
# POST /explain/file
# ---------------------------------------------------------------------------
@router.post(
    "/explain/file",
    response_model=ExplainResponse,
    summary="Explain an uploaded document",
    description=(
        "Upload a PDF, DOCX, TXT, JPG, or PNG document as `file`. The server "
        "extracts text temporarily, performs local OCR on photos and scanned "
        "PDF pages, and returns the explanation in the requested language."
    ),
    tags=["Explanation"],
    responses={
        413: {"description": "Upload, page, or extracted-text limit exceeded."},
        415: {"description": "The file content is not a supported document type."},
        422: {"description": "The document is invalid, unreadable, or the language is unsupported."},
        429: {"description": "Rate limit exceeded for the client IP address."},
        502: {"description": "OCR or the AI service failed to process the document."},
        503: {"description": "Tesseract or required language data is unavailable."},
        504: {"description": "OCR or the AI service exceeded its processing time limit."},
    },
)
async def explain_file(
    request: Request,
    file: UploadFile = File(...),
    language: str | None = Form(default=None),
) -> ExplainResponse:
    """Extract and explain a supported uploaded document."""
    check_rate_limit(request)

    normalized_language = None
    if language is not None and language.strip():
        clean_lang = language.strip().lower()
        if clean_lang not in ("pl", "en", "uk"):
            raise HTTPException(
                status_code=422,
                detail="Unsupported response language. Allowed values: pl, en, uk.",
            )
        normalized_language = clean_lang

    try:
        text = await _extract_uploaded_text(file)
        return await run_in_threadpool(
            explain_letter,
            text,
            language=normalized_language,
        )
    except HTTPException:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except RuntimeError as exc:
        _raise_ai_http_error(exc, "/explain/file")
    finally:
        await file.close()
