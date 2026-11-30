"""PDF syllabus upload, selective OCR and chunk persistence."""

from __future__ import annotations

import json
import logging
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Any

from fastapi import APIRouter, Depends, File, UploadFile
from starlette.concurrency import run_in_threadpool

from modules.authenticate.dependencies import require_role
from modules.common.config import settings
from modules.common.error import (
    DocumentIngestionError,
    InvalidDocumentError,
    OcrUnavailableError,
)
from modules.common.response import error_response, success_response
from services.database import DatabaseError, DatabaseService
from services.ingestion.pdf import (
    PdfExtraction,
    course_title_from_filename,
    extract_pdf,
    format_file_size,
    safe_filename,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/documents", tags=["Lecture & Syllabus OCR"])


@router.post("/upload")
async def upload_syllabus_document(
    file: Annotated[UploadFile, File(...)],
    current_user: Annotated[dict[str, Any], Depends(require_role("admin", "tutor"))],
):
    """Ingest a PDF syllabus with native extraction and selective OCR.

    Only administrators and tutors may upload documents.  Extracted text is
    chunked and persisted to ``document_chunks`` when that table exists; a local
    JSON index under ``API_OCR_STORAGE_DIR`` is always written as a fallback.
    """
    del current_user  # authorization is enforced by the dependency

    filename = safe_filename(file.filename)
    if not filename.lower().endswith(".pdf"):
        return error_response(message="Only PDF files are supported.", status_code=400)

    max_bytes = settings.api_ocr_max_file_mb * 1024 * 1024
    try:
        contents = await file.read(max_bytes + 1)
    finally:
        await file.close()

    if len(contents) > max_bytes:
        return error_response(
            message=f"The PDF exceeds the {settings.api_ocr_max_file_mb} MB limit.",
            status_code=413,
        )

    try:
        extraction = await run_in_threadpool(extract_pdf, contents, filename)
    except InvalidDocumentError as exc:
        return error_response(message=str(exc), status_code=400)
    except OcrUnavailableError as exc:
        return error_response(message=str(exc), status_code=422)
    except DocumentIngestionError as exc:
        return error_response(message=str(exc), status_code=400)
    except Exception:
        logger.exception("Unexpected PDF ingestion failure")
        return error_response(message="Could not process the PDF.", status_code=500)

    index_path = _index_path(extraction.content_hash)
    existing_index = _read_index(index_path)
    if existing_index:
        return success_response(
            data=_upload_payload(extraction, existing_index, duplicate=True),
            message="This syllabus has already been ingested.",
        )

    document_id = str(uuid.uuid4())
    _write_index(index_path, extraction, document_id)
    persisted = _persist_document(
        extraction=extraction,
        document_id=document_id,
        index_path=index_path,
    )

    payload = _upload_payload(
        extraction,
        {
            "document_id": document_id,
            "document": persisted,
        },
        duplicate=False,
    )
    return success_response(data=payload, message="Syllabus ingested.")


def _index_path(content_hash: str) -> Path:
    settings.api_ocr_storage_dir.mkdir(parents=True, exist_ok=True)
    return settings.api_ocr_storage_dir / f"{content_hash}.json"


def _read_index(path: Path) -> dict[str, Any] | None:
    if not path.is_file():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        logger.warning("Ignoring unreadable OCR index at %s", path)
        return None


def _write_index(path: Path, extraction: PdfExtraction, document_id: str) -> None:
    payload = {
        "document_id": document_id,
        "filename": extraction.filename,
        "content_hash": extraction.content_hash,
        "size_bytes": extraction.size_bytes,
        "page_count": extraction.page_count,
        "ocr_used": extraction.ocr_used,
        "topics": extraction.topics,
        "warnings": extraction.warnings,
        "pages": [
            {"number": page.number, "text": page.text, "used_ocr": page.used_ocr}
            for page in extraction.pages
        ],
        "chunks": [
            {
                "index": chunk.index,
                "page_number": chunk.page_number,
                "content": chunk.content,
                "token_count": chunk.token_count,
            }
            for chunk in extraction.chunks
        ],
    }
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    temporary.replace(path)


def _persist_document(
    *,
    extraction: PdfExtraction,
    document_id: str,
    index_path: Path,
) -> dict[str, Any] | None:
    """Persist document metadata and chunks when the database is configured."""
    if not settings.is_database_configured:
        return None

    try:
        duplicate = DatabaseService.get_document_by_content_hash(
            extraction.content_hash
        )
    except DatabaseError:
        # The deployed schema may not have the optional content_hash column.
        duplicate = None
    if duplicate:
        return duplicate

    now = datetime.now(UTC).isoformat()
    base_payload: dict[str, Any] = {
        "id": document_id,
        "name": extraction.filename,
        "file_url": f"file://{index_path}",
        "file_size": format_file_size(extraction.size_bytes),
        "status": "indexed",
        "chunks_count": len(extraction.chunks),
        "indexed_at": now,
    }
    extended_payload = {
        **base_payload,
        "content_hash": extraction.content_hash,
        "page_count": extraction.page_count,
        "ocr_used": extraction.ocr_used,
    }

    document: dict[str, Any] | None = None
    try:
        document = DatabaseService.create_document(extended_payload)
    except DatabaseError:
        logger.warning(
            "knowledge_documents extension columns are unavailable; "
            "retrying with the core schema."
        )
        try:
            document = DatabaseService.create_document(base_payload)
        except DatabaseError:
            logger.exception("Failed to persist knowledge document metadata")

    if document is None:
        return None

    try:
        DatabaseService.create_chunks(
            [
                {
                    "document_id": document_id,
                    "chunk_index": chunk.index,
                    "page_number": chunk.page_number,
                    "content": chunk.content,
                    "token_count": chunk.token_count,
                }
                for chunk in extraction.chunks
            ]
        )
    except DatabaseError:
        logger.warning(
            "document_chunks table is unavailable; chunks remain in the local index."
        )
    return document


def _upload_payload(
    extraction: PdfExtraction,
    stored: dict[str, Any],
    *,
    duplicate: bool,
) -> dict[str, Any]:
    document = stored.get("document") or {}
    document_id = stored.get("document_id") or document.get("id")
    return {
        "fileName": extraction.filename,
        "fileSize": format_file_size(extraction.size_bytes),
        "status": "ready",
        "extractedTopicsCount": len(extraction.topics),
        "courseTitle": course_title_from_filename(extraction.filename),
        "documentId": document_id,
        "pageCount": extraction.page_count,
        "chunkCount": len(extraction.chunks),
        "ocrUsed": extraction.ocr_used,
        "duplicate": duplicate,
        "topics": extraction.topics[:50],
        "warnings": extraction.warnings,
        "message": (
            "Syllabus already ingested."
            if duplicate
            else "Syllabus extracted and indexed."
        ),
    }


__all__ = ["router"]
