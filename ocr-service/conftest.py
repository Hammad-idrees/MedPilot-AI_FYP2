"""Shared test setup: PyMuPDF is replaced by an empty module when it is not installed (the tests that need a PDF install a fake)."""
import sys
import types

try:  # pragma: no cover - depends on the machine
    import pymupdf  # noqa: F401
except ModuleNotFoundError:  # pragma: no cover
    sys.modules["pymupdf"] = types.ModuleType("pymupdf")
