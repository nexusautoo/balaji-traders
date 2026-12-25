import os
from typing import List
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    PROJECT_NAME: str = "BALAJI TRADERS - WhatsApp Business Automation"
    PROJECT_VERSION: str = "2.0.0"
    API_V1_STR: str = "/api"

    # Security — MUST be set in .env for production
    SECRET_KEY: str = "CHANGE_ME_IN_PRODUCTION_balaji2026nexus"
    ENVIRONMENT: str = "development"
    ADMIN_DEFAULT_PASSWORD: str = "AdminPassword@2026"
    OWNER_DEFAULT_PASSWORD: str = "BalajiOwner@2026"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 480  # 8-hour short-lived session token

    # Database
    DATABASE_URL: str = "sqlite:///./balaji_traders.db"

    @field_validator("DATABASE_URL", mode="before")
    @classmethod
    def normalize_postgres_scheme(cls, value: str) -> str:
        # Cloud free tiers (Render/Heroku/Neon) often supply postgres:// which SQLAlchemy 2 rejects
        if isinstance(value, str) and value.startswith("postgres://"):
            return "postgresql://" + value[len("postgres://"):]
        return value

    # CORS — strict production origin + localhost only in development
    PRODUCTION_CORS_ORIGIN: str = "https://balaji-traders-one.vercel.app"
    BACKEND_CORS_ORIGINS: List[str] = [
        "https://balajitraderhyd.in",
        "https://www.balajitraderhyd.in",
        "https://balaji-traders-one.vercel.app",
        "http://localhost:5173",
        "http://localhost:3000",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:3000",
        "http://localhost:8000",
        "http://127.0.0.1:8000",
        "http://localhost",
    ]

    # WhatsApp Meta Cloud API
    # Set WHATSAPP_PROVIDER=meta and all WHATSAPP_* in .env to go live
    WHATSAPP_PROVIDER: str = "mock"
    WHATSAPP_API_TOKEN: str = "mock_token"
    WHATSAPP_PHONE_NUMBER_ID: str = "mock_phone_number_id"
    WHATSAPP_ACCOUNT_ID: str = "mock_waba_id"
    WHATSAPP_API_VERSION: str = "v21.0"
    WHATSAPP_WEBHOOK_VERIFY_TOKEN: str = "nexus_balaji_verify_token_2026"
    WHATSAPP_APP_SECRET: str = "mock_app_secret"

    # Commercial Defaults (Nexus Solutions rates)
    SETUP_FEE: float = 30000.0
    MONTHLY_FEE: float = 6000.0
    ONSITE_VISIT_RATE: float = 1500.0
    INCLUDED_MONTHLY_VISITS: int = 2
    INCLUDED_MONTHLY_CAMPAIGNS: int = 2

    # Automation Schedule
    MONDAY_EXECUTION_HOUR: int = 10
    MONDAY_EXECUTION_MINUTE: int = 0
    TIMEZONE: str = "Asia/Kolkata"
    DATA_STALENESS_THRESHOLD_DAYS: int = 7

    # Paths
    UPLOAD_DIR: str = "uploads/tally"
    BACKUP_DIR: str = "backups"

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        case_sensitive=True,
        extra="ignore",
    )

settings = Settings()
