import math

import numpy as np
import pytest

from diagnosis_engine.evidence import EvidenceModel, load_rules
from diagnosis_engine.vocabulary import DISEASE_IDS


@pytest.fixture(scope="module")
def model():
    # the hand-written rules only, so the numbers below stay fixed when the learned factors are re-learned
    return EvidenceModel(load_rules(learned_path=None))


def test_learned_dengue_factors_replace_the_estimates():
    import json

    from diagnosis_engine.evidence import LEARNED_FACTOR_RANGE, LEARNED_PATH

    learned = json.loads(LEARNED_PATH.read_text(encoding="utf-8"))
    applied = EvidenceModel()  # as the application loads it
    lo, hi = LEARNED_FACTOR_RANGE
    for code, bins in learned["labs"].items():
        for b in bins:
            value = b.get("from") if b.get("from") is not None else b["below"] - 1
            r = applied.evaluate([lab(code, value, "x10^3/uL")], None)
            assert r.factors["dengue"] == pytest.approx(min(hi, max(lo, b["factor"])), abs=0.01), (code, b)
    # the other diseases keep their estimated factors
    assert applied.evaluate([lab("PLT", 65, "x10^3/uL")], None).factors["malaria"] == pytest.approx(2.5)
    assert "learned" in applied.rules["sources"]


def lab(code, value, unit, days=0, name=None):
    return {"code": code, "name": name or code, "value": value, "unit": unit, "daysAgo": days}


@pytest.mark.parametrize("learned", [True, False])
def test_rules_file_is_well_formed(learned):
    from diagnosis_engine.evidence import LEARNED_PATH

    rules = load_rules(learned_path=LEARNED_PATH if learned else None)
    assert "APPROXIMATE" in rules["status"] and "LEARNED" in rules["status"]
    for rule in rules["labs"] + rules["vitals"]:
        assert rule["sources"] and all(s in rules["sources"] for s in rule["sources"])
        edges = []
        for b in rule["bins"]:
            assert set(b["factors"]) <= set(DISEASE_IDS)
            assert all(f > 0 for f in b["factors"].values())
            edges.append((b.get("from", -math.inf), b.get("below", math.inf)))
        for (lo1, hi1), (lo2, _) in zip(edges, edges[1:]):
            assert hi1 <= lo2, rule["code"]  # bins do not overlap


def test_every_lab_is_accounted_for(model):
    labs = [lab("PLT", 65, "x10^3/uL"), lab("TSH", 2.0, "mIU/L"), lab("ALT", "high", "U/L"), lab("WBC", 3.0, "x10^3/uL", days=30),
            lab("CRP", 40, "mg/L"), lab("BILT", 2.0, "umol/L")]
    r = model.evaluate(labs, None)
    accounted = [u["code"] for u in r.used] + [n["code"] for n in r.not_used]
    assert sorted(accounted) == sorted(l["code"] for l in labs)
    reasons = {n["code"]: n["reason"] for n in r.not_used}
    assert "no rule" in reasons["TSH"]
    assert "not a number" in reasons["ALT"]
    assert "older than" in reasons["WBC"]
    assert "does not change" in reasons["CRP"]
    assert "unit" in reasons["BILT"]
    assert [u["code"] for u in r.used] == ["PLT"]


def test_low_platelets_raise_dengue_and_malaria(model):
    r = model.evaluate([lab("PLT", 65, "x10^3/uL")], None)
    assert r.factors["dengue"] == pytest.approx(4.0)
    assert r.factors["malaria"] == pytest.approx(2.5)
    assert r.factors["uti"] == 1.0


def test_count_units_are_converted(model):
    r = model.evaluate([lab("PLT", 65000, "/cmm")], None)
    assert r.factors["dengue"] == pytest.approx(4.0)
    assert model.evaluate([lab("PLT", 65, "")], None).factors["dengue"] == pytest.approx(4.0)  # no unit: the rule's unit


def test_related_tests_count_once(model):
    # ALT and AST are one group: the strongest factor per disease counts, not the product
    r = model.evaluate([lab("ALT", 900, "U/L"), lab("AST", 700, "U/L")], None)
    assert r.factors["viral_hepatitis"] == pytest.approx(8.0)


def test_newest_result_of_a_test_wins(model):
    r = model.evaluate([lab("PLT", 300, "x10^3/uL", days=5), lab("PLT", 60, "x10^3/uL", days=1)], None)
    assert r.used[0]["value"] == 60
    assert r.not_used[0]["reason"].startswith("a newer result")


def test_combined_factor_is_capped(model):
    labs = [lab("ALT", 900, "U/L"), lab("BILT", 5, "mg/dL")]
    assert model.evaluate(labs, None).factors["viral_hepatitis"] == pytest.approx(20.0)  # 8 x 4 = 32, capped at 20


def test_vitals(model):
    r = model.evaluate([], {"spo2": 89, "respiratoryRate": 30, "systolicBp": 85, "daysAgo": 0})
    assert r.factors["pneumonia"] == pytest.approx(4.0 * 2.5 * 1.5)
    stale = model.evaluate([], {"spo2": 89, "daysAgo": 10})
    assert stale.factors["pneumonia"] == 1.0 and "recorded more than" in stale.not_used[0]["reason"]


def test_relative_bradycardia(model):
    assert model.evaluate([], {"temperatureC": 39.5, "heartRate": 82}).factors["typhoid"] == pytest.approx(1.5)
    assert model.evaluate([], {"temperatureC": 39.5, "heartRate": 120}).factors["typhoid"] == 1.0


def test_apply_renormalises():
    p = np.full(len(DISEASE_IDS), 1 / len(DISEASE_IDS))
    out = EvidenceModel.apply(p, {"dengue": 4.0})
    assert out.sum() == pytest.approx(1.0)
    n = len(DISEASE_IDS)
    assert out[DISEASE_IDS.index("dengue")] == pytest.approx(4 / (4 + n - 1))
