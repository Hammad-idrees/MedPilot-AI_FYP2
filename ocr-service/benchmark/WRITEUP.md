# OCR benchmark write-up (2026-11-18)

Engine under test: Qwen2.5-VL 3B (`qwen2.5vl:3b`, Ollama 0.40.16) on an Apple Silicon Mac, `VISION_NUM_CTX=8192`,
vision only (no PaddleOCR fallback, no cross-check).

## Results

| Set | Reports | Rows found | Name | Value | Unit | Range | Value CER | s/page |
|---|---|---|---|---|---|---|---|---|
| Demo (clean, faded photocopy, handwritten phone photo) | 3 | 27/27 | 100% | 100% | 88.9% | 100% | 0.0% | 21.4 |
| Synthetic (CBC/LFT/RFT; clean, faded, phone-photo, low-res) | 30 | 180/180 | 100% | 100% | 100% | 100% | 0.0% | 16.5 |

Per-report tables: `results_demo_vision.md`, `results_synthetic_vision.md`.

- The previous PaddleOCR failures on the demo set (Hct 49.5 read as 495, dengue NS1 Positive read as Negative) did
  not occur: Hct 49.5 and Positive were both read correctly.
- Only error: the dengue row's unit came back as "Positive" instead of empty (demo 88.9% unit score).
- Fallback drills (Ollama stopped, timeout, corrupted output) pass over real HTTP: `test_fallback_drills.py`.

## Finding fixed during the run

The default `VISION_NUM_CTX=2048` truncated the model's reply mid-JSON (image tokens count against the context),
so every scan failed with `invalid_output` and fell back. Default raised to 8192.

## Limits of this evidence

- The synthetic reports are clean computer-drawn tables with mild degradation; 100% here does not predict
  accuracy on real scans, stamps, handwriting or unusual layouts.
- Flag accuracy is not measured by the harness (flags come from the rule engine, not the model).
- PaddleOCR-only and cross-check engines were not run (PaddleOCR hangs on macOS; needs Docker, Linux or Colab),
  so there is no head-to-head comparison yet.
- Peak RAM (about 150 MB) is the benchmark client only; the Ollama process holds the model separately.
- Speed: 15-22 s per page on this Mac. Acceptable for a receptionist workflow, slow for bulk scanning.

## Decision

Keep Qwen2.5-VL 3B as the primary reader. Nothing here justifies moving to 7B or fine-tuning, but the test is not
hard enough to rule them out. Before release: run 20+ real, de-identified scans and the PaddleOCR baseline in
Docker/Linux/Colab, then revisit.
