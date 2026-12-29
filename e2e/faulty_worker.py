"""Starts the real worker, but some seeds make it slow or deadly, and many are quick fakes. For run.py."""

import hashlib
import os
import signal
import time

from prometheus_client import start_http_server

from usul_worker import service
from usul_worker.config import Settings
from usul_worker.song_job import SongFiles, SongMaker
from usul_worker.storage import S3Store
from usul_worker.team import Team

SLOW_SEED = 1001
DEADLY_SEED = 1002
# From here on nothing is rendered: a hundred real songs would take most of an hour.
QUICK_SEEDS = 2000


class FaultyMaker(SongMaker):
    def loop(self, request, style):
        print(f"RENDER seed={request.seed}", flush=True)
        if request.seed == SLOW_SEED:
            time.sleep(5)
        if request.seed == DEADLY_SEED:
            os._exit(139)
        return _content(request) if request.seed >= QUICK_SEEDS else super().loop(request, style)

    def song(self, request, style, loop):
        if request.seed < QUICK_SEEDS:
            return super().song(request, style, loop)
        content = _content(request)
        return SongFiles(144, "F", content, content, None if request.length == "loop" else loop, b"{}\n")


def _content(request) -> bytes:
    return hashlib.sha256(request.job_id.encode()).digest()


if __name__ == "__main__":
    service.configure_logging()
    settings = Settings()
    team = Team(settings.worker_pieces_dir, settings.worker_processes, settings.worker_pieces_mb * 1_000_000)
    worker = service.Service(settings, S3Store(settings), FaultyMaker(team), team.trim)
    signal.signal(signal.SIGTERM, worker.stop)
    signal.signal(signal.SIGINT, worker.stop)
    # The healthcheck asks this server.
    start_http_server(settings.worker_metrics_port, settings.worker_metrics_host)
    team.start()
    worker.run()
    team.close()
