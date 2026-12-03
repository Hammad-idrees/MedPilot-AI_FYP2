"""Turns the StatPearls chapter XML into passages, ready to embed (Phase 2, step 1 of 2).

Download once (about 2 GB; only the chapter XML is kept, not the images):
    mkdir -p data/raw/statpearls && cd data/raw/statpearls
    curl -sS https://ftp.ncbi.nlm.nih.gov/pub/litarch/3d/12/statpearls_NBK430685.tar.gz | tar -xz --wildcards '*.nxml'

Then, from the ai-engine folder:
    python training/prepare_statpearls.py
writes data/raw/statpearls/passages.jsonl (+ .gz for upload) and source.json. Step 2 embeds them on a GPU (notebooks/
embed_statpearls_colab.ipynb) and saves the library to models/rag/statpearls/.
"""
import argparse
import gzip
import json
import shutil
import statistics
import sys
import time
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from rag.passages import write_passages  # noqa: E402
from rag.sources.statpearls import passages_from_folder  # noqa: E402

ENGINE_ROOT = Path(__file__).resolve().parent.parent
RAW = ENGINE_ROOT / "data" / "raw" / "statpearls"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--xml", type=Path, default=RAW, help="folder holding the article-*.nxml files")
    parser.add_argument("--out", type=Path, default=RAW, help="where passages.jsonl and source.json are written")
    args = parser.parse_args()

    started = time.time()
    passages, source = passages_from_folder(args.xml)
    if not passages:
        sys.exit(f"no passages found under {args.xml}")
    count = write_passages(args.out / "passages.jsonl", passages)
    # compressed copy to upload to Google Drive for the Colab notebook (about a third of the size)
    with (args.out / "passages.jsonl").open("rb") as plain, gzip.open(args.out / "passages.jsonl.gz", "wb") as packed:
        shutil.copyfileobj(plain, packed)
    source["passages"] = count
    (args.out / "source.json").write_text(json.dumps(source, indent=2), encoding="utf-8")

    words = [len(p.text.split()) for p in passages]
    print(f"{source['files']} files -> {source['chapters']} chapters ({source['skipped']} skipped) -> {count} passages"
          f" in {time.time() - started:.0f} s")
    print(f"words per passage: median {statistics.median(words):.0f}, min {min(words)}, max {max(words)},"
          f" total {sum(words):,}")
    print("most common sections:", ", ".join(f"{s} ({n})" for s, n in Counter(p.section for p in passages).most_common(8)))
    print(f"written to {args.out / 'passages.jsonl'}")


if __name__ == "__main__":
    main()
