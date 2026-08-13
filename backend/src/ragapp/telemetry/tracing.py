"""Request tracing extension point (proposal §devops: "request tracing").

`RequestLoggingMiddleware` already attaches a per-request ID and logs
stage-free timing; this module is where a real tracer (OpenTelemetry) plugs
in a span-per-stage view once query volume justifies it. Not needed at
capstone scale — `stage_timings_ms` on every QueryPipelineResult already
gives per-stage latency (see telemetry/metrics.py)."""
