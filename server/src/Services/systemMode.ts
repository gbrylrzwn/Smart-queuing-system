import prisma from '../Config/db';

const MAINTENANCE_CACHE_TTL_MS = 30_000;
const PUBLIC_SETTINGS_CACHE_TTL_MS = 30_000;

let cachedMaintenanceMode = false;
let lastMaintenanceCheck = 0;
let maintenanceRefresh: Promise<boolean> | null = null;

let cachedPublicSettings: Record<string, unknown> | null = null;
let lastPublicSettingsCheck = 0;
let publicSettingsRefresh: Promise<Record<string, unknown>> | null = null;

/**
 * מעדכן מיידית את מטמון מצב התחזוקה בשרת (ללא עיכוב של 30 שניות לאחר הפעלה/כיבוי).
 */
export function setCachedMaintenanceMode(enabled: boolean): void {
  cachedMaintenanceMode = Boolean(enabled);
  lastMaintenanceCheck = Date.now();
  cachedPublicSettings = null;
  lastPublicSettingsCheck = 0;
}

export function invalidatePublicSettingsCache(): void {
  cachedPublicSettings = null;
  lastPublicSettingsCheck = 0;
}

export async function getCachedPublicSettings(
  loader: () => Promise<Record<string, unknown>>,
): Promise<Record<string, unknown>> {
  if (cachedPublicSettings && Date.now() - lastPublicSettingsCheck <= PUBLIC_SETTINGS_CACHE_TTL_MS) {
    return cachedPublicSettings;
  }

  if (!publicSettingsRefresh) {
    publicSettingsRefresh = loader()
      .then((result) => {
        cachedPublicSettings = result;
        lastPublicSettingsCheck = Date.now();
        return result;
      })
      .finally(() => {
        publicSettingsRefresh = null;
      });
  }

  return publicSettingsRefresh;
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
