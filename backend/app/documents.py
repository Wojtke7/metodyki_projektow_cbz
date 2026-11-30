"""Text extraction for temporary document uploads."""

from functools import lru_cache
from io import BytesIO
import io
import os
import re
import time
import warnings
import zipfile

from PIL import Image, ImageOps, UnidentifiedImageError

try:
    import fitz
except ImportError:
    fitz = None

try:
    from docx import Document
    from docx.blkcntnr import BlockItemContainer
    from docx.opc.exceptions import PackageNotFoundError
    from docx.table import Table
    from docx.text.paragraph import Paragraph
except ImportError:
    Document = None
    BlockItemContainer = None
    PackageNotFoundError = Exception
    Table = None
    Paragraph = None

try:
    from lxml.etree import XMLSyntaxError
except ImportError:
    XMLSyntaxError = Exception


class DocumentTypeError(ValueError):
    """The uploaded content is not a supported document type."""


class DocumentTooLargeError(ValueError):
    """The uploaded document exceeds a processing limit."""


class NoDocumentTextError(ValueError):
    """The document does not contain extractable text."""


class OCRUnavailableError(RuntimeError):
    """Tesseract or its required language data is unavailable."""


class OCRTimeoutError(RuntimeError):
    """OCR exceeded the configured time limit."""


class OCRProcessingError(RuntimeError):
    """Tesseract failed to process an image."""


MAX_UPLOAD_SIZE_MB = 10
MAX_UPLOAD_SIZE_BYTES = MAX_UPLOAD_SIZE_MB * 1024 * 1024
MAX_DOCX_UNCOMPRESSED_SIZE_BYTES = 50 * 1024 * 1024
MAX_IMAGE_PIXELS = 25_000_000
MAX_PDF_PAGES = 10
MAX_OCR_SECONDS = 60
MAX_OCR_PAGE_SECONDS = 15
OCR_LANGUAGE = os.getenv("TESSERACT_LANG", "pol")

_PDF_SIGNATURE = b"%PDF-"
_ZIP_SIGNATURE = b"PK\x03\x04"
_PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
_JPEG_SIGNATURE = b"\xff\xd8\xff"
_DOCX_REQUIRED_FILES = {"[Content_Types].xml", "word/document.xml"}
_TEXT_CONTROL_BYTES = set(range(32)) - {9, 10, 12, 13}


def extract_document_text(data: bytes) -> str:
    """Detect a supported format from its content and extract its text."""
    if "pdf" in DOCUMENT_EXTRACTORS and _PDF_SIGNATURE in data[:1024]:
        extractor = DOCUMENT_EXTRACTORS["pdf"]
    elif "docx" in DOCUMENT_EXTRACTORS and data.startswith(_ZIP_SIGNATURE):
        extractor = DOCUMENT_EXTRACTORS["docx"]
    elif data.startswith(_PNG_SIGNATURE) or data.startswith(_JPEG_SIGNATURE):
        extractor = _extract_image_text
    else:
        extractor = DOCUMENT_EXTRACTORS["txt"]
    text = extractor(data)

    if not text.strip():
        raise NoDocumentTextError("No readable text was found in the uploaded file.")
    return text.strip()


@lru_cache(maxsize=1)
def _tesseract_client():
    try:
        import pytesseract
    except ImportError as exc:
        raise OCRUnavailableError("The OCR engine is unavailable.") from exc

    executable = os.getenv("TESSERACT_CMD")
    if executable:
        pytesseract.pytesseract.tesseract_cmd = executable

    try:
        pytesseract.get_tesseract_version()
        languages = pytesseract.get_languages(config="")
    except (OSError, pytesseract.TesseractNotFoundError, pytesseract.TesseractError) as exc:
        raise OCRUnavailableError("Tesseract or its language data is unavailable.") from exc

    if OCR_LANGUAGE not in languages or "osd" not in languages:
        raise OCRUnavailableError("Tesseract requires Polish and orientation language data.")
    return pytesseract


def _prepare_image(image: Image.Image) -> Image.Image:
    image = ImageOps.exif_transpose(image)
    return ImageOps.autocontrast(ImageOps.grayscale(image))


def _remaining_ocr_time(deadline: float, maximum: int = MAX_OCR_PAGE_SECONDS) -> int:
    remaining = int(deadline - time.monotonic())
    if remaining <= 0:
        raise OCRTimeoutError("OCR exceeded the processing time limit.")
    return min(maximum, remaining)


def _recognize_image(image: Image.Image, deadline: float) -> str:
    pytesseract = _tesseract_client()
    prepared = _prepare_image(image)

    try:
        osd = pytesseract.image_to_osd(
            prepared,
            lang="osd",
            timeout=_remaining_ocr_time(deadline, maximum=5),
        )
        rotation_match = re.search(r"Rotate:\s*(\d+)", osd)
        if rotation_match:
            rotation = int(rotation_match.group(1)) % 360
            if rotation:
                prepared = prepared.rotate(-rotation, expand=True)
    except pytesseract.TesseractNotFoundError as exc:
        raise OCRUnavailableError("Tesseract is unavailable.") from exc
    except pytesseract.TesseractError:
        # Orientation detection can fail on short text; still try OCR.
        pass
    except RuntimeError as exc:
        if "timeout" in str(exc).casefold():
            raise OCRTimeoutError("OCR exceeded the processing time limit.") from exc

    try:
        return pytesseract.image_to_string(
            prepared,
            lang=OCR_LANGUAGE,
            timeout=_remaining_ocr_time(deadline),
        ).strip()
    except pytesseract.TesseractNotFoundError as exc:
        raise OCRUnavailableError("Tesseract is unavailable.") from exc
    except RuntimeError as exc:
        if "timeout" in str(exc).casefold():
            raise OCRTimeoutError("OCR exceeded the processing time limit.") from exc
        raise OCRProcessingError("Tesseract could not read the image.") from exc
    except pytesseract.TesseractError as exc:
        raise OCRProcessingError("Tesseract could not read the image.") from exc


def _extract_image_text(data: bytes) -> str:
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(BytesIO(data)) as image:
                if image.width * image.height > MAX_IMAGE_PIXELS:
                    raise DocumentTooLargeError("The image exceeds the dimension limit.")
                image.load()
                return _recognize_image(image.copy(), time.monotonic() + MAX_OCR_SECONDS)
    except (DocumentTooLargeError, OCRUnavailableError, OCRTimeoutError, OCRProcessingError):
        raise
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError, Image.DecompressionBombWarning) as exc:
        raise DocumentTypeError("The uploaded image could not be read safely.") from exc


def _extract_pdf_text(data: bytes) -> str:
    if fitz is None:
        raise DocumentTypeError("PDF parsing library (PyMuPDF) is not installed.")
    try:
        with fitz.open(stream=data, filetype="pdf") as document:
            if document.needs_pass:
                raise DocumentTypeError("Password-protected PDF files are not supported.")
            if document.page_count > MAX_PDF_PAGES:
                raise DocumentTooLargeError(
                    f"The PDF exceeds the {MAX_PDF_PAGES}-page processing limit."
                )

            page_texts: list[str] = []
            requires_ocr = any(not page.get_text("text").strip() for page in document)
            ocr_deadline = time.monotonic() + MAX_OCR_SECONDS if requires_ocr else 0

            for page in document:
                text = page.get_text("text").strip()
                if text:
                    page_texts.append(text)
                    continue

                pixmap = page.get_pixmap(dpi=200, alpha=False)
                if pixmap.width * pixmap.height > MAX_IMAGE_PIXELS:
                    raise DocumentTooLargeError(
                        "A scanned PDF page exceeds the image dimension limit."
                    )
                image = Image.frombytes("RGB", (pixmap.width, pixmap.height), pixmap.samples)
                page_texts.append(_recognize_image(image, ocr_deadline))
            return "\n".join(page_texts)
    except (DocumentTypeError, DocumentTooLargeError, OCRUnavailableError, OCRTimeoutError, OCRProcessingError):
        raise
    except (fitz.FileDataError, fitz.EmptyFileError, RuntimeError) as exc:
        raise DocumentTypeError("The uploaded PDF could not be read.") from exc


def _extract_docx_text(data: bytes) -> str:
    if Document is None:
        raise DocumentTypeError("DOCX parsing library (python-docx) is not installed.")
    try:
        with zipfile.ZipFile(BytesIO(data)) as archive:
            names = set(archive.namelist())
            if not _DOCX_REQUIRED_FILES.issubset(names):
                raise DocumentTypeError("The uploaded file is not a valid DOCX document.")
            if sum(item.file_size for item in archive.infolist()) > MAX_DOCX_UNCOMPRESSED_SIZE_BYTES:
                raise DocumentTooLargeError("The document contents exceed the processing limit.")
        document = Document(BytesIO(data))
    except DocumentTypeError:
        raise
    except DocumentTooLargeError:
        raise
    except (
        zipfile.BadZipFile,
        PackageNotFoundError,
        XMLSyntaxError,
        KeyError,
        OSError,
        ValueError,
    ) as exc:
        raise DocumentTypeError("The uploaded DOCX document could not be read.") from exc

    content = _docx_container_text(document)
    seen_story_parts: set[object] = set()
    for section in document.sections:
        for story in (section.header, section.footer):
            if story.part not in seen_story_parts:
                seen_story_parts.add(story.part)
                content.extend(_docx_container_text(story))
    return "\n".join(content)


def _docx_container_text(container: BlockItemContainer) -> list[str]:
    content: list[str] = []
    for item in container.iter_inner_content():
        if isinstance(item, Paragraph):
            content.append(item.text)
        elif isinstance(item, Table):
            content.extend(
                cell.text
                for row in item.rows
                for cell in row.cells
            )
    return content


def _extract_txt_text(data: bytes) -> str:
    try:
        text = data.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise DocumentTypeError("The uploaded file is not a supported document type.") from exc

    if any(ord(character) in _TEXT_CONTROL_BYTES for character in text):
        raise DocumentTypeError("The uploaded file is not a supported document type.")
    return text


DOCUMENT_EXTRACTORS = {
    "pdf": _extract_pdf_text,
    "docx": _extract_docx_text,
    "txt": _extract_txt_text,
}
