import prisma from '../Config/db';
import { BoundedCache } from '../Utils/boundedCache';

const ACCESS_TTL_MS = 15_000;

export const BLOCKED_ACCOUNT_RESPONSE = {
  error: 'החשבון נחסם על ידי מנהל המערכת',
  code: 'ACCOUNT_BLOCKED' as const,
};

type UserAccessSnapshot = {
  exists: boolean;
  isBlocked: boolean;
  role: string;
};

const accessCache = new BoundedCache<number, UserAccessSnapshot>({
  maxEntries: 5000,
  defaultTtlMs: ACCESS_TTL_MS,
});

export function invalidateUserAccess(userId: number): void {
  if (!Number.isInteger(userId) || userId <= 0) return;
  accessCache.delete(userId);
}

export function loadUserAccess(userId: number): Promise<UserAccessSnapshot> {
  return accessCache.getOrLoad(
    userId,
    async () => {
      const record = await prisma.user.findUnique({
        where: { id: userId },
        select: { isBlocked: true, role: true },
      });
      if (!record) return { exists: false, isBlocked: false, role: '' };
      return { exists: true, isBlocked: Boolean(record.isBlocked), role: String(record.role || '') };
    },
    ACCESS_TTL_MS,
  );
}
