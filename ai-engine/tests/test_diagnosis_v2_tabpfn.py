"""Research mode (TabPFN-3 in the ensemble). Uses the trained v2 artifacts and the fitted research-mode files (skipped
when missing; never trains here) and a fake TabPFN instead of Modal."""
from __future__ import annotations

import numpy as np
import pytest

from diagnosis_v2.adapters.core import tabpfn_available
from diagnosis_v2.models.tabpfn_remote import TabPFNUnavailable
from diagnosis_v2.models.train_core import MODEL_DIR

pytestmark = pytest.mark.skipif(not tabpfn_available(MODEL_DIR), reason="TabPFN research mode not fitted")

DENGUE = {"symptoms": ["high fever", "rash", "joint pain", "pain behind the eyes"], "age": 25, "sex": "female", "month": 8}


class FakeTabPFN:
    """Puts most of the probability on one disease; counts remote calls."""

    def __init__(self, favourite: str = "dengue", fail: bool = False) -> None:
        from diagnosis_v2.data.diseases import DISEASE_IDS

        self.index, self.fail, self.calls = DISEASE_IDS.index(favourite), fail, 0
        self.k = len(DISEASE_IDS)

    def predict(self, X):
        self.calls += 1
        if self.fail:
            raise TabPFNUnavailable("TabPFN did not answer within 10 s (its GPU is probably starting)")
        p = np.full((len(X), self.k), 0.1 / (self.k - 1))
        p[:, self.index] = 0.9
        return p


def service(remote):
    from diagnosis_v2.service import DiagnosisV2Service

    return DiagnosisV2Service(tabpfn=True, tabpfn_remote=remote)


def test_tabpfn_joins_the_ensemble_with_its_own_answer_sets():
    fake = FakeTabPFN()
    body = service(fake).predict(**DENGUE)
    assert body["researchMode"] == {"tabpfn": True, "note": None}
    assert body["modelVersion"].endswith("+tabpfn3") and "TabPFN-3" in body["modelType"]
    assert "tabpfn" in {o["model"] for o in body["modelOutputs"]}
    assert body["top"][0]["disease"] == "dengue" and body["top"][0]["symptomFactors"]
    assert fake.calls == 2  # the case, then every leave-one-out case in one batch (not one call per symptom)


def test_unavailable_tabpfn_falls_back_to_the_standard_ensemble():
    body = service(FakeTabPFN(fail=True)).predict(**DENGUE)
    assert body["researchMode"]["tabpfn"] is False and "standard ensemble" in body["researchMode"]["note"]
    assert "tabpfn" not in {o["model"] for o in body["modelOutputs"]}
    assert body["top"][0]["disease"] == "dengue"


def test_answered_cases_use_the_validated_question_weights_without_tabpfn():
    fake = FakeTabPFN()
    body = service(fake).predict(symptoms=["fever", "headache"], age=30, month=8, answers={"skin_rash": True})
    assert body["researchMode"]["tabpfn"] is False and fake.calls == 0
    assert "tabpfn" not in {o["model"] for o in body["modelOutputs"]}


def test_off_by_default():
    from diagnosis_v2.service import DiagnosisV2Service

    body = DiagnosisV2Service(tabpfn=False).predict(**DENGUE)
    assert "researchMode" not in body
