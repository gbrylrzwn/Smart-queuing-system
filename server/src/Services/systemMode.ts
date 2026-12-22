import prisma from '../Config/db';

const MAINTENANCE_CACHE_TTL_MS = 30_000;

let cachedMaintenanceMode = false;
let lastMaintenanceCheck = 0;
let maintenanceRefresh: Promise<boolean> | null = null;

/**
 * מעדכן מיידית את מטמון מצב התחזוקה בשרת (ללא עיכוב של 30 שניות לאחר הפעלה/כיבוי).
 */
export function setCachedMaintenanceMode(enabled: boolean): void {
  cachedMaintenanceMode = Boolean(enabled);
  lastMaintenanceCheck = Date.now();
}

/**
 * שליפת מצב התחזוקה עם מטמון קצר למניעת עומס שאילתות מיותר.
 * לא קשור בשום צורה ל-launchFreezeMode.
 */
export async function getMaintenanceMode(): Promise<boolean> {
  if (Date.now() - lastMaintenanceCheck <= MAINTENANCE_CACHE_TTL_MS) {
    return cachedMaintenanceMode;
  }

  if (!maintenanceRefresh) {
    maintenanceRefresh = (async () => {
      const settings = await prisma.systemSettings.findUnique({
        where: { id: 1 },
        select: { maintenanceMode: true },
      });
      cachedMaintenanceMode = Boolean(settings?.maintenanceMode);
      lastMaintenanceCheck = Date.now();
      return cachedMaintenanceMode;
    })().finally(() => {
      maintenanceRefresh = null;
    });
  }

  return maintenanceRefresh;
}
