"""Prometheus metrics of the worker."""

from prometheus_client import Counter, Gauge, Histogram

CONNECTED = Gauge("usul_worker_connected", "1 while the worker consumes requests")
RENDER_SECONDS = Histogram(
    "usul_worker_render_seconds",
    "Rendering and encoding of one beat",
    buckets=(0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30),
)
JOBS = Counter("usul_worker_jobs", "Finished deliveries", ["outcome"])
