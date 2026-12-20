/** Bounded-concurrency map that preserves input order. Used for parallel AI calls. */
export async function mapPool<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Math.max(1, Math.min(limit, items.length));
  const run = async () => {
    while (true) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await fn(items[i]!, i);
    }
  };
  await Promise.all(Array.from({ length: workers }, () => run()));
  return results;
}

export function sleep(ms: number): Promise<void> {
  return ms <= 0 ? Promise.resolve() : new Promise((resolve) => setTimeout(resolve, ms));
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** Kinds of work a run can lose to the subrequest budget (drives the single plain-language notice). */
export type BudgetTrim = 'platforms' | 'ads' | 'enrichment' | 'synthesis';

/**
 * Per-request planner for outbound subrequests (ad-library pages, AI calls, web pages).
 * Workers cap external subrequests per invocation (50 on Free), so every fetch-planning step reserves from
 * one shared pool before it fires. Nested work (each competitor teardown inside a compare) gets a slice
 * carved from the same pool, and its trims bubble up so the top-level run can report them once.
 * This is a plan, not a meter: callers reserve the nominal cost of a call before making it.
 */
export class SubrequestBudget {
  private left: number;
  readonly trims = new Set<BudgetTrim>();

  constructor(
    readonly limit: number,
    private readonly parent?: SubrequestBudget,
  ) {
    this.left = Math.max(0, Math.floor(limit));
  }

  get remaining(): number {
    return this.left;
  }

  /** Reserve up to `want` units; returns how many were granted. */
  take(want: number): number {
    const n = Math.max(0, Math.min(Math.floor(want), this.left));
    this.left -= n;
    return n;
  }

  /** Give back units that were reserved but not spent. */
  release(n: number): void {
    this.left += Math.max(0, Math.floor(n));
  }

  /** Reserve a fixed slice for nested work. Call `close()` on it when done to return what it didn't use. */
  carve(n: number): SubrequestBudget {
    return new SubrequestBudget(this.take(n), this);
  }

  close(): void {
    if (!this.parent) return;
    this.parent.release(this.left);
    this.left = 0;
  }

  /** Record that planned work was dropped to fit the budget. */
  trim(kind: BudgetTrim): void {
    this.trims.add(kind);
    this.parent?.trim(kind);
  }
}
