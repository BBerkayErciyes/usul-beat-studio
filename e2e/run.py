"""End to end test and failure cases with the real containers. Needs Docker and uv, no other packages.
The cases "studio" and "screenshots" also need Node.js and in web/: npm ci, npx playwright install chromium.

Usage: python e2e/run.py [--no-build] [--keep] CASE...

Every run has its own Compose project, ports and volumes, and removes them at the end. It never touches the
containers or the data of the normal project. See docs/design/phase-3-jobs.md for the results.
"""

import argparse
import hashlib
import io
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import zipfile
from base64 import b64encode
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import UUID, uuid4, uuid5

ROOT = Path(__file__).resolve().parents[1]
SLOW_SEED, DEADLY_SEED, QUICK_SEEDS = 1001, 1002, 2000  # See faulty_worker.py.
REQUESTED = "beat.job.requested.v6"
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
        # Everybody may write into it, because the container has a user of its own.
        self.saved = Path(tempfile.mkdtemp(prefix="usul-e2e-saved-"))
        self.saved.chmod(0o777)
        settings["SAVED_DIR"] = self.saved.as_posix()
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

    def request(
        self, path: str, body: dict | None = None, headers: dict | None = None, method: str | None = None
    ):
        data = None if body is None else json.dumps(body).encode()
        request = Request(
            self.api + path, data, {"Content-Type": "application/json"} | (headers or {}), method=method
        )
        with urlopen(request, timeout=60) as response:
            return response.status, response.headers, response.read()

    def create(self, seed: int | None = 1, **changes) -> dict:
        body = {"styleId": "dark-atmos-draft", "length": "loop"} | changes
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

    def follow(self, job_id: str, timeout: float = 400) -> list[dict]:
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


def midi_of_this_computer(job: dict) -> str:
    """The checksum of the MIDI file that the worker's code gives outside the container."""
    program = (
        "import hashlib, json, sys\n"
        "from usul_worker.beat.arrange import compose\n"
        "from usul_worker.beat.choice import with_choices\n"
        "from usul_worker.song_job import KEYS\n"
        "from usul_worker.song_midi import write_midi\n"
        "from usul_worker.style_file import load_style\n"
        "job = json.loads(sys.argv[1])\n"
        "style = load_style(job['styleId'])\n"
        "song = compose(style, job['seed'], job['length'], bpm=job['bpm'], tonic=KEYS.index(job['key']))\n"
        "song = with_choices(song, style, job['layers'])\n"
        "print(hashlib.sha256(write_midi(song.flat())).hexdigest())\n"
    )
    uv = ["uv"] if subprocess.run("uv --version", shell=True, capture_output=True).returncode == 0 else None
    command = [*(uv or [sys.executable, "-m", "uv"]), "run", "--locked", "--no-dev", "python", "-c"]
    # An own environment, so that the developer's one keeps its packages.
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as directory:
        env = os.environ | {"UV_PROJECT_ENVIRONMENT": str(Path(directory, "venv"))}
        result = subprocess.run(
            [*command, program, json.dumps(job)],
            cwd=ROOT / "worker",
            env=env,
            check=True,
            capture_output=True,
            encoding="utf-8",
        )
    return result.stdout.strip()


def happy(stack: Stack) -> str:
    """POST, SSE until COMPLETED, downloads, and the same MIDI from the code outside the container."""
    styles = [style["id"] for style in json.loads(stack.request("/styles")[2])]
    expect(len(styles) == 7, f"seven styles, not {styles}")
    requests = [
        {"seed": 42, "bpm": 144, "key": "F#"},
        # Tempo and key left to the seed. A seed below QUICK_SEEDS, so that it is rendered.
        {"seed": 7, "styleId": "hard-weight-draft", "length": "2min"},
        # One layer changed, one off. Everything else is there already.
        {
            "seed": 7,
            "styleId": "hard-weight-draft",
            "length": "2min",
            "layers": {"kick": "kick-boom", "pad": "off"},
        },
    ]
    before, seconds = None, []
    for request in requests:
        started = time.monotonic()
        job = stack.create(**request)
        events = stack.follow(job["id"])
        seconds.append(time.monotonic() - started)
        expect(events[-1]["state"] == "COMPLETED", f"job is completed, not {states(events)}")
        versions = [event["version"] for event in events]
        expect(versions == sorted(set(versions)), "events arrive in order")

        song = job["length"] != "loop"
        early = [event for event in events if event["state"] == "RENDERING" and event["artifacts"]]
        expect(bool(early) == song, "the loop of a song can be heard while it is rendered")
        stack.request(f"/jobs/{job['id']}/stems", method="POST")
        wait_until(lambda job=job: stack.job(job["id"])["stems"] == "READY", "stems", 180)

        done = stack.job(job["id"])
        files = {}
        for artifact in done["artifacts"]:
            _status, headers, content = stack.request(f"/jobs/{job['id']}/artifacts/{artifact['type']}")
            expect(headers["Content-Type"] == artifact["contentType"], "content type")
            expect("attachment" in headers["Content-Disposition"], "file name")
            if "sha256" in artifact:
                expect(hashlib.sha256(content).hexdigest() == artifact["sha256"], "checksum")
                expect(len(content) == artifact["sizeBytes"], "size")
            files[artifact["type"]] = content
        wanted = {"midi", "wav", "stems", "metadata"} | ({"loop"} if song else set())
        expect(set(files) == wanted, f"files {sorted(files)}")
        expect(files["midi"][:4] == b"MThd" and files["wav"][:4] == b"RIFF", "file formats")
        metadata = json.loads(files["metadata"])
        made = (metadata["seed"], metadata["bpm"], metadata["key"])
        expect(made == (job["seed"], done["bpm"], done["key"]), "beat.json")
        with zipfile.ZipFile(io.BytesIO(files["stems"])) as stems:
            expect(len(stems.namelist()) > 3, f"stems {stems.namelist()}")
        status, _headers, part = stack.request(
            f"/jobs/{job['id']}/artifacts/wav", headers={"Range": "bytes=100-199"}
        )
        expect(status == 206 and part == files["wav"][100:200], "range request")
        midi = hashlib.sha256(files["midi"]).hexdigest()
        expect(midi_of_this_computer(done) == midi, "same MIDI outside the container")
        if before:
            wait_until(lambda before=before: stack.job(before)["filesDeleted"], "the song before is deleted")
        before = job["id"]
    times = ", ".join(f"{each:.0f} s" for each in seconds)
    return (
        f"{len(requests)} jobs ({times}), MIDI equal outside the container, {save_and_delete(stack, before)}"
    )


def save_and_delete(stack: Stack, job_id: str) -> str:
    """A saved song outlives the next one, as files of this computer, until it is deleted."""
    wav = stack.request(f"/jobs/{job_id}/artifacts/wav")[2]
    expect(stack.request(f"/jobs/{job_id}/save", method="POST")[0] == 204, "saved")
    stack.follow(stack.create(QUICK_SEEDS)["id"])
    wait_until(lambda: stack.job(job_id)["filesDeleted"], "the files of the job are deleted")
    [song] = json.loads(stack.request("/saved-songs")[2])
    folder = stack.saved / song["id"]
    names = {path.name for path in folder.iterdir()}
    expect(names == {"song.wav", "loop.wav", "song.mid", "recipe.json"}, f"files {names}")
    expect((folder / "song.wav").read_bytes() == wav, "the same sound")
    stack.request(f"/saved-songs/{song['id']}", method="DELETE")
    expect(not folder.exists() and stack.request("/saved-songs")[2] == b"[]", "deleted")
    return "saved, kept and deleted"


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
    stack.publish(job["id"], REQUESTED, body)

    def done() -> int:
        return sum(
            line.endswith(": completed") and "Done after" in line for line in stack.worker_log(job["id"])
        )

    wait_until(lambda: done() == 2, "both deliveries are handled")
    wait_until(lambda: stack.queue_length("usul.backend.events") == 0, "events are handled")
    renders = stack.compose("logs", "--no-log-prefix", "worker").count("RENDER seed=7\n")
    expect(renders == 1, f"rendered once, not {renders} times")
    expect(stack.job(job["id"]) == before, "job did not change")
    expect(handled_once(stack, job["id"], "completed"), "one completed event")
    expect(stack.request(f"/jobs/{job['id']}/artifacts/wav")[1]["Last-Modified"] == modified, "same file")
    return "2 deliveries, 1 render, 1 completed event, job unchanged"


def storage_down(stack: Stack) -> str:
    """d) SeaweedFS is down for a while."""
    stack.compose("stop", "seaweedfs")
    job = stack.create()

    def failures() -> int:
        return sum("WARNING" in line and "STORAGE_FAILED" in line for line in stack.worker_log(job["id"]))

    wait_until(lambda: failures() >= 2, "two failed attempts", 180)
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
    jobs = [stack.create(seed)["id"] for seed in range(QUICK_SEEDS, QUICK_SEEDS + 100)]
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
    left = [job_id for job_id in jobs if not stack.job(job_id)["filesDeleted"]]
    expect(jobs[-1] in left, "the newest song keeps its files")
    for job_id in left:
        for artifact in stack.job(job_id)["artifacts"][:2]:
            content = stack.request(f"/jobs/{job_id}/artifacts/{artifact['type']}")[2]
            expect(hashlib.sha256(content).hexdigest() == artifact["sha256"], f"files of {job_id} are intact")
    return (
        f"{completed} completed, {kills} kills, {retried} jobs with a second attempt, "
        f"files of {len(left)} left and intact"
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
    "broker-down": broker_down,
    "worker-killed": worker_killed,
    "duplicate": duplicate,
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
            # On Linux the files belong to the user of the container.
            shutil.rmtree(stack.saved, ignore_errors=True)
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
