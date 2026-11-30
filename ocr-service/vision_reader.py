import base64
import ipaddress
import json
import os
import socket
import urllib.error
import urllib.parse
import urllib.request

from PIL import Image
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator

from catalog import canonical_name, match_test
from lab_parser import evaluate_row, value_problem


class VisionReaderError(RuntimeError):
    def __init__(self, reason):
        super().__init__(reason)
        self.reason = reason


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, _request, _response, _code, _message, _headers, _new_url):
        raise VisionReaderError("redirect_not_allowed")


class VisionRow(BaseModel):
    model_config = ConfigDict(extra="forbid")

    testName: str = Field(min_length=1, max_length=120)
    value: str = Field(max_length=60)
    unit: str = Field(max_length=40)
    referenceRange: str = Field(max_length=60)

    @field_validator("testName", "value", "unit", "referenceRange")
    @classmethod
    def trim_text(cls, value):
        return value.strip()

    @field_validator("testName")
    @classmethod
    def require_test_name(cls, value):
        if not value:
            raise ValueError("testName cannot be blank")
        return value

    @field_validator("value")
    @classmethod
    def reject_malformed_numbers(cls, value):
        if value_problem(value):
            raise ValueError("numeric values must be finite plain numbers")
        return value


class VisionMetadata(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reportType: str = Field(max_length=160)
    labName: str = Field(max_length=160)
    labDate: str = Field(max_length=160)
    referringPhysician: str = Field(max_length=160)

    @field_validator("reportType", "labName", "labDate", "referringPhysician")
    @classmethod
    def trim_text(cls, value):
        return value.strip()


class VisionResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rows: list[VisionRow] = Field(max_length=100)
    metadata: VisionMetadata


# Shared with finetune/: the model is trained on exactly the prompt it is served with.
VISION_PROMPT = (
    "Read the laboratory report image or images and extract only the patient results table. "
    "Do not diagnose, interpret, calculate, or change any result. Copy each test name, value, "
    "unit, and reference range as printed. Keep comparison signs and decimal points. Put units "
    "in unit, never in value. For a value you cannot read, return an empty value rather than "
    "guessing. Do not copy a reference range or flag into value. Do not invent rows. "
    "Fill report metadata only when it is legible; otherwise use empty strings."
)


def _enabled():
    return os.getenv("VISION_ENABLED", "true").strip().lower() not in {"0", "false", "no", "off"}


def _chat_url():
    base = os.getenv("VISION_URL", "http://127.0.0.1:11434").strip().rstrip("/")
    parsed = urllib.parse.urlsplit(base)
    if not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise VisionReaderError("invalid_configuration")

    host = parsed.hostname.lower()
    local_hosts = {"localhost", "host.docker.internal", "gateway.docker.internal"}
    try:
        is_loopback = ipaddress.ip_address(host).is_loopback
    except ValueError:
        is_loopback = host in local_hosts
    if not is_loopback:
        raise VisionReaderError("non_local_url")
    if parsed.scheme != "http":
        raise VisionReaderError("invalid_configuration")

    return f"{base}/api/chat"


def _positive_int(name, default):
    try:
        value = int(os.getenv(name, str(default)))
    except ValueError as exc:
        raise VisionReaderError("invalid_configuration") from exc
    if value < 1:
        raise VisionReaderError("invalid_configuration")
    return value


def _encode_image(image, max_side):
    if not isinstance(image, Image.Image):
        raise VisionReaderError("invalid_image")
    image = image.convert("RGB")
    if os.getenv("OCR_PREPROCESS", "false").strip().lower() == "true":
        from preprocess import preprocess

        image = preprocess(image)
    image.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
    from io import BytesIO

    output = BytesIO()
    image.save(output, format="JPEG", quality=85, optimize=True)
    return base64.b64encode(output.getvalue()).decode("ascii")


def _metadata_or_empty(metadata):
    return {
        "reportType": metadata.reportType or None,
        "labName": metadata.labName or None,
        "labDate": metadata.labDate or None,
        "referringPhysician": metadata.referringPhysician or None,
    }


def read_report(images, sex=None):
    if not _enabled():
        raise VisionReaderError("disabled")
    if not images:
        raise VisionReaderError("invalid_image")

    model = os.getenv("VISION_MODEL", "qwen2.5vl:3b").strip()
    if not model or len(model) > 160:
        raise VisionReaderError("invalid_configuration")

    try:
        max_side = _positive_int("VISION_MAX_IMAGE_SIDE", 1280)
        timeout = _positive_int("VISION_TIMEOUT_SECONDS", 240)
        context_size = _positive_int("VISION_NUM_CTX", 8192)
        encoded_images = [_encode_image(image, max_side) for image in images]
        url = _chat_url()
    except VisionReaderError:
        raise
    except Exception as exc:
        raise VisionReaderError("invalid_image") from exc

    prompt = VISION_PROMPT
    payload = {
        "model": model,
        "messages": [{"role": "user", "content": prompt, "images": encoded_images}],
        "format": VisionResponse.model_json_schema(),
        "stream": False,
        "keep_alive": os.getenv("VISION_KEEP_ALIVE", "0"),
        "options": {"temperature": 0, "num_ctx": context_size},
    }
    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )

    try:
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoRedirectHandler())
        with opener.open(request, timeout=timeout) as response:
            raw = response.read(2_000_001)
        if len(raw) > 2_000_000:
            raise VisionReaderError("invalid_output")
        body = json.loads(raw)
        content = body.get("message", {}).get("content")
        if not isinstance(content, str):
            raise VisionReaderError("invalid_output")
        result = VisionResponse.model_validate_json(content)
    except VisionReaderError:
        raise
    except (socket.timeout, TimeoutError) as exc:
        raise VisionReaderError("timeout") from exc
    except urllib.error.URLError as exc:
        reason = "timeout" if isinstance(exc.reason, (socket.timeout, TimeoutError)) else "unavailable"
        raise VisionReaderError(reason) from exc
    except (json.JSONDecodeError, ValidationError, TypeError, AttributeError) as exc:
        raise VisionReaderError("invalid_output") from exc

    if not result.rows:
        raise VisionReaderError("invalid_output")

    rows = []
    for item in result.rows:
        code = match_test(item.testName)
        row = {
            "testName": canonical_name(code) if code else item.testName,
            "testCode": code,
            "value": item.value,
            "unit": item.unit,
            "referenceRange": item.referenceRange,
            "confidence": None,
            "source": "vision",
        }
        rows.append(evaluate_row(row, sex))

    confidence_values = [row["confidence"] for row in rows if row.get("confidence") is not None]
    confidence = round(sum(confidence_values) / len(confidence_values), 1) if confidence_values else None
    return {
        "rows": rows,
        "metadata": _metadata_or_empty(result.metadata),
        "confidence": confidence,
        "visionModel": model,
    }
