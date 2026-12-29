"""Prometheus metrics of the worker."""

from prometheus_client import Counter, Gauge, Histogram

CONNECTED = Gauge("usul_worker_connected", "1 while the worker consumes requests")
RENDER_SECONDS = Histogram(
    "usul_worker_render_seconds",
    "Rendering and encoding, by step: loop, song, stems",
    ["step"],
    buckets=(0.5, 1, 2.5, 5, 10, 20, 40, 60, 90, 120, 180, 300, 600),
)
JOBS = Counter("usul_worker_jobs", "Finished deliveries", ["outcome"])
