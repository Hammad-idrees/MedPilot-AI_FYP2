import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from risk_engine.predict import RiskEngine  # noqa: E402
from risk_engine.training import train_all  # noqa: E402


@pytest.fixture(scope="session")
def model_dir(tmp_path_factory):
    """Trains into a temporary folder so tests never depend on committed or stale artifacts."""
    path = tmp_path_factory.mktemp("models")
    train_all(path)
    return path


@pytest.fixture(scope="session")
def engine(model_dir):
    return RiskEngine(model_dir)


@pytest.fixture(scope="session")
def cards(model_dir):
    import json

    return json.loads((model_dir / "model_cards.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="session")
def diagnosis_dir(tmp_path_factory):
    """The diagnosis model trained with the small settings into a temporary folder (about 10 seconds)."""
    from diagnosis_engine.training import train_diagnosis

    path = tmp_path_factory.mktemp("diagnosis")
    train_diagnosis(path, quick=True, log=lambda *_: None)
    return path


@pytest.fixture(scope="session")
def diagnosis_engine(diagnosis_dir):
    from diagnosis_engine.predict import DiagnosisEngine

    return DiagnosisEngine(diagnosis_dir)
