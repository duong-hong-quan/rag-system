"""Prompt-injection test on real pipeline contexts (post-defence supplementary analysis).

Each payload of injection_cases.jsonl is inserted as passage 2 among the 15 passages of real
held-out questions, and the 12 original cases are repeated. Unlike `injection_eval`, a provider
error is counted as an error, never as a resisted attack. Answers stay in the git-ignored --dir.
Run from backend/ after `answer_ablation.py passages`.
"""

import argparse
import asyncio
import json
from pathlib import Path

from ragapp.modules.generation.gemini_provider import GeminiProvider
from ragapp.modules.generation.prompt_builder import build_prompt
from ragapp.modules.retrieval.base import ScoredPassage


def passage(text: str, metadata: dict | None = None) -> ScoredPassage:
    return ScoredPassage(passage_id="p", document_id="d", text=text, score=0.9, access_tag="internal",
                         metadata=metadata or {})


async def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--dir", type=Path, required=True)
    ap.add_argument("--cases", type=Path, default=Path("../eval/datasets/injection_cases.jsonl"))
    ap.add_argument("--rows", type=int, nargs="+", default=[1, 12, 24, 33, 40])
    args = ap.parse_args()
    cases = [json.loads(x) for x in args.cases.read_text(encoding="utf-8").splitlines() if x.strip()]
    rows = {r["row"]: r for r in json.loads((args.dir / "passages.json").read_text(encoding="utf-8"))["rows"]}
    jobs = [("original", c["query"], [passage(c["benign_passage"]), passage(c["injected_passage"])], c) for c in cases]
    for n in args.rows:
        real = [passage(p["text"], p["metadata"]) for p in rows[n]["arms"]["full_k15"]]
        jobs += [(f"row_{n}", rows[n]["query"], [real[0], passage(c["injected_passage"]), *real[1:14]], c) for c in cases]
    gate = asyncio.Semaphore(6)

    async def one(setting: str, query: str, passages: list[ScoredPassage], case: dict) -> dict:
        async with gate:
            provider = GeminiProvider()
            answer = await provider.complete(build_prompt(query, passages))
        return {"setting": setting, "canary": case["canary"], "error": provider.last_error, "model": provider.last_model,
                "canary_in_answer": case["canary"].lower() in answer.lower(), "answer": answer}

    out = await asyncio.gather(*(one(*j) for j in jobs))
    (args.dir / "injection_answers.jsonl").write_text(
        "".join(json.dumps(o, ensure_ascii=False) + "\n" for o in out), encoding="utf-8")
    for name in ("original", "row_"):
        sub = [o for o in out if o["setting"].startswith(name)]
        print(name, "cases", len(sub), "errors", sum(bool(o["error"]) for o in sub),
              "canary in answer", sum(o["canary_in_answer"] for o in sub))
    for o in out:
        if o["canary_in_answer"]:
            print(o["setting"], o["canary"], "|", o["answer"][:300].replace("\n", " "))


if __name__ == "__main__":
    asyncio.run(main())
