"""Unit tests for Query Intent Classifier."""

from ragapp.modules.query_pipeline.intent_classifier import IntentClassifier, QueryIntent


def test_intent_classifier_aggregate_queries():
    classifier = IntentClassifier()

    assert classifier.classify("Tổng dự án có bao nhiêu bug?") == QueryIntent.AGGREGATE_LIST
    assert classifier.classify("Liệt kê tất cả các task đã tested") == QueryIntent.AGGREGATE_LIST
    assert classifier.classify("Tóm tắt danh sách công việc hiện tại") == QueryIntent.AGGREGATE_LIST
    assert classifier.classify("List all high priority tickets") == QueryIntent.AGGREGATE_LIST


def test_intent_classifier_point_lookup_queries():
    classifier = IntentClassifier()

    assert classifier.classify("Ticket #24089 bị lỗi gì?") == QueryIntent.POINT_LOOKUP
    assert classifier.classify("Ai là người đảm nhận task RBAC?") == QueryIntent.POINT_LOOKUP
    assert classifier.classify("What is the status of ticket 101?") == QueryIntent.POINT_LOOKUP


def test_intent_classifier_custom_keywords():
    custom_keywords = {"custom_keyword", "danh_sach_custom"}
    classifier = IntentClassifier(aggregate_keywords=custom_keywords)

    assert classifier.classify("Cho tôi danh_sach_custom dữ liệu") == QueryIntent.AGGREGATE_LIST
    assert classifier.classify("Tổng quan hệ thống") == QueryIntent.POINT_LOOKUP

