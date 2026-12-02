"""Tests for the fine-tuning data pipeline and evaluation maths (no GPU, no torch)."""
import json
import os
import re

import pytest

from finetune import make_dataset
from finetune.sft_utils import (IGNORE_INDEX, abstention_counts, mask_labels, paired_bootstrap,
                                parse_prediction, score_example)
from finetune.train_qlora import LM_TARGETS
from vision_reader import VISION_PROMPT, VisionResponse


@pytest.fixture(scope="module")
def dataset(tmp_path_factory):
    out = tmp_path_factory.mktemp("ds")
    make_dataset.build(str(out), {"train": 9, "val": 3, "test": 3, "test_layout": 3}, seed=3)
    return out, {s: [json.loads(l) for l in open(out / f"{s}.jsonl")] for s in ("train", "val", "test", "test_layout")}


def test_targets_satisfy_production_schema_and_prompt(dataset):
    out, splits = dataset
    for examples in splits.values():
        for ex in examples:
            user, assistant = ex["messages"]
            assert user["content"][1]["text"] == VISION_PROMPT
            VisionResponse.model_validate_json(assistant["content"][0]["text"])
            assert os.path.exists(out / ex["image"])


def test_heldout_layout_only_in_its_split(dataset):
    _out, splits = dataset
    for split in ("train", "val", "test"):
        assert all(ex["meta"]["layout"] != make_dataset.HELDOUT_LAYOUT for ex in splits[split])
    assert all(ex["meta"]["layout"] == make_dataset.HELDOUT_LAYOUT for ex in splits["test_layout"])


def test_unreadable_cells_have_empty_targets(dataset):
    _out, splits = dataset
    seen = 0
    for examples in splits.values():
        for ex in examples:
            rows = json.loads(ex["messages"][1]["content"][0]["text"])["rows"]
            for i in ex["meta"]["unreadable"]:
                assert rows[i]["value"] == ""
                seen += 1
    assert seen > 0


def test_flag_column_never_leaks_into_value():
    import random

    rng = random.Random(0)
    for panel in make_dataset.PANELS:
        for row in make_dataset.sample_rows(rng, panel):
            assert row["value"] not in {"H", "L"}


def test_generation_is_deterministic(tmp_path):
    counts = {"train": 2, "val": 1, "test": 1, "test_layout": 1}
    make_dataset.build(str(tmp_path / "a"), counts, seed=5)
    make_dataset.build(str(tmp_path / "b"), counts, seed=5)
    assert (tmp_path / "a" / "train.jsonl").read_text() == (tmp_path / "b" / "train.jsonl").read_text()


def test_mask_labels_supervises_only_the_answer():
    header, pad = [7, 8], 0
    ids = [1, 2, 7, 8, 3, 7, 8, 40, 41, 42, 0, 0]
    labels = mask_labels(ids, header, pad)
    assert labels[:7] == [IGNORE_INDEX] * 7  # everything through the LAST assistant header
    assert labels[7:10] == [40, 41, 42]
    assert labels[10:] == [IGNORE_INDEX, IGNORE_INDEX]


def test_mask_labels_without_header_masks_everything():
    assert set(mask_labels([1, 2, 3], [9], 0)) == {IGNORE_INDEX}


def test_lora_targets_exclude_vision_encoder():
    assert re.fullmatch(LM_TARGETS, "model.language_model.layers.3.self_attn.q_proj")
    assert re.fullmatch(LM_TARGETS, "model.layers.0.mlp.down_proj")
    assert not re.fullmatch(LM_TARGETS, "model.visual.blocks.2.mlp.gate_proj")
    assert not re.fullmatch(LM_TARGETS, "model.visual.blocks.2.attn.qkv")


def _example(rows, unreadable=()):
    body = {"rows": rows, "metadata": {"reportType": "", "labName": "", "labDate": "", "referringPhysician": ""}}
    return {"messages": [{}, {"content": [{"text": json.dumps(body)}]}], "meta": {"unreadable": list(unreadable)}}


ROWS = [{"testName": "Hemoglobin", "value": "13.2", "unit": "g/dL", "referenceRange": "13.0 - 17.0"},
        {"testName": "MCV", "value": "", "unit": "fL", "referenceRange": "80.0 - 100.0"}]


def test_parse_prediction_handles_fences_and_garbage():
    body = json.loads(_example(ROWS)["messages"][1]["content"][0]["text"])
    rows, valid = parse_prediction("```json\n" + json.dumps(body) + "\n```")
    assert valid and rows[0]["value"] == "13.2"
    assert parse_prediction("not json") == (None, False)


def test_hallucination_is_counted_on_destroyed_cells():
    invented = [dict(ROWS[0]), dict(ROWS[1], value="91.0")]
    assert abstention_counts(ROWS, invented, [1]) == {"unreadable": 1, "abstained": 0, "hallucinated": 1}
    assert abstention_counts(ROWS, ROWS, [1]) == {"unreadable": 1, "abstained": 1, "hallucinated": 0}


def test_score_example_perfect_prediction():
    ex = _example(ROWS, [1])
    scored = score_example(ex, ex["messages"][1]["content"][0]["text"])
    assert scored["value"] == 2 and scored["schema_valid"] == 1 and scored["abstained"] == 1


def test_paired_bootstrap_detects_a_real_improvement():
    base = [0.6, 0.7, 0.5, 0.8, 0.6, 0.7, 0.65, 0.55]
    tuned = [b + 0.2 for b in base]
    result = paired_bootstrap(base, tuned, iterations=500, seed=0)
    assert result["delta"] == pytest.approx(0.2)
    assert result["ci95"][0] > 0 and result["p_value"] == 0


def test_paired_bootstrap_rejects_mismatched_inputs():
    with pytest.raises(ValueError):
        paired_bootstrap([1.0], [1.0, 2.0])
