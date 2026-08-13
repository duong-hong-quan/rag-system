"""Minimal in-process metrics (proposal §devops: "basic metrics (latency,
retrieval hit-rate)"). Records `QueryPipelineResult.stage_timings_ms` so the
P95 latency budget (O4) can be inspected without a full Prometheus/Grafana
stack at capstone scale; swap `record_query_timings` for a real metrics
client (e.g. `prometheus_client` Histogram) without touching call sites."""

from collections import defaultdict

_stage_timings_ms: dict[str, list[float]] = defaultdict(list)


def record_query_timings(stage_timings_ms: dict[str, float]) -> None:
    for stage, duration_ms in stage_timings_ms.items():
        _stage_timings_ms[stage].append(duration_ms)


def get_stage_timings_snapshot() -> dict[str, list[float]]:
    return dict(_stage_timings_ms)
