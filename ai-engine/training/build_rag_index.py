"""Builds a literature library for the RAG retriever: passages -> MedCPT vectors -> FAISS index on disk.

Run from the ai-engine folder:
    python training/build_rag_index.py sample                    # ~1,000 PubMed abstracts, for testing (Phase 1)
    python training/build_rag_index.py <name> --passages f.jsonl # any prepared passages file (Phase 2 onwards)
    python training/build_rag_index.py statpearls --passages data/raw/statpearls/passages.jsonl \
        --index data/raw/statpearls/index.faiss                  # vectors already made on a GPU (Colab notebook)

The library is written to models/rag/<name>/ (git-ignored). A few test questions are run at the end, with timings.
"""
import argparse
import json
import sys
import time
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from rag import config  # noqa: E402
from rag.embedder import MedCPTEmbedder  # noqa: E402
from rag.index import VectorIndex  # noqa: E402
from rag.passages import PassageStore, read_passages  # noqa: E402
from rag.retriever import Retriever  # noqa: E402
from rag.sources.pubmed import PubMedClient, articles_to_passages  # noqa: E402

# Broad clinical topics for the sample library: common conditions plus treatment and diagnosis questions, so the
# test questions below have something to find. Reviews and guidelines are preferred because they summarise.
SAMPLE_TOPICS = [
    "dengue fever management", "malaria treatment artemisinin", "typhoid fever diagnosis treatment",
    "pulmonary tuberculosis treatment regimen", "community-acquired pneumonia antibiotics",
    "viral hepatitis B treatment", "urinary tract infection antibiotic", "acute gastroenteritis oral rehydration",
    "asthma inhaled corticosteroids", "gastroesophageal reflux disease proton pump inhibitor",
    "peptic ulcer Helicobacter pylori eradication", "migraine acute treatment", "allergic rhinitis treatment",
    "influenza antiviral oseltamivir", "acute bronchitis antibiotics", "streptococcal pharyngitis",
    "acute sinusitis management", "type 2 diabetes metformin", "hypertension first-line treatment",
    "heart failure reduced ejection fraction therapy", "chronic kidney disease management", "sepsis early management",
    "iron deficiency anaemia treatment", "chickenpox varicella", "stroke thrombolysis",
]
SAMPLE_FILTER = "(review[pt] OR guideline[pt] OR systematic[sb])"
SAMPLE_PER_TOPIC = 45

TEST_QUESTIONS = [
    "What fluids should be given in dengue with warning signs?",
    "How long should antibiotics be given for community-acquired pneumonia?",
    "First-line treatment for uncomplicated falciparum malaria",
    "Which drugs eradicate Helicobacter pylori?",
    "When should oseltamivir be started in influenza?",
]


def sample_passages(log=print):
    client = PubMedClient()
    pmids: list[str] = []
    for topic in SAMPLE_TOPICS:
        found = client.search_ids(f"({topic}) AND {SAMPLE_FILTER} AND hasabstract", SAMPLE_PER_TOPIC)
        pmids.extend(p for p in found if p not in pmids)
        log(f"  {topic}: {len(found)} articles")
    log(f"fetching {len(pmids)} abstracts ...")
    articles = client.fetch_articles(pmids)
    sources = [{"name": "PubMed abstracts", "url": "https://pubmed.ncbi.nlm.nih.gov/", "articles": len(articles),
                "topics": SAMPLE_TOPICS, "filter": SAMPLE_FILTER,
                "licence": "Abstracts are shown with a link to PubMed; copyright stays with the publishers."}]
    return list(articles_to_passages(articles)), sources


def prebuilt_library(index_path: Path, passages: list, name: str, sources: list[dict]) -> VectorIndex:
    """Wraps vectors embedded elsewhere. VectorIndex refuses a vector count that does not match the passages."""
    import faiss

    index = faiss.read_index(str(index_path))
    if index.d != config.EMBEDDING_DIM:
        raise SystemExit(f"{index_path} has {index.d}-dimensional vectors, expected {config.EMBEDDING_DIM}")
    info_file = index_path.parent / "embed_info.json"
    info = json.loads(info_file.read_text(encoding="utf-8")) if info_file.exists() else {}
    manifest = {
        "name": name,
        "built_on": date.today().isoformat(),
        "passages": len(passages),
        "dimension": index.d,
        "index_type": "IndexFlatIP (exact inner product)",
        "query_encoder": config.QUERY_ENCODER,
        "article_encoder": info.get("article_encoder", config.ARTICLE_ENCODER),
        "embedded_on": info.get("gpu", "external"),
        "embedding_precision": info.get("precision"),
        "sources": sources,
        "build_seconds": info.get("embed_seconds"),
    }
    return VectorIndex(index, PassageStore(passages), manifest)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("library", help="library name, e.g. 'sample'")
    parser.add_argument("--passages", type=Path, help="a passages .jsonl file (default for 'sample': fetch from PubMed)")
    parser.add_argument("--index", type=Path, help="a FAISS index already built from these passages, in the same order "
                                                   "(skips embedding; source.json and embed_info.json beside it are read)")
    args = parser.parse_args()

    started = time.time()
    if args.passages:
        passages = list(read_passages(args.passages))
        source_file = args.passages.parent / "source.json"
        sources = [json.loads(source_file.read_text(encoding="utf-8"))] if source_file.exists() else [{"name": args.passages.name}]
    elif args.library == "sample":
        print("collecting the sample library from PubMed ...")
        passages, sources = sample_passages()
    else:
        parser.error("give --passages for any library other than 'sample'")

    if args.index:
        library = prebuilt_library(args.index, passages, args.library, sources)
        print(f"{len(passages)} passages; vectors from {args.index} ({library.manifest.get('embedded_on', 'GPU')})")
    else:
        print(f"{len(passages)} passages; embedding with {config.ARTICLE_ENCODER} (CPU) ...")
        library = VectorIndex.build(passages, MedCPTEmbedder(), args.library, sources)
    folder = config.LIBRARIES_DIR / args.library
    library.save(folder)
    print(f"saved {folder} in {time.time() - started:.0f} s")

    print("\ntest questions:")
    retriever = Retriever(args.library)
    retriever.search(TEST_QUESTIONS[0], 1)  # warm-up: loads the query encoder
    for question in TEST_QUESTIONS:
        result = retriever.search(question, 3)
        print(f"\nQ: {question}   ({result['timing']['totalMs']} ms)")
        for hit in result["hits"]:
            print(f"  {hit['rank']}. [{hit['score']:.1f}] {hit['title'][:110]}")


if __name__ == "__main__":
    main()
