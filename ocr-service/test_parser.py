"""Row parsing: units, comparison qualifiers and the strict number reading used for reviewer-edited values."""
import pytest

from catalog import is_known_unit
from lab_parser import evaluate_row, parse_line, to_number


def parse(text, sex=None):
    """One printed line as the parser sees it (a single positioned word is enough)."""
    word = {"text": text, "conf": 0.99, "box": [[0, 0], [400, 0], [400, 20], [0, 20]]}
    row = parse_line([word])
    return evaluate_row(row, sex) if row else None


# ------------------------------------------------------------------ units

def test_a_recognised_unit_is_presented_as_read():
    row = parse("Haemoglobin 13.2 g/dL 12.0 - 16.0")
    assert row["unit"] == "g/dL"
    assert row["unitRecognised"] is True
    assert row["unitSource"] == "report"


@pytest.mark.parametrize("junk", ["P/6", "x/y", "N/m", "kg/zz"])
def test_an_unrecognised_slash_token_is_not_taken_as_the_unit(junk):
    row = parse(f"Haemoglobin 13.2 {junk} 12.0 - 16.0")
    assert row["testCode"] == "HGB"
    assert row["unit"] == "g/dL"          # the catalogue unit, never the junk
    assert row["unitSource"] == "catalogue"
    assert row["printedUnit"] == junk
    assert row["unitRecognised"] is False


def test_an_unrecognised_unit_for_a_test_the_catalogue_does_not_know_is_left_empty():
    row = parse("Zorbitol 5.5 P/6 1.0 - 9.0")
    assert row["testCode"] is None
    assert row["unit"] == ""
    assert row["unitRecognised"] is False
    assert row["printedUnit"] == "P/6"
    assert row.get("unitSource") is None


@pytest.mark.parametrize("token", ["N/A", "n/a", "NA", "N.A.", "N/A."])
def test_not_available_tokens_are_never_a_unit(token):
    row = parse(f"Hb 13.2 {token}")
    assert row["unit"] == ""
    assert row["unitRecognised"] is False
    assert row["printedUnit"] == ""


def test_a_row_without_any_printed_unit_has_no_unit_and_no_source():
    row = parse("Hb 13.2 12.0 - 16.0")
    assert row["unit"] == ""
    assert row["unitSource"] is None
    assert row["unitRecognised"] is False


@pytest.mark.parametrize("unit", ["g/dL", "GM/DL", "10^3/uL", "x10^3/µL", "mIU/L", "uIU/mL", "mm/hr", "%", "fL", "Cells/cumm", "sec"])
def test_known_units_are_recognised(unit):
    assert is_known_unit(unit)


@pytest.mark.parametrize("unit", ["", "P/6", "N/A", "x/y", "abc", None])
def test_unknown_units_are_not_recognised(unit):
    assert not is_known_unit(unit)


def test_a_reviewer_supplied_unit_keeps_working_through_evaluate():
    row = evaluate_row({"testName": "Hemoglobin", "value": "13.2", "unit": "g/L", "referenceRange": "", "unitSource": "catalogue", "printedUnit": "P/6"})
    assert row["unitSource"] == "report"      # the reviewer changed the unit, so it is no longer the catalogue's
    assert row["unitRecognised"] is True


def test_evaluate_keeps_the_catalogue_flag_while_the_unit_is_unchanged():
    row = evaluate_row({"testName": "Hemoglobin", "value": "13.2", "unit": "g/dL", "referenceRange": "", "unitSource": "catalogue", "printedUnit": "P/6"})
    assert row["unitSource"] == "catalogue"
    assert row["printedUnit"] == "P/6"


# ------------------------------------------------------------------ qualifiers

@pytest.mark.parametrize("printed,qualifier", [(">100", ">"), ("<0.01", "<"), (">=100", ">="), ("<=0.01", "<=")])
def test_the_comparison_sign_is_kept_as_a_qualifier(printed, qualifier):
    row = parse(f"TSH {printed} mIU/L 0.4 - 4.0")
    assert row["qualifier"] == qualifier
    assert row["numericValue"] == float(printed.lstrip("<>="))


def test_a_plain_value_has_no_qualifier():
    assert parse("TSH 2.1 mIU/L 0.4 - 4.0")["qualifier"] is None


def test_a_greater_than_value_is_high_not_exactly_the_number():
    row = parse("TSH >100 mIU/L 0.4 - 4.0")
    assert row["status"] == "high"


def test_a_less_than_value_cannot_be_called_high():
    # "<5" against a ceiling of 4: the true value may well be normal, so the row must not claim "high".
    row = evaluate_row({"testName": "TSH", "value": "5", "qualifier": "<", "unit": "mIU/L", "referenceRange": "0.4-4.0"})
    assert row["status"] != "high"


def test_a_less_than_value_below_the_floor_is_low():
    row = evaluate_row({"testName": "TSH", "value": "0.1", "qualifier": "<", "unit": "mIU/L", "referenceRange": "0.4-4.0"})
    assert row["status"] == "low"


def test_evaluate_reads_a_qualifier_typed_into_the_value():
    row = evaluate_row({"testName": "TSH", "value": ">100", "unit": "mIU/L", "referenceRange": "0.4-4.0"})
    assert row["qualifier"] == ">"
    assert row["numericValue"] == 100.0
    assert row["status"] == "high"


# ------------------------------------------------------------------ strict number reading

@pytest.mark.parametrize("text,expected", [("13.2", 13.2), ("1,000", 1000.0), (".5", 0.5), (">100", 100.0), ("<=0.5", 0.5), (" 7 ", 7.0), ("-3", -3.0)])
def test_pure_numbers_are_read(text, expected):
    assert to_number(text) == expected


@pytest.mark.parametrize("text", ["nan", "NaN", "inf", "-inf", "Infinity", "1_000", "1e5", "0x10", "1,5", "12abc", "", " ", "--3", "1" * 400, None, "Negative"])
def test_everything_else_is_not_a_number(text):
    assert to_number(text) is None
