from ragapp.modules.retrieval.access_filter import AccessFilter


def test_allows_only_listed_tags():
    access_filter = AccessFilter.from_tags(["public", "internal"])
    assert access_filter.allows("public")
    assert access_filter.allows("internal")
    assert not access_filter.allows("confidential")


def test_sql_predicate_denies_everything_when_no_tags():
    predicate, params = AccessFilter.from_tags([]).sql_predicate()
    assert predicate == "1=0"
    assert params == {}


def test_sql_predicate_builds_in_clause():
    predicate, params = AccessFilter.from_tags(["public", "internal"]).sql_predicate()
    assert predicate == "access_tag IN (:tag_0, :tag_1)"
    assert params == {"tag_0": "public", "tag_1": "internal"}
