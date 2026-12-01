from pydantic_settings import BaseSettings, SettingsConfigDict
from typing import List


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    DATABASE_URL: str = "postgresql://tradeflow:tradeflow@localhost:5432/tradeflow"
    SECRET_KEY: str = "dev-secret-key-change-in-production-tradeflow-2026"
    SESSION_COOKIE_NAME: str = "tradeflow_session"
    CSRF_COOKIE_NAME: str = "tradeflow_csrf"
    SESSION_EXPIRE_HOURS: int = 24
    ORDER_EXPIRY_MINUTES: int = 5
    RULE_EVAL_INTERVAL_SECONDS: int = 30

    CORS_ORIGINS: str = "http://localhost:5173,http://localhost:3000"
    ENABLE_YFINANCE: bool = True
    MARKET_DATA_PROVIDER: str = "yfinance"
    UPSTOX_ACCESS_TOKEN: str = ""
    UPSTOX_API_BASE_URL: str = "https://api.upstox.com/v2"

    ANTHROPIC_API_KEY: str = ""
    ANTHROPIC_MODEL: str = "claude-sonnet-4-5"
    POLLINATIONS_API_KEY: str = ""
    POLLINATIONS_MODEL: str = "openai"
    POLLINATIONS_BASE_URL: str = "https://text.pollinations.ai/openai"
    SARVAM_API_KEY: str = ""
    SARVAM_TTS_MODEL: str = "bulbul:v4-flash"
    SARVAM_TTS_SPEAKER: str = "shubh_enhi_ads"
    NIVESH_TRANSCRIBE_URL: str = "https://marmikjain5--tradeflow-nivesh-niveshservice-transcribe.us-east.modal.run"
    MODAL_PROXY_TOKEN_ID: str = ""
    MODAL_PROXY_TOKEN_SECRET: str = ""
    NIVESH_TRANSCRIBE_TIMEOUT_SECONDS: int = 120

    @property
    def cors_origins_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]


settings = Settings()
