const FAVORITE_IDS_KEY = 'favoriteBusinessIds';
const LIST_KEYS = ['favoriteBusinessIds', 'recentBusinesses', 'recentBusinessIds'];

const toId = (value: unknown): number | null => {
  const id = Number(value);
  return Number.isFinite(id) ? id : null;
};

const idFromItem = (item: unknown): number | null => {
  if (typeof item === 'number' || typeof item === 'string') return toId(item);
  if (!item || typeof item !== 'object') return null;
  const record = item as { id?: unknown; businessId?: unknown; business?: { id?: unknown } };
  return toId(record.businessId ?? record.business?.id ?? record.id);
};

export function readFavoriteIds(payload: { favoriteIds?: unknown } | null | undefined): number[] | null {
  const ids = payload?.favoriteIds;
  if (!Array.isArray(ids)) return null;
  return ids.map((id: unknown) => Number(id)).filter((id: number) => Number.isFinite(id));
}

export function writeCachedFavoriteIds(ids: number[]): void {
  localStorage.setItem(FAVORITE_IDS_KEY, JSON.stringify(ids));
}

/** Drop one business from any saved favorites or recent-businesses list. */
export function forgetCachedBusiness(businessId: number): void {
  for (const key of LIST_KEYS) {
    const raw = localStorage.getItem(key);
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) continue;
      const next = parsed.filter((item) => idFromItem(item) !== businessId);
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      localStorage.removeItem(key);
    }
  }
}
