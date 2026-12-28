"""End to end test and failure cases with the real containers. Needs Docker and uv, no other packages.
The cases "studio" and "screenshots" also need Node.js and in web/: npm ci, npx playwright install chromium.

Usage: python e2e/run.py [--no-build] [--keep] CASE...

Every run has its own Compose project, ports and volumes, and removes them at the end. It never touches the
containers or the data of the normal project. See docs/design/phase-3-jobs.md for the results.
"""

import argparse
import hashlib
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
from base64 import b64encode
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import UUID, uuid4, uuid5

ROOT = Path(__file__).resolve().parents[1]
SLOW_SEED, DEADLY_SEED = 1001, 1002  # See faulty_worker.py.
MAX_ATTEMPTS = 5


class Stack:
    def __init__(self) -> None:
        self.project = f"usul-e2e-{uuid4().hex[:8]}"
        names = (
            "POSTGRES_PORT",
            "RABBITMQ_PORT",
            "RABBITMQ_MANAGEMENT_PORT",
            "S3_PORT",
            "BACKEND_PORT",
            "WEB_PORT",
        )
        self.ports = dict(zip(names, free_ports(len(names)), strict=True))
        self.api = f"http://127.0.0.1:{self.ports['BACKEND_PORT']}/api/v1"
        settings = {"JOB_RETRY_MIN": "2s", "JOB_RETRY_MAX": "8s", "JOB_MAX_ATTEMPTS": str(MAX_ATTEMPTS)}
        settings["JOB_MAX_ACTIVE"] = "100"
        self.env = os.environ | {name: str(port) for name, port in self.ports.items()} | settings

    def compose(self, *arguments: str, check: bool = True) -> str:
        # .env.example, so that a local .env has no influence.
        files = ["--env-file", ".env.example", "-f", "docker-compose.yml", "-f", "e2e/docker-compose.yml"]
        command = ["docker", "compose", "-p", self.project, *files, "--profile", "app", *arguments]
        result = subprocess.run(command, cwd=ROOT, env=self.env, capture_output=True, encoding="utf-8")
        if check and result.returncode:
            raise RuntimeError(f"{' '.join(arguments)}: {result.stdout[-2000:]}{result.stderr[-4000:]}")
        return result.stdout

    def sql(self, query: str) -> str:
        return self.compose(
            "exec", "-T", "postgres", "psql", "-U", "usul", "-d", "usul", "-Atc", query
        ).strip()

    def worker_log(self, job_id: str) -> list[str]:
        lines = self.compose("logs", "--no-log-prefix", "worker").splitlines()
        return [line for line in lines if f"[job={job_id}]" in line]

    def queue_length(self, queue: str) -> int:
        output = self.compose(
            "exec", "-T", "rabbitmq", "rabbitmqctl", "-q", "list_queues", "name", "messages"
        )
        return int(dict(line.split("\t") for line in output.splitlines() if "\t" in line)[queue])

    def request(self, path: str, body: dict | None = None, headers: dict | None = None):
        data = None if body is None else json.dumps(body).encode()
        request = Request(self.api + path, data, {"Content-Type": "application/json"} | (headers or {}))
        with urlopen(request, timeout=60) as response:
            return response.status, response.headers, response.read()

    def create(self, seed: int | None = 1, **changes) -> dict:
        body = {"usulId": "roman-9-8-2223", "tempo": {"bpm": 110, "unit": "quarter"}} | changes
        if seed is not None:
            body["seed"] = seed
        status, headers, content = self.request("/jobs", body)
        job = json.loads(content)
        expect(
            status == 202 and headers["Location"].endswith(f"/api/v1/jobs/{job['id']}"), "202 with Location"
        )
        return job

    def job(self, job_id: str) -> dict:
        return json.loads(self.request(f"/jobs/{job_id}")[2])

    def publish(self, job_id: str, routing_key: str, body: str) -> None:
        """Sends a message to the worker past the outbox."""
        message = {
            "properties": {"delivery_mode": 2, "correlation_id": job_id},
            "routing_key": routing_key,
            "payload": body,
            "payload_encoding": "string",
        }
        login = b64encode(b"usul:usul-local-dev").decode()  # From .env.example.
        request = Request(
            f"http://127.0.0.1:{self.ports['RABBITMQ_MANAGEMENT_PORT']}"
            "/api/exchanges/%2F/usul.messages/publish",
            json.dumps(message).encode(),
            {"Content-Type": "application/json", "Authorization": f"Basic {login}"},
        )
        with urlopen(request, timeout=10) as response:
            expect(json.loads(response.read())["routed"], f"{routing_key} is in the queue")

    def follow(self, job_id: str, timeout: float = 90) -> list[dict]:
        """Reads the event stream until the server closes it."""
        events = []
        deadline = time.monotonic() + timeout
        with urlopen(f"{self.api}/jobs/{job_id}/events", timeout=30) as response:
            for line in response:
                if line.startswith(b"data:"):
                    events.append(json.loads(line[5:]))
                expect(time.monotonic() < deadline, f"{job_id} ends within {timeout} s")
        return events


def free_ports(count: int) -> list[int]:
    sockets = [socket.create_server(("127.0.0.1", 0)) for _ in range(count)]
    ports = [each.getsockname()[1] for each in sockets]
    for each in sockets:
        each.close()
    return ports


def expect(condition: bool, what: str) -> None:
    if not condition:
        raise AssertionError(what)


def wait_until(condition, what: str, timeout: float = 40) -> None:
    deadline = time.monotonic() + timeout
    while not condition():
        expect(time.monotonic() < deadline, f"{what} within {timeout} s")
        time.sleep(0.2)


def states(events: list[dict]) -> list[str]:
    return [f"{event['state']}/{event['attempt']}" for event in events]


def handled_once(stack: Stack, job_id: str, event: str) -> bool:
    return stack.sql(f"SELECT count(*) FROM inbox WHERE message_id = '{uuid5(UUID(job_id), event)}'") == "1"


def run_command_line(job: dict, directory: str) -> bytes:
    """The MIDI of this job from the command line. One directory can serve many calls."""
    uv = ["uv"] if subprocess.run("uv --version", shell=True, capture_output=True).returncode == 0 else None
    command = [*(uv or [sys.executable, "-m", "uv"]), "run", "--locked", "--no-dev", "usul-beat", "generate"]
    command += [
        "--usul",
        job["usulId"],
        "--tempo",
        str(job["tempo"]["bpm"]),
        "--tempo-unit",
        job["tempo"]["unit"],
    ]
    for name in ("density", "variation", "groove", "seed"):
        command += [f"--{name}", str(job[name])]
    if job.get("drums", {}).get("source") == "learned":
        command += ["--drums", "learned", "--drum-style", job["drums"]["style"]]
    command += ["--out", directory, "--name", "beat"]
    # An own environment, so that the developer's one keeps its packages.
    env = os.environ | {"UV_PROJECT_ENVIRONMENT": str(Path(directory, "venv"))}
    subprocess.run(command, cwd=ROOT / "worker", env=env, check=True, capture_output=True)
    return Path(directory, "beat.mid").read_bytes()


def happy(stack: Stack) -> str:
    """POST, SSE until COMPLETED, downloads, and the same MIDI from the command line."""
    usuls = json.loads(stack.request("/usuls")[2])
    expect(all(usul["verifiedByMusician"] is False for usul in usuls), "the review status is visible")
    requests = [
        {"seed": 42, "density": 0.7},
        {"seed": None, "tempo": {"bpm": 221, "unit": "eighth"}},
    ]
    for request in requests:
        job = stack.create(**request)
        events = stack.follow(job["id"])
        expect(events[-1]["state"] == "COMPLETED", f"job is completed, not {states(events)}")
        versions = [event["version"] for event in events]
        expect(versions == sorted(set(versions)), "events arrive in order")

        files = {}
        for artifact in events[-1]["artifacts"]:
            _status, headers, content = stack.request(f"/jobs/{job['id']}/artifacts/{artifact['type']}")
            expect(headers["Content-Type"] == artifact["contentType"], "content type")
            expect("attachment" in headers["Content-Disposition"], "file name")
            if "sha256" in artifact:
                expect(hashlib.sha256(content).hexdigest() == artifact["sha256"], "checksum")
                expect(len(content) == artifact["sizeBytes"], "size")
            files[artifact["type"]] = content
        expect(files["midi"][:4] == b"MThd" and files["wav"][:4] == b"RIFF", "file formats")
        expect(json.loads(files["metadata"])["parameters"]["seed"] == job["seed"], "metadata has the seed")
        status, _headers, part = stack.request(
            f"/jobs/{job['id']}/artifacts/wav", headers={"Range": "bytes=100-199"}
        )
        expect(status == 206 and part == files["wav"][100:200], "range request")
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as directory:
            expect(run_command_line(events[-1], directory) == files["midi"], "same MIDI as the command line")
    return f"{len(requests)} jobs, MIDI equal to the command line"


def learned_drums(stack: Stack) -> str:
    """50 beats with learned drums: the worker and the command line of this computer give the same MIDI."""
    styles = next(
        usul["drumStyles"]
        for usul in json.loads(stack.request("/usuls")[2])
        if usul["id"] == "darbuka-4-4-maqsum"
    )
    jobs = []
    for index in range(50):
        jobs.append(
            stack.create(
                (index * 85_899_345) % 2**32,
                usulId="darbuka-4-4-maqsum",
                tempo={"bpm": 60 + index * 2, "unit": "quarter"},
                density=index % 11 / 10,
                variation=index % 7 / 6,
                groove=index % 5 / 4,
                drums={"source": "learned", "style": styles[index % len(styles)]},
            )
        )
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as directory:
        for job in jobs:
            done = stack.follow(job["id"], 600)[-1]
            expect(done["state"] == "COMPLETED", f"job is completed, not {done}")
            midi = stack.request(f"/jobs/{job['id']}/artifacts/midi")[2]
            expect(run_command_line(done, directory) == midi, f"same MIDI as the command line, {done}")
        metadata = json.loads(stack.request(f"/jobs/{job['id']}/artifacts/metadata")[2])
        expect(metadata["drums"] == done["drums"], f"drums in beat.json, {metadata['drums']}")
    saved = json.loads(stack.request(f"/jobs/{job['id']}/edits", edit_of(stack, done))[2])
    after = stack.follow(saved["id"])[-1]
    expect(after["drums"] == done["drums"], "an edit keeps the drums")
    for one, other in zip(done["artifacts"][:2], after["artifacts"][:2], strict=True):
        expect(one["sha256"] == other["sha256"], f"same {one['type']} as the original")
    return f"{len(jobs)} beats in {len(styles)} styles, MIDI equal to the command line"


def broker_down(stack: Stack) -> str:
    """a) RabbitMQ is down during POST."""
    stack.compose("stop", "rabbitmq")
    job = stack.create()
    time.sleep(3)
    expect(stack.job(job["id"])["state"] == "QUEUED", "job waits")
    unsent = f"SELECT count(*) FROM outbox WHERE job_id = '{job['id']}' AND sent_at IS NULL"
    expect(stack.sql(unsent) == "1", "request waits in the outbox")
    stack.compose("start", "rabbitmq")
    started = time.monotonic()
    events = stack.follow(job["id"])
    expect(events[-1]["state"] == "COMPLETED", f"job is completed, not {states(events)}")
    expect(stack.sql(unsent) == "0", "outbox is empty")
    return f"202 while down, {states(events)}, {time.monotonic() - started:.0f} s after the restart began"


KILL_WORKER = """
import os, pathlib, signal
for path in pathlib.Path("/proc").glob("[0-9]*/cmdline"):
    if b"faulty_worker" in path.read_bytes() and path.parent.name != "1":
        os.kill(int(path.parent.name), signal.SIGKILL)
"""


def worker_killed(stack: Stack) -> str:
    """b) The worker is killed while rendering."""
    job = stack.create(SLOW_SEED)
    wait_until(lambda: stack.job(job["id"])["state"] == "RENDERING", "job is rendering")
    stack.compose("exec", "-T", "worker", "python", "-c", KILL_WORKER, check=False)
    events = stack.follow(job["id"])
    expect(events[-1]["state"] == "COMPLETED", f"job is completed, not {states(events)}")
    expect(events[-1]["attempt"] == 2, f"second attempt, not {states(events)}")
    expect(states(events).count("COMPLETED/2") == 1, "completed once")
    expect(handled_once(stack, job["id"], "completed"), "one completed event")
    return f"{states(events)}, one completed event"


def duplicate(stack: Stack) -> str:
    """c) The same request message is delivered twice."""
    job = stack.create(7)
    before = stack.follow(job["id"])[-1]
    body = stack.sql(f"SELECT body FROM outbox WHERE job_id = '{job['id']}'")
    modified = stack.request(f"/jobs/{job['id']}/artifacts/wav")[1]["Last-Modified"]
    stack.publish(job["id"], "beat.job.requested.v4", body)

    def done() -> int:
        return sum("Done: completed" in line for line in stack.worker_log(job["id"]))

    wait_until(lambda: done() == 2, "both deliveries are handled")
    wait_until(lambda: stack.queue_length("usul.backend.events") == 0, "events are handled")
    renders = stack.compose("logs", "--no-log-prefix", "worker").count("RENDER seed=7\n")
    expect(renders == 1, f"rendered once, not {renders} times")
    expect(stack.job(job["id"]) == before, "job did not change")
    expect(handled_once(stack, job["id"], "completed"), "one completed event")
    expect(stack.request(f"/jobs/{job['id']}/artifacts/wav")[1]["Last-Modified"] == modified, "same file")
    return "2 deliveries, 1 render, 1 completed event, job unchanged"


def edit(stack: Stack) -> str:
    """An edited beat: the same files without a change, and the guarantees of every job."""
    results = []
    for changes in ({"seed": 5}, {"usulId": "darbuka-4-4-maqsum", "tempo": {"bpm": 95, "unit": "quarter"}}):
        parent = stack.follow(stack.create(**changes)["id"])[-1]
        body = edit_of(stack, parent)
        path, key = f"/jobs/{parent['id']}/edits", {"Idempotency-Key": str(uuid4())}
        child = json.loads(stack.request(path, body, key)[2])
        again = json.loads(stack.request(path, body, key)[2])
        expect(child["id"] == again["id"] and child["parentId"] == parent["id"], "one new job with a parent")
        events = stack.follow(child["id"])
        expect(events[-1]["state"] == "COMPLETED", f"job is completed, not {states(events)}")
        expect(not any(event["state"] == "GENERATING" for event in events), "nothing is generated")
        for before, after in zip(parent["artifacts"][:2], events[-1]["artifacts"][:2], strict=True):
            expect(before["sha256"] == after["sha256"], f"same {before['type']} as the original")
        expect(stack.job(parent["id"]) == parent, "the original did not change")
        results.append(len(body["events"]))

    metadata = json.loads(stack.request(f"/jobs/{child['id']}/artifacts/metadata")[2])
    kit = f"/kits/{metadata['kit']['sha256']}"
    description = json.loads(stack.request(f"{kit}/kit.json")[2])
    _status, headers, sounds = stack.request(f"{kit}/kit.wav")
    expect(description["sha256"] == metadata["kit"]["sha256"] and sounds[:4] == b"RIFF", "kit of the beat")
    expect("immutable" in headers["Cache-Control"], "the browser may keep the kit")

    slow = stack.follow(stack.create(SLOW_SEED)["id"])[-1]
    child = json.loads(stack.request(f"/jobs/{slow['id']}/edits", edit_of(stack, slow))[2])
    wait_until(lambda: stack.job(child["id"])["state"] == "RENDERING", "edit is rendering")
    stack.compose("exec", "-T", "worker", "python", "-c", KILL_WORKER, check=False)
    events = stack.follow(child["id"])
    expect(states(events)[-1] == "COMPLETED/2", f"second attempt, not {states(events)}")
    expect(handled_once(stack, child["id"], "completed"), "one completed event")
    return f"{results} events saved unchanged give equal files, killed render: {states(events)}"


def edit_of(stack: Stack, job: dict) -> dict:
    """The request that saves this beat without a change."""
    metadata = json.loads(stack.request(f"/jobs/{job['id']}/artifacts/metadata")[2])
    names = {"gridTick": "grid_tick"} | {name: name for name in ("offset", "stroke", "role", "velocity")}
    return {
        "events": [{name: event[key] for name, key in names.items()} for event in metadata["events"]],
        "mix": {"darbukaSemitones": 0, "strokes": []},
    }


def kits(stack: Stack) -> str:
    """Every kit, the mix preset, and a beat that was requested before there was a choice."""
    listed = json.loads(stack.request("/kits")[2])
    default, preset = listed["defaultKit"], listed["defaultPreset"]["id"]
    trap = {"usulId": "darbuka-4-4-maqsum", "tempo": {"bpm": 95, "unit": "quarter"}}
    offered = [kit for kit in listed["kits"] if kit["offered"]]
    for kit in offered:
        for changes, wanted in (({}, None), (trap, preset if kit["presets"] else None)):
            job = stack.follow(stack.create(9, kit=kit["id"], **changes)["id"])[-1]
            expect((job["kit"], job.get("mixPreset")) == (kit["id"], wanted), f"sound of {job['id']}")
            metadata = json.loads(stack.request(f"/jobs/{job['id']}/artifacts/metadata")[2])
            expect(metadata["kit"]["name"] == kit["id"], "kit in beat.json")
            expect(metadata["kit"]["sha256"] == kit["sha256"], "the listed kit is the one that was used")
            expect((metadata["preset"] or {}).get("id") == wanted, "preset in beat.json")
    expect(stack.job(stack.create(9)["id"])["kit"] == default, "default kit")

    # What a backend from before the kits has sent, for a job that the migration has filled in.
    job = stack.create(9, **trap)
    expect(stack.follow(job["id"])[-1]["state"] == "COMPLETED", "job is completed")
    old = str(uuid4())
    columns = (
        "usul_id, tempo_bpm, tempo_unit, density, variation, groove, seed, model_version, request_hash, "
        "created_at, updated_at"
    )
    stack.sql(
        f"INSERT INTO job (id, state, kit, {columns}) "
        f"SELECT '{old}', 'QUEUED', 'synth-basic', {columns} FROM job WHERE id = '{job['id']}'"
    )
    body = json.loads(stack.sql(f"SELECT body FROM outbox WHERE job_id = '{job['id']}'"))
    del body["payload"]["kit"], body["payload"]["mixPreset"], body["payload"]["drums"]
    body |= {"jobId": old, "messageId": str(uuid4()), "type": "beat.job.requested.v2"}
    stack.publish(old, "beat.job.requested.v2", json.dumps(body))
    before = stack.follow(old)[-1]
    expect(before["state"] == "COMPLETED", f"old request is completed, not {before}")
    expect(before["kit"] == "synth-basic" and "mixPreset" not in before, "old beat keeps its sound")
    saved = json.loads(stack.request(f"/jobs/{old}/edits", edit_of(stack, before))[2])
    after = stack.follow(saved["id"])[-1]
    for one, other in zip(before["artifacts"][:2], after["artifacts"][:2], strict=True):
        expect(one["sha256"] == other["sha256"], f"same {one['type']} as the old beat")
    return f"{len(offered)} kits, preset {preset} only with trap drums, an old request gives the old sound"


def storage_down(stack: Stack) -> str:
    """d) SeaweedFS is down for a while."""
    stack.compose("stop", "seaweedfs")
    job = stack.create()

    def failures() -> int:
        return sum("WARNING" in line and "STORAGE_FAILED" in line for line in stack.worker_log(job["id"]))

    wait_until(lambda: failures() >= 2, "two failed attempts")
    stack.compose("start", "seaweedfs")
    events = stack.follow(job["id"])
    expect(events[-1]["state"] == "COMPLETED", f"job is completed, not {states(events)}")
    expect(events[-1]["attempt"] > 2, f"later attempt, not {states(events)}")
    return f"{failures()} failed attempts, then {states(events)}"


def poison(stack: Stack) -> str:
    """e) A message that always crashes the worker."""
    job = stack.create(DEADLY_SEED)
    events = stack.follow(job["id"], 120)
    expect(events[-1]["state"] == "FAILED", f"job is failed, not {states(events)}")
    expect(events[-1]["error"]["code"] == "WORKER_CRASHED", f"reason code, not {events[-1]['error']}")
    renders = stack.compose("logs", "--no-log-prefix", "worker").count(f"RENDER seed={DEADLY_SEED}\n")
    expect(renders == MAX_ATTEMPTS, f"{MAX_ATTEMPTS} crashes, not {renders}")
    letter = stack.sql(f"SELECT queue, reason FROM dead_letter WHERE job_id = '{job['id']}'")
    expect(letter == "usul.worker.requests|delivery_limit", f"dead letter, not {letter}")
    after = stack.follow(stack.create(3)["id"])
    expect(after[-1]["state"] == "COMPLETED", "the next job works")
    last = f"{states(events)[-1]} {events[-1]['error']['code']}"
    return f"{renders} crashes, dead letter ({letter}), {last}, next job completed"


def hundred_jobs(stack: Stack) -> str:
    """The exit criterion of phase 3: no lost job and no duplicate while the worker is killed."""
    jobs = [stack.create(seed)["id"] for seed in range(2000, 2100)]
    ids = ", ".join(f"'{job}'" for job in jobs)
    finished = f"SELECT count(*) FROM job WHERE state IN ('COMPLETED', 'FAILED') AND id IN ({ids})"
    kills, done_at_kill = 0, 0
    deadline = time.monotonic() + 240
    while (done := int(stack.sql(finished))) < len(jobs):
        expect(time.monotonic() < deadline, f"all jobs end, {done} did")
        # Only after some more jobs are done. A worker that is still starting has no job to lose.
        if kills < 5 and done >= done_at_kill + 10:
            stack.compose("exec", "-T", "worker", "python", "-c", KILL_WORKER, check=False)
            kills, done_at_kill = kills + 1, done
        time.sleep(0.3)
    retried = int(stack.sql(f"SELECT count(*) FROM job WHERE attempt > 1 AND id IN ({ids})"))
    completed = int(stack.sql(f"SELECT count(*) FROM job WHERE state = 'COMPLETED' AND id IN ({ids})"))
    expect(completed == len(jobs), f"all jobs are completed, {completed} are")
    expect(kills > 0 and retried > 0, f"kills hit a running job, {kills} kills and {retried} retries")
    events = ", ".join(f"'{uuid5(UUID(job), 'completed')}'" for job in jobs)
    expect(
        stack.sql(f"SELECT count(*) FROM inbox WHERE message_id IN ({events})") == str(len(jobs)),
        "one completed event per job",
    )
    for job_id in jobs:
        for artifact in stack.job(job_id)["artifacts"][:2]:
            content = stack.request(f"/jobs/{job_id}/artifacts/{artifact['type']}")[2]
            expect(hashlib.sha256(content).hexdigest() == artifact["sha256"], f"files of {job_id} are intact")
    return (
        f"{completed} completed, {kills} kills, {retried} jobs with a second attempt, all checksums correct"
    )


def playwright(stack: Stack, project: str) -> str:
    """Runs the browser tests in web/. They get the addresses and the backend container to stop and start."""
    env = os.environ | {
        "STUDIO_URL": f"http://127.0.0.1:{stack.ports['WEB_PORT']}",
        "BACKEND_CONTAINER": stack.compose("ps", "-q", "backend").strip(),
    }
    # npx is a script on Windows, so it needs a shell there.
    command = f"npx playwright test --project={project}"
    result = subprocess.run(
        command, cwd=ROOT / "web", env=env, shell=True, capture_output=True, encoding="utf-8"
    )
    expect(result.returncode == 0, f"browser tests\n{result.stdout[-6000:]}{result.stderr[-2000:]}")
    return next((line.strip() for line in result.stdout.splitlines() if " passed" in line), "passed")


def studio(stack: Stack) -> str:
    """The web studio in a real browser."""
    return playwright(stack, "studio")


def screenshots(stack: Stack) -> str:
    """Writes docs/screenshots. Not a test, so it only runs when it is named."""
    return playwright(stack, "screenshots")


CASES = {
    "happy": happy,
    "learned-drums": learned_drums,
    "broker-down": broker_down,
    "worker-killed": worker_killed,
    "duplicate": duplicate,
    "edit": edit,
    "kits": kits,
    "storage-down": storage_down,
    "poison": poison,
    "hundred-jobs": hundred_jobs,
    "studio": studio,
    "screenshots": screenshots,
}
DEFAULT_CASES = [name for name in CASES if name != "screenshots"]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "cases", nargs="*", metavar="CASE", help=f"default: all of {', '.join(DEFAULT_CASES)}"
    )
    parser.add_argument("--no-build", action="store_true", help="use the images that exist already")
    parser.add_argument("--keep", action="store_true", help="do not remove the containers")
    options = parser.parse_args()
    if unknown := set(options.cases) - set(CASES):
        parser.error(f"unknown case: {', '.join(unknown)}")

    # A Windows console cannot print every character of a test report.
    sys.stdout.reconfigure(errors="replace")
    stack = Stack()
    failed = False
    try:
        started = time.monotonic()
        stack.compose("up", "-d", "--wait", *([] if options.no_build else ["--build"]))
        print(f"ok    start          {time.monotonic() - started:4.0f} s  {stack.project}", flush=True)
        for name in options.cases or DEFAULT_CASES:
            started = time.monotonic()
            try:
                result = CASES[name](stack)
            except (AssertionError, RuntimeError, OSError) as error:
                failed = True
                detail = error.read().decode() if isinstance(error, HTTPError) else ""
                result = f"{type(error).__name__}: {error} {detail}"
            mark = "FAIL " if failed else "ok   "
            print(f"{mark} {name:14} {time.monotonic() - started:4.0f} s  {result}", flush=True)
            if failed:
                break
    except RuntimeError as error:
        failed = True
        print(f"FAIL  start: {error}")
    finally:
        if failed:
            print(stack.compose("ps", "-a", check=False))
            print(stack.compose("logs", "--tail", "80", "backend", "worker", check=False))
        if not options.keep:
            stack.compose("down", "-v", "--timeout", "30", check=False)
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
