from functools import lru_cache
from pathlib import Path
from typing import List
from urllib.parse import urlsplit
from pydantic import model_validator

try:
    from pydantic_settings import BaseSettings, SettingsConfigDict
except ImportError:  # Keeps static analysis friendly before dependencies are installed.
    from pydantic import BaseModel as BaseSettings
    SettingsConfigDict = dict


class Settings(BaseSettings):
    app_name: str = "UrbanFix AI"
    environment: str = "development"
    public_base_url: str = ""
    admin_username: str = "admin"
    admin_password: str = "admin"
    allow_demo_admin: bool = False
    reporter_token_secret: str = "development-reporter-secret"
    reverse_geocoder_url: str = ""
    reverse_geocoder_user_agent: str = "UrbanFixAI/1.0 (civic issue location lookup)"
    recovery_smtp_host: str = ""
    recovery_smtp_port: int = 465
    recovery_smtp_username: str = ""
    recovery_smtp_password: str = ""
    recovery_from_email: str = ""
    api_prefix: str = "/api"
    mongo_uri: str = "mongodb://localhost:27017"
    mongo_db_name: str = "civicpulse"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"
    gemini_timeout_seconds: int = 60
    ai_min_confidence: float = 0.70
    duplicate_auto_merge_confidence: float = 0.82
    duplicate_review_confidence: float = 0.58
    cloudinary_cloud_name: str = ""
    cloudinary_api_key: str = ""
    cloudinary_api_secret: str = ""
    cloudinary_url: str = ""
    payment_provider: str = "demo"
    stripe_secret_key: str = ""
    upload_dir: str = ""
    max_upload_mb: int = 10
    max_image_megapixels: int = 30
    default_page_size: int = 100
    max_page_size: int = 250
    whatsapp_webhook_secret: str = ""
    whatsapp_verify_token: str = ""
    allow_memory_fallback: bool = True
    seed_demo_data: bool = True
    mongo_cleanup_threshold_mb: int = 450
    mongo_cleanup_target_mb: int = 425
    cors_origins: List[str] = []

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")

    @model_validator(mode="after")
    def validate_production_safety(self):
        if self.environment == "production":
            unsafe = []
            if self.allow_demo_admin or self.allow_memory_fallback or self.seed_demo_data:
                unsafe.append("ALLOW_DEMO_ADMIN, ALLOW_MEMORY_FALLBACK and SEED_DEMO_DATA must be false")
            if not self.admin_username.strip() or len(self.admin_password.strip()) < 12 or self.admin_password == "replace-with-unique-secret":
                unsafe.append("ADMIN_PASSWORD (minimum 12 characters)")
            if self.reporter_token_secret == "replace-with-32-or-more-random-characters" or len(self.reporter_token_secret.strip()) < 32:
                unsafe.append("REPORTER_TOKEN_SECRET (minimum 32 characters)")
            if self.mongo_uri in {"", "mongodb://localhost:27017"}:
                unsafe.append("MONGO_URI")
            cloudinary_parts = all((self.cloudinary_cloud_name, self.cloudinary_api_key, self.cloudinary_api_secret))
            if not self.cloudinary_url and not cloudinary_parts:
                unsafe.append("CLOUDINARY_URL or separate Cloudinary credentials")
            if self.payment_provider != "stripe" or not self.stripe_secret_key:
                unsafe.append("PAYMENT_PROVIDER=stripe and STRIPE_SECRET_KEY")
            if not https_origin(self.public_base_url) or any(not https_origin(origin) for origin in self.cors_origins):
                unsafe.append("PUBLIC_BASE_URL and any CORS_ORIGINS must be explicit HTTPS origins")
            if unsafe:
                raise ValueError("Unsafe production configuration: " + ", ".join(unsafe))
        return self


def https_origin(value: str) -> bool:
    try:
        url = urlsplit(value)
        return bool(url.scheme == "https" and url.hostname and not url.username and not url.password
                    and url.path in {"", "/"} and not url.query and not url.fragment and "*" not in url.netloc)
    except ValueError:
        return False


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()


def project_root() -> Path:
    return Path(__file__).resolve().parents[3]


def upload_directory() -> Path:
    return Path(settings.upload_dir).expanduser().resolve() if settings.upload_dir else project_root() / "data" / "uploads"
