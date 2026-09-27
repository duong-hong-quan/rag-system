from ragapp.modules.ingestion.chunking.fixed_window import FixedWindowChunker


def test_chunks_short_text_into_one_chunk():
    chunker = FixedWindowChunker(chunk_size_tokens=10, overlap_ratio=0.2)
    chunks = chunker.chunk("one two three")
    assert len(chunks) == 1
    assert chunks[0].text == "one two three"


def test_chunks_overlap_on_long_text():
    words = [f"w{i}" for i in range(30)]
    chunker = FixedWindowChunker(chunk_size_tokens=10, overlap_ratio=0.2)
    chunks = chunker.chunk(" ".join(words))

    assert len(chunks) > 1
    first_words = chunks[0].text.split()
    second_words = chunks[1].text.split()
    assert set(first_words) & set(second_words), "adjacent chunks should overlap"


def test_empty_text_produces_no_chunks():
    chunker = FixedWindowChunker()
    assert chunker.chunk("") == []


def test_oversized_single_line_is_broken_into_chunks():
    # A single line with 50 words when chunk_size_tokens=10 should produce multiple chunks
    words = [f"token{i}" for i in range(50)]
    long_single_line = " ".join(words) + "\nshort second line"
    chunker = FixedWindowChunker(chunk_size_tokens=10, overlap_ratio=0.2)
    chunks = chunker.chunk(long_single_line)

    assert len(chunks) >= 4
    for c in chunks:
        # Every chunk should respect the approximate chunk size
        assert len(c.text.split()) <= 15


def test_table_header_preserved_across_chunks():
    # Construct a table with 20 rows
    lines = [
        "### Sheet: Q&A\n",
        "| STT | Status | Question | Answer |\n",
        "| --- | --- | --- | --- |\n",
    ]
    for i in range(1, 25):
        lines.append(f"| {i} | Answered | Question number {i} with details | Detailed answer for QA {i} |\n")
    table_text = "".join(lines)

    chunker = FixedWindowChunker(chunk_size_tokens=30, overlap_ratio=0.1)
    chunks = chunker.chunk(table_text)
    assert len(chunks) > 1

    # Every chunk should contain the table header and sheet header so it is valid markdown
    for c in chunks:
        assert "### Sheet: Q&A" in c.text
        assert "| STT | Status | Question | Answer |" in c.text
        assert "| --- | --- | --- | --- |" in c.text


