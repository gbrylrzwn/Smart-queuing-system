/**
 * מטמון בזיכרון התהליך עם תקרה קשיחה.
 * LRU מונע גדילה בלי גבול, jitter מפזר תפוגה כדי שלא כל המפתחות ייטענו מחדש יחד,
 * ו-getOrLoad משתף Promise אחד לבקשות מקבילות לאותו מפתח.
 */

export type BoundedCacheSetOptions = {
  /** פיזור אקראי של ±jitterRatio סביב ה-TTL. כבוי כברירת מחדל כדי לא להאריך תוקף של קודים חד-פעמיים. */
  jitter?: boolean;
};

export type BoundedCacheOptions = {
  /** מספר הרשומות המרבי. ברירת מחדל 1000. */
  maxEntries?: number;
  /** TTL כש-set / getOrLoad נקראים בלי ttlMs. */
  defaultTtlMs?: number;
  /** עוצמת ה-jitter, למשל 0.15 = ±15%. */
  jitterRatio?: number;
  /** מרווח ניקוי רשומות שפג תוקפן. ברירת מחדל 60 שניות. */
  sweepIntervalMs?: number;
};

type CacheEntry<V> = {
  value: V;
  expiresAt: number;
};

const DEFAULT_MAX_ENTRIES = 1000;
const DEFAULT_JITTER_RATIO = 0.15;
const DEFAULT_SWEEP_MS = 60_000;

export class BoundedCache<K, V> {
  private readonly entries = new Map<K, CacheEntry<V>>();
  private readonly inflight = new Map<K, Promise<V>>();
  private readonly maxEntries: number;
  private readonly defaultTtlMs: number | null;
  private readonly jitterRatio: number;

  constructor(options: BoundedCacheOptions = {}) {
    const requestedMax = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
    this.maxEntries = Number.isFinite(requestedMax) ? Math.max(1, Math.floor(requestedMax)) : DEFAULT_MAX_ENTRIES;

    const requestedTtl = options.defaultTtlMs;
    this.defaultTtlMs =
      requestedTtl != null && Number.isFinite(requestedTtl) && requestedTtl > 0 ? requestedTtl : null;

    const requestedJitter = options.jitterRatio ?? DEFAULT_JITTER_RATIO;
    this.jitterRatio = Number.isFinite(requestedJitter) ? Math.min(1, Math.max(0, requestedJitter)) : DEFAULT_JITTER_RATIO;

    const requestedSweep = options.sweepIntervalMs ?? DEFAULT_SWEEP_MS;
    const sweepIntervalMs =
      Number.isFinite(requestedSweep) && requestedSweep > 0 ? requestedSweep : DEFAULT_SWEEP_MS;
    const timer = setInterval(() => this.sweep(), sweepIntervalMs);
    timer.unref();
  }

  get(key: K): V | undefined {
    const entry = this.read(key);
    return entry ? entry.value : undefined;
  }

  set(key: K, value: V, ttlMs?: number, options?: BoundedCacheSetOptions): void {
    const ttl = this.resolveTtl(ttlMs, Boolean(options?.jitter));
    this.insert(key, {
      value,
      expiresAt: ttl == null ? Number.POSITIVE_INFINITY : Date.now() + ttl,
    });
  }

  delete(key: K): boolean {
    return this.entries.delete(key);
  }

  keys(): IterableIterator<K> {
    return this.entries.keys();
  }

  /**
   * מחזיר ערך חי מהמטמון, או מריץ loader יחיד וממתין לו.
   * בקשות מקבילות לאותו מפתח חולקות את אותו Promise ולא פותחות שאילתה נוספת.
   * ה-TTL נשמר עם jitter.
   */
  getOrLoad(key: K, loader: () => Promise<V>, ttlMs?: number): Promise<V> {
    const cached = this.read(key);
    if (cached) return Promise.resolve(cached.value);

    const pending = this.inflight.get(key);
    if (pending) return pending;

    const flight = Promise.resolve()
      .then(loader)
      .then((value) => {
        this.set(key, value, ttlMs, { jitter: true });
        return value;
      })
      .finally(() => {
        if (this.inflight.get(key) === flight) this.inflight.delete(key);
      });

    this.inflight.set(key, flight);
    return flight;
  }

  private read(key: K): CacheEntry<V> | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return undefined;
    }
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry;
  }

  private insert(key: K, entry: CacheEntry<V>): void {
    if (this.entries.has(key)) this.entries.delete(key);
    while (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next().value as K | undefined;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
    this.entries.set(key, entry);
  }

  private resolveTtl(ttlMs: number | undefined, jitter: boolean): number | null {
    const base = ttlMs ?? this.defaultTtlMs;
    if (base == null || !Number.isFinite(base) || base <= 0) return null;
    if (!jitter || this.jitterRatio <= 0) return base;
    const factor = 1 + (Math.random() * 2 - 1) * this.jitterRatio;
    return Math.max(1, Math.round(base * factor));
  }

  private sweep(): void {
    const now = Date.now();
    for (const [key, entry] of this.entries) {
      if (entry.expiresAt <= now) this.entries.delete(key);
    }
  }
}
