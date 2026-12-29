"""Starts the real worker, but some seeds make it slow or deadly, and many are quick fakes. For run.py."""

import hashlib
import os
import signal
import time

from prometheus_client import start_http_server

from usul_worker import service
from usul_worker.config import Settings
from usul_worker.song_job import SongFiles, make_song
from usul_worker.storage import S3Store

SLOW_SEED = 1001
DEADLY_SEED = 1002
# From here on nothing is rendered: a hundred real songs would take most of an hour.
QUICK_SEEDS = 2000


def faulty_make(request, style, stems_path):
    print(f"RENDER seed={request.seed}", flush=True)
    if request.seed == SLOW_SEED:
        time.sleep(5)
    if request.seed == DEADLY_SEED:
        os._exit(139)
    if request.seed < QUICK_SEEDS:
        return make_song(request, style, stems_path)
    content = hashlib.sha256(request.job_id.encode()).digest()
    stems_path.write_bytes(content)
    loop = None if request.length == "loop" else content
    return SongFiles(144, "F", content, content, loop, stems_path, b"{}\n")


if __name__ == "__main__":
    service.configure_logging()
    settings = Settings()
    worker = service.Service(settings, S3Store(settings), faulty_make)
    signal.signal(signal.SIGTERM, worker.stop)
    signal.signal(signal.SIGINT, worker.stop)
    # The healthcheck asks this server.
    start_http_server(settings.worker_metrics_port, settings.worker_metrics_host)
    worker.run()
