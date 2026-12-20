/**
 * Search-query handling for the ad index: what someone types becomes a safe SQLite FTS5 MATCH expression, and the
 * same terms drive the in-memory matcher (Demo Mode) and the LIKE fallback (a database without the 0008 index).
 *
 * Nothing typed reaches FTS5 syntax: every word is reduced to letters and digits and double-quoted, so operators
 * (AND/OR/NOT/NEAR), column filters (`col:`), `^`, `*`, parentheses and stray quotes are all inert.
 */

/** One FTS5 phrase: consecutive tokens; `prefix` lets the last token match as a prefix (search-as-you-type). */
export interface SearchTerm {
  tokens: string[];
  prefix: boolean;
}

export const MAX_SEARCH_TERMS = 8;
const MAX_TOKENS_PER_TERM = 6;
const MAX_TOKEN_LENGTH = 40;

/** Lower-case, accents folded (matches the index's `unicode61 remove_diacritics 2`). */
export function foldText(s: string): string {
  // Only the combining diacritical blocks (é → e), like unicode61's remove_diacritics. Vowel signs and other marks
  // that are part of a script (Devanagari, Thai, …) stay, or the query would miss the indexed text.
  return s.normalize('NFKD').replace(/[\u0300-\u036f\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f]+/g, '').normalize('NFC').toLowerCase();
}

/** Letters-and-digits words, the same split the FTS5 unicode61 tokenizer makes. */
export function tokenize(s: string): string[] {
  return foldText(s).match(/[\p{L}\p{N}]+/gu) ?? [];
}

/**
 * `free "money back" ship` → [{free}, {money back}, {ship*}]. A quoted phrase stays one term; a bare word with
 * punctuation ("e-commerce") becomes one phrase of its pieces. The last bare word is a prefix so results
 * update while someone types. Empty when nothing searchable was typed.
 */
export function parseSearchQuery(raw: string): SearchTerm[] {
  const out: SearchTerm[] = [];
  const re = /"([^"]*)"?|([^\s"]+)/g;
  let lastBare = -1;
  for (const m of raw.slice(0, 400).matchAll(re)) {
    const quoted = m[1] !== undefined;
    const tokens = tokenize(m[1] ?? m[2] ?? '')
      .map((t) => t.slice(0, MAX_TOKEN_LENGTH))
      .slice(0, MAX_TOKENS_PER_TERM);
    if (tokens.length === 0) continue;
    out.push({ tokens, prefix: false });
    lastBare = quoted ? -1 : out.length - 1;
    if (out.length >= MAX_SEARCH_TERMS) break;
  }
  if (lastBare >= 0 && lastBare === out.length - 1) out[lastBare]!.prefix = true;
  return out;
}

const STOPWORDS = new Set(['a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'i', 'in', 'is', 'it', 'its', 'me', 'my', 'near', 'not', 'of', 'on', 'or', 'our', 'that', 'the', 'this', 'to', 'us', 'was', 'we', 'with', 'you', 'your']);

/**
 * The terms worth an OR search when no ad matched every term: a lone stopword or single letter would match
 * nearly every ad, so it is dropped. Empty means there is no useful looser search.
 */
export function looseTerms(terms: SearchTerm[]): SearchTerm[] {
  return terms.filter((t) => !(t.tokens.length === 1 && (t.tokens[0]!.length < 2 || STOPWORDS.has(t.tokens[0]!))));
}

/** The FTS5 MATCH expression: every term quoted; `all` = implicit AND, `any` = OR. Null when there are no terms. */
export function buildFtsMatch(terms: SearchTerm[], mode: 'all' | 'any' = 'all'): string | null {
  if (terms.length === 0) return null;
  const parts = terms.map((t) => `"${t.tokens.join(' ').replace(/"/g, '""')}"${t.prefix ? '*' : ''}`);
  return parts.join(mode === 'all' ? ' ' : ' OR ');
}

/** Does this token list contain the term (its tokens in a row; the last one as a prefix when `prefix`)? */
function containsTerm(hay: string[], term: SearchTerm): boolean {
  const n = term.tokens.length;
  outer: for (let i = 0; i + n <= hay.length; i++) {
    for (let j = 0; j < n; j++) {
      const want = term.tokens[j]!;
      const got = hay[i + j]!;
      const last = j === n - 1;
      if (last && term.prefix ? !got.startsWith(want) : got !== want) continue outer;
    }
    return true;
  }
  return false;
}

/**
 * In-memory relevance for one document given its weighted fields: 0 = no match. `all` needs every term
 * somewhere in the document; `any` needs one. Each matched term adds the weight of the best field it is in.
 */
export function scoreFields(fields: { text: string | null | undefined; weight: number }[], terms: SearchTerm[], mode: 'all' | 'any' = 'all'): number {
  if (terms.length === 0) return 0;
  const tokenized = fields.map((f) => ({ tokens: f.text ? tokenize(f.text) : [], weight: f.weight }));
  let score = 0;
  let matched = 0;
  for (const term of terms) {
    let best = 0;
    for (const f of tokenized) if (f.weight > best && containsTerm(f.tokens, term)) best = f.weight;
    if (best > 0) {
      matched++;
      score += best;
    } else if (mode === 'all') {
      return 0;
    }
  }
  return matched > 0 ? score : 0;
}

/** Every token of every term, for LIKE fallbacks and snippet highlighting. */
export function termTokens(terms: SearchTerm[]): string[] {
  return [...new Set(terms.flatMap((t) => t.tokens))];
}

/**
 * A short excerpt of `text` around the first matched token (or its start), trimmed to whole words.
 * Plain text: callers render it as text, never as HTML.
 */
export function snippetAround(text: string | null | undefined, tokens: string[], max = 160): string {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const folded = foldText(clean);
  let at = -1;
  for (const t of tokens) {
    const i = folded.indexOf(t);
    if (i >= 0 && (at < 0 || i < at)) at = i;
  }
  const start = at < 0 ? 0 : Math.max(0, at - Math.floor(max / 3));
  let slice = clean.slice(start, start + max);
  if (start > 0) slice = slice.replace(/^\S*\s/, '');
  if (start + max < clean.length) slice = slice.replace(/\s\S*$/, '');
  return `${start > 0 ? '…' : ''}${slice.trim()}${start + max < clean.length ? '…' : ''}`;
}
