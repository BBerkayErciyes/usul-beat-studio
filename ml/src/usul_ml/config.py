"""Repository paths used by the ML tools."""

from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
DATA_DIR = REPO_ROOT / "data"
MANIFEST_PATH = DATA_DIR / "manifest.yaml"
RUNS_DIR = REPO_ROOT / "ml" / "runs"
MODELS_DIR = REPO_ROOT / "models"
