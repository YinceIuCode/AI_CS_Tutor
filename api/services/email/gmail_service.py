from __future__ import annotations

import base64
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import formataddr
import logging

import httpx

from modules.common.config import settings
from services.email.templates import (
    get_otp_email_subject,
    get_welcome_email_subject,
    render_otp_email_html,
    render_otp_email_text,
    render_welcome_email_html,
    render_welcome_email_text,
)

logger = logging.getLogger(__name__)

GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GMAIL_SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"


class EmailDeliveryError(Exception):
    def __init__(self, message: str, status_code: int = 500) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _extract_google_error(response: httpx.Response) -> tuple[str, str]:
    try:
        payload = response.json()
    except Exception:
        return "", (response.text or "").strip()[:240]

    if isinstance(payload, dict):
        err = payload.get("error")
        if isinstance(err, str):
            return err, str(payload.get("error_description") or err)
        if isinstance(err, dict):
            code = str(err.get("status") or err.get("code") or "")
            msg = str(err.get("message") or "")
            return code, msg
    return "", (response.text or "").strip()[:240]


def _get_gmail_access_token(client: httpx.Client) -> str:
    client_id = settings.gmail_client_id.strip()
    client_secret = settings.gmail_client_secret.strip()
    refresh_token = settings.gmail_refresh_token.strip()

    try:
        response = client.post(
            GOOGLE_TOKEN_URL,
            data={
                "client_id": client_id,
                "client_secret": client_secret,
                "refresh_token": refresh_token,
                "grant_type": "refresh_token",
            },
        )
    except httpx.TimeoutException as exc:
        logger.error("Timed out contacting Google OAuth token endpoint: %s", exc)
        raise EmailDeliveryError(
            "Timed out connecting to Google OAuth server. Please try again in a moment.",
            status_code=500,
        ) from exc
    except httpx.HTTPError as exc:
        logger.error("Network error contacting Google OAuth token endpoint: %s", exc)
        raise EmailDeliveryError(
            "Could not reach Google OAuth server. Please check server internet connectivity.",
            status_code=500,
        ) from exc

    if response.status_code != 200:
        err_code, err_desc = _extract_google_error(response)
        logger.error(
            "Google OAuth token refresh failed (HTTP %s, error=%s): %s",
            response.status_code,
            err_code,
            err_desc,
        )
        if err_code == "invalid_grant":
            raise EmailDeliveryError(
                "Gmail OAuth refresh token is invalid or expired (invalid_grant). Please re-authorize and update GMAIL_REFRESH_TOKEN.",
                status_code=500,
            )
        if err_code in ("invalid_client", "unauthorized_client"):
            raise EmailDeliveryError(
                "Invalid Gmail OAuth client credentials. Please check GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET.",
                status_code=500,
            )
        raise EmailDeliveryError(
            f"Google OAuth authentication failed ({err_code or response.status_code}): {err_desc or 'unknown error'}.",
            status_code=500,
        )

    try:
        token_data = response.json()
    except Exception as exc:
        logger.error("Invalid JSON from Google OAuth token endpoint: %s", exc)
        raise EmailDeliveryError(
            "Received an unexpected response from Google OAuth server.",
            status_code=500,
        ) from exc

    access_token = str(token_data.get("access_token") or "").strip()
    if not access_token:
        logger.error("Google OAuth token response missing access_token: %s", token_data)
        raise EmailDeliveryError(
            "Google OAuth did not return an access token.",
            status_code=500,
        )
    return access_token


def _build_mime_email(
    *,
    sender_email: str,
    from_name: str,
    to_email: str,
    subject: str,
    plain_body: str,
    html_body: str,
) -> str:
    message = MIMEMultipart("alternative")
    message["From"] = formataddr((from_name, sender_email))
    message["To"] = to_email
    message["Subject"] = subject

    message.attach(MIMEText(plain_body, "plain", "utf-8"))
    message.attach(MIMEText(html_body, "html", "utf-8"))

    return base64.urlsafe_b64encode(message.as_bytes()).decode("ascii")


def _send_gmail_message(
    *,
    to_email: str,
    subject: str,
    plain_body: str,
    html_body: str,
    log_label: str,
) -> None:
    client_id = settings.gmail_client_id.strip()
    client_secret = settings.gmail_client_secret.strip()
    refresh_token = settings.gmail_refresh_token.strip()
    sender_email = settings.gmail_sender_email.strip()
    from_name = settings.mail_from_name.strip() or "OffByOne AI"

    if not all((client_id, client_secret, refresh_token, sender_email)):
        missing = [
            key
            for key, val in (
                ("GMAIL_CLIENT_ID", client_id),
                ("GMAIL_CLIENT_SECRET", client_secret),
                ("GMAIL_REFRESH_TOKEN", refresh_token),
                ("GMAIL_SENDER_EMAIL", sender_email),
            )
            if not val
        ]
        logger.error("Gmail API email delivery not configured; missing: %s", ", ".join(missing))
        raise EmailDeliveryError(
            f"Email service is not configured on the server (missing {', '.join(missing)}).",
            status_code=500,
        )

    raw_encoded = _build_mime_email(
        sender_email=sender_email,
        from_name=from_name,
        to_email=to_email,
        subject=subject,
        plain_body=plain_body,
        html_body=html_body,
    )

    timeout = max(5.0, float(settings.gmail_timeout_seconds or 15.0))
    with httpx.Client(timeout=timeout) as client:
        access_token = _get_gmail_access_token(client)
        try:
            send_response = client.post(
                GMAIL_SEND_URL,
                headers={
                    "Authorization": f"Bearer {access_token}",
                    "Content-Type": "application/json",
                },
                json={"raw": raw_encoded},
            )
        except httpx.TimeoutException as exc:
            logger.error("Timed out sending %s email via Gmail API to %s: %s", log_label, to_email, exc)
            raise EmailDeliveryError(
                "Email delivery timed out while contacting Gmail API. Please try again.",
                status_code=500,
            ) from exc
        except httpx.HTTPError as exc:
            logger.error("Network error sending %s email via Gmail API to %s: %s", log_label, to_email, exc)
            raise EmailDeliveryError(
                "Could not reach Gmail API to send email. Please try again later.",
                status_code=500,
            ) from exc

    if send_response.status_code not in (200, 201, 202):
        err_code, err_desc = _extract_google_error(send_response)
        logger.error(
            "Gmail API send failed for %s (%s, HTTP %s, code=%s): %s",
            to_email,
            log_label,
            send_response.status_code,
            err_code,
            err_desc,
        )
        if send_response.status_code == 400:
            raise EmailDeliveryError(
                f"Invalid email request ({err_desc or 'please check the recipient email address'}).",
                status_code=400,
            )
        if send_response.status_code in (401, 403):
            raise EmailDeliveryError(
                f"Gmail API permission denied ({err_desc or 'check Gmail API scope gmail.send'}).",
                status_code=500,
            )
        if send_response.status_code == 429:
            raise EmailDeliveryError(
                "Gmail sending rate limit exceeded. Please wait a moment and try again.",
                status_code=429,
            )
        raise EmailDeliveryError(
            f"Gmail API failed to send email ({err_desc or f'HTTP {send_response.status_code}'}).",
            status_code=500,
        )

    logger.info("Sent %s email via Gmail API to %s", log_label, to_email)


def send_otp_email(
    *,
    to_email: str,
    otp_code: str,
    purpose: str = "signup",
    ttl_seconds: int = 600,
    full_name: str | None = None,
) -> None:
    ttl_minutes = max(1, round(ttl_seconds / 60))
    username = (full_name or "").strip() or to_email.split("@", 1)[0]
    subject = get_otp_email_subject(purpose)
    plain_body = render_otp_email_text(
        username=username,
        otp_code=otp_code,
        purpose=purpose,
        ttl_minutes=ttl_minutes,
    )
    html_body = render_otp_email_html(
        username=username,
        otp_code=otp_code,
        purpose=purpose,
        ttl_minutes=ttl_minutes,
    )
    _send_gmail_message(
        to_email=to_email,
        subject=subject,
        plain_body=plain_body,
        html_body=html_body,
        log_label=f"{purpose} OTP",
    )


def send_welcome_email(
    *,
    to_email: str,
    full_name: str | None = None,
    frontend_url: str | None = None,
) -> None:
    username = (full_name or "").strip() or to_email.split("@", 1)[0]
    target_url = (frontend_url or settings.frontend_url or "https://offbyone-tutor.duckdns.org").strip()
    subject = get_welcome_email_subject()
    plain_body = render_welcome_email_text(username=username, frontend_url=target_url)
    html_body = render_welcome_email_html(username=username, frontend_url=target_url)
    _send_gmail_message(
        to_email=to_email,
        subject=subject,
        plain_body=plain_body,
        html_body=html_body,
        log_label="welcome",
    )
