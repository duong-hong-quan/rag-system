"""Latency load test for the P95 <= 6 s budget (proposal O4).

    pip install -e "backend/.[eval]"
    RAGAPP_TOKEN=<access token> locust -f eval/loadtest/locustfile.py \
        --host http://localhost:8000 --users 10 --spawn-rate 2 --run-time 5m --headless \
        --csv eval/reports/load_u10

Queries come from eval/datasets/queries.jsonl (round-robin). Run once with the
cache warm and once cold (vary the text) so the report separates both cases.
"""

import itertools
import json
import os
from pathlib import Path

from locust import HttpUser, between, task

_DATASET = Path(os.environ.get("RAGAPP_LOAD_DATASET", Path(__file__).parents[1] / "datasets" / "queries.jsonl"))
_QUERIES = [json.loads(line)["query"] for line in _DATASET.read_text(encoding="utf-8").splitlines() if line.strip()]
_cycle = itertools.cycle(_QUERIES)
_COLD = os.environ.get("RAGAPP_LOAD_COLD", "0") == "1"
_counter = itertools.count()


class RagUser(HttpUser):
    wait_time = between(1, 3)

    def on_start(self) -> None:
        token = os.environ.get("RAGAPP_TOKEN")
        if token:
            self.client.headers["Authorization"] = f"Bearer {token}"

    @task
    def ask(self) -> None:
        q = next(_cycle)
        if _COLD:
            q = f"{q} (run {next(_counter)})"
        body = {"query": q}
        if os.environ.get("RAGAPP_PROJECT_ID"):
            body["project_id"] = os.environ["RAGAPP_PROJECT_ID"]
        self.client.post("/query", json=body, name="/query", timeout=60)
