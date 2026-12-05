"""Tokenisation for lexical retrieval/evaluation (audit: whitespace `.split()` and
Postgres `simple` config give no Vietnamese word segmentation).

`tokenize` NFC-normalises, lower-cases and splits on word characters. With
`segment_vi=True` and `pyvi` (or `underthesea`) installed, Vietnamese compounds
("công việc") are kept as single tokens; otherwise it silently falls back to the
plain word split, so the function never fails in minimal environments."""

import logging
import re
import unicodedata
from functools import lru_cache

logger = logging.getLogger(__name__)

_WORD = re.compile(r"\w+", re.UNICODE)


@lru_cache(maxsize=1)
def _segmenter():
    try:
        from pyvi import ViTokenizer  # type: ignore[import-not-found]

        return lambda t: ViTokenizer.tokenize(t).split()
    except Exception:
        logger.debug("pyvi is not available", exc_info=True)
    try:
        from underthesea import word_tokenize  # type: ignore[import-not-found]

        return lambda t: [w.replace(" ", "_") for w in word_tokenize(t)]
    except Exception:
        return None


def segmenter_available() -> bool:
    return _segmenter() is not None


def tokenize(text: str, segment_vi: bool = False) -> list[str]:
    norm = unicodedata.normalize("NFC", text).lower()
    seg = _segmenter() if segment_vi else None
    if seg is not None:
        tokens = [t for t in seg(norm) if _WORD.search(t)]
        if tokens:
            return tokens
    return _WORD.findall(norm)
