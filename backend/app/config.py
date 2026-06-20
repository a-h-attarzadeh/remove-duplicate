import os

class Settings:
    """Application settings, reading from environment variables."""
    HOST_SCAN_DIR: str = os.getenv("HOST_SCAN_DIR", "/Users")
    CORS_ORIGINS: list[str] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "*"
    ]

settings = Settings()
