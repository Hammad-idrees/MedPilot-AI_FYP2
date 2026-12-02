# Fine-tuning Qwen2.5-VL-3B for lab-report reading (QLoRA)

The pre-trained model is adapted to our task instead of being used as-is. One contract is shared by data,
training, evaluation and serving: the production prompt (`vision_reader.VISION_PROMPT`) and output schema
(`vision_reader.VisionResponse`).

| File | Purpose |
|---|---|
| `make_dataset.py` | 840 synthetic labelled reports: 4 layouts (1 held out), 8 panels, synonyms, qualitative and `<`/`>` values, distractor flag column, ink-smudge abstention targets, stochastic scan/photo degradation pipeline |
| `train_qlora.py` | 4-bit NF4 QLoRA, LoRA r=16 on language-model attention + MLP (vision encoder frozen), answer-only loss, cosine LR, early stopping on validation loss |
| `evaluate.py` | Base vs fine-tuned: field accuracy, value CER, valid-JSON rate, abstention / hallucination rate, per-degradation breakdown, paired bootstrap CI |
| `export_merged.py`, `Modelfile` | Merge adapter in fp16 and import into Ollama (`VISION_MODEL=medpilot-qwen2.5vl-ft`) |
| `sft_utils.py` | Label masking, prediction parsing, metrics, bootstrap (unit-tested in `../test_finetune.py`) |
| `MedPilot_OCR_Finetune.ipynb` | Runs everything on a free Colab T4 GPU |

Run: open the notebook in Colab, or locally on a CUDA GPU:

```
pip install -r finetune/requirements-train.txt
python finetune/make_dataset.py
python finetune/evaluate.py predict --split test --tag base
python finetune/train_qlora.py
python finetune/evaluate.py predict --split test --tag qlora --adapter finetune/runs/qlora-r16/adapter
python finetune/evaluate.py compare
```

The development Mac (16 GB RAM, ~6 GB free disk) cannot hold the full-precision weights, so training and
evaluation run on a GPU machine; the dataset and tests run anywhere.
