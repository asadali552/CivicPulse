from email.message import EmailMessage
import smtplib
import ssl

from app.core.config import settings


def send_recovery_code(email: str, code: str) -> None:
    message = EmailMessage()
    message["From"] = settings.recovery_from_email
    message["To"] = email
    message["Subject"] = "Your UrbanFix password reset code"
    message.set_content(f"Enter this one-time code in UrbanFix within 30 minutes:\n\n{code}\n")
    with smtplib.SMTP_SSL(settings.recovery_smtp_host, settings.recovery_smtp_port, timeout=10, context=ssl.create_default_context()) as smtp:
        if settings.recovery_smtp_username:
            smtp.login(settings.recovery_smtp_username, settings.recovery_smtp_password)
        smtp.send_message(message)
