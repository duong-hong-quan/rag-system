import type { TFunction } from "i18next";
import type {
  ImageLocator,
  Locator,
  LocatorKind,
  PageLocator,
  SectionLocator,
  SheetLocator,
} from "@/modules/shared/types/api";
import type { NormalizedCitation } from "@/modules/citations/normalizeCitation";

/**
 * Renders a citation purely from `locator.kind`. Adding a new document format
 * means adding a locator kind + one entry here — never file-extension heuristics.
 */
export interface CitationRenderer<L extends Locator = Locator> {
  /** Google Material Symbols icon name. */
  icon: string;
  /** Short location label, e.g. "SCREEN-004 · H13:R13" or "p. 3–4". */
  label: (loc: L, t: TFunction) => string;
  /** Optional secondary label, e.g. the spreadsheet item number. */
  sublabel?: (c: NormalizedCitation, t: TFunction) => string | null;
}

type RendererMap = { [K in LocatorKind]: CitationRenderer<Extract<Locator, { kind: K }>> };

const sheetRenderer: CitationRenderer<SheetLocator> = {
  icon: "table_chart",
  label: (loc, t) =>
    loc.range
      ? t("citations.sheetRange", { sheet: loc.sheet, range: loc.range, defaultValue: "{{sheet}} · {{range}}" })
      : t("citations.sheet", { sheet: loc.sheet, defaultValue: "Sheet {{sheet}}" }),
  sublabel: (c, t) =>
    c.locator.kind === "sheet" && c.locator.item_key
      ? t("citations.itemKey", { key: c.locator.item_key, defaultValue: "Item No. {{key}}" })
      : null,
};

const pageRenderer: CitationRenderer<PageLocator> = {
  icon: "picture_as_pdf",
  label: (loc, t) =>
    loc.page_end != null && loc.page_end !== loc.page_start
      ? t("citations.pageRange", { start: loc.page_start, end: loc.page_end, defaultValue: "pp. {{start}}–{{end}}" })
      : t("citations.page", { page: loc.page_start, defaultValue: "p. {{page}}" }),
};

const sectionRenderer: CitationRenderer<SectionLocator> = {
  icon: "article",
  label: (loc, t) =>
    loc.heading_path.length > 0
      ? t("citations.section", { path: loc.heading_path.join(" › "), defaultValue: "{{path}}" })
      : t("citations.sectionUnknown", "Document excerpt"),
};

const imageRenderer: CitationRenderer<ImageLocator> = {
  icon: "image",
  label: (loc, t) => {
    if (loc.anchor_sheet && loc.anchor_cell) {
      return t("citations.imageAtCell", {
        sheet: loc.anchor_sheet,
        cell: loc.anchor_cell,
        defaultValue: "Image · {{sheet}}!{{cell}}",
      });
    }
    if (loc.anchor_page != null) {
      return t("citations.imageAtPage", { page: loc.anchor_page, defaultValue: "Image · p. {{page}}" });
    }
    return t("citations.image", "Embedded image");
  },
};

export const citationRenderers: RendererMap = {
  sheet: sheetRenderer,
  page: pageRenderer,
  section: sectionRenderer,
  image: imageRenderer,
};

/** Type-safe dispatch helper: returns icon/label/sublabel for one citation. */
export function describeCitation(
  c: NormalizedCitation,
  t: TFunction,
): { icon: string; label: string; sublabel: string | null } {
  const renderer = citationRenderers[c.locator.kind] as CitationRenderer;
  return {
    icon: renderer.icon,
    label: renderer.label(c.locator, t),
    sublabel: renderer.sublabel ? renderer.sublabel(c, t) : null,
  };
}
