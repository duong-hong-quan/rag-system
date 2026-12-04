"""Fixed-window and structure-aware chunking behaviour at its boundaries."""

import pytest

from ragapp.modules.ingestion.chunking.base import TextChunk
from ragapp.modules.ingestion.chunking.fixed_window import (
    FixedWindowChunker,
    _build_chunk_text,
)
from ragapp.modules.ingestion.chunking.hierarchical_semantic import HierarchicalSemanticChunker
from ragapp.modules.ingestion.chunking.structure_aware import (
    StructureAwareChunker,
    attach_text_locators,
)
from ragapp.modules.ingestion.ir import Block, TableGeometry


def _words(prefix, n):
    return " ".join(f"{prefix}{i}" for i in range(n))


# --- fixed window ---------------------------------------------------------------


@pytest.mark.parametrize("text", ["", "   \n  "])
def test_blank_text_yields_no_chunks(text):
    assert FixedWindowChunker().chunk(text) == []


def test_single_line_within_budget_is_one_chunk():
    assert [c.text for c in FixedWindowChunker(10).chunk("a  b c")] == ["a b c"]


def test_oversized_line_is_split_into_overlapping_windows():
    chunks = FixedWindowChunker(10, 0.2).chunk(_words("w", 25))

    assert [c.index for c in chunks] == [0, 1, 2]
    assert [c.text.split()[0] for c in chunks] == ["w0", "w8", "w16"]
    assert chunks[-1].text.split()[-1] == "w24"


def test_lines_are_packed_with_trailing_lines_repeated_as_overlap():
    text = "\n".join(_words(p, 4) for p in "abcd")

    chunks = FixedWindowChunker(10, 0.4).chunk(text)

    assert [c.text.split()[0] for c in chunks] == ["a0", "b0", "c0"]
    assert chunks[1].text == f"{_words('b', 4)}\n{_words('c', 4)}"


def test_split_table_repeats_header_row_in_continuation_chunks():
    header = "| Item | Qty |\n|---|---|\n"
    rows = "".join(f"| part{i} | {i} |\n" for i in range(8))

    chunks = FixedWindowChunker(20, 0.0).chunk(header + rows)

    assert len(chunks) > 1
    for chunk in chunks:
        assert chunk.text.startswith("| Item | Qty |\n|---|---|")
        assert chunk.text.count("| Item | Qty |") == 1


def test_sheet_headers_are_hard_boundaries_and_repeated():
    text = "\n".join(
        ["### Sheet: One", *[_words(f"x{i}_", 4) for i in range(4)], "## Sheet: Two", "tail words"]
    )

    chunks = FixedWindowChunker(10, 0.0).chunk(text)

    assert all(c.text.startswith("### Sheet: One") for c in chunks[:-1])
    assert chunks[-1].text == "## Sheet: Two\ntail words"
    assert [c.index for c in chunks] == list(range(len(chunks)))


def test_plain_heading_ends_the_active_table():
    text = "| A | B |\n|---|---|\n| 1 | 2 |\n# Notes\n" + _words("n", 6) + "\n| loose | row |"

    chunks = FixedWindowChunker(8, 0.0).chunk(text)

    assert "| loose | row |" in chunks[-1].text
    assert "| A | B |" not in chunks[-1].text


@pytest.mark.parametrize(
    "lines, header, expected",
    [
        ([], None, ""),
        (["  \n"], None, ""),
        (["|---|\n", "| 1 |\n"], ["| H |\n", "|---|\n"], "| H |\n|---|\n| 1 |"),
        (["|---|\n"], ["| H |\n", "|---|\n"], "| H |\n|---|"),
        (["prose only\n"], ["| H |\n", "|---|\n"], "prose only"),
    ],
)
def test_build_chunk_text(lines, header, expected):
    assert _build_chunk_text(lines, header) == expected


def test_hierarchical_chunker_is_explicitly_unimplemented():
    with pytest.raises(NotImplementedError, match="FixedWindowChunker"):
        HierarchicalSemanticChunker(embedder=None).chunk("text")


# --- structure aware ------------------------------------------------------------


def _table(rows, *, key_col=0, headers=("No", "Name"), context=None):
    return Block(
        type="table",
        text="unused",
        locator={"kind": "sheet", "sheet": "S", "range": "B2:C9", "section_path": []},
        group="S",
        context=context or {},
        table=TableGeometry(
            headers=list(headers),
            rows=rows,
            row_numbers=list(range(3, 3 + len(rows))),
            col_start=2,
            col_end=3,
            header_row=2,
            key_col=key_col,
        ),
    )


def test_large_table_is_split_on_row_boundaries_with_exact_ranges():
    rows = [[str(i), _words("v", 5)] for i in range(1, 6)]

    chunks = StructureAwareChunker(max_tokens=32).chunk_blocks(
        [_table(rows, context={"Screen": "Log\nin"})]
    )

    assert len(chunks) > 1
    assert [r for c in chunks for r in c.metadata["table"]["rows"]] == rows
    for chunk in chunks:
        numbers = chunk.metadata["table"]["row_numbers"]
        locator = chunk.metadata["locator"]
        assert locator["range"] == f"B{numbers[0]}:C{numbers[-1]}"
        assert chunk.text.startswith("### Sheet: S\n> **Screen**: Log in\n| No | Name |")
    assert chunks[0].metadata["locator"]["item_key"] == "1-" + chunks[0].metadata["table"]["rows"][-1][0]


def test_header_only_table_keeps_the_header_location():
    (chunk,) = StructureAwareChunker().chunk_blocks([_table([])])

    assert chunk.metadata["locator"]["range"] == "B2:C2"
    assert chunk.metadata["locator"]["item_key"] is None
    assert chunk.metadata["table"]["rows"] == []


@pytest.mark.parametrize("key_col, value, expected", [(0, "7", "7"), (0, "", None), (None, "7", None)])
def test_table_item_key(key_col, value, expected):
    (chunk,) = StructureAwareChunker().chunk_blocks([_table([[value, "x"]], key_col=key_col)])

    assert chunk.metadata["locator"]["item_key"] == expected


def _text(text, locator, group="g", path=None, **extra):
    return Block(
        type="text", text=text, locator=locator, group=group, section_path=path or [], **extra
    )


def test_neighbouring_blocks_merge_ranges_but_not_across_sections_or_tables():
    def sheet(rng):
        return {"kind": "sheet", "sheet": "S", "range": rng}

    chunks = StructureAwareChunker().chunk_blocks(
        [
            _text("a", sheet("B2"), confidence=0.8, media_urls=["u1"]),
            _text("b", sheet("D5:E6"), deprecated=True, media_urls=["u1", "u2"]),
            _text("c", sheet("A9"), path=["Next"]),
            _table([["1", "x"]]),
            _text("d", sheet("A10"), path=["Next"]),
            _text("e", sheet("A11"), group="other", path=["Next"]),
        ]
    )

    assert [c.index for c in chunks] == [0, 1, 2, 3, 4]
    first = chunks[0].metadata
    assert (first["locator"]["range"], first["locator"]["row_end"]) == ("B2:E6", 6)
    assert (first["confidence"], first["deprecated"], first["media_urls"]) == (0.8, True, ["u1", "u2"])
    assert chunks[0].text == "### Sheet: S\na\n\nb"
    assert chunks[1].text == "### Sheet: S\n#### Next\nc"


def test_unparseable_ranges_and_other_locator_kinds_keep_the_first_locator():
    sheet = {"kind": "sheet", "sheet": "S", "range": None}
    section = {"kind": "section", "heading_path": ["H"]}

    chunks = StructureAwareChunker().chunk_blocks(
        [_text("a", sheet), _text("b", sheet), _text("c", section, group="doc")]
    )

    assert [c.metadata["locator"] for c in chunks] == [sheet, section]
    assert chunks[1].text == "c"


@pytest.mark.parametrize(
    "second_page, expected_end, expected_bbox",
    [(1, 1, [0.1, 0.1, 0.9, 0.5]), (2, 2, [0.1, 0.1, 0.5, 0.2])],
)
def test_page_blocks_union_pages_and_bbox_only_on_one_page(second_page, expected_end, expected_bbox):
    def page(number, bbox):
        return {"kind": "page", "page_start": number, "page_end": number, "bbox": bbox}

    (chunk,) = StructureAwareChunker().chunk_blocks(
        [
            _text("a", page(1, [0.1, 0.1, 0.5, 0.2])),
            _text("b", page(second_page, [0.2, 0.3, 0.9, 0.5])),
        ]
    )

    locator = chunk.metadata["locator"]
    assert (locator["page_start"], locator["page_end"]) == (1, expected_end)
    assert locator["bbox"] == expected_bbox
    assert chunk.text.startswith("[Page 1]\n")


def test_oversized_text_block_is_split_without_losing_words():
    long_line = _words("w", 130)
    text = f"intro line\n{long_line}\n{_words('t', 55)}\n{_words('u', 20)}"
    block = _text(text, {"kind": "section"})

    chunks = StructureAwareChunker(max_tokens=60).chunk_blocks([block])

    assert len(chunks) >= 4
    assert all(len(c.text.split()) <= 60 for c in chunks)
    assert " ".join(c.text for c in chunks).split() == text.split()


# --- flat text locators ---------------------------------------------------------


def test_page_locators_carry_the_running_page():
    chunks = [
        TextChunk(0, "preamble"),
        TextChunk(1, "[Page 1]\nfirst"),
        TextChunk(2, "continued\n[Page 2]\nmore"),
        TextChunk(3, "[Page 3]\nlast"),
        TextChunk(4, "trailing"),
    ]

    pages = [
        (loc["page_start"], loc["page_end"]) if (loc := c.metadata.get("locator")) else None
        for c in attach_text_locators(chunks, "pdf")
    ]

    assert pages == [None, (1, 1), (1, 2), (3, 3), (3, 3)]


def test_section_locators_follow_the_heading_stack():
    chunks = [
        TextChunk(0, "# Guide\n## Setup\nsteps"),
        TextChunk(1, "more steps\n## Use\nrun"),
        TextChunk(2, "\n# Appendix\nend"),
    ]

    paths = [c.metadata["section_path"] for c in attach_text_locators(chunks, "markdown")]

    assert paths == [["Guide", "Setup"], ["Guide", "Setup"], ["Appendix"]]
