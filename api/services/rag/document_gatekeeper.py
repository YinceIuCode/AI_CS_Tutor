from dataclasses import dataclass
import logging
import re
from typing import Any

from services.ai.llm_client import call_llm_json

logger = logging.getLogger(__name__)

MIN_CLEAN_TEXT_LENGTH = 300
MIN_CLASSIFIER_CONFIDENCE = 0.75

ALLOWED_DOC_TYPES: frozenset[str] = frozenset(
    {
        "lecture_slide",
        "textbook",
        "syllabus",
        "study_notes",
        "exam_practice",
    }
)

LAYER1_REJECT_REASON_VI = (
    "Tài liệu không đủ nội dung chữ học thuật để tạo lộ trình (0 chunks hoặc quá ngắn). "
    "Vui lòng tải lên slide bài giảng, giáo trình hoặc đề cương môn học."
)

LAYER2_REJECT_REASON_VI = (
    "Hệ thống phát hiện đây là giấy tờ cá nhân/hành chính "
    "(giấy chứng nhận, bảng điểm, CV hoặc hóa đơn), không phải tài liệu học tập."
)

LAYER3_DEFAULT_REJECT_REASON_VI = (
    "Tài liệu này không phải tài liệu học tập chuyên môn hợp lệ "
    "(ví dụ: slide bài giảng, giáo trình, đề cương môn học hoặc tài liệu ôn thi). "
    "Vui lòng tải lên tài liệu học tập thực thụ."
)

_ADMIN_PHRASES: tuple[str, ...] = (
    "giấy chứng nhận",
    "chứng chỉ",
    "bằng khen",
    "bảng điểm",
    "academic transcript",
    "curriculum vitae",
    "sơ yếu lý lịch",
    "hóa đơn",
    "biên lai",
    "phiếu thu",
    "mã tra cứu",
    "certificate of completion",
    "certificate of achievement",
)

_ACADEMIC_OVERRIDE_PHRASES: tuple[str, ...] = (
    "bài giảng",
    "giáo trình",
    "đề cương môn học",
    "chương 1",
    "chapter 1",
    "lecture",
    "syllabus",
    "learning outcomes",
)

_GCN_WORD_RE = re.compile(r"(?<![a-z0-9])gcn(?![a-z0-9])")

_CLASSIFIER_SYSTEM_PROMPT = (
    "You are a strict Fail-Closed Academic Document Gatekeeper for a university learning platform.\n"
    "Your job is to classify whether an uploaded document is genuine educational/study material.\n"
    "CRITICAL RULES:\n"
    "- Việc tài liệu có tên trường Đại học, tên ngành học (CNTT, Khoa học máy tính...) hoặc vài từ khóa công nghệ "
    "KHÔNG biến nó thành tài liệu học tập. Giấy chứng nhận, bằng khen, bảng điểm, CV xin việc, hóa đơn, hợp đồng, "
    "truyện, hoặc bảng checklist công việc cá nhân đều PHẢI bị từ chối (is_study_material: false).\n"
    "- Chỉ chấp nhận tài liệu có kiến thức giảng dạy, khái niệm chuyên môn, cấu trúc bài học/chương mục "
    "hoặc đề cương môn học thực thụ.\n"
    "- When in doubt, reject (is_study_material: false).\n"
    "Return ONLY a single valid JSON object with exact keys:\n"
    '{"is_study_material": boolean, '
    '"doc_type": "lecture_slide|textbook|syllabus|study_notes|exam_practice|certificate|transcript|resume|invoice|checklist|other", '
    '"confidence": float (0.0 to 1.0), '
    '"reason_vi": string (1 concise Vietnamese sentence explaining the decision)}'
)


@dataclass
class GatekeeperResult:
    is_valid: bool
    layer_rejected: int | None = None
    doc_type: str = "unknown"
    confidence: float = 0.0
    reason_vi: str = ""


def _clean_text(text: str) -> str:
    return re.sub(r"\s+", " ", text or "").strip()


def _sample_text_for_classifier(cleaned_text: str, max_chars: int = 2500) -> str:
    if len(cleaned_text) <= max_chars:
        return cleaned_text
    head_len = 1500
    mid_len = max_chars - head_len - 5
    mid_center = len(cleaned_text) // 2
    mid_start = max(head_len, mid_center - mid_len // 2)
    mid_segment = cleaned_text[mid_start : mid_start + mid_len]
    return f"{cleaned_text[:head_len]}\n...\n{mid_segment}"


def validate_academic_document(
    filename: str,
    text: str,
    chunks: list[Any],
) -> GatekeeperResult:
    cleaned = _clean_text(text)

    if not chunks or len(chunks) == 0 or len(cleaned) < MIN_CLEAN_TEXT_LENGTH:
        logger.info(
            "[Gatekeeper] Layer 1 rejected file=%s chunks=%d clean_len=%d",
            filename,
            len(chunks) if chunks else 0,
            len(cleaned),
        )
        return GatekeeperResult(
            is_valid=False,
            layer_rejected=1,
            doc_type="empty_or_too_short",
            confidence=1.0,
            reason_vi=LAYER1_REJECT_REASON_VI,
        )

    filename_lower = (filename or "").lower()
    head_lower = (text or "")[:1500].lower()
    haystack = f"{filename_lower}\n{head_lower}"

    has_admin_signal = any(phrase in haystack for phrase in _ADMIN_PHRASES) or bool(
        _GCN_WORD_RE.search(filename_lower)
    )
    has_academic_signal = any(phrase in haystack for phrase in _ACADEMIC_OVERRIDE_PHRASES)

    if has_admin_signal and not has_academic_signal:
        logger.info("[Gatekeeper] Layer 2 rejected administrative/personal file=%s", filename)
        return GatekeeperResult(
            is_valid=False,
            layer_rejected=2,
            doc_type="administrative",
            confidence=1.0,
            reason_vi=LAYER2_REJECT_REASON_VI,
        )

    sample = _sample_text_for_classifier(cleaned, max_chars=2500)
    user_prompt = (
        f"Filename: {filename or 'unknown.pdf'}\n"
        f"Total Chunks: {len(chunks)}\n\n"
        f"Document Sample:\n{sample}\n\n"
        "Return ONLY the JSON object."
    )

    try:
        raw = call_llm_json(
            system_prompt=_CLASSIFIER_SYSTEM_PROMPT,
            user_prompt=user_prompt,
            temperature=0.0,
            route="fast",
            disable_thinking=True,
            max_tokens=256,
        )
    except Exception as exc:
        logger.warning(
            "[Gatekeeper] Layer 3 LLM classifier failed (fail-closed) for file=%s: %s",
            filename,
            exc,
        )
        return GatekeeperResult(
            is_valid=False,
            layer_rejected=3,
            doc_type="other",
            confidence=0.0,
            reason_vi=LAYER3_DEFAULT_REJECT_REASON_VI,
        )

    if not isinstance(raw, dict):
        return GatekeeperResult(
            is_valid=False,
            layer_rejected=3,
            doc_type="other",
            confidence=0.0,
            reason_vi=LAYER3_DEFAULT_REJECT_REASON_VI,
        )

    is_study = raw.get("is_study_material") is True
    doc_type = str(raw.get("doc_type") or "other").strip().lower()
    try:
        confidence = float(raw.get("confidence", 0.0))
    except (TypeError, ValueError):
        confidence = 0.0
    reason_vi = str(raw.get("reason_vi") or "").strip()

    if is_study and doc_type in ALLOWED_DOC_TYPES and confidence >= MIN_CLASSIFIER_CONFIDENCE:
        logger.info(
            "[Gatekeeper] Approved file=%s doc_type=%s confidence=%.2f",
            filename,
            doc_type,
            confidence,
        )
        return GatekeeperResult(
            is_valid=True,
            layer_rejected=None,
            doc_type=doc_type,
            confidence=confidence,
            reason_vi=reason_vi,
        )

    logger.info(
        "[Gatekeeper] Layer 3 rejected file=%s is_study=%s doc_type=%s confidence=%.2f",
        filename,
        is_study,
        doc_type,
        confidence,
    )
    return GatekeeperResult(
        is_valid=False,
        layer_rejected=3,
        doc_type=doc_type or "other",
        confidence=confidence,
        reason_vi=reason_vi or LAYER3_DEFAULT_REJECT_REASON_VI,
    )
