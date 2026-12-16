import prisma from '../Config/db';

export const LAUNCH_FREEZE_CLIENT_MESSAGE =
  'בתקופת ההשקה המוקדמת הרישום פתוח לבעלי עסקים בלבד.';

/** קורא את מתג ההקפאה מהמסד בכל בקשה, בלי מטמון. */
export async function isLaunchFreezeActive(): Promise<boolean> {
  const settings = await prisma.systemSettings.findUnique({
    where: { id: 1 },
    select: { launchFreezeMode: true },
  });
  return Boolean(settings?.launchFreezeMode);
}
