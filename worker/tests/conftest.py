import pytest

from usul_worker.kit import load_kit
from usul_worker.synth_kit import build_synth_kit


@pytest.fixture(scope="session")
def kit_dir(tmp_path_factory):
    directory = tmp_path_factory.mktemp("kit")
    build_synth_kit(directory)
    return directory


@pytest.fixture(scope="session")
def kit(kit_dir):
    return load_kit(kit_dir)
