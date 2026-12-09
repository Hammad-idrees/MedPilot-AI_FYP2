"""Local outbreak prior: factors are limited and only raise communicable diseases; the report shows what changed."""
from pathlib import Path

import pytest

from diagnosis_v2.models.train_core import MODEL_DIR
from diagnosis_v2.outbreak import MAX_FACTOR, OutbreakPrior, clean_factors
from diagnosis_v2.schemas import CaseInput

HAVE_MODELS = (Path(MODEL_DIR) / "core.joblib").exists()


def test_clean_factors_limits_and_filters():
    raw = {"dengue": 9.0, "malaria": 1.6, "heart_attack": 2.0, "typhoid": 0.3, "influenza": "x", "made_up": 2.0,
           "pneumonia": float("nan"), "chickenpox": 1.0}
    assert clean_factors(raw) == {"dengue": MAX_FACTOR, "malaria": 1.6}
    assert clean_factors(None) == {}


def test_prior_is_a_no_op_without_data():
    out = OutbreakPrior().evaluate(CaseInput(symptoms=["fever"]))
    assert out.factors == {} and out.not_used[0]["item"] == "outbreak"


def test_prior_reports_what_it_applied():
    case = CaseInput(symptoms=["fever"], outbreak={"dengue": 2.0}, outbreak_city="Islamabad")
    out = OutbreakPrior().evaluate(case)
    assert out.factors == {"dengue": 2.0}
    assert out.used == [{"item": "outbreak", "value": "Islamabad", "disease": "dengue", "factor": 2.0}]


@pytest.mark.skipif(not HAVE_MODELS, reason="Diagnosis 2.0 models are not trained")
def test_outbreak_raises_the_disease_and_shows_before_and_after():
    from diagnosis_v2.service import DiagnosisV2Service

    service = DiagnosisV2Service(tabpfn=False)
    args = {"symptoms": ["fever", "body aches", "headache"], "age": 30, "sex": "male", "month": 10}
    plain = service.predict(**args)
    boosted = service.predict(**args, outbreak={"city": "Islamabad", "factors": {"dengue": 2.0, "heart_attack": 2.5}})
    p = lambda r: next(x["probability"] for x in r["probabilities"] if x["disease"] == "dengue")
    assert p(boosted) > p(plain)
    assert [a["disease"] for a in boosted["outbreak"]["applied"]] == ["dengue"]  # heart attack is never raised
    assert boosted["outbreak"]["city"] == "Islamabad"
    dengue_top = next((t for t in boosted["top"] if t["disease"] == "dengue"), None)
    if dengue_top:
        assert dengue_top["probabilityWithoutOutbreak"] < dengue_top["probability"]
        assert any(f["name"].startswith("Local outbreak") for f in dengue_top["evidenceFactors"])
    impact = {r["disease"]: r for r in boosted["outbreak"]["impact"]}
    assert impact["dengue"]["probability"] > impact["dengue"]["probabilityWithoutOutbreak"]
    assert abs(impact["dengue"]["probabilityWithoutOutbreak"] - p(plain)) < 1e-3  # "without" equals the plain run
    assert plain["outbreak"]["applied"] == [] and "probabilityWithoutOutbreak" not in plain["top"][0]
    assert "impact" not in plain["outbreak"]
