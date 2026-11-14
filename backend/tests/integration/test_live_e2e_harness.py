from __future__ import annotations

import time

from fastapi.testclient import TestClient

from ragapp.testing.live_e2e_server import create_e2e_app

DEFAULT_PROJECT_ID = "00000000-0000-0000-0000-000000000001"


def _build_minimal_pdf(text: str) -> bytes:
    stream = f"BT /F1 12 Tf 48 720 Td ({text}) Tj ET"
    objects = [
        "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n",
        f"4 0 obj\n<< /Length {len(stream)} >>\nstream\n{stream}\nendstream\nendobj\n",
        "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    ]
    pdf = "%PDF-1.4\n"
    offsets = [0]
    for obj in objects:
        offsets.append(len(pdf.encode("utf-8")))
        pdf += obj
    xref_pos = len(pdf.encode("utf-8"))
    pdf += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n"
    for idx in range(1, len(objects) + 1):
        pdf += f"{offsets[idx]:010d} 00000 n \n"
    pdf += (
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\n"
        f"startxref\n{xref_pos}\n%%EOF\n"
    )
    return pdf.encode("utf-8")


def _wait_job_terminal(client: TestClient, job_id: str) -> dict[str, object]:
    for _ in range(50):
        resp = client.get(f"/api/ingest/jobs/{job_id}")
        assert resp.status_code == 200
        data = resp.json()
        if data["status"] in ("done", "failed", "cancelled"):
            return data
        time.sleep(0.05)
    raise AssertionError(f"Job {job_id} did not reach terminal state")


def test_live_e2e_ingest_query_cache_rbac_and_invalidation() -> None:
    app = create_e2e_app()
    with TestClient(app) as client:
        assert client.post("/api/test/reset").status_code == 200

        # 1. Upload real PDF (`confidential`)
        pdf_bytes = _build_minimal_pdf(
            "Project Titan HSM master keys rotate every 30 days under policy POL-TITAN-30."
        )
        ing = client.post(
            "/api/ingest",
            data={"project_id": DEFAULT_PROJECT_ID, "access_tag": "confidential"},
            files={"file": ("Titan_Policy.pdf", pdf_bytes, "application/pdf")},
        )
        assert ing.status_code == 202
        job_info = _wait_job_terminal(client, ing.json()["job_id"])
        assert job_info["status"] == "done"
        assert int(job_info["total_chunks"]) >= 1  # type: ignore[arg-type]

        # 2. First query by Admin -> X-RAG-Cache: MISS, grounded citation
        q_payload = {
            "query": "How often do Project Titan HSM master keys rotate under POL-TITAN-30?",
            "project_id": DEFAULT_PROJECT_ID,
        }
        r1 = client.post("/api/query", json=q_payload, headers={"x-user-id": "u-e2e-admin"})
        assert r1.status_code == 200
        assert r1.headers["x-rag-cache"] == "MISS"
        b1 = r1.json()
        assert b1["cache_hit"] is False
        assert b1["abstained"] is False
        assert "30 days" in b1["answer"]
        assert len(b1["citations"]) >= 1
        assert b1["citations"][0]["document"]["document_id"] == str(job_info["document_id"])
        assert b1["citations"][0]["document"]["file_name"] == "Titan_Policy.pdf"

        # 3. Repeat identical query in fresh conversation -> X-RAG-Cache: HIT
        r2 = client.post("/api/query", json=q_payload, headers={"x-user-id": "u-e2e-admin"})
        assert r2.status_code == 200
        assert r2.headers["x-rag-cache"] == "HIT"
        assert r2.json()["cache_hit"] is True

        # 4. Restricted viewer (`public` only) MUST NOT hit Admin's confidential cache
        r_viewer = client.post(
            "/api/query",
            json=q_payload,
            headers={"x-user-id": "restricted-viewer"},
        )
        assert r_viewer.status_code == 200
        assert r_viewer.headers["x-rag-cache"] == "MISS"
        vb = r_viewer.json()
        assert vb["cache_hit"] is False
        assert vb["abstained"] is True

        # 5. Document deletion bumps project_epoch -> invalidates project cache immediately
        doc_id = str(job_info["document_id"])
        del_res = client.delete(f"/api/documents/{doc_id}")
        assert del_res.status_code == 200

        r3 = client.post("/api/query", json=q_payload, headers={"x-user-id": "u-e2e-admin"})
        assert r3.status_code == 200
        assert r3.headers["x-rag-cache"] == "MISS"
        assert r3.json()["abstained"] is True

        # 6. Negative guards: 0-byte & unsupported extension return 400 cleanly
        empty_res = client.post(
            "/api/ingest",
            data={"project_id": DEFAULT_PROJECT_ID, "access_tag": "public"},
            files={"file": ("empty.txt", b"", "text/plain")},
        )
        assert empty_res.status_code == 400

        exe_res = client.post(
            "/api/ingest",
            data={"project_id": DEFAULT_PROJECT_ID, "access_tag": "public"},
            files={"file": ("bad.exe", b"MZ1234", "application/octet-stream")},
        )
        assert exe_res.status_code == 400
