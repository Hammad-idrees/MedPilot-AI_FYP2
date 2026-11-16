"""Write docs/diagnosis-model-evaluation.md and its SVG charts from models/diagnosis_card.json.

Run from the ai-engine folder after training:  python training/diagnosis_report.py
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CARD = ROOT / "models" / "diagnosis_card.json"
DOCS = ROOT.parent / "docs"
FIG_DIR = DOCS / "diagnosis-model"
REPORT = DOCS / "diagnosis-model-evaluation.md"

FAMILY = {"naive_bayes": "Naive Bayes", "logistic_regression": "Logistic regression", "random_forest": "Random forest",
          "gradient_boosting": "Gradient boosting (XGBoost)", "svm": "SVM (RBF kernel)", "knn": "k-nearest neighbours",
          "neural_network": "Neural network (MLP)", "ensemble": "Ensemble (NB + LR)", "stacking": "Stacking ensemble"}
CAL = {"none": "None", "temperature": "Temperature scaling", "sigmoid": "Sigmoid (Platt)", "isotonic": "Isotonic"}
COLORS = ["#2563eb", "#dc2626", "#059669", "#d97706"]


# ---------------------------------------------------------------- tiny SVG charts

def _chart(title: str, x_label: str, y_label: str, series: list[dict], x_range=(0, 1), y_range=(0, 1),
           x_ticks=None, diagonal=False, width=560, height=380) -> str:
    left, right, top, bottom = 64, 24, 40, 56
    pw, ph = width - left - right, height - top - bottom

    def sx(x):
        return left + (x - x_range[0]) / (x_range[1] - x_range[0]) * pw

    def sy(y):
        return top + ph - (y - y_range[0]) / (y_range[1] - y_range[0]) * ph

    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}" '
             f'font-family="Arial, sans-serif" font-size="12">',
             f'<rect width="{width}" height="{height}" fill="#ffffff"/>',
             f'<text x="{width / 2}" y="22" text-anchor="middle" font-size="14" font-weight="bold">{title}</text>']
    for i in range(6):
        yv = y_range[0] + i * (y_range[1] - y_range[0]) / 5
        parts.append(f'<line x1="{left}" y1="{sy(yv):.1f}" x2="{left + pw}" y2="{sy(yv):.1f}" stroke="#e5e7eb"/>')
        parts.append(f'<text x="{left - 8}" y="{sy(yv) + 4:.1f}" text-anchor="end">{yv:.1f}</text>')
    ticks = x_ticks or [x_range[0] + i * (x_range[1] - x_range[0]) / 5 for i in range(6)]
    for xv in ticks:
        parts.append(f'<text x="{sx(xv):.1f}" y="{top + ph + 18}" text-anchor="middle">{xv:g}</text>')
    parts.append(f'<rect x="{left}" y="{top}" width="{pw}" height="{ph}" fill="none" stroke="#9ca3af"/>')
    if diagonal:
        parts.append(f'<line x1="{sx(0):.1f}" y1="{sy(0):.1f}" x2="{sx(1):.1f}" y2="{sy(1):.1f}" stroke="#9ca3af" stroke-dasharray="5,4"/>')
    for k, s in enumerate(series):
        color = s.get("color", COLORS[k % len(COLORS)])
        pts = [(sx(x), sy(y)) for x, y in s["points"] if y is not None]
        if len(pts) > 1:
            parts.append(f'<polyline fill="none" stroke="{color}" stroke-width="2" points="{" ".join(f"{x:.1f},{y:.1f}" for x, y in pts)}"/>')
        for x, y in pts:
            parts.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="3.5" fill="{color}"/>')
        parts.append(f'<rect x="{left + 12}" y="{top + 10 + k * 18}" width="12" height="12" fill="{color}"/>')
        parts.append(f'<text x="{left + 30}" y="{top + 20 + k * 18}">{s["name"]}</text>')
    parts.append(f'<text x="{left + pw / 2}" y="{height - 14}" text-anchor="middle">{x_label}</text>')
    parts.append(f'<text transform="translate(16,{top + ph / 2}) rotate(-90)" text-anchor="middle">{y_label}</text>')
    parts.append("</svg>")
    return "\n".join(parts)


def _pct(v) -> str:
    return "–" if v is None else f"{100 * v:.1f}%"


def _num(v, digits=3) -> str:
    return "–" if v is None else f"{v:.{digits}f}"


# ---------------------------------------------------------------- report

DENGUE_CARD = ROOT / "models" / "dengue_real_card.json"


def real_dengue_section() -> list[str]:
    """Section 5.1 from models/dengue_real_card.json (training/learn_dengue_evidence.py), when it exists."""
    if not DENGUE_CARD.exists():
        return []
    d = json.loads(DENGUE_CARD.read_text(encoding="utf-8"))
    ds, m = d["dataset"], d["models"]
    lines = [
        "### 5.1 Lab values learned from real patients",
        "",
        f"Four further public datasets were checked before use. Only one passed for its lab values: **{ds['file']}** "
        f"({ds['patients']} febrile patients from Dhaka tested for dengue: {ds['dengue']} dengue, {ds['other_fever']} other fever; {ds['licence']}).",
        "",
        "| Dataset | Verdict |",
        "|---|---|",
        *[f"| {name} | {verdict} |" for name, verdict in d["quality_checks"].items()],
        "",
        "NS1, IgG and IgM were dropped: the outcome was decided with them (NS1 agrees with it in 99% of patients). "
        "The dengue factors for platelets and WBC used by the application are now these learned likelihood ratios "
        "(each kept between 0.1 and 10), replacing the estimates:",
        "",
        "| Test | Value (x10^3/uL) | Dengue / other fever | Learned likelihood ratio | 95% interval (bootstrap) |",
        "|---|---|---|---|---|",
    ]
    for code, bins in d["likelihood_ratios"].items():
        for b in bins:
            lines.append(f"| {code} | {b['bin']} | {b['dengue']} / {b['other']} | {b['ratio']} | {b['ci95'][0]}-{b['ci95'][1]} |")
    labs, symptoms = m["labs_only"], m["symptoms_only"]
    best_lab = max(labs.values(), key=lambda v: v["auc"])
    lines += [
        "",
        f"**Dengue versus other fever from platelets and WBC alone** (5-fold cross-validation, repeated 5 times): AUC "
        + ", ".join(f"{FAMILY.get(k, k.replace('_', ' '))} {v['auc']:.3f}" for k, v in labs.items())
        + f"; at a 50% cut-off about {_pct(best_lab['sensitivity'])} sensitivity and {_pct(best_lab['specificity'])} specificity. "
        "This is in line with published studies of routine blood counts in dengue.",
        "",
        f"The same dataset's symptom columns alone give AUC {max(v['auc'] for v in symptoms.values()):.3f}, which is not clinically "
        "plausible (symptoms alone usually reach about 0.7): they look generated or recorded after the diagnosis was known, so only the lab "
        "values of this dataset are used.",
        "",
    ]
    return lines


def build(card: dict) -> tuple[str, dict[str, str]]:
    ev = card["evaluation"]
    sel = card["selected_model"]
    nested = ev["nested_cv"]
    figs: dict[str, str] = {}

    chosen = sel["calibration"]
    cal = ev["calibration_comparison"]

    def points(method):
        # bins holding fewer than 10 predictions are too noisy to plot
        return [(b["confidence"], b["accuracy"]) for b in cal[method]["realistic"]["reliability"] if b["n"] >= 10]

    shown = ["none"] + ([chosen] if chosen != "none" else [])
    figs["reliability.svg"] = _chart(
        "Reliability diagram (realistic entries, before tempering)", "Predicted probability of the top diagnosis",
        "Share of predictions that were right",
        [{"name": f"{'Without calibration' if m == 'none' else CAL[m]} (ECE {cal[m]['realistic']['ece']:.3f})", "points": points(m)}
         for m in shown],
        diagonal=True)
    rob = ev["robustness_by_symptom_count"]
    ovl = ev["robustness_with_overlap"]
    ks = sorted(int(k) for k in rob)
    figs["symptom-count.svg"] = _chart(
        "Accuracy by number of symptoms entered", "Symptoms entered", "Accuracy",
        [{"name": "Top-1", "points": [(k, rob[str(k)]["top1_accuracy"]) for k in ks]},
         {"name": "Top-3", "points": [(k, rob[str(k)]["top3_accuracy"]) for k in ks]},
         {"name": "Top-1, plus one symptom of another disease", "points": [(k, ovl[str(k)]["top1_accuracy"]) for k in ks]},
         {"name": "Top-3, plus one symptom of another disease", "points": [(k, ovl[str(k)]["top3_accuracy"]) for k in ks]}],
        x_range=(min(ks), max(ks)), y_range=(0.5, 1.0), x_ticks=ks)
    curve = ev["abstention"]["curve_realistic"]
    figs["abstention.svg"] = _chart(
        "Abstention on realistic entries (displayed probabilities)", "Threshold on the top probability", "Share",
        [{"name": "Accuracy of the answered cases", "points": [(r["threshold"], r["accuracy_answered"]) for r in curve]},
         {"name": "Coverage (share of cases answered)", "points": [(r["threshold"], r["coverage"]) for r in curve]}],
        x_range=(0, 0.95), y_range=(0.4, 1.0), x_ticks=[0, 0.2, 0.4, 0.6, 0.8])

    data = card["data"]
    lines = [
        "# Statistical diagnosis model: implementation and evaluation",
        "",
        f"Model version `{card['version']}`, trained {card['trained_on']}. Generated from `ai-engine/models/diagnosis_card.json` by "
        "`python training/diagnosis_report.py`; every number below comes from that file.",
        "",
        "## 1. What the model does",
        "",
        "Given the symptoms a doctor types (free text, English or Roman Urdu), the patient's vital signs and the results of the lab "
        f"reports the doctor selects, the model returns a calibrated probability for each of the {len(card['diseases'])} diseases it covers, "
        "chosen as common in Pakistan:",
        "",
        ", ".join(d["label"] for d in card["diseases"]) + ".",
        "",
        "It runs locally inside the `ai-engine` service. No external API is involved. The pipeline:",
        "",
        "1. **Symptom matcher**: free text to " + str(card["symptom_count"]) + " symptoms, with negation (\"no cough\", \"khansi nahi\") and spelling correction.",
        "2. **Statistical model**: " + sel["description"] + ", trained on symptoms.",
        f"3. **Dataset-shift tempering** of the displayed probabilities (temperature {ev['tempering']['shift_temperature']}, section 4.5).",
        "4. **Bayes update** with likelihood ratios for lab results and vital signs (platelets, WBC, ALT, SpO2 and others).",
        f"5. **Abstention**: below {_pct(ev['abstention']['chosen']['threshold'])} for the top disease the case is reported as uncertain.",
        "",
        "## 2. Data",
        "",
        "| Dataset | Used for | Rows | Cases used | Notes |",
        "|---|---|---|---|---|",
        f"| Kaggle *Disease Symptom Prediction* (itachi9604) | training | {data['itachi']['rows_for_these_diseases']} rows for these diseases | "
        f"{data['itachi']['distinct_cases_used']} | {data['itachi']['duplicates_removed']} exact duplicates removed |",
        f"| Kaggle *Symptom2Disease* (niyarrbarman) | training and evaluation | {data['s2d']['rows_for_these_diseases']} sentences | "
        f"{data['s2d']['cases_used']} | {data['s2d']['duplicate_sentences_removed']} duplicate sentences removed, "
        f"{data['s2d']['dropped_fewer_than_2_symptoms']} with fewer than 2 recognised symptoms dropped |",
        "",
        "Hepatitis A and the *Jaundice* class of both datasets form **acute viral hepatitis**. Hepatitis E is left out (its profile is "
        "fulminant liver failure). Tuberculosis and gastroenteritis exist only in the itachi data.",
        "",
        "**Symptom matcher coverage.** The patterns were written from the first 20 sentences of each disease. On those sentences "
        f"{_pct(ev['matcher_coverage']['development_sentences']['with_at_least_2_symptoms'])} yield at least 2 symptoms; on the "
        f"{ev['matcher_coverage']['unseen_sentences']['sentences']} sentences never read while writing them, "
        f"{_pct(ev['matcher_coverage']['unseen_sentences']['with_at_least_2_symptoms'])} do "
        f"(mean {ev['matcher_coverage']['unseen_sentences']['mean_symptoms']} symptoms per sentence).",
        "",
        "## 3. Method",
        "",
        "- **Augmentation.** Each training case is turned into simulated doctor entries: 2 to 8 of its symptoms, often with one or two "
        "symptoms typical of *other* diseases (real presentations overlap; the public datasets almost never do), occasionally an unrelated one. "
        "Every disease gets the same number. Augmentation happens after the train/test split, on training rows only.",
        "- **Candidates (nine).** Seven single models: Bernoulli Naive Bayes, multinomial logistic regression, random forest, gradient boosting "
        "(XGBoost), a support vector machine (RBF kernel), k-nearest neighbours (Jaccard distance on the symptom sets) and a neural network "
        "(one hidden layer); and two ensembles: soft voting of Naive Bayes and logistic regression, and stacking (Naive Bayes, logistic regression, "
        "XGBoost, k-NN and the neural network combined by a logistic-regression meta-model trained on their out-of-fold probabilities).",
        "- **Tuning.** Grid search inside the inner cross-validation (Naive Bayes smoothing, logistic regression C, forest depth and leaf size, "
        "boosting depth, SVM C, number of neighbours, network regularisation); the ensembles use the tuned single models.",
        "- **Calibration.** None, temperature scaling, sigmoid (Platt) and isotonic, cross-fitted: the calibrator learns only from out-of-fold "
        "predictions, on typical and on hard entries (2 to 4 symptoms, up to two of other diseases).",
        "- **Selection.** The family, its settings and the calibration method with the lowest inner log loss, measured on held-out cases as "
        "written, reduced to 3 symptoms, and reduced to 3 symptoms plus one or two of other diseases. The rule was fixed before the final training.",
        f"- **Evaluation.** {ev['protocol']}",
        "",
        "## 4. Results",
        "",
        "### 4.1 Headline (nested cross-validation, Symptom2Disease sentences as written)",
        "",
        "| Top-1 accuracy | Top-3 accuracy | Macro F1 | Log loss | Brier | ECE |",
        "|---|---|---|---|---|---|",
        f"| {_pct(nested['top1_accuracy'])} | {_pct(nested['top3_accuracy'])} | {_num(nested['macro_f1'])} | {_num(nested['log_loss'])} | "
        f"{_num(nested['brier'])} | {_num(nested['ece'])} |",
        "",
        "These numbers estimate the whole procedure (choose a model, then train it). In the outer folds the procedure chose: "
        + ", ".join(FAMILY[f["winner"]] for f in ev["folds"]) + f". Run once on all the data, it chose **{FAMILY[sel['family']]}**, "
        "the model the application uses (its own outer-fold scores are in section 4.2).",
        "",
        f"These sentences yield {ev['matcher_coverage']['unseen_sentences']['mean_symptoms']} symptoms on average and are fairly templated, "
        "so this is the optimistic end. Section 4.3 gives the realistic numbers for doctors who type only a few symptoms.",
        "",
        "Recall per disease: " + ", ".join(f"{d} {_pct(v)}" for d, v in nested["per_disease_recall"].items()) + ".",
        "",
        "Confusion matrix (rows: true disease, columns: predicted):",
        "",
        "| | " + " | ".join(nested["confusion"]["columns"]) + " |",
        "|---" * (len(nested["confusion"]["columns"]) + 1) + "|",
    ]
    for name, row in zip(nested["confusion"]["rows"], nested["confusion"]["matrix"]):
        lines.append(f"| **{name}** | " + " | ".join(str(v) for v in row) + " |")
    lines += [
        "",
        "### 4.2 Model comparison and McNemar test",
        "",
        "Nine candidates, each tuned in the inner loop (grid search) and calibrated, scored on the same outer folds. "
        "Training time is per fit on the development machine; prediction time is per case.",
        "",
        "| Model | Top-1 | Top-3 | Macro F1 | Log loss | Brier | ECE | Training (s) | Prediction (ms/case) |",
        "|---|---|---|---|---|---|---|---|---|",
    ]
    best_ll = min(m["log_loss"] for m in ev["model_comparison"].values())
    for f, m in sorted(ev["model_comparison"].items(), key=lambda kv: kv[1]["log_loss"]):
        mark = " **(best log loss)**" if m["log_loss"] == best_ll else ""
        lines.append(f"| {FAMILY[f]}{mark} | {_pct(m['top1_accuracy'])} | {_pct(m['top3_accuracy'])} | {_num(m['macro_f1'])} | {_num(m['log_loss'])} | "
                     f"{_num(m['brier'])} | {_num(m['ece'])} | {m.get('fit_seconds', '–')} | {m.get('predict_ms_per_case', '–')} |")
    mc = ev["mcnemar"]
    best_name = FAMILY[mc["best"]]
    lines += ["", f"Exact McNemar test, {best_name} (the best log loss) against each other model (paired right/wrong outcomes on the same cases):", "",
              f"| {best_name} vs | Best right, other wrong | Best wrong, other right | p-value | Significant (0.05) |", "|---|---|---|---|---|"]
    for f, r in mc["versus"].items():
        lines.append(f"| {FAMILY[f]} | {r['a_right_b_wrong']} | {r['a_wrong_b_right']} | {r['p_value']:.3f} | {'yes' if r['significant_at_0_05'] else 'no'} |")
    significant = [FAMILY[f] for f, r in mc["versus"].items() if r["significant_at_0_05"]]
    lines += [
        "",
        (f"**Reading.** McNemar finds no significant difference in top-1 accuracy between {best_name} and any other model. "
         if not significant else
         f"**Reading.** {best_name} is significantly more accurate (or less) than: {', '.join(significant)}; the other differences are within chance. ")
        + "The models differ more in the quality of their probabilities (log loss, Brier score), which is what a confidence score depends on "
        "and what the selection rule uses. Accuracy is limited mainly by the data, not by the algorithm.",
        "",
        "### 4.3 Robustness: accuracy by number of symptoms entered",
        "",
        "The held-out sentences reduced to k of their symptoms (random draws), and the same with one symptom typical of another disease "
        "added (an overlapping presentation, the realistic case), scored with the model selected in each fold (before tempering):",
        "",
        "| Symptoms entered | Top-1 | Top-3 | ECE | Top-1, +1 overlapping | Top-3, +1 overlapping | ECE, +1 overlapping |",
        "|---|---|---|---|---|---|---|",
    ]
    for k in ks:
        r, o = rob[str(k)], ovl[str(k)]
        lines.append(f"| {k} | {_pct(r['top1_accuracy'])} | {_pct(r['top3_accuracy'])} | {_num(r['ece'])} | "
                     f"{_pct(o['top1_accuracy'])} | {_pct(o['top3_accuracy'])} | {_num(o['ece'])} |")
    lines += ["", "![Accuracy by number of symptoms](diagnosis-model/symptom-count.svg)", "",
              "### 4.4 Calibration", "",
              "The selected model with each calibration method (settings fixed at the selected ones; outer folds), on the sentences as written "
              "and on realistic entries (3 symptoms plus one of another disease):", "",
              "| Calibration | Log loss | Brier | ECE | Top-1 | Log loss (realistic) | ECE (realistic) |", "|---|---|---|---|---|---|---|"]
    for c, m in cal.items():
        mark = " (selected)" if c == chosen else ""
        t = m["realistic"]
        lines.append(f"| {CAL[c]}{mark} | {_num(m['log_loss'])} | {_num(m['brier'])} | {_num(m['ece'])} | {_pct(m['top1_accuracy'])} | "
                     f"{_num(t['log_loss'])} | {_num(t['ece'])} |")
    lines += ["", "![Reliability diagram](diagnosis-model/reliability.svg)", "",
              "Points on the dashed line mean that a stated probability is right that often. The chart uses realistic entries because with "
              "full sentences almost every prediction is above 90%, leaving the middle of the range nearly empty; bins with fewer than 10 "
              "predictions are not drawn."]
    if cal["isotonic"]["ece"] < cal[chosen]["ece"] and cal["isotonic"]["log_loss"] > cal[chosen]["log_loss"]:
        lines.append("Isotonic calibration has the lowest ECE here but a clearly worse log loss: with a small calibration set it produces "
                     "some near-zero probabilities for the true disease. This is why the selection rule uses log loss, not ECE.")
    tp = ev["tempering"]
    cal3, shown3 = tp["realistic_3_symptoms_calibrated"], tp["realistic_3_symptoms_displayed"]
    lines += [
        "",
        "### 4.5 Dataset-shift tempering (a stated assumption)",
        "",
        "Calibrated to these datasets, the model gives a classic presentation (for example cough, blood in sputum, weight loss and night "
        "sweats) about 99% for one disease. On the data that is accurate: each disease is an almost fixed symptom list, and even with "
        "overlapping symptoms added such cases are almost always right. It is not realistic for patients, whose symptoms overlap far more "
        "(night sweats and weight loss also come with HIV, lymphoma or pneumonia), and the data cannot show this.",
        "",
        f"The probabilities the application shows are therefore tempered: p^(1/T), renormalised, with **T = {tp['shift_temperature']}**. "
        "Tempering keeps each case's ranking, so top-1 and top-3 accuracy are unchanged; it only states them less strongly. "
        f"For comparison, the temperature that best calibrates the hardest simulated entries (2 symptoms plus 2 of other diseases, "
        f"n = {tp['hardest_entries_n']}) is **{tp['fitted_on_hardest_entries']}**. T = {tp['shift_temperature']} is deliberately more cautious "
        "than the data alone supports, as a margin for real-world overlap; it is a clinical assumption to be revisited with local patient data.",
        "",
        "| Realistic entries (3 symptoms + 1 overlapping) | Top-1 accuracy | Mean top probability | ECE | Log loss |",
        "|---|---|---|---|---|",
        f"| Calibrated to the data (before tempering) | {_pct(shown3['top1_accuracy'])} | {_pct(cal3['mean_top_probability'])} | {_num(cal3['ece'])} | {_num(cal3['log_loss'])} |",
        f"| As displayed (T = {tp['shift_temperature']}) | {_pct(shown3['top1_accuracy'])} | {_pct(shown3['mean_top_probability'])} | {_num(shown3['ece'])} | {_num(shown3['log_loss'])} |",
        "",
        "On the simulated data the displayed probabilities are therefore cautious (lower than the observed accuracy); the trade-off is chosen "
        "on purpose, because overconfidence is the more dangerous error in clinical decision support.",
        "",
        "### 4.6 Abstention",
        "",
    ]
    ch = ev["abstention"]["chosen"]
    lines += [
        f"On realistic entries, with the displayed probabilities, answering only when the top disease reaches at least {_pct(ch['threshold'])} gives "
        f"{_pct(ch['accuracy_answered'])} accuracy on {_pct(ch['coverage'])} of cases (target: {_pct(ch['target_accuracy'])} accuracy, "
        "fixed before training). Below the threshold the page reports the case as uncertain and points to the tests that would decide it.",
        "",
        "![Abstention curve](diagnosis-model/abstention.svg)",
        "",
        "### 4.7 Cross-dataset tests",
        "",
        "Trained on one dataset, tested on the other, with default settings (nothing tuned on the test dataset):",
        "",
        "| Direction | Model | Top-1 (as written) | Top-3 (as written) | Top-1 (3 symptoms) |",
        "|---|---|---|---|---|",
    ]
    names = {"itachi_to_s2d": "itachi → Symptom2Disease", "s2d_to_itachi": "Symptom2Disease → itachi"}
    for direction, res in ev["cross_dataset"].items():
        for f, r in res.items():
            lines.append(f"| {names[direction]} | {FAMILY[f]} | {_pct(r['as_written']['top1_accuracy'])} | {_pct(r['as_written']['top3_accuracy'])} | "
                         f"{_pct(r['three_symptoms']['top1_accuracy'])} |")
    pr = ev["profile_recovery_3_symptoms"]
    lines += [
        "",
        "### 4.8 Tuberculosis and gastroenteritis (profile recovery, optimistic)",
        "",
        "These two diseases are only in the itachi data, so no independent test exists. The itachi profiles reduced to 3 symptoms, scored by models "
        f"that were trained on those same profiles: top-1 {_pct(pr['top1_accuracy'])}, top-3 {_pct(pr['top3_accuracy'])}. Per disease: "
        + ", ".join(f"{d} {_pct(v)}" for d, v in pr["per_disease_recall"].items()) + ". This only shows that the model can recognise "
        "the textbook profile from a few of its symptoms; it is not a measure of accuracy on real patients.",
        "",
        "## 5. Lab results and vital signs",
        "",
        card["evidence"]["method"],
        "",
        f"**Status:** {card['evidence']['status']}",
        "",
        "Lab rules: " + ", ".join(card["evidence"]["lab_rules"]) + ". Vital-sign rules: " + ", ".join(card["evidence"]["vital_rules"]) +
        ", relative bradycardia. Temperature and pulse enter as symptoms (fever, fast heart rate), because the model was trained on them.",
        "",
        "Worked examples produced by the saved model (probability after the update, with the symptom-only probability in brackets):",
        "",
        "| Case | 1st | 2nd | 3rd |",
        "|---|---|---|---|",
    ]
    for ex in card["evidence"]["examples"]:
        cells = [f"{t['disease']} {_pct(t['probability'])} ({_pct(t['symptomProbability'])})" for t in ex["top"]]
        lines.append(f"| {ex['title']} | " + " | ".join(cells) + " |")
    lines += [
        "",
        "Neither dataset contains lab results, so the lab update cannot be validated statistically here; the examples show that it moves the "
        "probabilities in the clinically expected direction. Every selected lab result is reported back to the doctor as used (with its effect) "
        "or not used (with the reason).",
        "",
        *real_dengue_section(),
        "## 6. Limitations",
        "",
        *[f"- {item}" for item in card["limitations"]],
        "",
        "## 7. Reproducing",
        "",
        "```",
        "cd ai-engine",
        "python training/train_diagnosis.py      # trains, evaluates, writes models/diagnosis.joblib and models/diagnosis_card.json",
        "python training/diagnosis_report.py     # writes this report and the charts",
        "python -m pytest -q                      # includes the matcher, evidence and model tests",
        "```",
        "",
        f"Training and evaluation took {card['training_seconds']} s on the development machine.",
        "",
    ]
    return "\n".join(lines), figs


def main() -> None:
    if not CARD.exists():
        sys.exit(f"{CARD} not found: run training/train_diagnosis.py first")
    card = json.loads(CARD.read_text(encoding="utf-8"))
    if card.get("quick_mode"):
        sys.exit("The card was produced in --quick mode; train without --quick before writing the report.")
    report, figs = build(card)
    FIG_DIR.mkdir(parents=True, exist_ok=True)
    for name, svg in figs.items():
        (FIG_DIR / name).write_text(svg, encoding="utf-8")
    REPORT.write_text(report, encoding="utf-8")
    print(f"wrote {REPORT} and {len(figs)} charts in {FIG_DIR}")


if __name__ == "__main__":
    main()
