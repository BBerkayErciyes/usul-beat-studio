"""Stores the files of a job through the S3 API."""

import hashlib
import json
import logging
from collections.abc import Mapping

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from usul_worker.config import Settings
from usul_worker.export import EncodedBeat
from usul_worker.job import JobError
from usul_worker.kit import Kit
from usul_worker.kit_bundle import bundle
from usul_worker.messages import StoredBeat, StoredFile

LOG = logging.getLogger(__name__)

MIDI, WAV, METADATA = "audio/midi", "audio/wav", "application/json"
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

    def find(self, job_id: str) -> StoredBeat | None:
        """The metadata file is written last. If it exists, the other two are complete."""
        try:
            response = self._s3.get_object(Bucket=self._bucket, Key=_key(job_id, "json"))
            metadata = json.loads(response["Body"].read())
            return StoredBeat(
                self._stored(_key(job_id, "mid"), MIDI, metadata["midi"]["sha256"]),
                self._stored(_key(job_id, "wav"), WAV, metadata["wav"]["sha256"]),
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

    def save(self, job_id: str, beat: EncodedBeat) -> StoredBeat:
        try:
            midi = self._put(_key(job_id, "mid"), MIDI, beat.midi)
            wav = self._put(_key(job_id, "wav"), WAV, beat.wav)
            self._put(_key(job_id, "json"), METADATA, beat.metadata)
        except (ClientError, BotoCoreError, OSError) as error:
            raise _unavailable(error) from error
        return StoredBeat(midi, wav)

    def keep_kit(self, kit: Kit) -> None:
        """The description is written last, like the metadata of a beat."""
        description = f"kits/{kit.sha256}/kit.json"
        try:
            try:
                self._s3.head_object(Bucket=self._bucket, Key=description)
            except ClientError as error:
                if error.response["Error"]["Code"] not in MISSING:
                    raise
                files = bundle(kit)
                self._put(f"kits/{kit.sha256}/kit.wav", WAV, files.wav)
                self._put(description, METADATA, files.description)
        except (ClientError, BotoCoreError, OSError) as error:
            raise _unavailable(error) from error

    def keep_kit_list(self, kits: Mapping[str, Kit]) -> None:
        for kit in kits.values():
            self.keep_kit(kit)
        index = {"kits": {kit_id: kit.sha256 for kit_id, kit in kits.items()}}
        try:
            self._put("kits/index.json", METADATA, json.dumps(index, indent=2).encode())
        except (ClientError, BotoCoreError, OSError) as error:
            raise _unavailable(error) from error

    def _stored(self, key: str, content_type: str, sha256: str) -> StoredFile:
        size = self._s3.head_object(Bucket=self._bucket, Key=key)["ContentLength"]
        return StoredFile(key, content_type, size, sha256)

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


def _key(job_id: str, extension: str) -> str:
    return f"jobs/{job_id}/beat.{extension}"


def _unavailable(error: Exception) -> JobError:
    # The original text names the endpoint, so it goes to the log only.
    LOG.warning("Storage error: %s", error)
    return JobError("STORAGE_FAILED", "the storage did not accept the request", transient=True)
