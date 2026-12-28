/** Sliding-window counter per key. The clock is injectable for tests. */
export class RateLimiter {
  private hits = new Map<string, number[]>();

  constructor(
    private limit: number,
    private windowMs: number,
    private now: () => number = Date.now,
  ) {}

  private recent(key: string): number[] {
    const t = this.now() - this.windowMs;
    const arr = (this.hits.get(key) ?? []).filter((x) => x > t);
    if (arr.length) this.hits.set(key, arr);
    else this.hits.delete(key);
    return arr;
  }

  /** Milliseconds until the key may act again, or 0 if it is not blocked. */
  blockedFor(key: string): number {
    const arr = this.recent(key);
    if (arr.length < this.limit) return 0;
    return Math.max(1, arr[arr.length - this.limit]! + this.windowMs - this.now());
  }

  hit(key: string): void {
    const arr = this.recent(key);
    arr.push(this.now());
    this.hits.set(key, arr);
  }

  /** Drops stale keys so the map cannot grow forever. */
  prune(): void {
    for (const k of [...this.hits.keys()]) this.recent(k);
  }
}
