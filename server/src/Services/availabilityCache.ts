/**
 * חותמת גרסה לזמינות העסק.
 * שאילתות המשבצות תמיד קוראות את המשמרות, ההפסקות והסגירות מהמסד.
 * עדכון משמרת, הפסקה או חופשה מעלה את הגרסה ומוחק את החותמת הקודמת,
 * כדי שקריאת המשבצות הבאה וגם אימות ההזמנה יראו את הלוח העדכני.
 */
const revisions = new Map<number, number>();

export class AvailabilityCache {
  public static current(businessId: number): number {
    return revisions.get(businessId) ?? 0;
  }

  public static invalidate(businessId: number): void {
    if (!businessId || Number.isNaN(businessId)) return;
    revisions.set(businessId, Date.now());
  }
}
