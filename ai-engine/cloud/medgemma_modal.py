"""MedGemma on Modal: the language model for Diagnosis 2.0's free-text understanding and evidence review.

Budget rules (Modal credit is limited):
  * weights are downloaded once into a Modal Volume by a CPU function (no GPU time spent downloading);
  * the GPU container shuts down after 60 s idle (scaledown_window) and every call has a hard timeout;
  * `modal run` (testing) stops everything at the end; `modal deploy` (for the app) only when approved.

Needs a Modal secret named "huggingface" holding HF_TOKEN (MedGemma is gated: accept its terms on Hugging Face).

Two sizes (switch with MEDGEMMA_MODEL in the app, see diagnosis_v2/llm/modal_medgemma.py):
  MedGemma      google/medgemma-4b-it        L4 (24 GB)   the everyday model (~$0.80/h while running)
  MedGemma27    google/medgemma-27b-text-it  A100-80GB    vLLM serving: offline comparison + demo day (~$2.50/h)
  MedGemma27HF  the same 27B with plain transformers generate: fallback if vLLM fails (slow: 70-300 s a review)
vLLM (paged attention, CUDA graphs, batching) is expected to cut a 27B review from minutes to ~10-20 s.
NOT yet run on Modal: the first run of MedGemma27 is its test.

Run from the ai-engine folder:
    python -m modal run cloud/medgemma_modal.py::download                                   # 4B weights (CPU)
    python -m modal run cloud/medgemma_modal.py::download --model-id google/medgemma-27b-text-it   # 27B (~55 GB, CPU)
    python -m modal run cloud/medgemma_modal.py                    # smoke test: one question on an L4 GPU
    python -m modal run cloud/medgemma_modal.py --size 27b         # smoke test on the A100 (ask before: costs more)
"""
import time

import modal

APP_NAME = "medpilot-medgemma"
DEFAULT_MODEL = "google/medgemma-4b-it"
MODEL_27B = "google/medgemma-27b-text-it"
CACHE_DIR = "/cache"

app = modal.App(APP_NAME)
volume = modal.Volume.from_name("medpilot-hf-cache", create_if_missing=True)
hf_secret = modal.Secret.from_name("huggingface")

image = (
    modal.Image.debian_slim(python_version="3.12")
    .pip_install("torch==2.6.0", "transformers==4.53.2", "accelerate==1.8.1", "huggingface_hub==0.33.4",
                 "pillow==11.3.0")  # the 4B processor loads an image processor even for text-only prompts
    .env({"HF_HOME": CACHE_DIR, "TOKENIZERS_PARALLELISM": "false"})
)

# vLLM brings its own matching torch/transformers, so it gets a separate image
vllm_image = (
    modal.Image.debian_slim(python_version="3.12")
    # transformers pinned: vllm 0.9.2 with a newer one crashed at start ("'aimv2' is already used by a Transformers
    # config"); 4.53.2 is the version vllm 0.9.2 was released against
    .pip_install("vllm==0.9.2", "transformers==4.53.2")
    .env({"HF_HOME": CACHE_DIR, "TOKENIZERS_PARALLELISM": "false", "VLLM_WORKER_MULTIPROC_METHOD": "spawn"})
)
VLLM_MAX_LEN = 8192   # our longest prompt (the review) is ~2-3k tokens plus up to 700 new ones


@app.function(image=image, volumes={CACHE_DIR: volume}, secrets=[hf_secret], timeout=3600, cpu=2, memory=4096)
def download(model_id: str = DEFAULT_MODEL) -> str:
    """Downloads the weights into the shared volume on a CPU container (cheap); later GPU starts read them from there."""
    from huggingface_hub import snapshot_download

    started = time.time()
    path = snapshot_download(model_id, allow_patterns=["*.json", "*.safetensors", "*.model", "*.txt", "*.jinja"])
    volume.commit()
    return f"{model_id} -> {path} in {time.time() - started:.0f} s"


# L4 rather than T4: Gemma 3 needs bfloat16 (T4 has no bf16 support, and float16 can overflow in Gemma 3).
@app.cls(image=image, gpu="L4", volumes={CACHE_DIR: volume}, secrets=[hf_secret], timeout=600, scaledown_window=60)
class MedGemma:
    model_id: str = modal.parameter(default=DEFAULT_MODEL)

    @modal.enter()
    def load(self) -> None:
        import torch
        from transformers import AutoModelForImageTextToText, AutoProcessor

        started = time.time()
        self.processor = AutoProcessor.from_pretrained(self.model_id)
        self.model = AutoModelForImageTextToText.from_pretrained(self.model_id, torch_dtype=torch.bfloat16, device_map="cuda")
        self.model.eval()
        self.load_seconds = round(time.time() - started, 1)

    @modal.method()
    def generate(self, system: str, prompt: str, max_tokens: int = 512, temperature: float = 0.0) -> dict:
        messages = [
            {"role": "system", "content": [{"type": "text", "text": system}]},
            {"role": "user", "content": [{"type": "text", "text": prompt}]},
        ]
        return _generate(self.model, self.processor, messages, max_tokens, temperature, self.load_seconds)


def _generate(model, processor, messages, max_tokens: int, temperature: float, load_seconds: float) -> dict:
    import torch

    inputs = processor.apply_chat_template(messages, add_generation_prompt=True, tokenize=True,
                                           return_dict=True, return_tensors="pt").to(model.device)
    prompt_tokens = inputs["input_ids"].shape[-1]
    started = time.time()
    with torch.inference_mode():
        output = model.generate(**inputs, max_new_tokens=max_tokens, do_sample=temperature > 0,
                                **({"temperature": temperature} if temperature > 0 else {}))
    new_tokens = output[0][prompt_tokens:]
    return {"text": processor.decode(new_tokens, skip_special_tokens=True).strip(),
            "prompt_tokens": int(prompt_tokens), "new_tokens": int(new_tokens.shape[-1]),
            "generate_seconds": round(time.time() - started, 1), "load_seconds": load_seconds}


# 27B text-only model in bfloat16 needs ~55 GB of GPU memory: A100-80GB. Used offline and on demo day only.
@app.cls(image=vllm_image, gpu="A100-80GB", volumes={CACHE_DIR: volume}, secrets=[hf_secret], timeout=900,
         scaledown_window=60)
class MedGemma27:
    """vLLM engine: same generate() as the other classes, plus generate_many() for batches (Phase 9 comparison)."""

    @modal.enter()
    def load(self) -> None:
        from vllm import LLM

        started = time.time()
        self.llm = LLM(model=MODEL_27B, dtype="bfloat16", max_model_len=VLLM_MAX_LEN, gpu_memory_utilization=0.90,
                       seed=0)
        self.load_seconds = round(time.time() - started, 1)

    def _run(self, requests: list[tuple[str, str]], max_tokens: int, temperature: float) -> list[dict]:
        from vllm import SamplingParams

        params = SamplingParams(max_tokens=max_tokens, temperature=temperature, seed=0)
        conversations = [[{"role": "system", "content": s}, {"role": "user", "content": p}] for s, p in requests]
        started = time.time()
        outputs = self.llm.chat(conversations, params, use_tqdm=False)
        seconds = round(time.time() - started, 1)
        return [{"text": o.outputs[0].text.strip(), "prompt_tokens": len(o.prompt_token_ids),
                 "new_tokens": len(o.outputs[0].token_ids), "generate_seconds": seconds,
                 "load_seconds": self.load_seconds} for o in outputs]

    @modal.method()
    def generate(self, system: str, prompt: str, max_tokens: int = 512, temperature: float = 0.0) -> dict:
        return self._run([(system, prompt)], max_tokens, temperature)[0]

    @modal.method()
    def generate_many(self, requests: list[tuple[str, str]], max_tokens: int = 512, temperature: float = 0.0) -> list[dict]:
        """Many prompts in one batched call: much faster than one by one (generate_seconds is for the whole batch)."""
        return self._run(requests, max_tokens, temperature)


# fallback: plain transformers (worked in the Phase 6 check, but 70-300 s a review)
@app.cls(image=image, gpu="A100-80GB", volumes={CACHE_DIR: volume}, secrets=[hf_secret], timeout=900, scaledown_window=60)
class MedGemma27HF:
    @modal.enter()
    def load(self) -> None:
        import torch
        from transformers import AutoModelForCausalLM, AutoTokenizer

        started = time.time()
        self.tokenizer = AutoTokenizer.from_pretrained(MODEL_27B)
        self.model = AutoModelForCausalLM.from_pretrained(MODEL_27B, torch_dtype=torch.bfloat16, device_map="cuda")
        self.model.eval()
        self.load_seconds = round(time.time() - started, 1)

    @modal.method()
    def generate(self, system: str, prompt: str, max_tokens: int = 512, temperature: float = 0.0) -> dict:
        messages = [{"role": "system", "content": system}, {"role": "user", "content": prompt}]
        return _generate(self.model, self.tokenizer, messages, max_tokens, temperature, self.load_seconds)


@app.local_entrypoint()
def main(size: str = "4b") -> None:
    system = "You are a careful clinical assistant. Answer briefly."
    prompt = ("A 25-year-old in August has high fever for 4 days, pain behind the eyes, joint pain and a rash, "
              "and no cough. Platelets are 62 x10^3/uL. List the three most likely diagnoses, one line each.")
    model = {"27b": MedGemma27, "27b-hf": MedGemma27HF}.get(size, MedGemma)()
    out = model.generate.remote(system, prompt, 200, 0.0)
    print(f"load {out['load_seconds']} s, generate {out['generate_seconds']} s, "
          f"{out['prompt_tokens']} prompt + {out['new_tokens']} new tokens\n")
    print(out["text"])
