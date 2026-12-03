"""StatPearls chapter parsing: sections, citation markers, lists, tables, skipped content. No download needed."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from rag.sources.statpearls import chapter_to_passages, parse_chapter, passages_from_folder  # noqa: E402

FILLER = " ".join(["Dengue is transmitted by Aedes mosquitoes in tropical regions."] * 4)


def chapter(title="Dengue Fever", body=None, contribs=None):
    contribs = contribs if contribs is not None else (
        '<contrib contrib-type="author"><name><surname>Khan</surname><given-names>Ayesha</given-names></name></contrib>'
        '<contrib contrib-type="author"><name><surname>Lee</surname><given-names>Min</given-names></name></contrib>'
        '<contrib contrib-type="editor"><name><surname>Editor</surname><given-names>Ed</given-names></name></contrib>')
    body = body if body is not None else f"""
      <sec id="a.s1"><title>Continuing Education Activity</title><p>{FILLER}</p></sec>
      <sec id="a.s2"><title>Introduction</title>
        <p>{FILLER} Severe disease is rare.<xref ref-type="bibr" rid="r1">[1]</xref> It needs fluids.</p></sec>
      <sec id="a.s3"><title>Treatment / Management</title>
        <list list-type="bullet">
          <list-item><p>Give isotonic crystalloids for warning signs</p></list-item>
          <list-item><p>Avoid NSAIDs because of bleeding risk</p></list-item>
        </list>
        <table-wrap><caption><p>Fluid rates</p></caption><table><tbody>
          <tr><td>Warning signs</td><td>5-7 mL/kg/h</td></tr></tbody></table></table-wrap>
        <p>{FILLER}</p>
        <sec id="a.s3.1"><title>Shock</title><p>{FILLER} Give a 20 mL/kg bolus over 15 minutes.</p></sec></sec>
      <sec id="a.s4"><title>Personnel</title><p>A nurse.</p></sec>
      <sec id="a.s5"><title>Review Questions</title><p>{FILLER} Access free multiple choice questions.</p></sec>"""
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<book-part-wrapper id="article-123" content-type="chapter"><book-meta><book-title-group><book-title>StatPearls</book-title>
</book-title-group></book-meta><book-part book-part-type="chapter"><book-part-meta>
<title-group><title>{title}</title></title-group><contrib-group>{contribs}</contrib-group>
<pub-history><date date-type="updated"><day>1</day><month>2</month><year>2025</year></date></pub-history>
</book-part-meta><body>{body}</body></book-part></book-part-wrapper>"""


def test_metadata_and_authors():
    parsed = parse_chapter(chapter())
    assert parsed["part_id"] == "article-123"
    assert parsed["title"] == "Dengue Fever"
    assert parsed["year"] == 2025
    assert parsed["authors"] == ["Ayesha Khan", "Min Lee"]  # the editor is not an author


def test_sections_skip_review_questions_education_and_tiny_sections():
    headings = [h for h, _ in parse_chapter(chapter())["sections"]]
    assert headings == ["Introduction", "Treatment / Management", "Treatment / Management: Shock"]


def test_citation_markers_removed_but_following_text_kept():
    intro = dict(parse_chapter(chapter())["sections"])["Introduction"]
    assert "[1]" not in intro
    assert "Severe disease is rare. It needs fluids." in intro


def test_list_items_become_sentences_and_tables_are_read():
    treatment = dict(parse_chapter(chapter())["sections"])["Treatment / Management"]
    assert "Give isotonic crystalloids for warning signs. Avoid NSAIDs because of bleeding risk." in treatment
    assert "Fluid rates. Warning signs | 5-7 mL/kg/h." in treatment
    assert "20 mL/kg bolus" not in treatment  # the subsection is its own section


def test_archived_and_empty_chapters_skipped():
    assert parse_chapter(chapter(title="Old Test (Archived)")) is None
    assert parse_chapter(chapter(body="")) is None


def test_passages_carry_citation_details():
    passages = list(chapter_to_passages(parse_chapter(chapter())))
    assert [p.id for p in passages] == [f"statpearls:article-123#{i}" for i in range(len(passages))]
    first = passages[0]
    assert first.source == "statpearls" and first.section == "Introduction"
    assert first.url == "https://www.ncbi.nlm.nih.gov/books/n/statpearls/article-123/"
    assert first.meta["authors"] == "Ayesha Khan, Min Lee"
    assert first.meta["licence"] == "CC BY-NC-ND 4.0"


def test_folder_counts_broken_and_skipped_files(tmp_path):
    (tmp_path / "article-1.nxml").write_text(chapter(), encoding="utf-8")
    (tmp_path / "article-2.nxml").write_text(chapter(title="X (Archived)"), encoding="utf-8")
    (tmp_path / "article-3.nxml").write_text("<not-closed>", encoding="utf-8")
    passages, source = passages_from_folder(tmp_path, log=lambda *_: None)
    assert (source["files"], source["chapters"], source["skipped"]) == (3, 1, 2)
    assert passages and source["licence"] == "CC BY-NC-ND 4.0"
