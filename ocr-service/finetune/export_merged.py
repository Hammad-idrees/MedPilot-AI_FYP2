"""Merge the LoRA adapter into the full-precision base so it can be served (run on the GPU machine).

    python finetune/export_merged.py --adapter finetune/runs/qlora-r16/adapter --out finetune/runs/merged

Then serve it locally, either:
  * Ollama:  ollama create medpilot-qwen2.5vl-ft -f finetune/Modelfile   (Modelfile: FROM ./runs/merged)
             and set VISION_MODEL=medpilot-qwen2.5vl-ft. The service code does not change.
  * or any OpenAI/Ollama-compatible local server that loads Hugging Face Qwen2.5-VL weights.
The merge is done in fp16 (not on the 4-bit model) so no quantisation error is baked into the weights;
quantise afterwards for serving (ollama create --quantize q4_K_M).
"""
import argparse


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default="Qwen/Qwen2.5-VL-3B-Instruct")
    parser.add_argument("--adapter", required=True)
    parser.add_argument("--out", required=True)
    args = parser.parse_args()

    import torch
    from peft import PeftModel
    from transformers import AutoProcessor, Qwen2_5_VLForConditionalGeneration

    base = Qwen2_5_VLForConditionalGeneration.from_pretrained(args.model, torch_dtype=torch.float16, device_map="cpu")
    merged = PeftModel.from_pretrained(base, args.adapter).merge_and_unload()
    merged.save_pretrained(args.out, safe_serialization=True)
    AutoProcessor.from_pretrained(args.adapter).save_pretrained(args.out)
    print(f"merged model written to {args.out}")


if __name__ == "__main__":
    main()
