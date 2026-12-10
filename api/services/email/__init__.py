from services.email.gmail_service import (
    EmailDeliveryError,
    send_otp_email,
    send_welcome_email,
)
from services.email.templates import (
    get_otp_email_subject,
    get_welcome_email_subject,
    render_otp_email_html,
    render_otp_email_text,
    render_welcome_email_html,
    render_welcome_email_text,
)

__all__ = [
    "EmailDeliveryError",
    "get_otp_email_subject",
    "get_welcome_email_subject",
    "render_otp_email_html",
    "render_otp_email_text",
    "render_welcome_email_html",
    "render_welcome_email_text",
    "send_otp_email",
    "send_welcome_email",
]
