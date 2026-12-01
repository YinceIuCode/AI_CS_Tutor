# Document Processing (PDF + OCR)

Document ingestion is implemented by `modules/lecture/ocr.py` (HTTP workflow and
persistence) and `services/document/pdf.py` (extraction, OCR, topics and
chunking). It accepts a PDF, extracts native text, OCRs only weak pages, chunks
the text and stores a local JSON index plus optional database rows.

## Entry point

`POST /lecture/documents` is the only document-processing route. It requires an
`admin` or `tutor` access token and a `multipart/form-data` field named `file`.
The HTTP contract is in [`../api/lecture.md`](../api/lecture.md).

## Lifecycle

```mermaid
sequenceDiagram
    participant C as Client
    participant R as ocr.py
    participant A as require_role
    participant T as threadpool
    participant P as services/document/pdf.py
    participant O as pypdfium2 + Tesseract
    participant I as local JSON index
    participant DB as DatabaseService
    C->>R: POST /lecture/documents (multipart)
    R->>A: admin/tutor check
    A-->>R: user or 401/403
    R->>R: safe_filename + .pdf check
    R->>R: read at most limit + 1 bytes
    alt too large
        R-->>C: 413
    end
    R->>T: run_in_threadpool(extract_pdf, bytes, filename)
    T->>P: extract_pdf
    P->>P: %PDF- magic + pypdf page count
    loop each page
        P->>P: native text via page.extract_text()
    end
    loop pages below min text threshold
        P->>O: render page + Tesseract
        O-->>P: OCR text
    end
    P->>P: normalize text, topics, chunks, SHA-256
    P-->>T: PdfExtraction
    T-->>R: PdfExtraction
    R->>I: read <hash>.json
    alt index exists
        R-->>C: duplicate payload
    else new content
        R->>I: write <hash>.json atomically
        R->>DB: create_document (optional)
        R->>DB: create_chunks (optional)
        R-->>C: upload payload
    end
```

## 1. Upload validation

`upload_syllabus_document` in `modules/lecture/ocr.py`:

1. Calls `safe_filename(file.filename)`:
   - uses only the basename;
   - replaces unsupported characters with `_`;
   - truncates to 255 characters;
   - defaults to `syllabus.pdf`.
2. Requires the lower-cased name to end in `.pdf`; otherwise `400`.
3. Reads `API_OCR_MAX_FILE_MB * 1024 * 1024 + 1` bytes. If more bytes are
   present, returns `413`.
4. Closes the upload in a `finally` block.
5. Runs `extract_pdf` through `starlette.concurrency.run_in_threadpool`, so the
   event loop is not blocked.

## 2. PDF validation and native extraction

`extract_pdf` in `services/document/pdf.py`:

- rejects empty bytes and bytes without the `%PDF-` header
  (`InvalidDocumentError` → `400`);
- opens the document with `pypdf.PdfReader`; parser failures → `400`;
- rejects zero pages and more than `API_OCR_MAX_PAGES` (default 500) → `400`;
- computes the SHA-256 digest of the original bytes;
- extracts native text page by page with `page.extract_text()`.

If native extraction fails on a page, the exception is isolated: the page text
becomes empty and a warning such as `Page 3: native extraction failed.` is
recorded. Other pages continue.

Text is normalized with `_normalize_text`:

- CRLF/CR → LF;
- trailing spaces/tabs before newlines removed;
- three or more newlines collapsed to two;
- leading/trailing whitespace stripped.

## 3. Selective OCR

OCR is **not** run for every page. A page is selected when its normalized native
text has fewer than `API_OCR_MIN_TEXT_CHARS` characters (default 40).

`_tesseract_available()` caches `pytesseract.get_tesseract_version()`:

- **Tesseract unavailable:**
  - if no page has any native text → `OcrUnavailableError` (`422`);
  - otherwise ingestion continues with a warning that OCR is unavailable.
- **Tesseract available:** `_ocr_pages` renders only the selected pages with
  `pypdfium2` at `API_OCR_RENDER_SCALE` (default 2.0) and calls
  `pytesseract.image_to_string(image, lang=API_OCR_LANGUAGE)` (default `eng`).
  Per-page OCR failures are logged and skipped.

OCR text replaces native text only when it is longer after trimming. A page that
is successfully replaced is marked `used_ocr=True`, and the extraction sets
`ocr_used=True`.

After OCR:

- if OCR was attempted but no page has any text, `OcrUnavailableError` (`422`) is
  raised;
- pages that still have no text are listed in the warnings.

This means a PDF with a text layer can succeed without OCR, while an entirely
scanned PDF requires a working Tesseract installation.

## 4. Topics and chunks

### Topic extraction

`_extract_topics` scans normalized lines and keeps lines that match:

- `^(chapter|unit|topic|module|section|lesson)\s+[\w.-]+` (case-insensitive), or
- `^\d+(?:\.\d+){0,3}\s+\S` (numbered headings).

Lines longer than 160 characters are ignored. Topics are lower-cased for
deduplication and returned in first-seen order. The upload response caps the
list at 50 entries.

### Chunking

`_chunk_pages` processes each page independently:

- `chunk_size` is at least 100 and `overlap` is clamped to at most half the
  chunk size;
- a chunk ends at a newline boundary when a suitable newline exists in the
  second half of the window;
- consecutive chunks overlap by `overlap` characters;
- each `TextChunk` stores `index`, `page_number`, `content` and `token_count`
  (whitespace-separated word count).

Chunking never merges text across pages, so page provenance is preserved.

## 5. Deduplication and persistence

The content hash is the identity used for deduplication.

### Local index (always written)

`_index_path` creates `API_OCR_STORAGE_DIR` and returns
`<sha256>.json`. The index stores:

- document id, filename, content hash, size, page count and `ocr_used`;
- topics and warnings;
- per-page text with `used_ocr`;
- chunk index, page number, content and token count.

`_write_index` writes a temporary `.tmp` file and replaces the target
atomically. If an index already exists for the hash, the route returns the
stored data immediately with `duplicate: true` and does not write new database
rows.

### Database (optional)

`_persist_document` returns `None` when `SUPABASE_URL`/`SUPABASE_KEY` are not
configured. Otherwise it:

1. Calls `get_document_by_content_hash`; a query error (for example, the optional
   column does not exist) is treated as “no duplicate”.
2. Returns the existing row if a duplicate is found.
3. Builds a base document payload with the core columns:
   `id`, `name`, `file_url`, `file_size`, `status="indexed"`, `chunks_count`,
   `indexed_at`.
4. Tries to add `content_hash`, `page_count` and `ocr_used`. If that insert
   fails, retries with the core payload only.
5. Calls `create_chunks` for the extracted chunks. A failure is logged and the
   local index remains the fallback.

The document `file_url` points at the local JSON index
(`file://<path>`), not at object storage.

## Response

```json
{
  "success": true,
  "message": "Syllabus extracted and indexed.",
  "fileName": "CS101_DSA.pdf",
  "fileSize": "2.4 MB",
  "status": "ready",
  "extractedTopicsCount": 12,
  "courseTitle": "CS101 - Data Structures & Algorithms (HCMUS)",
  "documentId": "uuid",
  "pageCount": 48,
  "chunkCount": 120,
  "ocrUsed": true,
  "duplicate": false,
  "topics": ["Chapter 1 ..."],
  "warnings": []
}
```

`course_title_from_filename` maps filenames containing `oop`/`cs102` or
`dsa`/`cs101` to the two course titles used by the UI; other names are humanized
from the stem.

## Failure behavior

| Failure | Status |
| --- | --- |
| Non-PDF filename or invalid PDF | `400` |
| Missing/invalid token | `401` |
| Role not `admin`/`tutor` | `403` |
| Over the size limit | `413` |
| OCR required but unavailable or produced no text | `422` |
| Unexpected exception | `500` |
| Missing database configuration | Not an error; local index still succeeds |

The route logs unexpected extraction failures and returns a generic `500`
message.

## Not implemented

- Generating `roadmap_nodes` or `tasks` from the extracted outline.
- Embedding generation, vector search or retrieval-augmented generation.
- Object storage for the original PDF; only a local index is written.
- A separate background ingestion job; extraction runs during the request.
