from __future__ import annotations

import html


def _format_spaced_otp(otp_code: str) -> str:
    digits = "".join(ch for ch in str(otp_code) if ch.isdigit())
    return " ".join(digits) if digits else str(otp_code)


def get_otp_email_subject(purpose: str = "signup") -> str:
    if purpose == "reset":
        return "OffByOne AI — Reset your password"
    return "OffByOne AI — Verify your email"


def render_otp_email_text(
    username: str,
    otp_code: str,
    purpose: str = "signup",
    ttl_minutes: int = 10,
) -> str:
    display_name = (username or "").strip() or "there"
    spaced_otp = _format_spaced_otp(otp_code)

    if purpose == "reset":
        heading = "Reset your password"
        intro = (
            "We received a request to reset your OffByOne AI password. "
            "Enter the code below to set a new password:"
        )
        ignore_note = (
            "Didn't request a password reset? You can safely ignore this email"
            "—your password will remain unchanged."
        )
    else:
        heading = "Verify your email"
        intro = (
            "Use the verification code below to confirm your email address "
            "and activate your OffByOne AI account:"
        )
        ignore_note = (
            "If you didn't sign up for OffByOne AI, you can safely ignore this email."
        )

    return (
        f"Hi {display_name},\n\n"
        f"{heading}\n"
        f"{intro}\n\n"
        f"ONE-TIME PASSCODE: {spaced_otp}\n\n"
        f"Expires in {ttl_minutes} minutes.\n"
        f"{ignore_note}\n\n"
        "OffByOne AI • Almost Right. Think Again."
    )


def render_otp_email_html(
    username: str,
    otp_code: str,
    purpose: str = "signup",
    ttl_minutes: int = 10,
) -> str:
    safe_name = html.escape((username or "").strip() or "there")
    safe_otp = html.escape(_format_spaced_otp(otp_code))

    if purpose == "reset":
        heading = "Reset your password"
        intro = (
            "We received a request to reset your OffByOne AI password. "
            "Enter the code below to set a new password:"
        )
        ignore_note = (
            "Didn't request a password reset? You can safely ignore this email"
            "—your password will remain unchanged."
        )
    else:
        heading = "Verify your email"
        intro = (
            "Use the verification code below to confirm your email address "
            "and activate your OffByOne AI account:"
        )
        ignore_note = (
            "If you didn't sign up for OffByOne AI, you can safely ignore this email."
        )

    return f"""\
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>{html.escape(heading)} — OffByOne AI</title>
  </head>
  <body style="margin:0;padding:28px 12px;background-color:#f1f5f9;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;-webkit-font-smoothing:antialiased;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;margin:0 auto;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;">
      <!-- Header -->
      <tr>
        <td style="background-color:#0d1220;padding:22px 26px;border-bottom:2px solid #4f46e5;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
            <tr>
              <td valign="middle">
                <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                  <tr>
                    <td valign="middle" align="center" width="32" height="32" style="width:32px;height:32px;background-color:#4f46e5;border-radius:8px;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:13px;font-weight:800;color:#ffffff;line-height:32px;text-align:center;">
                      &lt;/&gt;
                    </td>
                    <td valign="middle" style="padding-left:10px;font-size:19px;font-weight:800;letter-spacing:-0.02em;color:#ffffff;line-height:1;">
                      OffByOne <span style="color:#818cf8;">AI</span>
                    </td>
                  </tr>
                </table>
              </td>
              <td valign="middle" align="right">
                <span style="display:inline-block;background-color:#1e293b;border:1px solid #334155;border-radius:999px;padding:4px 10px;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:11px;font-weight:700;letter-spacing:1.2px;color:#94a3b8;text-transform:uppercase;">
                  SECURITY
                </span>
              </td>
            </tr>
          </table>
        </td>
      </tr>

      <!-- Body -->
      <tr>
        <td style="padding:30px 28px 26px 28px;">
          <p style="margin:0 0 8px 0;font-size:15px;line-height:1.5;color:#334155;">
            Hi <strong style="color:#0f172a;">{safe_name}</strong>,
          </p>
          <h1 style="margin:0 0 12px 0;font-size:24px;font-weight:800;letter-spacing:-0.02em;line-height:1.25;color:#0f172a;">
            {html.escape(heading)}
          </h1>
          <p style="margin:0 0 24px 0;font-size:14px;line-height:1.6;color:#475569;">
            {html.escape(intro)}
          </p>

          <!-- OTP Highlight Box -->
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 22px 0;">
            <tr>
              <td align="center" style="background-color:#f5f7ff;border:1.5px dashed #a5b4fc;border-radius:12px;padding:20px 16px;">
                <div style="margin:0 0 10px 0;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#6366f1;">
                  ONE-TIME PASSCODE
                </div>
                <div style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:30px;font-weight:800;letter-spacing:3px;line-height:1.2;color:#1e1b4b;user-select:all;">
                  {safe_otp}
                </div>
              </td>
            </tr>
          </table>

          <!-- Expiration Pill -->
          <div style="margin:0 0 14px 0;">
            <span style="display:inline-block;background-color:#fffbeb;border:1px solid #fde68a;color:#b45309;font-size:12px;font-weight:600;padding:5px 12px;border-radius:999px;">
              Expires in {ttl_minutes} minutes
            </span>
          </div>

          <!-- Safety Note -->
          <p style="margin:0;font-size:12px;line-height:1.6;color:#64748b;">
            {html.escape(ignore_note)}
          </p>
        </td>
      </tr>

      <!-- Footer -->
      <tr>
        <td style="padding:16px 28px;border-top:1px solid #e2e8f0;text-align:center;font-size:12px;color:#64748b;">
          OffByOne AI &bull; Almost Right. Think Again.
        </td>
      </tr>
    </table>
  </body>
</html>
"""


def get_welcome_email_subject() -> str:
    return "Welcome to OffByOne AI — Your Quick-Start Guide"


def render_welcome_email_text(
    username: str,
    frontend_url: str = "https://offbyone-tutor.duckdns.org",
) -> str:
    display_name = (username or "").strip() or "there"
    cta_url = (frontend_url or "https://offbyone-tutor.duckdns.org").strip()
    return (
        f"Welcome to OffByOne AI, {display_name}!\n\n"
        "Your account is verified and ready. Here is how to turn your study materials "
        "into real mastery in 3 steps:\n\n"
        "01 • Upload Your Syllabus\n"
        "Upload any course PDF or lecture notes to generate a structured, dependency-aware Skill Tree.\n\n"
        "02 • Master Every Node (Theory -> Quiz -> Code)\n"
        "Read concise theory, pass concept checks, and solve coding challenges in a live C++ sandbox.\n\n"
        "03 • Think Deeper with Socratic AI & XP\n"
        "Earn XP, level up, and spend Hint Tokens for step-by-step Socratic hints—never spoilers.\n\n"
        f"Explore Your Learning Path: {cta_url}\n\n"
        "OffByOne AI • Almost Right. Think Again."
    )


def render_welcome_email_html(
    username: str,
    frontend_url: str = "https://offbyone-tutor.duckdns.org",
) -> str:
    safe_name = html.escape((username or "").strip() or "there")
    safe_url = html.escape(
        (frontend_url or "https://offbyone-tutor.duckdns.org").strip(),
        quote=True,
    )

    return f"""\
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Welcome to OffByOne AI</title>
  </head>
  <body style="margin:0;padding:28px 12px;background-color:#f1f5f9;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;-webkit-font-smoothing:antialiased;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;margin:0 auto;background-color:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0;">
      <!-- Header -->
      <tr>
        <td style="background-color:#0d1220;padding:22px 26px;border-bottom:2px solid #4f46e5;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
            <tr>
              <td valign="middle">
                <table role="presentation" cellspacing="0" cellpadding="0" border="0">
                  <tr>
                    <td valign="middle" align="center" width="32" height="32" style="width:32px;height:32px;background-color:#4f46e5;border-radius:8px;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:13px;font-weight:800;color:#ffffff;line-height:32px;text-align:center;">
                      &lt;/&gt;
                    </td>
                    <td valign="middle" style="padding-left:10px;font-size:19px;font-weight:800;letter-spacing:-0.02em;color:#ffffff;line-height:1;">
                      OffByOne <span style="color:#818cf8;">AI</span>
                    </td>
                  </tr>
                </table>
              </td>
              <td valign="middle" align="right">
                <span style="display:inline-block;background-color:#1e293b;border:1px solid #334155;border-radius:999px;padding:4px 10px;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:11px;font-weight:700;letter-spacing:1.2px;color:#94a3b8;text-transform:uppercase;">
                  WELCOME
                </span>
              </td>
            </tr>
          </table>
        </td>
      </tr>

      <!-- Body -->
      <tr>
        <td style="padding:30px 28px 28px 28px;">
          <h1 style="margin:0 0 12px 0;font-size:23px;font-weight:800;letter-spacing:-0.02em;line-height:1.25;color:#0f172a;">
            Welcome to OffByOne AI, {safe_name}!
          </h1>
          <p style="margin:0 0 22px 0;font-size:14px;line-height:1.6;color:#475569;">
            Your account is verified and ready. Here is how to turn your study materials into real mastery in 3 steps:
          </p>

          <!-- Step 01 -->
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 12px 0;">
            <tr>
              <td style="background-color:#f8fafc;border:1px solid #e2e8f0;border-left:3px solid #4f46e5;border-radius:10px;padding:14px 16px;">
                <div style="margin:0 0 4px 0;font-size:13px;font-weight:700;color:#1e1b4b;">
                  01 &bull; Upload Your Syllabus
                </div>
                <div style="font-size:13px;line-height:1.55;color:#475569;">
                  Upload any course PDF or lecture notes to generate a structured, dependency-aware Skill Tree.
                </div>
              </td>
            </tr>
          </table>

          <!-- Step 02 -->
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 12px 0;">
            <tr>
              <td style="background-color:#f8fafc;border:1px solid #e2e8f0;border-left:3px solid #0284c7;border-radius:10px;padding:14px 16px;">
                <div style="margin:0 0 4px 0;font-size:13px;font-weight:700;color:#1e1b4b;">
                  02 &bull; Master Every Node (Theory &rarr; Quiz &rarr; Code)
                </div>
                <div style="font-size:13px;line-height:1.55;color:#475569;">
                  Read concise theory, pass concept checks, and solve coding challenges in a live C++ sandbox.
                </div>
              </td>
            </tr>
          </table>

          <!-- Step 03 -->
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 26px 0;">
            <tr>
              <td style="background-color:#f8fafc;border:1px solid #e2e8f0;border-left:3px solid #d97706;border-radius:10px;padding:14px 16px;">
                <div style="margin:0 0 4px 0;font-size:13px;font-weight:700;color:#1e1b4b;">
                  03 &bull; Think Deeper with Socratic AI &amp; XP
                </div>
                <div style="font-size:13px;line-height:1.55;color:#475569;">
                  Earn XP, level up, and spend Hint Tokens for step-by-step Socratic hints&mdash;never spoilers.
                </div>
              </td>
            </tr>
          </table>

          <!-- Centered CTA Button -->
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
            <tr>
              <td align="center">
                <a href="{safe_url}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background-color:#4f46e5;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;padding:12px 24px;border-radius:10px;letter-spacing:-0.01em;">
                  Explore Your Learning Path &rarr;
                </a>
              </td>
            </tr>
          </table>
        </td>
      </tr>

      <!-- Footer -->
      <tr>
        <td style="padding:16px 28px;border-top:1px solid #e2e8f0;text-align:center;font-size:12px;color:#64748b;">
          OffByOne AI &bull; Almost Right. Think Again.
        </td>
      </tr>
    </table>
  </body>
</html>
"""
