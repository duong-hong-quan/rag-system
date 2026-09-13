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
