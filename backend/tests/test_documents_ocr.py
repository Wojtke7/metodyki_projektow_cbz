"""Tests for the shared document extractor and OCR fallback."""

import io
import os
import shutil
from pathlib import Path

import fitz
import pytest
from PIL import Image

from app import documents
from app.documents import (
    DocumentTooLargeError,
    DocumentTypeError,
    NoDocumentTextError,
    OCRTimeoutError,
    extract_document_text,
)


def _pdf_bytes(page_texts: list[str]) -> bytes:
    document = fitz.open()
    for text in page_texts:
        page = document.new_page()
        if text:
            page.insert_text((72, 72), text)
    content = document.tobytes()
    document.close()
    return content


def _image_bytes(format_name: str, size: tuple[int, int] = (100, 60)) -> bytes:
    image = Image.new("RGB", size, "white")
    output = io.BytesIO()
    image.save(output, format=format_name)
    return output.getvalue()


def _docx_bytes() -> bytes:
    from docx import Document

    document = Document()
    document.add_paragraph("Main body")
    table = document.add_table(rows=1, cols=1)
    table.cell(0, 0).text = "Table content"
    document.sections[0].header.paragraphs[0].text = "Header content"
    document.sections[0].footer.paragraphs[0].text = "Footer content"
    output = io.BytesIO()
    document.save(output)
    return output.getvalue()


def test_extracts_plain_text():
    assert extract_document_text("Termin płatności: 30.11.2026".encode()) == (
        "Termin płatności: 30.11.2026"
    )


def test_extracts_text_pdf_without_ocr(monkeypatch):
    monkeypatch.setattr(
        documents,
        "_recognize_image",
        lambda *_args: pytest.fail("OCR must not run for a text PDF"),
    )

    assert "Kwota 120,00" in extract_document_text(_pdf_bytes(["Kwota 120,00 zł"]))


def test_uses_ocr_for_scanned_pdf_page(monkeypatch):
    monkeypatch.setattr(
        documents,
        "_recognize_image",
        lambda *_args: "Termin do 30.11.2026",
    )

    assert extract_document_text(_pdf_bytes([""])) == "Termin do 30.11.2026"


@pytest.mark.parametrize("format_name", ["PNG", "JPEG"])
def test_uses_ocr_for_images(format_name, monkeypatch):
    monkeypatch.setattr(documents, "_recognize_image", lambda *_args: "recognized image")

    assert extract_document_text(_image_bytes(format_name)) == "recognized image"


def test_preprocesses_image_as_grayscale():
    prepared = documents._prepare_image(Image.new("RGB", (20, 20), "white"))

    assert prepared.mode == "L"


def test_corrects_orientation_reported_by_tesseract(monkeypatch):
    recognized_image_size = []

    class FakeTesseract:
        @staticmethod
        def image_to_osd(_image, **_kwargs):
            return "Rotate: 90"

        @staticmethod
        def image_to_string(image, **_kwargs):
            recognized_image_size.append(image.size)
            return "recognized"

    monkeypatch.setattr(documents, "_tesseract_client", lambda: FakeTesseract())
    text = documents._recognize_image(
        Image.new("RGB", (20, 40), "white"),
        documents.time.monotonic() + 10,
    )

    assert text == "recognized"
    assert recognized_image_size == [(40, 20)]


def test_maps_tesseract_timeout(monkeypatch):
    import pytesseract

    monkeypatch.setattr(documents, "_tesseract_client", lambda: pytesseract)
    monkeypatch.setattr(pytesseract, "image_to_osd", lambda *_args, **_kwargs: "Rotate: 0")

    def timeout(*_args, **_kwargs):
        raise RuntimeError("Tesseract process timeout")

    monkeypatch.setattr(pytesseract, "image_to_string", timeout)
    with pytest.raises(OCRTimeoutError):
        documents._recognize_image(
            Image.new("RGB", (20, 20), "white"),
            documents.time.monotonic() + 10,
        )


def test_extracts_existing_scan_sample_with_mocked_ocr(monkeypatch):
    sample = Path(__file__).resolve().parents[2] / "samples" / "10_skan_wezwanie.png"
    monkeypatch.setattr(documents, "_recognize_image", lambda *_args: "14 dni od otrzymania")

    assert "14 dni" in extract_document_text(sample.read_bytes())


@pytest.mark.skipif(
    shutil.which("tesseract") is None and not os.getenv("TESSERACT_CMD"),
    reason="Tesseract is not installed",
)
def test_real_tesseract_reads_existing_scan_sample():
    sample = Path(__file__).resolve().parents[2] / "samples" / "10_skan_wezwanie.png"

    text = extract_document_text(sample.read_bytes()).casefold()

    assert "14 dni" in text
    assert "podpisu" in text


def test_extracts_docx_body_table_header_and_footer():
    text = extract_document_text(_docx_bytes())

    assert "Main body" in text
    assert "Table content" in text
    assert "Header content" in text
    assert "Footer content" in text


def test_rejects_pdf_over_page_limit(monkeypatch):
    monkeypatch.setattr(documents, "MAX_PDF_PAGES", 1)

    with pytest.raises(DocumentTooLargeError):
        extract_document_text(_pdf_bytes(["first", "second"]))


def test_rejects_invalid_image_signature():
    with pytest.raises(DocumentTypeError):
        extract_document_text(b"\x00\xff\xfe")


def test_reports_no_text_after_ocr(monkeypatch):
    monkeypatch.setattr(documents, "_recognize_image", lambda *_args: " ")

    with pytest.raises(NoDocumentTextError):
        extract_document_text(_image_bytes("PNG"))