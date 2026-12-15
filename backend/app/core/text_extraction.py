"""
Shared page-content-to-text extraction, used by both the URL existence
validator (orchestrator.py) and PII Extractor.

Without this, a PDF response (application/pdf) was fed straight into
BeautifulSoup's HTML parser, which doesn't error — it just extracts
whatever text-like bytes it can find from the raw binary, producing
megabytes of garbage instead of the document's real text.
"""

import io
import logging

import httpx
from bs4 import BeautifulSoup

logger = logging.getLogger("text_extraction")


def extract_text(response: httpx.Response) -> str:
    """Extracts visible/readable text from an HTTP response, PDF or HTML."""
    content_type = response.headers.get("content-type", "").lower()
    is_pdf = "application/pdf" in content_type or str(response.url).lower().split("?")[0].endswith(".pdf")

    if is_pdf:
        return _extract_pdf_text(response.content)
    return _extract_html_text(response.text)


def _extract_pdf_text(content: bytes) -> str:
    try:
        from pypdf import PdfReader

        reader = PdfReader(io.BytesIO(content))
        return "\n".join(page.extract_text() or "" for page in reader.pages)
    except Exception as e:
        logger.warning(f"[TEXT_EXTRACTION] Failed to parse PDF: {e}")
        return ""


def _extract_html_text(html: str) -> str:
    try:
        soup = BeautifulSoup(html, "html.parser")
        for tag in soup(["script", "style", "nav", "footer", "header"]):
            tag.extract()
        # separator="\n" preserves paragraph-ish boundaries, needed for
        # per-paragraph language detection in pii_extractor.
        return soup.get_text(separator="\n", strip=True)
    except Exception as e:
        logger.warning(f"[TEXT_EXTRACTION] Failed to parse HTML: {e}")
        return ""
