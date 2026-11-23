import numpy as np
from PIL import Image

from lab_parser import evaluate_row
from plausibility import check_plausibility, score_row
from preprocess import preprocess


def row(name, value, unit, rng):
    return evaluate_row({"testName": name, "value": value, "unit": unit, "referenceRange": rng})


def test_decimal_slip_is_detected_and_suggested():
    result = check_plausibility(row("Hematocrit (HCT)", "495", "%", "40 - 50"))
    assert "possible_decimal_slip" in result["issues"]
    assert result["suggestedValue"] == 49.5


def test_normal_and_moderately_abnormal_values_are_not_flagged():
    assert check_plausibility(row("Hemoglobin", "13.8", "g/dL", "13.0 - 17.0"))["issues"] == []
    assert check_plausibility(row("Hemoglobin", "9.1", "g/dL", "13.0 - 17.0"))["issues"] == []


def test_far_out_of_range_without_slip_is_still_flagged():
    result = check_plausibility(row("Hemoglobin", "900", "g/dL", "13.0 - 17.0"))
    assert "far_above_range" in result["issues"]


def test_trust_score_drops_for_slip_and_unknown_unit():
    good = score_row(row("Hemoglobin", "13.8", "g/dL", "13.0 - 17.0"))
    slip = score_row(row("Hematocrit (HCT)", "495", "%", "40 - 50"))
    assert good["trustScore"] == 100 and good["trustFactors"] == []
    assert slip["trustScore"] < good["trustScore"] and "decimal_slip" in slip["trustFactors"]


def test_reader_disagreement_lowers_trust_and_value_is_untouched():
    base = row("Hemoglobin", "13.8", "g/dL", "13.0 - 17.0")
    scored = score_row({**base, "crossCheck": "disagree"})
    assert scored["trustScore"] == 65
    assert scored["value"] == "13.8" and scored["status"] == base["status"]


def test_qualitative_result_is_not_penalised_for_missing_unit():
    scored = score_row(row("Dengue NS1 Antigen", "Positive", "", ""))
    assert "no_unit" not in scored["trustFactors"]


def test_preprocess_upscales_small_images_and_never_raises():
    small = Image.fromarray(np.full((200, 300, 3), 200, dtype=np.uint8))
    assert max(preprocess(small).size) >= 1000
    assert preprocess("not an image") == "not an image"
