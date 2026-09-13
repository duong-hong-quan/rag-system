import io

import openpyxl

from ragapp.ingestion.parsers.base import ParsedDocument


class XlsxParser:
    def parse(self, file_bytes: bytes) -> ParsedDocument:
        wb = openpyxl.load_workbook(filename=io.BytesIO(file_bytes), data_only=True)
        sheets_text = []

        for sheet_name in wb.sheetnames:
            sheet = wb[sheet_name]
            rows_data = []
            for row in sheet.iter_rows(values_only=True):
                row_vals = [str(val).strip() for val in row if val is not None and str(val).strip()]
                if row_vals:
                    rows_data.append(row_vals)

            if not rows_data:
                continue

            lines = [f"### Sheet: {sheet_name}"]

            # Format as markdown table if first row looks like a header table
            if len(rows_data) > 1 and len(rows_data[0]) > 1:
                header = rows_data[0]
                lines.append("| " + " | ".join(header) + " |")
                lines.append("| " + " | ".join(["---"] * len(header)) + " |")
                for row_vals in rows_data[1:]:
                    padded = row_vals + [""] * (len(header) - len(row_vals))
                    lines.append("| " + " | ".join(padded[: len(header)]) + " |")
            else:
                for row_vals in rows_data:
                    lines.append("- " + " | ".join(row_vals))

            sheets_text.append("\n".join(lines))

        text = "\n\n---\n\n".join(sheets_text)
        return ParsedDocument(
            text=text,
            raw_metadata={"sheets": wb.sheetnames},
        )
