"""Worker settings, read from environment variables and then from the repository .env file."""

from pathlib import Path

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=REPO_ROOT / ".env", extra="ignore")

    rabbitmq_host: str = "127.0.0.1"
    rabbitmq_port: int = 25672
    rabbitmq_user: str
    rabbitmq_password: SecretStr

    s3_host: str = "127.0.0.1"
    s3_port: int = 18333
    s3_access_key: str
    s3_secret_key: SecretStr

    @property
    def s3_endpoint(self) -> str:
        return f"http://{self.s3_host}:{self.s3_port}"
