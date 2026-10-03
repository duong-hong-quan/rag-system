"""Deprecated import path — the single implementation lives in
`ragapp.modules.citations`."""

from ragapp.modules.citations.mapper import map_citations, normalize_score
from ragapp.modules.citations.schemas import Citation

__all__ = ["Citation", "map_citations", "normalize_score"]
