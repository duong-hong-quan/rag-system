import type {
  Citation,
  CitationDocument,
  CitationFlag,
  Locator,
  TableData,
} from "@/modules/shared/types/api";

/** A citation with every v2 field guaranteed to be present. */
export interface NormalizedCitation extends Citation {
  schema_version: number;
  document: CitationDocument;
  locator: Locator;
  breadcrumb: string[];
  snippet_table: TableData | null;
  flags: CitationFlag[];
}

function fileExtension(name: string | null | undefined): string | null {
  if (!name) return null;
  const match = /\.([a-z0-9]+)$/i.exec(name.trim());
  return match?.[1] ? match[1].toLowerCase() : null;
}

function deriveDocument(c: Citation): CitationDocument {
  if (c.document) return c.document;
  return {
    document_id: null,
    // v1 citations store the DocumentVersion id in `document_id`.
    version_id: c.document_id,
    title: c.document_title ?? null,
    file_name: c.file_name ?? null,
    source_format: fileExtension(c.file_name) ?? fileExtension(c.document_title),
  };
}

function isPaginated(doc: CitationDocument): boolean {
  const format = doc.source_format?.toLowerCase();
  return (
    format === "pdf" ||
    fileExtension(doc.file_name) === "pdf" ||
    fileExtension(doc.title) === "pdf"
  );
}

/** Determines if a citation originates from an Excel workbook (.xlsx / .xls). */
export function isExcelCitation(c: Citation | NormalizedCitation | null | undefined): boolean {
  if (!c) return false;
  const doc = "document" in c && c.document ? c.document : deriveDocument(c);
  const fmt = (doc.source_format ?? "").toLowerCase();
  const fnExt = fileExtension(doc.file_name);
  const titleExt = fileExtension(doc.title);
  const isXlsxExt =
    fmt === "xlsx" ||
    fmt === "xls" ||
    fnExt === "xlsx" ||
    fnExt === "xls" ||
    titleExt === "xlsx" ||
    titleExt === "xls";
  const hasSheetKind = Boolean(c.locator && c.locator.kind === "sheet");
  const hasSheetName = Boolean(c.sheet_name);
  return isXlsxExt || hasSheetKind || hasSheetName;
}

/**
 * Derives a locator for legacy (v1) citations from flat metadata only.
 * A page locator is produced ONLY for paginated (PDF) documents — DOCX/MD
 * citations must never be labelled "page 1".
 */
function deriveLocator(c: Citation, doc: CitationDocument): Locator {
  if (c.sheet_name) {
    return {
      kind: "sheet",
      sheet: c.sheet_name,
      range: null,
      row_start: null,
      row_end: null,
      header_range: null,
      section_path: [],
      item_key: null,
    };
  }
  if (c.page_number != null && isPaginated(doc)) {
    return { kind: "page", page_start: c.page_number, page_end: null, bbox: null };
  }
  return { kind: "section", heading_path: [], block_index: null, line_start: null, line_end: null };
}

/** Adapts any citation (v1 persisted or v2) to a complete v2 object. */
export function normalizeCitation(c: Citation): NormalizedCitation {
  const document = deriveDocument(c);
  const flags: CitationFlag[] = [...(c.flags ?? [])];
  let locator: Locator;
  if (c.locator) {
    locator = c.locator;
  } else {
    locator = deriveLocator(c, document);
    if (!flags.includes("legacy_locator")) flags.push("legacy_locator");
  }
  return {
    ...c,
    schema_version: c.schema_version ?? 1,
    document,
    locator,
    breadcrumb: c.breadcrumb ?? [],
    snippet_table: c.snippet_table ?? null,
    flags,
  };
}

export function normalizeCitations(list: Citation[] | null | undefined): NormalizedCitation[] {
  return (list ?? []).map(normalizeCitation);
}

/** Display title: document title first, then file name. */
export function citationTitle(c: NormalizedCitation): string | null {
  return c.document.title || c.document.file_name || null;
}
