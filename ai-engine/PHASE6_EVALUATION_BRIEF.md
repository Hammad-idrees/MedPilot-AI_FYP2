# Phase 6 brief: evaluate plain RAG vs corrective RAG

You are implementing Phase 6 of the literature corrective RAG in MedPilot AI (a final-year project). Phases 1–5 are
done and working. Read this whole brief before writing code, then read `ai-engine/rag/README.md`, which documents
Phases 1–5 in detail.

## Goal

Show, with numbers a project panel can trust, whether the corrective pipeline is better than plain retrieval:

- **Plain RAG (baseline):** `Retriever.search(query, k)` in `ai-engine/rag/retriever.py`. MedCPT dense retrieval
  over StatPearls (FAISS, exact search), top-k, no grading, never declines, never searches PubMed.
- **Corrective RAG:** `CorrectiveRetriever(retriever).retrieve(query, k, allow_external)` in
  `ai-engine/rag/corrective.py`. Same first stage, then the MedCPT cross-encoder grades passages
  (relevant ≥ 8, keep ≥ 3, settings in `rag/config.py`), at most 2 passages per document, a live PubMed fallback
  when the library is not enough or recent evidence is asked for, and it declines (`answerable: false`) when nothing
  is graded relevant.
- **No retrieval:** the reader answers from the question alone. This is the floor.

Report both corrective variants: library only (`allow_external=False`) and with PubMed (`allow_external=True`).

## What exists already (use it, don't rewrite it)

| Piece | Where |
|---|---|
| Retriever, `search()` and `candidates()` | `ai-engine/rag/retriever.py` |
| Corrective retriever, `decide()`, `group_by_document()` | `ai-engine/rag/corrective.py` |
| Cross-encoder grader (`MedCPTCrossEncoder.score`) | `ai-engine/rag/grader.py` |
| PubMed client (already spaces requests for NCBI's limit) | `ai-engine/rag/sources/pubmed.py` |
| Extractive answer, numbered sources | `ai-engine/rag/answer.py` |
| NLI sentence verifier (`NLIModel`, `verify_claims`) | `ai-engine/rag/verify.py` |
| Grader calibration: 28 in-scope and 12 out-of-scope questions | `ai-engine/training/calibrate_rag_grader.py` |
| Verifier check: 21 labelled claims | `ai-engine/training/check_rag_verifier.py` |
| StatPearls library: 133,760 passages, 8,510 chapters | `ai-engine/models/rag/statpearls/` |
| Existing RAG tests (64 pass) | `ai-engine/tests/test_rag_*.py` |

Python: `ai-engine/.venv/Scripts/python.exe` (Windows). RAG dependencies are in `ai-engine/requirements-rag.txt`,
which is kept separate from `requirements.txt`. Load the models in-process (one `Retriever`, one
`CorrectiveRetriever`); do not call the running FastAPI server on port 8000.

## Datasets

Put the downloads in `ai-engine/data/raw/eval/` and add that folder to `.gitignore`. Record the source URL,
licence, version and sha256 of each file in `ai-engine/data/raw/eval/source.json`. Check each licence yourself
and stop if one forbids this use.

1. **PubMedQA, PQA-L** (1,000 expert-labelled questions, answers yes / no / maybe; HuggingFace
   `qiaojin/PubMedQA`, config `pqa_labeled`). Metric: accuracy and macro-F1.
   - **Leakage rule (important):** each PubMedQA question is the title of a PubMed article whose abstract contains
     the answer. The PubMed fallback can retrieve that exact article, which would inflate the corrective score.
     Remove the question's own PMID from the retrieved documents, and report separately how often the fallback
     retrieved it ("gold PMID hit rate"; this is a useful retrieval signal, but not an answer score).
   - Never give the reader the dataset's own `context` field.
2. **MedQA-USMLE, 4 options**, test split (1,273 questions). Metric: accuracy. Retrieve with the question stem only,
   not the options.
3. **Out-of-scope / decline set:** the 12 out-of-scope questions in `calibrate_rag_grader.py`, plus 40 to 60 new
   non-medical or unanswerable questions you write (e.g. "capital of France", invented drugs, questions about
   events after the library was built). Store them in `ai-engine/training/eval_out_of_scope.json`.
   - Metrics: decline rate for corrective RAG; "answered anyway" rate for plain RAG (always 100%, since it never
     declines); and on the in-scope sets, the false-decline rate.

Use a fixed random subset (seed 42) so the run is affordable: 300 from PubMedQA and 300 from MedQA by default,
configurable with `--limit`. Save the chosen IDs so every condition and every rerun uses the same questions.

## Reader (the language model that answers from the retrieved passages)

Accuracy needs a reader. Use one fixed reader for every condition, so the only thing that changes is retrieval.

- Use the Anthropic Python SDK. Add `anthropic` to `requirements-rag.txt` only, not `requirements.txt`.
  Model is configurable with `--reader-model`. Default `claude-haiku-5-5` (cheap and fixed). Temperature 0. Use
  structured output: the answer label plus the passage numbers used.
- The prompt gives the question, the options (MedQA) or yes/no/maybe (PubMedQA), and the numbered passages. When the
  corrective retriever declined, the reader still answers (benchmark questions must be answered), but record
  `declined=True` so accuracy can be reported both over all questions and over the questions it answered.
- **Cost guard (required):**
  - `--dry-run` is the default. It runs retrieval only and prints the number of reader calls and the estimated
    input and output tokens.
  - The reader runs only with `--run-reader --yes-spend`.
  - **Do not run the reader yourself. Stop after the dry run and ask the user (Hammad) to approve the spend.**
- Key: read `ANTHROPIC_API_KEY` from the environment only. Never print it, log it, write it to a file or put it in a
  results file. Do not load `backend/.env` from the evaluation script.

## Pipeline design

1. **Retrieval pass (free, slow on CPU: corrective takes 5–15 s a question):**
   - For every question and condition, save the retrieved passages, decision, best score, PubMed use and latency to
     `ai-engine/models/rag/statpearls/evaluation/retrieval_<dataset>_<condition>.jsonl`.
   - The pass must be resumable: skip IDs already written, and flush after each line.
   - Show progress with an ETA.
2. **Reader pass (paid, needs approval):** reads the cached retrieval files and writes `answers_<…>.jsonl`. It is
   resumable in the same way, and retries API errors with backoff.
3. **Scoring (free):** reads the cached files and writes:
   - `ai-engine/models/rag/statpearls/evaluation/results.json`;
   - `ai-engine/models/rag/statpearls/evaluation/REPORT.md`, with one table per dataset: condition, n, accuracy,
     95% bootstrap CI (1,000 resamples, seed 42), macro-F1 (PubMedQA), decline rate, accuracy on answered
     questions, median and p90 latency, and PubMed usage rate;
   - a paired comparison of corrective vs plain on the same questions (McNemar's exact test, p-value);
   - the out-of-scope table;
   - 5 example questions where corrective beat plain and 5 where it lost, with a short reason (passage titles and
     scores).
4. **Faithfulness (free):** on 50 answered PubMedQA questions per condition, run the reader's one-sentence
   rationale through `verify_claims` with the NLI model, and report the supported rate.
   - **Optional; only if the user approves the reader spend.** The rationale needs one extra field in the same
     reader call, not a second call.

## Files to create

- `ai-engine/rag/evaluation.py`: pure, testable functions: dataset loaders and normalisers, subset selection,
  gold-PMID removal, prompt building, answer parsing, accuracy, macro-F1, bootstrap CI, McNemar, and report
  rendering. No model loading at import time.
- `ai-engine/training/evaluate_rag.py`: the command line: `--dataset {pubmedqa,medqa,out_of_scope,all}`,
  `--conditions`, `--limit`, `--k` (default 5, the same as the app), `--dry-run`, `--run-reader --yes-spend`,
  `--reader-model`, `--score-only`.
- `ai-engine/training/eval_out_of_scope.json`.
- `ai-engine/tests/test_rag_evaluation.py`: tests with fakes only (fake retriever, grader and reader; tiny inline
  datasets). No network and no model downloads. Cover: subset is stable for a given seed; gold PMID is removed;
  answer parsing (including malformed answers); metrics against hand-computed values; McNemar on a known table;
  resume skips finished IDs; dry run makes no reader call; the reader refuses to run without `--yes-spend`.
- A "Evaluation (Phase 6)" section in `ai-engine/rag/README.md`: method, datasets and licences, leakage rule,
  results table (filled in only after a real run), limitations.

## Rules for this repository (must follow)

- **Tests:** run only `tests/test_rag_*.py` (from `ai-engine/`: `.venv/Scripts/python.exe -m pytest tests/test_rag_*.py -q`).
  Never run the full test suites of the engine, backend or frontend; the user asked for this.
- **No tuning on the test sets:** do not change `RELEVANT_SCORE`, `KEEP_SCORE` or other thresholds in
  `rag/config.py` based on these benchmarks. If you think a threshold is wrong, report it in REPORT.md as a finding.
  Do not change production RAG behaviour in this phase.
- **Files:**
  - Write files with UTF-8 and `newline="\n"` from Python (Windows; CRLF once broke a hash check).
  - Do not use PowerShell `Set-Content` / `Out-File` for edits: it corrupts UTF-8.
- **Backend:** do not touch it. In particular, never remove or bypass `backend/utils/prismaEnvGuard.js` or the
  NODE_ENV=test key guard; it once leaked the Anthropic key.
- **Secrets:** never print, commit or echo secrets or `.env` contents.
- **Git:** do not commit or push. Leave changes in the working tree for the user to review. The current branch is
  `feature/statistical-diagnosis-model`, and Phases 1–5 are uncommitted too; do not reset, stash or discard any of
  it.
- **Licence:** StatPearls is CC BY-NC-ND 4.0. Results may quote passage titles, but do not store altered StatPearls
  text.

## Definition of done

1. `tests/test_rag_evaluation.py` passes along with the existing `tests/test_rag_*.py`.
2. A retrieval-only dry run has finished for all three datasets at the default limits, with cached files written
   and latency and decline numbers in REPORT.md.
3. You have told the user the exact reader command, the number of calls and the estimated tokens, and are waiting
   for approval. Do not spend money without it.
4. After approval and the reader run: REPORT.md and results.json are complete and the README section is filled in.
   State plainly whether corrective RAG beat plain RAG, by how much, and whether the difference is significant;
   report a loss or a draw as honestly as a win.
