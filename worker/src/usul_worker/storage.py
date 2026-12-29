"""Stores the files of a job through the S3 API."""

import hashlib
import json
import logging
from pathlib import Path

import boto3
from boto3.exceptions import S3UploadFailedError
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from usul_worker.config import Settings
from usul_worker.job import JobError
from usul_worker.messages import StoredFile, StoredSong
from usul_worker.song_job import SongFiles, sha256_of

LOG = logging.getLogger(__name__)

MIDI, WAV, ZIP, METADATA = "audio/midi", "audio/wav", "application/zip", "application/json"
MISSING = {"404", "NoSuchKey", "NoSuchBucket", "NotFound"}


class S3Store:
    """Keys depend on the job id only, so a repeated job writes the same objects."""

    def __init__(self, settings: Settings) -> None:
        self._bucket = settings.s3_bucket
        self._s3 = boto3.client(
            "s3",
            endpoint_url=settings.s3_endpoint,
            region_name="us-east-1",
            aws_access_key_id=settings.s3_access_key,
            aws_secret_access_key=settings.s3_secret_key.get_secret_value(),
            config=Config(
                connect_timeout=3,
                read_timeout=30,
                # The queue repeats the job, so the client does not need to try for long.
                retries={"total_max_attempts": 2, "mode": "standard"},
                s3={"addressing_style": "path"},
                request_checksum_calculation="when_required",
                response_checksum_validation="when_required",
            ),
        )

    def find(self, job_id: str) -> StoredSong | None:
        """beat.json is written last. If it exists, the other files are complete."""
        try:
            response = self._s3.get_object(Bucket=self._bucket, Key=_key(job_id, "beat.json"))
            metadata = json.loads(response["Body"].read())

            def stored(name: str, content_type: str, field: str) -> StoredFile:
                return self._stored(_key(job_id, name), content_type, metadata[field]["sha256"])

            return StoredSong(
                metadata["bpm"],
                metadata["key"],
                stored("beat.mid", MIDI, "midi"),
                stored("beat.wav", WAV, "wav"),
                None if metadata["loop"] is None else stored("loop.wav", WAV, "loop"),
            )
        except ClientError as error:
            if error.response["Error"]["Code"] in MISSING:
                return None
            raise _unavailable(error) from error
        except (ValueError, KeyError, TypeError):
            LOG.warning("The metadata file is not readable, the job runs again")
            return None
        except (BotoCoreError, OSError) as error:
            raise _unavailable(error) from error

    def save(self, job_id: str, song: SongFiles) -> StoredSong:
        try:
            midi = self._put(_key(job_id, "beat.mid"), MIDI, song.midi)
            wav = self._put(_key(job_id, "beat.wav"), WAV, song.wav)
            loop = None if song.loop is None else self._put(_key(job_id, "loop.wav"), WAV, song.loop)
            self._put(_key(job_id, "beat.json"), METADATA, song.metadata)
        except (ClientError, BotoCoreError, OSError) as error:
            raise _unavailable(error) from error
        return StoredSong(song.bpm, song.key, midi, wav, loop)

    def save_loop(self, job_id: str, loop: bytes) -> StoredFile:
        try:
            return self._put(_key(job_id, "loop.wav"), WAV, loop)
        except (ClientError, BotoCoreError, OSError) as error:
            raise _unavailable(error) from error

    def save_stems(self, job_id: str, path: Path) -> StoredFile:
        try:
            return self._put_file(_key(job_id, "stems.zip"), ZIP, path)
        except (ClientError, BotoCoreError, S3UploadFailedError, OSError) as error:
            raise _unavailable(error) from error

    def _stored(self, key: str, content_type: str, sha256: str) -> StoredFile:
        size = self._s3.head_object(Bucket=self._bucket, Key=key)["ContentLength"]
        return StoredFile(key, content_type, size, sha256)

    def _put_file(self, key: str, content_type: str, path: Path) -> StoredFile:
        """For a file that can be large: read in pieces."""
        self._s3.upload_file(str(path), self._bucket, key, ExtraArgs={"ContentType": content_type})
        return StoredFile(key, content_type, path.stat().st_size, sha256_of(path))

    def _put(self, key: str, content_type: str, content: bytes) -> StoredFile:
        def put() -> None:
            self._s3.put_object(Bucket=self._bucket, Key=key, Body=content, ContentType=content_type)

        try:
            put()
        except ClientError as error:
            if error.response["Error"]["Code"] != "NoSuchBucket":
                raise
            self._create_bucket()
            put()
        return StoredFile(key, content_type, len(content), hashlib.sha256(content).hexdigest())

    def _create_bucket(self) -> None:
        LOG.info("Creating the bucket %s", self._bucket)
        try:
            self._s3.create_bucket(Bucket=self._bucket)
        except ClientError as error:
            # Another worker was faster.
            if error.response["Error"]["Code"] not in ("BucketAlreadyOwnedByYou", "BucketAlreadyExists"):
                raise


def _key(job_id: str, name: str) -> str:
    return f"jobs/{job_id}/{name}"


def _unavailable(error: Exception) -> JobError:
    # The original text names the endpoint, so it goes to the log only.
    LOG.warning("Storage error: %s", error)
    return JobError("STORAGE_FAILED", "the storage did not accept the request", transient=True)
