LANGUAGE_POLICY_CONTENT = (
    "LANGUAGE POLICY:\n"
    "- Automatically detect and write all instructional/explanatory content in the dominant language of the input course material or slides "
    "(English slides -> English; Vietnamese slides -> Vietnamese; if bilingual/mixed, follow the language used most in explanations).\n"
    "- When writing in Vietnamese, keep standard CS/IT technical terms in English "
    "(e.g. pointer, recursion, linked list, polymorphism, time complexity, heap, stack, CPU, ALU, IEEE 754).\n"
    "- Keep phrasing natural and idiomatic in the target language; NEVER mix unrelated foreign words outside standard English CS/Math terms (e.g. avoid French/Chinese slips like 'với nó-même').\n"
    "- ALWAYS keep code, variable/function names, JSON keys, and technical enum/difficulty values "
    "(Beginner, Intermediate, Advanced, Easy, Medium, Hard) in standard English — never translate them."
)

LANGUAGE_POLICY_CHAT = (
    "LANGUAGE SYNC: Always respond in the same language as the student's latest message "
    "(e.g. Vietnamese question -> Vietnamese reply even if the problem statement is in English; English question -> English reply). "
    "If the latest message is too short or contains only pasted code or compiler errors (language unclear), "
    "fall back to the language of the current lesson/slides (defaulting to English if undetermined). "
    "When replying in Vietnamese, keep standard CS/IT technical terms in English "
    "(e.g. pointer, recursion, linked list, polymorphism, time complexity, heap, stack), "
    "and keep phrasing natural without mixing unrelated foreign words outside English CS/Math terminology."
)

__all__ = [
    "LANGUAGE_POLICY_CHAT",
    "LANGUAGE_POLICY_CONTENT",
]
