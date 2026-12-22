export interface CachedApiPayload {
  data: any;
  status: number;
}

interface CacheEntry {
  payload: CachedApiPayload;
  expiresAt: number;
}

const CACHEABLE_GET_TTLS: Array<{ match: (path: string) => boolean; ttlMs: number }> = [
  { match: (path) => path === '/admin/settings', ttlMs: 30_000 },
  { match: (path) => path === '/business/my-business', ttlMs: 15_000 },
  { match: (path) => path === '/auth/me', ttlMs: 15_000 },
  { match: (path) => path === '/staff/my-dashboard?access=1', ttlMs: 10_000 },
];

const responseCache = new Map<string, CacheEntry>();
const inFlightRequests = new Map<string, Promise<CachedApiPayload>>();

export function normalizeCachePath(rawPath: string): string {
  const trimmed = String(rawPath || '').trim();
  if (!trimmed) return '';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

export function getCacheTtlMs(rawPath: string): number {
  const normalized = normalizeCachePath(rawPath);
  const rule = CACHEABLE_GET_TTLS.find((item) => item.match(normalized));
  return rule ? rule.ttlMs : 0;
}

function tokenScope(): string {
  try {
    const token = localStorage.getItem('token') || '';
    return token ? token.slice(-24) : 'anon';
  } catch {
    return 'anon';
  }
}

function buildKey(normalizedPath: string): string {
  return `${tokenScope()}::${normalizedPath}`;
}

export async function getCachedOrLoad(
  rawPath: string,
  loader: () => Promise<CachedApiPayload>,
): Promise<CachedApiPayload> {
  const normalized = normalizeCachePath(rawPath);
  const ttlMs = getCacheTtlMs(normalized);
  if (ttlMs <= 0) {
    return loader();
  }

  const key = buildKey(normalized);
  const now = Date.now();
  const cached = responseCache.get(key);
  if (cached && cached.expiresAt > now) {
    return cached.payload;
  }

  const existing = inFlightRequests.get(key);
  if (existing) {
    return existing;
  }

  const promise = loader()
    .then((payload) => {
      responseCache.set(key, { payload, expiresAt: Date.now() + ttlMs });
      return payload;
    })
    .finally(() => {
      inFlightRequests.delete(key);
    });

  inFlightRequests.set(key, promise);
  return promise;
}

export function invalidateApiCache(prefix?: string): void {
  if (!prefix) {
    responseCache.clear();
    inFlightRequests.clear();
    return;
  }
  const normalizedPrefix = normalizeCachePath(prefix);
  Array.from(responseCache.keys()).forEach((key) => {
    const pathPart = key.split('::')[1] || '';
    if (pathPart.startsWith(normalizedPrefix)) {
      responseCache.delete(key);
    }
  });
  Array.from(inFlightRequests.keys()).forEach((key) => {
    const pathPart = key.split('::')[1] || '';
    if (pathPart.startsWith(normalizedPrefix)) {
      inFlightRequests.delete(key);
    }
  });
}

export function invalidateCacheForMutation(rawPath: string): void {
  const normalized = normalizeCachePath(rawPath);
  if (normalized.startsWith('/admin/settings')) {
    invalidateApiCache('/admin/settings');
    return;
  }
  if (normalized.startsWith('/auth/')) {
    invalidateApiCache('/auth/me');
    invalidateApiCache('/admin/settings');
    return;
  }
  if (normalized.startsWith('/business') || normalized.startsWith('/admin/businesses') || normalized.startsWith('/google-calendar')) {
    invalidateApiCache('/business/my-business');
    return;
  }
  if (normalized.startsWith('/staff')) {
    invalidateApiCache('/staff/my-dashboard?access=1');
    invalidateApiCache('/business/my-business');
  }
}

export function clearApiCache(): void {
  responseCache.clear();
  inFlightRequests.clear();
}
