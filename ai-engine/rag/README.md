# Medical literature RAG

Corrective retrieval-augmented generation for the doctor's **Medical literature** page: a question is answered
from retrieved, graded passages with citations. This folder is built in phases.

| Phase | What | Status |
|---|---|---|
| 1 | Passages, chunking, MedCPT embeddings, FAISS index, retriever, `/rag/search` | ✅ done |
| 2 | Core library: StatPearls (8,510 chapters, 133,760 passages) | ✅ done |
| 3 | Grading (MedCPT cross-encoder) and correction (live PubMed fallback, query rewriting) | ✅ done |
| 4 | Cited answer and sentence-level verification | ✅ done |
| 5 | Backend `/api/literature/ask` and the "Ask a question" tab | planned |
| 6 | Evaluation: plain vs corrective RAG on a question set | planned |
| 7 | More sources: WHO guidelines, textbooks, PMC full text | planned |

## Layout

```
rag/
  config.py        every setting: model names, paths, chunk size, limits
  passages.py      Passage record (text + where it came from) and the JSONL passage store
  chunking.py      splits documents into ~300-word passages at sentence boundaries, one sentence of overlap
  embedder.py      MedCPT query / article encoders (CPU, loaded on first use)
  index.py         a library on disk: FAISS index + passages + manifest; build, save, load, search
  retriever.py     question -> top passages (plain search, the baseline; candidates() caps passages per document)
  grader.py        MedCPT cross-encoder: relevance of each (question, passage) pair -> relevant / partial / irrelevant
  query_rewrite.py question -> PubMed searches from strict to loose; removes identifiers; spots "latest"/"2026"
  corrective.py    the corrective pipeline: retrieve, grade, decide, fall back to PubMed, group by document
  answer.py        numbered sources + extractive summary (quoted sentences, cited), or a reasoned decline
  verify.py        sentence verification: numbers in the supporting passage + NLI entailment
  sources/
    pubmed.py      PubMed abstracts via NCBI E-utilities (sample library now, live fallback in Phase 3)
    statpearls.py  StatPearls chapter XML -> passages, one section at a time
training/build_rag_index.py         builds a library into models/rag/<name>/ (embeds on CPU, or takes a GPU-built index)
training/prepare_statpearls.py      StatPearls XML -> passages.jsonl (+ .gz) and source.json
notebooks/embed_statpearls_colab.ipynb   embeds the StatPearls passages on a Colab T4 GPU -> index.faiss
tests/test_rag_retrieval.py   unit and API tests (a fake embedder: no download, no network)
tests/test_rag_statpearls.py  StatPearls parsing tests (inline XML, no download)
training/calibrate_rag_grader.py    grading thresholds checked on 40 labelled questions
tests/test_rag_corrective.py  grading, decision, PubMed fallback, rewriting, endpoint (fake grader and PubMed)
training/check_rag_verifier.py      the verifier on 21 labelled claims against real StatPearls passages
tests/test_rag_answer.py      sources, extractive answer, verification, /rag/answer and /rag/verify (fake models)
backend/services/literatureAnswerService.js   Claude's summary from the sources, verified sentence by sentence
```

## How retrieval works

1. **Passages.** Documents are split into passages of about 300 words, ending at sentence boundaries. Each one
   keeps its title, source, identifier and link, so an answer can cite it.
2. **Embeddings.** [MedCPT](https://github.com/ncbi/MedCPT) (NCBI) has two encoders trained together on PubMed
   search logs: one for questions and one for articles. A question and the passages that answer it end up close
   together as 768-number vectors.
3. **Index.** All passage vectors are stored in a FAISS `IndexFlatIP`, an exact inner-product search. At a few
   hundred thousand passages this still takes milliseconds on a CPU, so no approximation is needed.
4. **Search.** The question is encoded with the query encoder and the k passages with the highest inner product
   are returned, with their sources and timings.

## Setup and use

```bash
cd ai-engine
pip install -r requirements-rag.txt --extra-index-url https://download.pytorch.org/whl/cpu
python training/build_rag_index.py sample        # ~1,000 PubMed review abstracts on 25 topics
```

The first build downloads the two MedCPT encoders (about 0.9 GB, cached by Hugging Face). The library is written
to `models/rag/sample/` (git-ignored, like the other trained models). The engine loads it on the first search,
so start-up stays fast, and it runs normally when the RAG packages are not installed.

| Endpoint | Purpose |
|---|---|
| `GET /rag/status` | whether the library is built and loaded, passage count, sources |
| `POST /rag/search` `{"query": "...", "k": 5}` | the k closest passages, with score, source, link and timing |

Both need the `X-Engine-Key` header, like the other engine endpoints. `RAG_LIBRARY` chooses the library served
(default `sample`) and `RAG_LIBRARIES_DIR` where libraries are kept.

## StatPearls library (Phase 2)

[StatPearls](https://www.ncbi.nlm.nih.gov/books/NBK430685/) is a peer-reviewed clinical review book on NCBI
Bookshelf that covers all of medicine. Its licence, stated in every chapter file, is **CC BY-NC-ND 4.0**:
non-commercial use is allowed if the authors and StatPearls are credited, and the text may not be altered. So
passages are shown word for word with the authors, the licence and a link to the chapter. A generated answer
(Phase 4) must be presented as our summary citing StatPearls, never as StatPearls text.

What is kept: every chapter section, chunked separately so a passage cites its section. What is left out:
chapters marked "(Archived)" (no longer maintained), "Review Questions" (quiz links and adverts),
"Continuing Education Activity", figures, in-text citation markers, and sections under 20 words.

```bash
# 1. download (about 2 GB streamed; only the chapter XML is kept) into data/raw/statpearls/ (git-ignored)
mkdir -p data/raw/statpearls && cd data/raw/statpearls
curl -sS https://ftp.ncbi.nlm.nih.gov/pub/litarch/3d/12/statpearls_NBK430685.tar.gz | tar -xz --wildcards '*.nxml'
cd ../../..
# 2. passages (seconds, on the laptop)
python training/prepare_statpearls.py
# 3. embeddings (Colab T4): upload passages.jsonl.gz and source.json to MyDrive/medpilot-rag/, run
#    notebooks/embed_statpearls_colab.ipynb, copy index.faiss and embed_info.json back to data/raw/statpearls/
# 4. assemble the library into models/rag/statpearls/ and run the test questions
python training/build_rag_index.py statpearls --passages data/raw/statpearls/passages.jsonl --index data/raw/statpearls/index.faiss
```

It is the default library (`RAG_LIBRARY=sample` serves the Phase 1 sample instead).

Built 2026-12-03: 9,654 files → 8,510 chapters (1,144 archived or empty, skipped) → 133,760 passages (median 203
words). Embedded on a Colab T4 in 15 min (fp16; min cosine to fp32 0.999999). The index is 411 MB, the whole
library folder 629 MB; a search takes about 60 ms on the laptop CPU. Checks: the passages Colab embedded have the
same SHA-256 as the laptop's, the index arrived with the same SHA-256, and the laptop's top-10 for each test
question is identical to Colab's. (That build drove Colab through the Colab MCP: Colab downloaded the archive and
ran the same parser, checked against the laptop's hash, instead of uploading `passages.jsonl.gz` to Drive.)

## Corrective retrieval (Phase 3)

`POST /rag/retrieve` `{"query": "...", "k": 5, "allowPubmed": true}` runs the corrective pipeline
([corrective.py](corrective.py)), after Corrective RAG (Yan et al., 2024):

1. **Retrieve.** The 24 nearest library passages, at most 2 from any one document (this fixes Phase 1's
   "same article twice"); the best 8 go on.
2. **Grade.** The MedCPT cross-encoder reads question and passage together and scores how well the passage
   answers it. Bi-encoder scores cannot do this: they sit between 60 and 70 for a dengue question and for
   "how to fix a car engine" alike. Grades: **relevant** ≥ 8, **partial** 3–8, **irrelevant** < 3 (dropped).
3. **Decide** on the best library grade:
   | Decision | Best score | What happens |
   |---|---|---|
   | correct | ≥ 8 | answered from the library |
   | ambiguous | 3–8 | library passages kept, PubMed searched as well |
   | incorrect | < 3 | library passages dropped, PubMed searched instead |

   A question asking for recent evidence ("latest", "updated guideline", a year from 2020 on) searches PubMed
   whatever the decision: a review book cannot be trusted to be current, and the cross-encoder cannot judge dates.
4. **Correct.** [query_rewrite.py](query_rewrite.py) turns the question into PubMed searches from strict to loose
   (recent reviews/guidelines/RCTs of the last 10 years → any article → key terms only) and stops at the first with
   3 or more results. The abstracts are graded on the same scale, since cross-encoder scores are comparable across
   sources.
5. **Answerable?** Only if at least one passage is graded relevant. Partial passages are returned as related
   reading but are never enough to answer from, so Phase 4 can decline instead of guessing.

The response carries the decision, a plain-language reason, every search sent to PubMed, each graded passage, the
passing passages grouped by document (title, authors or journal, licence, link), and timings. `/rag/search` stays
plain retrieval: the baseline Phase 6 compares against.

### Grading thresholds

From `training/calibrate_rag_grader.py` on 40 labelled questions (report: `models/rag/statpearls/grader_calibration.json`):

| | Questions | Best score (min / median / max) | correct | ambiguous | incorrect |
|---|---|---|---|---|---|
| Answerable from a clinical review book | 28 | 8.75 / 15.1 / 15.9 | 28 | 0 | 0 |
| Not (non-medical, too recent, too specific) | 12 | −9.9 / −0.9 / 9.9 | 1 | 2 | 9 |

No non-medical question scores above 1.3, and no answerable one below 8.75. The one "out" question graded correct
("What did WHO announce about mpox in November 2026?", 9.9: the library has an mpox chapter) contains a year, so the
recency rule sends it to PubMed anyway. This is a sanity set for choosing thresholds, not the evaluation (Phase 6).

### Speed and limits

- On the laptop CPU, grading is the slow step: ~0.5 s a passage. A library-only answer takes ~5 s; one that
  also searches PubMed takes 10–15 s; the first request adds ~10 s to load the models. On a GPU, grading takes
  milliseconds. int8 quantisation was tried and rejected: 2× faster, but it moved scores by up to 8 and changed
  the top passage in 2 of 5 questions.
- The cross-encoder judges whether a passage is **about** the question, not whether it contains the exact answer:
  for "the hazard ratio in the SURMOUNT-MMO trial", tirzepatide reviews score as relevant without stating it.
  Phase 4's sentence-level verification is what checks that each statement of the answer is supported.

## Cited answer and verification (Phase 4)

```
question ─► /rag/answer (engine) ─► numbered sources [1] [2] ... + extractive summary, or a reasoned decline
                │ answered and ANTHROPIC_API_KEY set (backend)
                ▼
         Claude writes 2-6 sentences from the numbered sources only, each citing its sources
                ▼
         /rag/verify (engine): each sentence against the passages it cites
                ▼
         supported sentences shown; the rest listed as removed, with the reason
```

**Extractive summary** ([answer.py](answer.py), no language model). The sentences of the relevant passages that
best answer the question (scored by the cross-encoder), word for word, at most 4, near-duplicates and questions
skipped, in reading order, each citing its source. It is always produced, it is what the doctor sees without a
Claude key, and it is the fallback whenever the generated summary cannot be shown. Quoting word for word also
respects StatPearls' no-derivatives licence.

**Generated summary** (backend, [literatureAnswerService.js](../../backend/services/literatureAnswerService.js)).
Claude receives the question (identifiers removed) and the numbered source excerpts, never patient data, and
returns sentences with citations in a fixed JSON schema. It is told to use only the sources, copy every number
exactly, and say what the sources do not cover. It uses the project's configured Claude model (`DIAGNOSIS_MODEL`,
default `claude-sonnet-5-5`), like the other AI features. Nothing is sent to Claude when retrieval declined.

**Verification** ([verify.py](verify.py)). Each generated sentence is checked against the passages it cites, only:

1. **Entailment.** An NLI model reads (passage, sentence) and estimates entailment and contradiction.
2. **Numbers.** Every number in the sentence must appear in a passage that entails it, so a "5" elsewhere in the
   chapter cannot vouch for "give it for 5 days".

Verdicts: **supported** (shown), **unsupported**, **contradicted**, **uncited** (removed, with the reason). The
doctor never sees an unverified generated sentence: if Claude fails, verification fails, or no sentence passes,
the extractive summary is shown instead.

**Choosing the NLI model** ([training/check_rag_verifier.py](../training/check_rag_verifier.py)): 21 claims written
against two real StatPearls passages: supported paraphrases, changed doses and durations, contradictions, and
statements the passage does not make.

| Model | Correct at entailment ≥ 0.5 | Supported claims | Other claims | CPU time a claim |
|---|---|---|---|---|
| **MoritzLaurer/DeBERTa-v3-base-mnli-fever-anli** (used) | **21 / 21** | 0.92–0.99 | ≤ 0.07 | 0.74 s |
| cross-encoder/nli-deberta-v3-base | 9 / 21 | ≤ 0.14 | ≤ 0.04 | 1.5 s |

The chosen checkpoint is stored in float16, which transformers keeps; on a CPU that took 19–34 s a claim, so it is
converted to float32. Claims are first checked against the cited passage sharing most words with them, and the
other cited passages only if that one does not support them.

Measured live: extractive answers in 6–17 s (CPU; the first request also loads the models), verification of a
3-sentence summary in 6 s. In a live check the verifier also marked "tympanostomy tubes after three episodes in six
months" as supported, which looked wrong but was right: the chapter's next passage says exactly that.

## Privacy

Only question text is sent anywhere: to NCBI when building, and in the PubMed fallback. The fallback sends a
rewritten keyword query, not the question: question words are dropped, and long numbers (phone or record
numbers), dates and e-mail addresses are removed first. A name typed into a question would still be sent, so the
"Ask a question" tab tells doctors not to include patient details, and its "Also search PubMed" box sends
`allowPubmed: false` when unticked, keeping retrieval local.

## In the app (Phase 5)

`POST /api/literature/ask` (backend, doctors only, AI rate limit) calls `/rag/answer`, has Claude write the
summary from the numbered sources, checks it with `/rag/verify` and falls back to the quoted summary on any failure
(details in backend/docs/api-routes.md). The doctor's Medical literature page has two tabs: "Search PubMed" (the
original search) and "Ask a question" (`?tab=ask`), which shows the summary with [n] citations and a "Checked" or
"Quoted" mark per sentence, the sentences removed by verification, what the sources do not cover, the numbered
sources with authors, licence and the passages used, how they were found, and the disclaimer. A question is only
posted when the doctor presses Ask, never from the URL, because it can call Claude.
