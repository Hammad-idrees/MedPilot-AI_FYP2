"""QLoRA fine-tuning of Qwen2.5-VL-3B-Instruct on the MedPilot lab-report dataset (GPU: Colab T4 or better).

    pip install -r finetune/requirements-train.txt
    python finetune/make_dataset.py
    python finetune/train_qlora.py --data finetune/data --out finetune/runs/qlora-r16

Method
  * 4-bit NF4 quantised base with double quantisation (QLoRA), fp16 compute: fits a 16 GB T4.
  * LoRA (rank r, alpha 2r, dropout 0.05) on every attention and MLP projection of the *language model* only.
    The vision encoder and the vision-language merger stay frozen: the pre-trained encoder already sees text
    well; the errors we target (copying flags into value, inventing unreadable digits, unit/value confusion,
    unfamiliar layouts) are decoding errors in the language model.
  * Loss only on the assistant JSON (prompt and image tokens masked, see sft_utils.mask_labels).
  * Images resized to the same longest side the service sends to Ollama (VISION_MAX_IMAGE_SIDE, 1280) and
    JPEG round-tripped at the same quality, so the train and serve input distributions match.
  * Cosine LR schedule with warm-up, gradient checkpointing, gradient accumulation, best checkpoint by
    validation loss with early stopping.
"""
import argparse
import io
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from sft_utils import load_jsonl, mask_labels  # noqa: E402

LM_TARGETS = r".*\.layers\.\d+\.(self_attn\.(q|k|v|o)_proj|mlp\.(gate|up|down)_proj)"  # LM blocks only; vision blocks are "visual.blocks.N"


def serving_view(image, max_side=1280):
    """Reproduce vision_reader._encode_image: RGB, thumbnail to max_side, JPEG q85."""
    from PIL import Image

    image = image.convert("RGB")
    image.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=85, optimize=True)
    buffer.seek(0)
    return Image.open(buffer).convert("RGB")


class Collator:
    def __init__(self, processor, data_dir, max_side):
        self.processor = processor
        self.data_dir = data_dir
        self.max_side = max_side
        tokenizer = processor.tokenizer
        self.header_ids = tokenizer.encode("<|im_start|>assistant\n", add_special_tokens=False)
        self.pad_id = tokenizer.pad_token_id

    def __call__(self, examples):
        import torch
        from PIL import Image

        texts, images = [], []
        for ex in examples:
            texts.append(self.processor.apply_chat_template(ex["messages"], tokenize=False))
            images.append([serving_view(Image.open(os.path.join(self.data_dir, ex["image"])), self.max_side)])
        batch = self.processor(text=texts, images=images, return_tensors="pt", padding=True)
        labels = [mask_labels(ids.tolist(), self.header_ids, self.pad_id) for ids in batch["input_ids"]]
        batch["labels"] = torch.tensor(labels, dtype=torch.long)
        return batch


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", default="Qwen/Qwen2.5-VL-3B-Instruct")
    parser.add_argument("--data", default=os.path.join(HERE, "data"))
    parser.add_argument("--out", default=os.path.join(HERE, "runs", "qlora-r16"))
    parser.add_argument("--epochs", type=float, default=2)
    parser.add_argument("--lr", type=float, default=2e-4)
    parser.add_argument("--rank", type=int, default=16)
    parser.add_argument("--batch", type=int, default=1)
    parser.add_argument("--grad-accum", type=int, default=8)
    parser.add_argument("--max-side", type=int, default=1280)
    parser.add_argument("--max-pixels", type=int, default=1280 * 28 * 28, help="caps visual tokens (~1280)")
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    import torch
    from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
    from transformers import (AutoProcessor, BitsAndBytesConfig, EarlyStoppingCallback,
                              Qwen2_5_VLForConditionalGeneration, Trainer, TrainingArguments, set_seed)

    set_seed(args.seed)
    bf16 = torch.cuda.is_available() and torch.cuda.is_bf16_supported()
    dtype = torch.bfloat16 if bf16 else torch.float16
    processor = AutoProcessor.from_pretrained(args.model, min_pixels=256 * 28 * 28, max_pixels=args.max_pixels)
    processor.tokenizer.padding_side = "right"
    model = Qwen2_5_VLForConditionalGeneration.from_pretrained(
        args.model,
        quantization_config=BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4",
                                               bnb_4bit_use_double_quant=True, bnb_4bit_compute_dtype=dtype),
        torch_dtype=dtype, device_map="auto")
    model = prepare_model_for_kbit_training(model, use_gradient_checkpointing=True)
    lora = LoraConfig(r=args.rank, lora_alpha=2 * args.rank, lora_dropout=0.05, bias="none",
                      target_modules=LM_TARGETS, task_type="CAUSAL_LM")
    model = get_peft_model(model, lora)
    trainable = [n for n, p in model.named_parameters() if p.requires_grad]
    assert trainable and not any("visual" in n for n in trainable), "LoRA must not touch the vision encoder"
    model.print_trainable_parameters()

    train, val = load_jsonl(os.path.join(args.data, "train.jsonl")), load_jsonl(os.path.join(args.data, "val.jsonl"))
    training_args = TrainingArguments(
        output_dir=args.out, num_train_epochs=args.epochs, learning_rate=args.lr,
        per_device_train_batch_size=args.batch, per_device_eval_batch_size=args.batch,
        gradient_accumulation_steps=args.grad_accum, lr_scheduler_type="cosine", warmup_ratio=0.05,
        weight_decay=0.0, max_grad_norm=1.0, bf16=bf16, fp16=not bf16, logging_steps=5,
        eval_strategy="steps", eval_steps=25, save_strategy="steps", save_steps=25, save_total_limit=2,
        load_best_model_at_end=True, metric_for_best_model="eval_loss", greater_is_better=False,
        gradient_checkpointing=True, gradient_checkpointing_kwargs={"use_reentrant": False},
        remove_unused_columns=False, dataloader_num_workers=2, report_to="none", seed=args.seed)
    trainer = Trainer(model=model, args=training_args, train_dataset=train, eval_dataset=val,
                      data_collator=Collator(processor, args.data, args.max_side),
                      callbacks=[EarlyStoppingCallback(early_stopping_patience=3)])
    trainer.train()
    best = os.path.join(args.out, "adapter")
    trainer.save_model(best)
    processor.save_pretrained(best)
    with open(os.path.join(args.out, "train_log.json"), "w") as handle:
        json.dump({"args": vars(args), "log_history": trainer.state.log_history,
                   "best_checkpoint": trainer.state.best_model_checkpoint}, handle, indent=1)
    print(f"adapter saved to {best}")


if __name__ == "__main__":
    main()
