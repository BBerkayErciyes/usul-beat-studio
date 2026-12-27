from usul_worker.config import Settings


def test_settings_come_from_the_environment(monkeypatch):
    monkeypatch.setenv("RABBITMQ_USER", "user")
    monkeypatch.setenv("RABBITMQ_PASSWORD", "rabbit-secret")
    monkeypatch.setenv("S3_ACCESS_KEY", "key")
    monkeypatch.setenv("S3_SECRET_KEY", "s3-secret")
    monkeypatch.setenv("S3_PORT", "9999")

    settings = Settings(_env_file=None)

    assert settings.s3_endpoint == "http://127.0.0.1:9999"
    assert settings.rabbitmq_password.get_secret_value() == "rabbit-secret"
    assert "secret" not in repr(settings).replace("s3_secret_key", "")
