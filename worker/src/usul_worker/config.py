"""Worker settings, read from environment variables and then from the repository .env file."""

from pathlib import Path

from pydantic import Field, SecretStr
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
    s3_bucket: str = "usul-artifacts"

    # The backend makes the queue with the same number. See docs/adr/0008.
    job_max_attempts: int = Field(default=5, ge=1)
    # Seconds. A job that takes longer hangs, so the process ends itself. A song of four minutes with its
    # stems takes a few minutes.
    worker_job_timeout: float = 900
    # Seconds to finish the current job after SIGTERM. Must be shorter than the container's grace period.
    worker_shutdown_grace: float = 25
    worker_metrics_host: str = "127.0.0.1"
    worker_metrics_port: int = 9100

    @property
    def s3_endpoint(self) -> str:
        return f"http://{self.s3_host}:{self.s3_port}"
