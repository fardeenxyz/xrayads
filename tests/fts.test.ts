import { describe, expect, it } from 'vitest';
import { buildFtsMatch, looseTerms, parseSearchQuery, scoreFields, snippetAround, tokenize } from '../src/worker/core/fts';

describe('parseSearchQuery + buildFtsMatch', () => {
  it('quotes every word and makes the last bare word a prefix', () => {
    expect(buildFtsMatch(parseSearchQuery('free ship'))).toBe('"free" "ship"*');
  });

  it('keeps a quoted phrase together and never prefixes it', () => {
    expect(buildFtsMatch(parseSearchQuery('"money back" guarantee'))).toBe('"money back" "guarantee"*');
    expect(buildFtsMatch(parseSearchQuery('guarantee "money back"'))).toBe('"guarantee" "money back"');
  });

  it('turns punctuated words into one phrase', () => {
    expect(buildFtsMatch(parseSearchQuery('e-commerce'))).toBe('"e commerce"*');
  });

  it('neutralises FTS5 syntax: operators, column filters, carets, stars, parens, stray quotes', () => {
    for (const raw of ['" OR copy:* NEAR(^', 'a OR b NOT c', 'copy:free', '^free*', '(x) AND "y', '\'; DROP TABLE ads;--']) {
      const match = buildFtsMatch(parseSearchQuery(raw));
      if (match === null) continue;
      // Only quoted runs of letters/digits/spaces, each optionally followed by *, separated by spaces.
      expect(match).toMatch(/^("[\p{L}\p{N} ]+"\*?)( "[\p{L}\p{N} ]+"\*?)*$/u);
    }
  });

  it('returns null when nothing searchable was typed', () => {
    expect(buildFtsMatch(parseSearchQuery('  "" ** ;; '))).toBeNull();
    expect(buildFtsMatch(parseSearchQuery(''))).toBeNull();
  });

  it('caps the number of terms', () => {
    expect(parseSearchQuery(Array.from({ length: 30 }, (_, i) => `w${i}`).join(' ')).length).toBe(8);
  });

  it('joins with OR in any mode', () => {
    expect(buildFtsMatch(parseSearchQuery('free shipping'), 'any')).toBe('"free" OR "shipping"*');
  });

  it('folds case and accents like the index tokenizer', () => {
    expect(tokenize('Café CRÈME')).toEqual(['cafe', 'creme']);
  });
});

describe('looseTerms', () => {
  it('drops lone stopwords and single letters from the OR fallback', () => {
    expect(looseTerms(parseSearchQuery('a or the zzz')).map((t) => t.tokens.join(' '))).toEqual(['zzz']);
    expect(looseTerms(parseSearchQuery('"the best" x'))).toHaveLength(1);
  });
});

describe('scoreFields (demo + in-memory search)', () => {
  const fields = [
    { text: 'Ridgeline Supply', weight: 4 },
    { text: 'Free shipping over $75 on every wallet', weight: 1.5 },
  ];

  it('needs every term in all mode, matching the last as a prefix', () => {
    expect(scoreFields(fields, parseSearchQuery('free ship'))).toBeGreaterThan(0);
    expect(scoreFields(fields, parseSearchQuery('free xyz'))).toBe(0);
  });

  it('scores the best field each term appears in', () => {
    expect(scoreFields(fields, parseSearchQuery('ridgeline'))).toBe(4);
    expect(scoreFields(fields, parseSearchQuery('wallet'))).toBe(1.5);
  });

  it('accepts partial matches in any mode', () => {
    expect(scoreFields(fields, parseSearchQuery('free xyz'), 'any')).toBe(1.5);
  });

  it('matches phrases only when the words are adjacent', () => {
    expect(scoreFields(fields, parseSearchQuery('"free shipping"'))).toBeGreaterThan(0);
    expect(scoreFields(fields, parseSearchQuery('"shipping free"'))).toBe(0);
  });
});

describe('snippetAround', () => {
  it('returns short text unchanged', () => {
    expect(snippetAround('Short copy', ['copy'])).toBe('Short copy');
  });

  it('centres a long text on the first match with ellipses', () => {
    const text = `${'lorem ipsum '.repeat(30)}free shipping on everything ${'dolor sit '.repeat(30)}`;
    const s = snippetAround(text, ['shipping'], 80);
    expect(s).toContain('shipping');
    expect(s.startsWith('…')).toBe(true);
    expect(s.endsWith('…')).toBe(true);
    expect(s.length).toBeLessThanOrEqual(82);
  });
});
