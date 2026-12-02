import pytest

from diagnosis_engine.matcher import SymptomMatcher, normalise
from diagnosis_engine.vocabulary import SUPPRESSES, SYMPTOM_IDS, SYMPTOMS


@pytest.fixture(scope="module")
def matcher():
    return SymptomMatcher()


def present(matcher, text):
    return matcher.match_text(text).present


def negated(matcher, text):
    return matcher.match_text(text).negated


@pytest.mark.parametrize(
    "text, expected",
    [
        ("high fever", {"fever", "fever_high"}),
        ("mild fever", {"fever", "fever_low"}),
        ("my fever is really high", {"fever", "fever_high"}),
        ("pain behind my eyes", {"pain_behind_the_eyes"}),
        ("burning when I pee", {"burning_micturition"}),
        ("coughing up rusty phlegm", {"cough", "phlegm", "rusty_sputum"}),
        ("my skin has turned yellow and my urine is dark", {"yellowish_skin", "dark_urine"}),
        ("loose motions and vomiting", {"diarrhoea", "vomiting"}),
        ("my heart is racing", {"fast_heart_rate"}),
        ("shortness of breath", {"breathlessness"}),
    ],
)
def test_english_phrases(matcher, text, expected):
    assert expected <= present(matcher, text)


@pytest.mark.parametrize(
    "text, expected",
    [
        ("tez bukhar", {"fever", "fever_high"}),
        ("ulti aur dast", {"vomiting", "diarrhoea"}),
        ("khansi", {"cough"}),
        ("sar dard", {"headache"}),
        ("peshab mein jalan", {"burning_micturition"}),
    ],
)
def test_roman_urdu(matcher, text, expected):
    assert expected <= present(matcher, text)


@pytest.mark.parametrize(
    "text, expected",
    [("I have lost my apetite", {"loss_of_appetite"}), ("headches every day", {"headache"}), ("vomitting since morning", {"vomiting"})],
)
def test_misspellings(matcher, text, expected):
    assert expected <= present(matcher, text)


def test_negation_before(matcher):
    r = matcher.match_text("fever, no cough, without chills")
    assert "fever" in r.present
    assert {"cough", "chills"} <= r.negated
    assert not {"cough", "chills"} & r.present


def test_negation_list_with_or(matcher):
    assert {"chest_pain", "breathlessness"} <= negated(matcher, "denies chest pain or breathlessness")


def test_negation_stops_at_and(matcher):
    r = matcher.match_text("no cough and high fever")
    assert "cough" in r.negated
    assert "fever_high" in r.present


def test_negation_after_in_urdu(matcher):
    r = matcher.match_text("khansi nahi, bukhar hai")
    assert "cough" in r.negated
    assert "fever" in r.present


def test_affirmations_that_contain_negative_words(matcher):
    # "can't stop", "no appetite", "no energy", "no control" describe symptoms that are present
    assert "continuous_sneezing" in present(matcher, "I can't stop sneezing")
    assert "loss_of_appetite" in present(matcher, "no appetite at all")
    r = matcher.match_text("I have no energy and my throat feels sore")
    assert {"fatigue", "throat_irritation"} <= r.present
    assert "continuous_feel_of_urine" in present(matcher, "I have almost no control on my peeing")


def test_suppression_rules(matcher):
    assert "itching" not in present(matcher, "my throat is itchy")
    assert "skin_rash" not in present(matcher, "I developed a yellow rash")
    r = matcher.match_text("constant urge to vomit")
    assert "nausea" in r.present and "vomiting" not in r.present


def test_new_symptom_rules(matcher):
    # itchy eyes are an eye symptom, not skin itching; vomiting blood is bleeding; burning in the throat is reflux, not a sore throat
    r = matcher.match_text("my eyes are itchy and watery")
    assert "watery_eyes" in r.present and "itching" not in r.present
    r = matcher.match_text("I vomited blood and have black stools")
    assert "gi_bleeding" in r.present and "diarrhoea" not in r.present
    r = matcher.match_text("burning sensation in my throat after eating")
    assert "heartburn" in r.present and "throat_irritation" not in r.present


def test_foul_stool_is_not_urine(matcher):
    assert "foul_smell_of_urine" not in present(matcher, "diarrhoea that is watery and foul-smelling")


def test_items_report_unrecognised(matcher):
    r = matcher.match_items(["fever", "body feels heavy", "no rash", ""])
    assert "fever" in r.present
    assert "skin_rash" in r.negated
    assert r.unrecognised == ["body feels heavy"]


def test_present_wins_over_negated(matcher):
    r = matcher.match_items(["no fever yesterday", "fever today"])
    assert "fever" in r.present and "fever" not in r.negated


def test_normalise_strips_apostrophes_and_odd_characters():
    assert normalise("I can’t — STOP!") == "i cant stop!"


def test_vocabulary_is_consistent():
    assert len(SYMPTOM_IDS) == len(set(SYMPTOM_IDS))
    for s in SYMPTOMS:
        assert s["patterns"], s["id"]
        for implied in s.get("implies", []):
            assert implied in SYMPTOM_IDS
    for winner, losers in SUPPRESSES.items():
        assert winner in SYMPTOM_IDS and set(losers) <= set(SYMPTOM_IDS)


def test_every_symptom_has_a_working_example(matcher):
    """Each symptom's label, written as a doctor would type it, is understood (guards against broken patterns)."""
    examples = {
        "fever": "fever", "fever_high": "high fever", "fever_low": "low grade fever", "chills": "chills", "sweating": "sweating",
        "fatigue": "fatigue", "malaise": "feeling unwell", "headache": "headache", "toxic_look": "toxic look",
        "pain_behind_the_eyes": "retro orbital pain", "joint_pain": "joint pain", "muscle_pain": "body aches", "back_pain": "back pain",
        "skin_rash": "rash", "red_spots_over_body": "red spots", "itching": "itching", "nausea": "nausea", "vomiting": "vomiting",
        "loss_of_appetite": "loss of appetite", "abdominal_pain": "abdominal pain", "diarrhoea": "diarrhoea", "constipation": "constipation",
        "dehydration": "dehydration", "sunken_eyes": "sunken eyes", "yellowish_skin": "jaundice", "yellowing_of_eyes": "yellow eyes",
        "dark_urine": "dark urine", "cough": "cough", "phlegm": "sputum", "rusty_sputum": "rusty sputum", "blood_in_sputum": "haemoptysis",
        "chest_pain": "chest pain", "breathlessness": "breathlessness", "fast_heart_rate": "palpitations", "weight_loss": "weight loss",
        "swelled_lymph_nodes": "swollen lymph nodes", "continuous_sneezing": "sneezing", "runny_nose": "runny nose",
        "congestion": "nasal congestion", "sinus_pressure": "sinus pressure", "throat_irritation": "sore throat",
        "redness_of_eyes": "red eyes", "loss_of_smell": "loss of smell", "burning_micturition": "dysuria",
        "continuous_feel_of_urine": "frequent urination", "bladder_discomfort": "pelvic pain", "foul_smell_of_urine": "smelly urine",
        "blood_in_urine": "blood in urine", "cloudy_urine": "cloudy urine",
        "heartburn": "acid reflux", "indigestion": "indigestion", "belching_bloating": "bloating", "difficulty_swallowing": "difficulty swallowing",
        "mouth_ulcers": "mouth ulcers", "gi_bleeding": "black tarry stools", "visual_disturbance": "blurred vision",
        "excessive_hunger": "excessive hunger", "stiff_neck": "stiff neck", "mood_change": "irritable", "watery_eyes": "watery eyes",
        "facial_swelling": "swelling of the lips", "hoarse_voice": "hoarse voice",
    }
    assert set(examples) == set(SYMPTOM_IDS)
    for symptom, text in examples.items():
        assert symptom in present(matcher, text), (symptom, text)
