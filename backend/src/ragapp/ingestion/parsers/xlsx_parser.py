import io
import re
from datetime import date, datetime
from typing import Any

import openpyxl

from ragapp.ingestion.parsers.base import ParsedDocument


def _clean_cell_value(val: Any) -> str:
    if val is None:
        return ""
    if isinstance(val, float):
        if val.is_integer():
            return str(int(val))
    if isinstance(val, (datetime, date)):
        return val.strftime("%Y-%m-%d")
    s = str(val).strip()
    s = re.sub(r"(\d{4}-\d{2}-\d{2})\s+00:00:00", r"\1", s)
    return s.replace("|", "-").replace("\n", " ").strip()


class XlsxParser:
    def parse(self, file_bytes: bytes) -> ParsedDocument:
        wb = openpyxl.load_workbook(filename=io.BytesIO(file_bytes), data_only=True)
        sheets_text = []

        for sheet_name in wb.sheetnames:
            sheet = wb[sheet_name]
            rows_data: list[list[str]] = []
            for row in sheet.iter_rows(values_only=True):
                row_vals = [_clean_cell_value(val) for val in row]
                # Only keep rows that have at least one non-empty value
                if any(row_vals):
                    # Trim trailing empty values to keep table compact
                    while row_vals and not row_vals[-1]:
                        row_vals.pop()
                    if row_vals:
                        rows_data.append(row_vals)

            if not rows_data:
                continue

            lines = [f"### Sheet: {sheet_name}"]

            # Format as markdown table if first row looks like a header table
            if len(rows_data) > 1 and len(rows_data[0]) > 1:
                header = rows_data[0]
                num_cols = max(len(header), max(len(r) for r in rows_data[1:]))
                padded_header = header + [f"Col {j + 1}" for j in range(len(header), num_cols)]
                lines.append("| " + " | ".join(padded_header) + " |")
                lines.append("| " + " | ".join(["---"] * num_cols) + " |")
                for row_vals in rows_data[1:]:
                    padded = row_vals + [""] * (num_cols - len(row_vals))
                    lines.append("| " + " | ".join(padded[:num_cols]) + " |")
            else:
                for row_vals in rows_data:
                    lines.append("- " + " | ".join(row_vals))

            sheets_text.append("\n".join(lines))

        text = "\n\n---\n\n".join(sheets_text)
        return ParsedDocument(
            text=text,
            raw_metadata={"sheets": wb.sheetnames},
        )
