"""Starts the real worker, but three seeds make its renderer slow, deadly or broken. For run.py only."""

import os
import time

from usul_worker import job, service

SLOW_SEED = 1001
DEADLY_SEED = 1002
BROKEN_SEED = 1003

encode_beat = job.encode_beat


def faulty_encode_beat(beat, sampler):
    seed = beat.parameters.seed
    print(f"RENDER seed={seed}", flush=True)
    if seed == SLOW_SEED:
        time.sleep(5)
    if seed == DEADLY_SEED:
        os._exit(139)
    if seed == BROKEN_SEED:
        raise ValueError("broken on purpose")
    return encode_beat(beat, sampler)


job.encode_beat = faulty_encode_beat

if __name__ == "__main__":
    service.main()
