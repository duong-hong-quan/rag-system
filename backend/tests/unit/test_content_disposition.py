"""Download headers must survive non-latin-1 filenames (Vietnamese/Japanese project files)."""

from ragapp.modules.ingestion.router import _content_disposition


def test_vietnamese_filename_is_latin1_encodable() -> None:
    value = _content_disposition("attachment", "Đặc tả hệ thống đặt hàng.xlsx")
    value.encode("latin-1")  # raised UnicodeEncodeError before the fix
    assert "filename*=UTF-8''" in value
    assert "%C4%90" in value  # Đ percent-encoded in the real name


def test_japanese_only_filename_falls_back_to_ascii_name() -> None:
    value = _content_disposition("inline", "仕様書.xlsx")
    value.encode("latin-1")
    assert 'filename="' in value
    assert value.startswith("inline;")


def test_quotes_are_stripped_from_fallback() -> None:
    value = _content_disposition("attachment", 'a"b.pdf')
    assert 'filename="ab.pdf"' in value
