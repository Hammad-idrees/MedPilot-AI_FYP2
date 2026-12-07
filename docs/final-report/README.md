# MedPilot AI: final development report (LaTeX)

Sources of the final FYP report, in the structure of the FAST-NUCES template (`fast-nuces-bs.cls`, `tikz-uml.sty` and `Makefile` come from the template).

| Path | What it is |
|---|---|
| `thesis.tex` | Main file: title-page fields, acknowledgements, list of chapters |
| `sections/abstract.tex`, `chapter1.tex` to `chapter5.tex` | Front matter and the five chapters; chapter 4 inputs `ch4_algorithms.tex`, `ch4_apis.tex`, `ch4_testing.tex` |
| `appendix.tex` | Appendices A to F (use cases, entities, containers, extra diagrams, reproduction commands, screenshots) |
| `screenshots/` | The 15 screenshots of Appendix F, taken on 2026-11-30 from the final code with fictional demo data (cropped, not edited) |
| `bib.bib` | 49 references: the first 28 checked against PubMed or Crossref on 2026-11-30, the 21 newer ones against Crossref/arXiv/publisher pages on 2026-12-05 |
| `figures/` | Diagrams as PDF (used by LaTeX) and PNG (previews) |
| `figures-src/` | Python (matplotlib) scripts that draw every figure: `python fig_architecture.py`, `figs_seq.py`, `figs_structure.py`, `figs_flow.py`, `figs_data.py`, `fig_usecase.py`; `check_tex.py`, `check_chars.py` and `fit_tables.py` are static checks for the LaTeX |
| `MedPilot-AI-Final-Report.pdf` | The built report |

## Build

The report was built with Tectonic 0.17.0 (a single executable that fetches TeX packages as needed):

```
tectonic -X compile thesis.tex --outdir build
```

With a normal TeX Live or MiKTeX installation (needs the `algorithms`, `algorithmicx`, `longtable`, `enumitem`, `caption`, `tocloft`, `natbib` and `tikz` packages, all in a full distribution): `pdflatex thesis`, `bibtex thesis`, `pdflatex thesis` twice, or `make` (uses `latexmk`).

## Before submission (placeholders)

**Results of the new components.** The sections on the neural diagnosis model, the prediction sets and interview, the neural risk model and the transport audit (chapter 4, `ch4_algorithms.tex`) describe the code in `ai-engine/neural_diagnosis/` and `ai-engine/neural_risk/` as it was run, and the measured values in `ch4_testing.tex` (Table `headline`), the abstract and `chapter5.tex` were copied from `ai-engine/neural_diagnosis/results/diagnosis_multi_split_summary.json` (mean and standard deviation over three splits), `diagnosis_results.json` (first split), `ai-engine/neural_risk/results/risk_results.json` and the run logs in `ai-engine/neural_risk/results/variants/`. Weak or negative outcomes are reported and listed in the limitations; interview policies other than random and greedy information gain, APS/RAPS, logistic/TAN/published baselines, the Pima-to-NHANES and disease-mix shifts were not run and appear only as future work. The two neural models are served by ai-engine endpoints and authenticated back-end routes (42 pytest and 25 Jest tests pass; see `docs/NEURAL_ENDPOINTS.md`), but no front-end screen calls them, the ai-engine Docker image does not contain them, and the ai-engine regression run has 35 unrelated set-up errors, all stated in chapter 3 and in the testing chapter. If the experiments are re-run, update the numbers by hand. The bibliography entries added for these components (from `ma2019eddi` to `janssen2008updating`) were checked on 2026-12-05 against Crossref, arXiv and publisher pages; two (`ding2023classcond`, `chattopadhyay2023vip`) have an unconfirmed conference venue and cite arXiv (see the comment in `bib.bib`).

Nothing is left to fill in by hand. The dean, campus director and head of department names were supplied by the team and set in `thesis.tex`; the FYP coordinator field was removed (the class never printed it); the work-division table and the acknowledgements were confirmed by the team; the degree month and year are set to December 2026. Check with `grep -rn '\todo{' sections thesis.tex appendix.tex` and `pdftotext thesis.pdf - | findstr RESULT`.

## Honesty notes

Every number in the report comes from the repository or from `docs/IMPLEMENTATION_REPORT.md`; where a figure is old or could not be re-measured, the text says so (chapter 4, section "Limitations of the Testing"). The static test-definition counts were made by reading the test files, not by running them. On 2026-11-30 the back end (against a PostgreSQL 16 container, 2480 tests in 106 suites), the front end (551), the deploy tools (89) and the OCR service (144) were re-run and passed; the risk-and-diagnosis, X-ray and browser suites were not. The KFRE and Pooled Cohort constants were compared with secondary copies of the sources, the treatment-effect values with the source articles, and the two Kaggle licences were read on their pages (chapter 4, sections "Published Risk Scores" and "Limitations of the Testing"). The screenshots in Appendix F were taken from the final code running on the author's machine (database and front end from the repository, the model service from a container image built on 2026-11-27 from the same source); the OCR, vision and X-ray services were not running, so no screen that needs them is shown.
