"""Settings for the literature RAG package. Everything tunable lives here, not in the modules that use it."""
from __future__ import annotations

import os
from pathlib import Path

ENGINE_ROOT = Path(__file__).resolve().parent.parent
# Built libraries live next to the other trained artefacts (git-ignored): models/rag/<library>/
LIBRARIES_DIR = Path(os.environ.get("RAG_LIBRARIES_DIR", ENGINE_ROOT / "models" / "rag"))
# The library the API serves: "statpearls" (Phase 2, all of medicine) or "sample" (Phase 1, ~1,300 PubMed passages).
DEFAULT_LIBRARY = os.environ.get("RAG_LIBRARY", "statpearls")

# MedCPT (NCBI): encoders trained on PubMed search logs. The query and article encoders map a question and a
# passage into the same 768-dimensional space, where a higher inner product means a closer match.
QUERY_ENCODER = "ncbi/MedCPT-Query-Encoder"
ARTICLE_ENCODER = "ncbi/MedCPT-Article-Encoder"
EMBEDDING_DIM = 768
QUERY_MAX_TOKENS = 64      # MedCPT's query encoder was trained on short queries
ARTICLE_MAX_TOKENS = 512   # title + passage
EMBED_BATCH_SIZE = 16      # CPU-friendly; raise on a GPU

# Chunking: passages of about this many words, overlapping by whole sentences so no idea is cut in half.
CHUNK_MAX_WORDS = 300
CHUNK_OVERLAP_SENTENCES = 1
CHUNK_MIN_WORDS = 20       # shorter fragments carry too little to be worth retrieving

# Retrieval
DEFAULT_TOP_K = 5
MAX_TOP_K = 50
QUERY_MIN_CHARS = 3
QUERY_MAX_CHARS = 500

# ---- Phase 3: grading and correction (corrective RAG)
# The MedCPT cross-encoder reads the question and a passage together and returns a relevance score (a logit:
# above 0 leans relevant). Unlike the bi-encoder score it is comparable across questions and across sources, so
# one set of thresholds grades library and PubMed passages alike. Measured on the laptop CPU: ~0.5 s a passage at
# 512 tokens; int8 quantisation was 2x faster but moved scores by up to 8 and changed the top passage, so it is
# not used. 512 tokens are needed: the median StatPearls passage is 374 tokens.
CROSS_ENCODER = "ncbi/MedCPT-Cross-Encoder"
CROSS_MAX_TOKENS = 512
GRADE_BATCH_SIZE = 8

CANDIDATES_RETRIEVED = 24        # bi-encoder hits looked at
MAX_PASSAGES_PER_DOCUMENT = 2    # so one chapter cannot fill every slot (the Phase 1 duplicate problem)
CANDIDATES_GRADED = 8            # of those, graded by the cross-encoder (the expensive step)

# Grades, from training/calibrate_rag_grader.py (see rag/README.md, "Grading thresholds")
RELEVANT_SCORE = 8.0             # a passage at or above this answers the question
KEEP_SCORE = 3.0                 # below this a passage is discarded as irrelevant; between the two it is "partial"

# Correction: live PubMed when the library is not good enough, or when the question asks for recent evidence
PUBMED_ARTICLES = 10             # abstracts fetched (PubMed relevance order)
PUBMED_GRADED = 8                # of their passages, graded
PUBMED_YEARS = 10                # the first, preferred search looks at the last N years
PUBMED_MIN_RESULTS = 3           # fewer hits than this and the search is relaxed one step

# ---- Phase 4: the answer and its verification
# Extractive summary: the sentences of the relevant passages that best answer the question, quoted word for word
EXTRACT_SENTENCES = 4
EXTRACT_MIN_SCORE = 3.0          # a sentence scoring below this does not answer the question
EXTRACT_MIN_WORDS = 6
EXTRACT_MAX_WORDS = 80
EXTRACT_MAX_CANDIDATES = 48      # sentences scored (cheap: they are short)
EXTRACT_DUPLICATE_OVERLAP = 0.6  # share of words in common above which a sentence counts as a repeat

# Verification of generated sentences (rag/verify.py): numbers must appear in the cited source, and an NLI model
# must find the sentence entailed by a cited passage. Model and thresholds from the probe in rag/README.md.
NLI_MODEL = "MoritzLaurer/DeBERTa-v3-base-mnli-fever-anli"
NLI_MAX_TOKENS = 512
NLI_ENTAILMENT = 0.5             # entailment probability at or above which a sentence is supported
NLI_CONTRADICTION = 0.5          # contradiction probability at or above which it is contradicted
MAX_CLAIMS = 12                  # sentences verified in one request
MAX_SOURCES = 10

# File names inside a library folder
INDEX_FILE = "index.faiss"
PASSAGES_FILE = "passages.jsonl"
MANIFEST_FILE = "manifest.json"
