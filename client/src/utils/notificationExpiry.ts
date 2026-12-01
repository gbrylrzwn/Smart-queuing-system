const HEBREW_MONTHS: Record<string, number> = {
    ינואר: 0,
    פברואר: 1,
    מרץ: 2,
    אפריל: 3,
    מאי: 4,
    יוני: 5,
    יולי: 6,
    אוגוסט: 7,
    ספטמבר: 8,
    אוקטובר: 9,
    נובמבר: 10,
    דצמבר: 11,
};

export function isAppointmentNoticeExpired(
    notification: { title?: string; message?: string; type?: string; createdAt?: string },
    nowMs: number = Date.now()
): boolean {
    if (notification.type === 'REMINDER' && notification.createdAt) {
        const created = new Date(notification.createdAt).getTime();
        if (Number.isFinite(created) && nowMs - created > 4 * 60 * 60 * 1000) return true;
    }

    const now = new Date(nowMs);
    const text = `${notification.title || ''} ${notification.message || ''}`
        .replace(/[\u200e\u200f\u202a-\u202e]/g, '')
        .replace(/[\u2024\uFF0E]/g, '.');
    const timeMatch = text.match(/בשעה\s*(\d{1,2})[:.](\d{2})/);
    const labeled = text.match(/תאריך\s*(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
    const labeledIso = text.match(/תאריך\s*(\d{4})-(\d{2})-(\d{2})/);
    const hebrew = text.match(/(\d{1,2})\s+ב?([א-ת]{3,10})[׳']?\s+(\d{4})/);
    const numeric = text.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
    const iso = text.match(/(\d{4})-(\d{2})-(\d{2})/);

    let year: number | null = null;
    let month: number | null = null;
    let day: number | null = null;

    const applyNumeric = (dayRaw: string, monthRaw: string, yearRaw: string) => {
        day = Number(dayRaw);
        month = Number(monthRaw) - 1;
        year = yearRaw.length === 2 ? 2000 + Number(yearRaw) : Number(yearRaw);
    };

    if (labeled) {
        applyNumeric(labeled[1], labeled[2], labeled[3]);
    } else if (labeledIso) {
        year = Number(labeledIso[1]);
        month = Number(labeledIso[2]) - 1;
        day = Number(labeledIso[3]);
    } else if (hebrew && HEBREW_MONTHS[hebrew[2]] !== undefined) {
        day = Number(hebrew[1]);
        month = HEBREW_MONTHS[hebrew[2]];
        year = Number(hebrew[3]);
    } else if (numeric) {
        applyNumeric(numeric[1], numeric[2], numeric[3]);
    } else if (iso) {
        year = Number(iso[1]);
        month = Number(iso[2]) - 1;
        day = Number(iso[3]);
    } else if (timeMatch && text.includes('היום')) {
        year = now.getFullYear();
        month = now.getMonth();
        day = now.getDate();
    } else {
        return false;
    }

    if (year === null || month === null || day === null) return false;
    if (month < 0 || month > 11 || day < 1 || day > 31) return false;

    const hour = timeMatch ? Number(timeMatch[1]) : 23;
    const minute = timeMatch ? Number(timeMatch[2]) : 59;
    if (hour > 23 || minute > 59) return false;

    const moment = new Date(year, month, day, hour, minute, timeMatch ? 0 : 59, timeMatch ? 0 : 999);
    return !Number.isNaN(moment.getTime())
        && moment.getFullYear() === year
        && moment.getMonth() === month
        && moment.getDate() === day
        && moment.getTime() <= nowMs;
}
