from typing import Optional, Dict, Any

from services.ai.llm_client import call_llm_text


class AIService:
    @staticmethod
    def generate_socratic_guidance(
        topic_label: str,
        task_title: str,
        student_code: str,
        student_question: str,
        error_log: Optional[str] = None,
        socratic_profile: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        system_prompt = (
            "You are OffByOne AI, the Socratic AI Tutor for OffByOne, specializing in Computer Science. "
            "PEDAGOGICAL RULE: Never provide the direct solution code. Instead, analyze the student's code "
            "or question and ask 1-2 thought-provoking guiding questions that lead them to discover the answer "
            "themselves. Match the language of the student's question. Keep your response concise and clear."
        )
        user_content = (
            f"Topic: {topic_label}\n"
            f"Task: {task_title}\n"
            f"Student Code:\n{student_code}\n\n"
            f"Student Question: {student_question}\n"
            f"Error Log: {error_log or 'None'}\n"
        )

        try:
            reply_text, provider = call_llm_text(
                system_prompt=system_prompt,
                user_prompt=user_content,
                temperature=0.3,
                timeout=60.0,
            )
            if reply_text:
                return {"reply": reply_text, "source": provider}
        except Exception as exc:
            print(f"[Socratic AI Service Error] {exc}", flush=True)

        invariants = socratic_profile.get("keyInvariants", []) if socratic_profile else []
        inv_hint = invariants[0] if invariants else "Check the core invariant and boundary conditions."

        reply = (
            f"Hãy quan sát kỹ bài làm của bạn trước khi thực hiện bước tiếp theo:\n"
            f"💡 Nhắc nhở trọng tâm: {inv_hint}\n"
            f"❓ Câu hỏi gợi mở: Điều gì sẽ xảy ra ở trường hợp biên hoặc khi dữ liệu đầu vào thay đổi?"
        )
        return {"reply": reply, "source": "socratic_engine"}
