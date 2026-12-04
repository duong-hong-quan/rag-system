"""Build the two review workbooks for rating by an independent human annotator (blind: no LLM labels included).

    backend/.venv/bin/python eval/scripts/make_review_sheets.py \
        eval/datasets/test.jsonl eval/reports/phase3_2026-11-21/test_answers_gemini.jsonl \
        eval/reports/phase3_2026-11-21/human_review

Outputs (git-ignored, they contain corpus text):
  1_label_audit_77.xlsx      L1 / L2 / U for the 77 test questions
  2_answer_rating_19.xlsx    correctness / citation support / helpfulness for 19 answers
"""

import json
import re
import sys
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

WRAP = Alignment(wrap_text=True, vertical="top")
HEAD = Font(bold=True)
FILL = PatternFill("solid", fgColor="FFF2CC")  # cells the reviewer fills in


def _sheet(wb: Workbook, title: str, headers: list[str], widths: list[int]):
    ws = wb.create_sheet(title)
    ws.append(headers)
    for i, w in enumerate(widths, start=1):
        c = ws.cell(row=1, column=i)
        c.font = HEAD
        c.alignment = WRAP
        ws.column_dimensions[c.column_letter].width = w
    ws.freeze_panes = "A2"
    return ws


def _instructions(wb: Workbook, lines: list[str]) -> None:
    ws = wb.active
    ws.title = "Hướng dẫn"
    ws.column_dimensions["A"].width = 120
    for line in lines:
        ws.append([line])
        ws.cell(row=ws.max_row, column=1).alignment = WRAP


def label_audit(test_rows: list[dict], out: Path) -> None:
    wb = Workbook()
    _instructions(wb, [
        "BẢNG AUDIT NHÃN — 77 câu test. Chấm độc lập, không tham khảo kết quả nào khác.",
        "Chỉ điền vào các ô màu vàng. Mỗi ô 0 hoặc 1 (chọn trong danh sách). Ghi lý do ở cột 'Ghi chú' cho mọi ô 0.",
        "Câu TRẢ LỜI ĐƯỢC (answerable = yes): điền L1 và L2, để trống U.",
        "  L1 = 1 nếu các đoạn evidence chứa đủ thông tin để trả lời câu hỏi. Câu dạng liệt kê thì evidence phải có đủ cả danh sách.",
        "  L2 = 1 nếu MỌI ý trong đáp án tham chiếu đều có trong evidence. Dịch/giải thích nhãn tiếng Nhật được tính là có; chi tiết thêm (tên framework, bước phụ, ý nghĩa field) thì không.",
        "Câu KHÔNG TRẢ LỜI ĐƯỢC (answerable = no): điền U, để trống L1/L2.",
        "  U = 1 nếu câu hỏi rõ ràng và tài liệu gốc thật sự KHÔNG chứa câu trả lời. U = 0 nếu tài liệu trả lời được, dù chỉ một phần. Được phép mở tài liệu gốc để tìm.",
        "Câu multi-turn: đọc cả cột 'Lịch sử hội thoại'.",
        "Xong thì lưu file, giữ nguyên tên cột và số dòng.",
    ])
    ws = _sheet(wb, "Audit", ["idx", "Loại", "answerable", "Câu hỏi", "Lịch sử hội thoại", "Đáp án tham chiếu",
                              "Evidence (nguồn: trích đoạn)", "L1", "L2", "U", "Ghi chú"],
                [5, 11, 10, 40, 35, 45, 70, 6, 6, 6, 35])
    dv = DataValidation(type="list", formula1='"0,1"', allow_blank=True)
    ws.add_data_validation(dv)
    for i, r in enumerate(test_rows):
        hist = "\n".join(f"{m['role']}: {m['content']}" for m in r.get("history") or [])
        ev = "\n".join(f"[{e['source']}] {e['text']}" for e in r.get("gold_evidence") or [])
        ans = r.get("answerable", True)
        ws.append([i, r["qtype"], "yes" if ans else "no", r["query"], hist, r.get("ground_truth") or "", ev, None, None, None, None])
        row = ws.max_row
        for col in range(1, 12):
            ws.cell(row=row, column=col).alignment = WRAP
        for col in ((8, 9) if ans else (10,)):
            ws.cell(row=row, column=col).fill = FILL
            dv.add(ws.cell(row=row, column=col))
        ws.cell(row=row, column=11).fill = FILL
    wb.save(out)


_MARK = re.compile(r"\[(\d+(?:\s*,\s*\d+)*)\]")
_IMG = re.compile(r"!\[[^\]]*\]\([^)]*\)")


def answer_rating(answers: list[dict], out: Path) -> None:
    wb = Workbook()
    _instructions(wb, [
        "BẢNG CHẤM CÂU TRẢ LỜI — 19 câu. Chấm độc lập, không tham khảo kết quả nào khác.",
        "Chỉ điền vào các ô màu vàng (chọn trong danh sách). Ghi lý do ở cột 'Ghi chú' khi chấm 0 hoặc helpfulness <= 2.",
        "  Đúng (correct) = 1 nếu MỌI thông tin trong câu trả lời khớp với tài liệu gốc; 0 nếu có ý sai hoặc bịa.",
        "  Trích dẫn hỗ trợ (supported) = 1 nếu mỗi đoạn được trích [n] thật sự chứa ý mà nó được gắn vào; 0 nếu có trích dẫn sai/không liên quan.",
        "  Hữu ích (helpfulness) 1–5: 5 = trả lời đúng trọng tâm và đầy đủ; 3 = trả lời được nhưng thiếu ý hoặc thừa nhiều; 1 = không trả lời câu hỏi.",
        "Cột 'Các nguồn được trích' liệt kê đúng các đoạn [n] mà câu trả lời đã dẫn (mỗi đoạn tối đa 1500 ký tự). Có thể mở tài liệu gốc để kiểm tra thêm.",
        "Câu trả lời được coi là 'chấp nhận được' khi Đúng = 1, Trích dẫn = 1 và Hữu ích >= 3.",
    ])
    ws = _sheet(wb, "Chấm", ["row", "Loại", "Câu hỏi", "Câu trả lời", "Các nguồn được trích", "Đúng (0/1)",
                             "Trích dẫn hỗ trợ (0/1)", "Hữu ích (1-5)", "Ghi chú"],
                [5, 11, 35, 80, 80, 9, 11, 10, 35])
    dv01 = DataValidation(type="list", formula1='"0,1"', allow_blank=True)
    dv15 = DataValidation(type="list", formula1='"1,2,3,4,5"', allow_blank=True)
    ws.add_data_validation(dv01)
    ws.add_data_validation(dv15)
    for i, r in enumerate(answers[:20]):
        if r["abstained"]:
            continue
        answer = _IMG.sub("[hình ảnh]", r["answer"])
        cited = sorted({int(n) for m in _MARK.findall(r["answer"]) for n in m.split(",")})
        sources = "\n\n".join(f"[{n}] {r['contexts'][n - 1][:1500]}" for n in cited if 0 < n <= len(r["contexts"]))
        ws.append([i, r["qtype"], r["query"], answer, sources, None, None, None, None])
        row = ws.max_row
        for col in range(1, 10):
            ws.cell(row=row, column=col).alignment = WRAP
        for col, dv in ((6, dv01), (7, dv01), (8, dv15)):
            ws.cell(row=row, column=col).fill = FILL
            dv.add(ws.cell(row=row, column=col))
        ws.cell(row=row, column=9).fill = FILL
    wb.save(out)


def main(test_path: str, answers_path: str, out_dir: str) -> None:
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    with open(test_path, encoding="utf-8") as fh:
        test_rows = [json.loads(line) for line in fh if line.strip()]
    with open(answers_path, encoding="utf-8") as fh:
        answers = [json.loads(line) for line in fh if line.strip()]
    label_audit(test_rows, out / "1_label_audit_77.xlsx")
    answer_rating(answers, out / "2_answer_rating_19.xlsx")
    print("written:", sorted(p.name for p in out.glob("*.xlsx")))


if __name__ == "__main__":
    main(*sys.argv[1:4])
