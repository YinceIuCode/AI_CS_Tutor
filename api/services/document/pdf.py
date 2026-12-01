"""PDF text extraction with selective OCR and RAG chunking."""

from __future__ import annotations

import hashlib
import io
import logging
import re
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

import pytesseract
from pypdf import PdfReader

from modules.common.config import settings
from modules.common.error import InvalidDocumentError, OcrUnavailableError

logger = logging.getLogger(__name__)

_PDF_MAGIC = b"%PDF-"
_HEADING_RE = re.compile(
    r"^(?:chapter|unit|topic|module|section|lesson)\s+[\w.-]+",
    re.IGNORECASE,
)
_NUMBERED_HEADING_RE = re.compile(r"^\d+(?:\.\d+){0,3}\s+\S")
_MAX_TOPIC_LENGTH = 160


@dataclass
class PdfPage:
    """One extracted PDF page."""

    number: int
    text: str
    used_ocr: bool = False


@dataclass
class TextChunk:
    """One RAG-ready text chunk with page provenance."""

    index: int
    page_number: int
    content: str
    token_count: int


@dataclass
class PdfExtraction:
    """Complete extraction result for one uploaded PDF."""

    filename: str
    content_hash: str
    size_bytes: int
    pages: list[PdfPage] = field(default_factory=list)
    chunks: list[TextChunk] = field(default_factory=list)
    topics: list[str] = field(default_factory=list)
    ocr_used: bool = False
    warnings: list[str] = field(default_factory=list)

    @property
    def page_count(self) -> int:
        return len(self.pages)

    @property
    def text(self) -> str:
        return "\n\n".join(page.text for page in self.pages if page.text.strip())


def extract_pdf(
    pdf_bytes: bytes,
    filename: str,
    *,
    language: str | None = None,
    min_text_chars: int | None = None,
) -> PdfExtraction:
    """Extract text from *pdf_bytes*, OCR-ing only pages with little text.

    Native text extraction is always attempted first.  A page is sent to
    Tesseract only when its native text is shorter than ``min_text_chars``.
    """
    if not pdf_bytes:
        raise InvalidDocumentError("The uploaded file is empty.")
    if not pdf_bytes.startswith(_PDF_MAGIC):
        raise InvalidDocumentError("The uploaded file is not a valid PDF.")

    language = language or settings.api_ocr_language
    min_text_chars = (
        settings.api_ocr_min_text_chars if min_text_chars is None else min_text_chars
    )

    try:
        reader = PdfReader(io.BytesIO(pdf_bytes))
        page_count = len(reader.pages)
    except Exception as exc:
        raise InvalidDocumentError(f"Could not read the PDF: {exc}") from exc

    if page_count == 0:
        raise InvalidDocumentError("The PDF has no pages.")
    if page_count > settings.api_ocr_max_pages:
        raise InvalidDocumentError(
            f"The PDF has {page_count} pages; the limit is {settings.api_ocr_max_pages}."
        )

    extraction = PdfExtraction(
        filename=filename,
        content_hash=hashlib.sha256(pdf_bytes).hexdigest(),
        size_bytes=len(pdf_bytes),
    )

    native_pages: list[PdfPage] = []
    for index, page in enumerate(reader.pages):
        try:
            text = page.extract_text() or ""
        except Exception as exc:  # noqa: BLE001 - per-page parser failures are isolated
            logger.warning("Native extraction failed on page %s: %s", index + 1, exc)
            extraction.warnings.append(f"Page {index + 1}: native extraction failed.")
            text = ""
        native_pages.append(PdfPage(number=index + 1, text=_normalize_text(text)))

    ocr_needed = [
        page for page in native_pages if len(page.text.strip()) < min_text_chars
    ]
    if ocr_needed:
        if not _tesseract_available():
            if not any(page.text.strip() for page in native_pages):
                raise OcrUnavailableError(
                    "This PDF contains no extractable text and the OCR engine is unavailable."
                )
            extraction.warnings.append(
                "OCR is unavailable; pages with no native text were skipped."
            )
        else:
            ocr_pages = _ocr_pages(
                pdf_bytes,
                page_numbers={page.number for page in ocr_needed},
                language=language,
            )
            for page in native_pages:
                ocr_text = ocr_pages.get(page.number)
                if ocr_text and len(ocr_text.strip()) > len(page.text.strip()):
                    page.text = _normalize_text(ocr_text)
                    page.used_ocr = True
                    extraction.ocr_used = True

            if ocr_needed and not any(page.text.strip() for page in native_pages):
                raise OcrUnavailableError(
                    "OCR produced no text. Check that the Tesseract language "
                    "data is installed."
                )
            unrecovered = [page.number for page in ocr_needed if not page.text.strip()]
            if unrecovered:
                extraction.warnings.append(
                    "OCR produced no text for pages: "
                    + ", ".join(str(number) for number in unrecovered)
                )

    extraction.pages = native_pages
    extraction.topics = _extract_topics(native_pages)
    extraction.chunks = _chunk_pages(
        native_pages,
        chunk_size=settings.api_ocr_chunk_size,
        overlap=settings.api_ocr_chunk_overlap,
    )
    return extraction


def _ocr_pages(
    pdf_bytes: bytes,
    *,
    page_numbers: set[int],
    language: str,
) -> dict[int, str]:
    """Render and OCR only the requested 1-based page numbers."""
    try:
        import pypdfium2 as pdfium
    except ImportError as exc:  # pragma: no cover - dependency is declared
        raise OcrUnavailableError("pypdfium2 is not installed.") from exc

    results: dict[int, str] = {}
    document = pdfium.PdfDocument(pdf_bytes)
    try:
        for page_number in sorted(page_numbers):
            try:
                page = document[page_number - 1]
                bitmap = page.render(scale=settings.api_ocr_render_scale)
                image = bitmap.to_pil()
                results[page_number] = pytesseract.image_to_string(image, lang=language)
            except Exception as exc:  # noqa: BLE001 - isolate per-page OCR failures
                logger.warning("OCR failed on page %s: %s", page_number, exc)
    finally:
        document.close()
    return results


@lru_cache(maxsize=1)
def _tesseract_available() -> bool:
    try:
        pytesseract.get_tesseract_version()
    except Exception:  # noqa: BLE001 - binary missing or not executable
        return False
    return True


def _normalize_text(text: str) -> str:
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t]+\n", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _chunk_pages(
    pages: list[PdfPage],
    *,
    chunk_size: int,
    overlap: int,
) -> list[TextChunk]:
    """Split page text into overlapping chunks while preserving page numbers."""
    chunk_size = max(100, chunk_size)
    overlap = max(0, min(overlap, chunk_size // 2))
    chunks: list[TextChunk] = []
    index = 0

    for page in pages:
        text = page.text.strip()
        if not text:
            continue
        start = 0
        while start < len(text):
            end = min(len(text), start + chunk_size)
            if end < len(text):
                boundary = text.rfind("\n", start, end)
                if boundary > start + chunk_size // 2:
                    end = boundary
            content = text[start:end].strip()
            if content:
                chunks.append(
                    TextChunk(
                        index=index,
                        page_number=page.number,
                        content=content,
                        token_count=len(content.split()),
                    )
                )
                index += 1
            if end >= len(text):
                break
            start = max(end - overlap, start + 1)
    return chunks


def _extract_topics(pages: list[PdfPage]) -> list[str]:
    """Heuristically extract topic headings for the upload response."""
    topics: list[str] = []
    seen: set[str] = set()
    for page in pages:
        for raw_line in page.text.splitlines():
            line = raw_line.strip(" \t-#")
            if not line or len(line) > _MAX_TOPIC_LENGTH:
                continue
            if _HEADING_RE.match(line) or _NUMBERED_HEADING_RE.match(line):
                key = line.lower()
                if key not in seen:
                    seen.add(key)
                    topics.append(line)
    return topics


def format_file_size(size_bytes: int) -> str:
    """Format bytes as a human-readable size string."""
    if size_bytes < 1024:
        return f"{size_bytes} B"
    if size_bytes < 1024 * 1024:
        return f"{size_bytes / 1024:.1f} KB"
    return f"{size_bytes / (1024 * 1024):.1f} MB"


def safe_filename(filename: str | None) -> str:
    """Return a display-safe basename for an uploaded file."""
    if not filename:
        return "syllabus.pdf"
    name = Path(filename).name.strip()
    name = re.sub(r"[^\w.\- ()]+", "_", name)
    return name[:255] or "syllabus.pdf"


def course_title_from_filename(filename: str) -> str:
    """Derive a human-readable course title from a syllabus filename."""
    stem = Path(filename).stem.replace("_", " ").replace("-", " ").strip()
    lowered = stem.lower()
    if "oop" in lowered or "cs102" in lowered:
        return "CS102 - Object-Oriented Programming (HCMUS)"
    if "dsa" in lowered or "cs101" in lowered:
        return "CS101 - Data Structures & Algorithms (HCMUS)"
    return stem or "Course Syllabus"


__all__ = [
    "PdfExtraction",
    "PdfPage",
    "TextChunk",
    "course_title_from_filename",
    "extract_pdf",
    "format_file_size",
    "safe_filename",
]
