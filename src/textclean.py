"""Turn a job posting into readable plain text."""
from __future__ import annotations

import html
import re

_BREAK = re.compile(r"<\s*(?:br|/p|/div|/h[1-6]|/ul|/ol|/tr|p|div|h[1-6]|ul|ol)\b[^>]*>", re.I)


def plain(text: str) -> str:
    """Readable text from a posting that may be HTML, sometimes escaped twice."""
    s = text or ""
    for _ in range(2):
        s = html.unescape(s)
    if re.search(r"</?[a-z][^>]*>", s, re.I):
        s = re.sub(r"<(script|style)\b.*?</\1\s*>", " ", s, flags=re.I | re.S)
        s = re.sub(r"<\s*li\b[^>]*>", "\n• ", s, flags=re.I)
        s = _BREAK.sub("\n", s)
        s = re.sub(r"<[^>]*>", "", s)
        s = re.sub(r"<[^>]*$", "", s)  # a tag cut in half at the end
    s = re.sub(r"[ \t\xa0]+", " ", s)
    s = re.sub(r" ?\n ?", "\n", s)
    s = re.sub(r"•\s+", "• ", s)
    s = re.sub(r"\n{2,}(?=•)", "\n", s)
    return re.sub(r"\n{3,}", "\n\n", s).strip()
