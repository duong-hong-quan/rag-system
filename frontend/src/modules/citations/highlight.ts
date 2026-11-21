/**
 * Finds the phrases a cited excerpt shares with the answer sentences that cite it, so the
 * excerpt can highlight "where this claim comes from". Works on word n-grams (2–5 words),
 * which suits Vietnamese (short syllables) as well as English.
 */

const MAX_PHRASES = 10;
const MIN_PHRASE_CHARS = 6;

function stripAnswerMarkup(text: string): string {
  return text
    .replace(/```[\s\S]*?```|`[^`\n]+`/g, " ")
    .replace(/\[[#^]?\d+(?:\s*,\s*[#^]?\d+)*\]/g, " ")
    .replace(/[*_#>|~]/g, " ");
}

function tokenize(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+(?:[.\-/][\p{L}\p{N}]+)*/gu) ?? [];
}

/** Sentences / list items of the answer that reference one of `markers`. */
function citingSentences(answer: string, markers: Set<number>): string[] {
  const out: string[] = [];
  for (const piece of answer.split(/\n+|(?<=[.!?。])\s+/)) {
    for (const m of piece.matchAll(/\[[#^]?(\d+(?:\s*,\s*[#^]?\d+)*)\]/g)) {
      const nums = (m[1] ?? "").match(/\d+/g) ?? [];
      if (nums.some((n) => markers.has(Number(n)))) {
        out.push(piece);
        break;
      }
    }
  }
  return out;
}

export function citationHighlightTerms(
  answer: string | null | undefined,
  snippet: string | null | undefined,
  markers: number[],
): string[] {
  if (!answer || !snippet || markers.length === 0) return [];
  const sentences = citingSentences(answer, new Set(markers));
  if (sentences.length === 0) return [];

  const haystack = ` ${tokenize(snippet).join(" ")} `;
  const chosen: string[] = [];
  for (const sentence of sentences) {
    const tokens = tokenize(stripAnswerMarkup(sentence));
    let i = 0;
    while (i < tokens.length && chosen.length < MAX_PHRASES) {
      let matched = 0;
      // Greedy: longest n-gram starting at i that occurs verbatim in the excerpt.
      for (let n = Math.min(5, tokens.length - i); n >= 2; n--) {
        const phrase = tokens.slice(i, i + n).join(" ");
        if (phrase.length >= MIN_PHRASE_CHARS && haystack.includes(` ${phrase} `)) {
          if (!chosen.some((p) => p.includes(phrase))) chosen.push(phrase);
          matched = n;
          break;
        }
      }
      i += matched || 1;
    }
  }
  return chosen;
}

/**
 * Splits `text` into plain and highlighted parts for the given phrases (case-insensitive,
 * whitespace-tolerant). Returns null when nothing matches.
 */
export function splitByPhrases(
  text: string,
  phrases: string[],
): { text: string; hit: boolean }[] | null {
  if (!text || phrases.length === 0) return null;
  const escaped = phrases
    .slice()
    .sort((a, b) => b.length - a.length)
    .map((p) =>
      p
        .split(" ")
        .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
        .join("[\\s\\p{P}]+"),
    );
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(${escaped.join("|")})(?![\\p{L}\\p{N}])`, "giu");
  const parts: { text: string; hit: boolean }[] = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    const start = m.index ?? 0;
    if (start > last) parts.push({ text: text.slice(last, start), hit: false });
    parts.push({ text: m[0], hit: true });
    last = start + m[0].length;
  }
  if (parts.length === 0) return null;
  if (last < text.length) parts.push({ text: text.slice(last), hit: false });
  return parts;
}
