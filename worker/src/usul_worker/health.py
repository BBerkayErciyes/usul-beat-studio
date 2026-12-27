"""Container health check: the worker is healthy while it is connected to its queue."""

import sys
from urllib.request import urlopen

from usul_worker.config import Settings


def main() -> int:
    port = Settings().worker_metrics_port
    try:
        with urlopen(f"http://127.0.0.1:{port}/metrics", timeout=3) as response:
            return 0 if b"usul_worker_connected 1.0" in response.read() else 1
    except OSError:
        return 1


if __name__ == "__main__":
    sys.exit(main())
