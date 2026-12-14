# Backend image. Build from the repository root:
#   docker build -f backend/Dockerfile -t prostefakty-backend .
# The context is the repository root because the backend reads ../prompts at runtime.
# Exact version of the base image (Debian 13).
FROM python:3.13.18-slim-trixie

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

# OCR for scanned documents (US-46).
# "upgrade" picks up Debian security fixes published after the base image was built.
ARG SECURITY_UPDATES_DATE=none
RUN apt-get update \
    && apt-get upgrade -y \
    && apt-get install -y --no-install-recommends tesseract-ocr tesseract-ocr-pol tesseract-ocr-osd \
    && rm -rf /var/lib/apt/lists/*

# Layout must match the repository: ai_service.py loads /app/prompts via ../../prompts.
WORKDIR /app/backend

COPY backend/requirements.txt .
# pip is removed afterwards: it is not needed at runtime and bundles libraries with known CVEs.
RUN pip install -r requirements.txt \
    && pip uninstall -y pip

COPY backend/app ./app
COPY prompts /app/prompts

RUN useradd --system --uid 10001 --no-create-home appuser
USER appuser

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=4)"

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
