from benchmark.metrics import edit_distance, percent, score_report

EXPECTED = [["Hemoglobin", "13.8", "g/dL", "13.0 - 17.0"], ["Hematocrit (HCT)", "49.5", "%", "40 - 50"]]


def test_a_perfect_read_scores_everything():
    rows = [
        {"testName": "Hemoglobin", "value": "13.8", "unit": "g/dL", "referenceRange": "13.0 - 17.0"},
        {"testName": "Hematocrit (HCT)", "value": "49.5", "unit": "%", "referenceRange": "40 - 50"},
    ]
    s = score_report(EXPECTED, rows)
    assert (s["found"], s["value"], s["unit"], s["range"], s["valueCharErrors"], s["extra"]) == (2, 2, 2, 2, 0, 0)


def test_a_dropped_decimal_is_a_wrong_value_and_character_errors():
    rows = [
        {"testName": "Hemoglobin", "value": "13.8", "unit": "g/dL", "referenceRange": "13.0 - 17.0"},
        {"testName": "Hematocrit", "value": "495", "unit": "%", "referenceRange": "40 - 50"},
    ]
    s = score_report(EXPECTED, rows)
    assert (s["found"], s["value"], s["valueCharErrors"]) == (2, 1, 1)


def test_missing_and_extra_rows_are_counted():
    rows = [{"testName": "Hemoglobin", "value": "13.8", "unit": "g/dL", "referenceRange": "13.0 - 17.0"},
            {"testName": "Ferritin", "value": "9", "unit": "", "referenceRange": ""}]
    s = score_report(EXPECTED, rows)
    assert (s["found"], s["extra"], s["valueCharErrors"]) == (1, 1, 4)


def test_helpers():
    assert edit_distance("kitten", "sitting") == 3
    assert percent(1, 4) == 25.0 and percent(1, 0) is None
