"""Diagnosis 2.0, Phase 1: the 30-disease dataset.

diseases.py    the 30 diseases (label, group, urgency, where their training cases come from)
vocabulary.py  v1's symptoms plus the new ones, and the patient-history items (risk factors)
ddxplus.py     DDXPlus evidence codes -> our symptoms/history, and a sampler over its official splits
kaggle.py      the two Kaggle datasets (itachi, Symptom2Disease) mapped to the same columns
build.py       merges everything into train / validate / test tables with quality checks
"""
