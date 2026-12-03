"""StatPearls (NCBI Bookshelf NBK430685): peer-reviewed clinical review chapters covering all of medicine.

The whole book is one archive on the NCBI Literature Archive FTP (ARCHIVE_URL, about 2 GB, mostly images). Each
chapter is a BITS XML file (article-<id>.nxml). This module turns those files into passages: one chapter is split
by section (Introduction, Etiology, Treatment / Management, ...) and each section is chunked on its own, so a
passage never mixes two sections and can cite the section it came from.

Licence: CC BY-NC-ND 4.0 (stated in every chapter's <permissions>). Non-commercial use with credit to the authors
and StatPearls is allowed; passages are shown word for word with the authors and a link, never altered.

Left out:
- chapters marked "(Archived)": StatPearls no longer maintains them, so they may be out of date;
- "Review Questions" (links to quizzes and adverts) and "Continuing Education Activity" (learning objectives,
  repeated in the chapter itself);
- figures, and the in-text citation markers ([1], [2], ...), which point to a reference list we do not show.
"""
from __future__ import annotations

import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Iterable, Iterator

from .. import config
from ..chunking import chunk_text
from ..passages import Passage

BOOK_ID = "NBK430685"
ARCHIVE_URL = "https://ftp.ncbi.nlm.nih.gov/pub/litarch/3d/12/statpearls_NBK430685.tar.gz"
BOOK_URL = f"https://www.ncbi.nlm.nih.gov/books/{BOOK_ID}/"
# Bookshelf resolves a chapter by its part id; the chapter files carry no NBK number of their own.
CHAPTER_URL = "https://www.ncbi.nlm.nih.gov/books/n/statpearls/{part_id}/"
LICENCE = "CC BY-NC-ND 4.0"
LICENCE_URL = "https://creativecommons.org/licenses/by-nc-nd/4.0/"

SKIPPED_SECTIONS = {"review questions", "continuing education activity", "references"}
ARCHIVED_MARK = "(archived)"
MAX_AUTHORS_SHOWN = 3

# Child elements of a <sec> that hold readable text. Anything else (fig, sec, title, ref-list) is not read as body.
_TEXT_BLOCKS = {"p", "list", "disp-quote", "boxed-text", "def-list"}


def _text(element: ET.Element | None) -> str:
    """Readable text of an element, without citation markers (<xref>) but keeping the text after them."""
    if element is None:
        return ""
    parts: list[str] = []

    def walk(node: ET.Element) -> None:
        if node.tag == "xref":
            parts.append(node.tail or "")
            return
        parts.append(node.text or "")
        for child in node:
            walk(child)
        if node is not element:
            parts.append(node.tail or "")

    walk(element)
    return " ".join("".join(parts).split())


def _table_text(table_wrap: ET.Element) -> str:
    """A table as sentences a retriever can match: its caption, then one line per row with cells joined by ' | '."""
    lines = []
    caption = _text(table_wrap.find("caption")) or _text(table_wrap.find("label"))
    if caption:
        lines.append(caption.rstrip(".") + ".")
    for row in table_wrap.iter("tr"):
        cells = [_text(cell) for cell in row if cell.tag in ("td", "th")]
        cells = [c for c in cells if c]
        if cells:
            lines.append(" | ".join(cells) + ".")
    return " ".join(lines)


def _sentence(text: str) -> str:
    """Bullet points have no full stop; add one so the sentence splitter and the encoder see separate items."""
    return text if not text or text[-1] in ".!?:;" else text + "."


def _block_text(block: ET.Element) -> str:
    if block.tag != "list":
        return _sentence(_text(block))
    items = []
    for item in block.findall("list-item"):
        # an item holds paragraphs and possibly a nested list; each becomes its own sentence
        items.extend(_block_text(child) for child in item if child.tag in _TEXT_BLOCKS)
    return " ".join(i for i in items if i)


def _section_body(sec: ET.Element) -> str:
    blocks = []
    for child in sec:
        if child.tag in _TEXT_BLOCKS:
            blocks.append(_block_text(child))
        elif child.tag == "table-wrap":
            blocks.append(_table_text(child))
    return " ".join(b for b in blocks if b)


def _sections(body: ET.Element) -> Iterator[tuple[str, str]]:
    """(section heading, text) for every section, depth first. A subsection is labelled 'Parent: Child'."""

    def walk(sec: ET.Element, parents: list[str]) -> Iterator[tuple[str, str]]:
        heading = _text(sec.find("title"))
        if heading.lower() in SKIPPED_SECTIONS:
            return
        path = parents + ([heading] if heading else [])
        text = _section_body(sec)
        if len(text.split()) >= config.CHUNK_MIN_WORDS:  # e.g. a one-line "Personnel" section: too little to retrieve
            yield ": ".join(path) or "Text", text
        for child in sec.findall("sec"):
            yield from walk(child, path)

    for sec in body.findall("sec"):
        yield from walk(sec, [])


def _authors(meta: ET.Element) -> list[str]:
    names = []
    for contrib in meta.iter("contrib"):
        if contrib.get("contrib-type", "author") != "author":
            continue
        name = contrib.find("name")
        surname = _text(name.find("surname")) if name is not None else ""
        if surname:
            names.append(f"{_text(name.find('given-names'))} {surname}".strip())
    return names


def parse_chapter(xml: str | bytes) -> dict | None:
    """One chapter as a dict, or None when it has no body text or is archived."""
    root = ET.fromstring(xml)
    part = root.find("book-part")
    if part is None:
        return None
    meta = part.find("book-part-meta")
    body = part.find("body")
    if meta is None or body is None:
        return None
    title = _text(meta.find("title-group/title"))
    if not title or title.lower().endswith(ARCHIVED_MARK):
        return None
    sections = list(_sections(body))
    if not sections:
        return None
    updated = meta.find("pub-history/date[@date-type='updated']/year")
    year = _text(updated)
    part_id = root.get("id", "")
    return {
        "part_id": part_id,
        "title": title,
        "authors": _authors(meta),
        "year": int(year) if year.isdigit() else None,
        "sections": sections,
    }


def chapter_to_passages(chapter: dict) -> Iterator[Passage]:
    authors = chapter["authors"]
    shown = ", ".join(authors[:MAX_AUTHORS_SHOWN]) + (" et al." if len(authors) > MAX_AUTHORS_SHOWN else "")
    meta = {"authors": shown, "book": "StatPearls", "publisher": "StatPearls Publishing",
            "licence": LICENCE, "licence_url": LICENCE_URL}
    n = 0
    for heading, text in chapter["sections"]:
        for chunk in chunk_text(text):
            yield Passage(
                id=f"statpearls:{chapter['part_id']}#{n}",
                source="statpearls",
                source_id=chapter["part_id"],
                title=chapter["title"],
                text=chunk,
                url=CHAPTER_URL.format(part_id=chapter["part_id"]),
                section=heading,
                year=chapter["year"],
                meta=meta,
            )
            n += 1


def read_chapters(folder: Path) -> Iterator[tuple[Path, dict | None]]:
    """Every article-*.nxml under folder, parsed. Unparseable files come back as (path, None) so they can be counted."""
    for path in sorted(folder.rglob("*.nxml")):
        try:
            yield path, parse_chapter(path.read_bytes())
        except ET.ParseError:
            yield path, None


def passages_from_folder(folder: Path, log=print) -> tuple[list[Passage], dict]:
    passages: list[Passage] = []
    files = kept = 0
    for files, (_, chapter) in enumerate(read_chapters(folder), start=1):
        if chapter is None:
            continue
        kept += 1
        passages.extend(chapter_to_passages(chapter))
        if kept % 1000 == 0:
            log(f"  {kept} chapters, {len(passages)} passages")
    source = {"name": "StatPearls", "url": BOOK_URL, "archive": ARCHIVE_URL, "licence": LICENCE,
              "licence_url": LICENCE_URL, "files": files, "chapters": kept, "skipped": files - kept,
              "note": "archived chapters, Review Questions and Continuing Education sections left out"}
    return passages, source


def chapters_to_passages(chapters: Iterable[dict]) -> Iterator[Passage]:
    for chapter in chapters:
        yield from chapter_to_passages(chapter)
