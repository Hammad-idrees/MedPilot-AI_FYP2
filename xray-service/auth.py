"""Shared-secret check for the endpoints that accept patient images."""
import hmac
import os
from typing import Optional

from fastapi import Header, HTTPException


def require_service_key(x_xray_key: Optional[str] = Header(default=None)) -> None:
    """Refuse a request unless it carries the key configured in XRAY_API_KEY.

    The key is read on every request. With no key configured the service stays open, which is only acceptable
    on a developer's machine (a warning is logged at start-up). The comparison is constant-time and on bytes,
    so a header with unusual characters is refused rather than raising.
    """
    expected = os.environ.get("XRAY_API_KEY", "")
    if not expected:
        return
    supplied = (x_xray_key or "").encode("utf-8", errors="replace")
    if not hmac.compare_digest(supplied, expected.encode("utf-8")):
        raise HTTPException(status_code=401, detail="Missing or invalid X-ray service key")
