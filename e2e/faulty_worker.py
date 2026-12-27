"""Starts the real worker, but two seeds make its renderer slow or deadly. For run.py only."""

import os
import time

from usul_worker import job, service

SLOW_SEED = 1001
DEADLY_SEED = 1002

encode_beat = job.encode_beat


def faulty_encode_beat(beat, sampler):
    seed = beat.parameters.seed
    print(f"RENDER seed={seed}", flush=True)
    if seed == SLOW_SEED:
        time.sleep(5)
    if seed == DEADLY_SEED:
        os._exit(139)
    return encode_beat(beat, sampler)


job.encode_beat = faulty_encode_beat

if __name__ == "__main__":
    service.main()
