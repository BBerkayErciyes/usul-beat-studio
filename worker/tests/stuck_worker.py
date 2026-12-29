"""Starts the real worker with a renderer that never returns. For test_service.py only."""

import threading

from usul_worker import service
from usul_worker.config import Settings
from usul_worker.storage import S3Store


class Stuck:
    def loop(self, *_):
        threading.Event().wait()


if __name__ == "__main__":
    service.configure_logging()
    settings = Settings(_env_file=None)
    service.Service(settings, S3Store(settings), Stuck()).run()
