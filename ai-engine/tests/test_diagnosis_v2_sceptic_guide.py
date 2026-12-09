"""What each sceptic objection means for the patient: examine, ask, against, test, fits."""
from diagnosis_v2.llm.sceptic_guide import guide
from diagnosis_v2.schemas import Finding, Findings


def findings(present=(), absent=()):
    return Findings(items=[Finding(id=s, label=s, present=True, source="text") for s in present]
                    + [Finding(id=s, label=s, present=False, source="text") for s in absent])


PATIENT = findings(present=["breathlessness", "cough", "fatigue", "fever", "muscle_pain"], absent=["chest_pain"])


def test_an_examination_sign_asks_the_doctor_to_examine():
    g = guide("Widespread, high-pitched wheezes are a characteristic finding associated with asthma.", PATIENT, "asthma")
    assert g["kind"] == "examine" and g["items"] == ["wheezing"] and g["action"] == "Examine for: wheezing"
    assert g["diseaseLabel"]


def test_a_symptom_not_asked_about_becomes_a_question():
    g = guide("Hemoptysis may occur as early active TB progresses.", PATIENT, "tuberculosis")
    assert g["kind"] == "ask" and g["action"].startswith("Ask about:") and "blood" in g["action"].lower()


def test_a_symptom_reported_absent_counts_against():
    g = guide("Chest pain is common in this disease.", PATIENT, "pneumonia")
    assert g["kind"] == "against" and "counts against" in g["action"]


def test_symptoms_not_enough_means_a_test():
    g = guide("No individual symptom is sufficiently sensitive or specific to establish the diagnosis.", PATIENT, "pneumonia")
    assert g["kind"] == "test" and "test" in g["action"]


def test_only_matching_symptoms_fit():
    g = guide("Influenza often causes fever and cough.", PATIENT, None)
    assert g["kind"] == "fits" and g["disease"] is None
