export type NoticeSchedule = {
    id?: number;
    name?: string;
    owned?: boolean;
    workingHours?: Array<{ day: number; isOpen?: boolean; openTime?: string | null; closeTime?: string | null }>;
};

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

function jerusalemDateKey(value: Date): string {
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jerusalem',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(value).slice(0, 10);
}

function zonedWallTime(year: number, month: number, day: number, hour: number, minute: number): Date {
    const utcGuess = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
    const fmt = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Jerusalem',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
    });
    const parts = fmt.formatToParts(utcGuess);
    const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value);
    let wallHour = pick('hour');
    if (wallHour === 24) wallHour = 0;
    const asUtc = Date.UTC(pick('year'), pick('month') - 1, pick('day'), wallHour, pick('minute'), pick('second'));
    return new Date(utcGuess.getTime() - (asUtc - utcGuess.getTime()));
}

function clockToMinutes(timeStr: string, asEnd = false): number {
    const match = String(timeStr || '').trim().match(/^(\d{1,2}):(\d{2})/);
    if (!match) return Number.NaN;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours < 0 || minutes < 0 || minutes > 59) return Number.NaN;
    if (hours === 24 && minutes === 0) return 1440;
    if (asEnd && hours === 0 && minutes === 0) return 1440;
    if (hours > 23) return Number.NaN;
    return hours * 60 + minutes;
}

function closingMinutesForDate(text: string, year: number, monthIndex: number, day: number, schedules: NoticeSchedule[]): number | null {
    if (!schedules.length) return null;
    const weekday = new Date(Date.UTC(year, monthIndex, day, 12, 0, 0)).getUTCDay();
    const named = schedules.filter((item) => item.name && text.includes(item.name));
    const owned = schedules.filter((item) => item.owned);
    const pool = named.length > 0 ? named : (owned.length > 0 ? owned : schedules);
    const closes: number[] = [];
    for (const business of pool) {
        const hours = (business.workingHours || []).find((item) => Number(item.day) === weekday);
        if (!hours?.isOpen) continue;
        const close = clockToMinutes(String(hours.closeTime || ''), true);
        if (!Number.isNaN(close)) closes.push(close);
    }
    if (closes.length > 0) return Math.max(...closes);
    return 1440;
}

export function isAppointmentNoticeExpired(
    notification: { title?: string; message?: string; type?: string; createdAt?: string },
    nowMs: number = Date.now(),
    schedules: NoticeSchedule[] = []
): boolean {
    const now = new Date(nowMs);
    const text = `${notification.title || ''} ${notification.message || ''}`
        .replace(/[\u200e\u200f\u202a-\u202e]/g, '')
        .replace(/[\u2024\uFF0E]/g, '.');
    const timeMatch = text.match(/(?:בשעה|שעה)\s*(\d{1,2})[:.](\d{2})/);
    const labeled = text.match(/תאריך\s*(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
    const labeledIso = text.match(/תאריך\s*(\d{4})-(\d{2})-(\d{2})/);
    const hebrew = text.match(/(\d{1,2})\s+ב?([א-ת]{3,10})[׳']?\s+(\d{4})/);
    const numeric = text.match(/(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/);
    const iso = text.match(/(\d{4})-(\d{2})-(\d{2})/);

    let year: number | null = null;
    let month: number | null = null;
    let day: number | null = null;

    // 02.12.2026, 3.12.2026 ו-04.12.2026 הם יום.חודש.שנה בישראל, לא חודש.יום.שנה.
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
        const today = jerusalemDateKey(now).split('-').map(Number);
        year = today[0];
        month = today[1] - 1;
        day = today[2];
    } else if (notification.type === 'REMINDER' && notification.createdAt) {
        const created = new Date(notification.createdAt).getTime();
        return Number.isFinite(created) && nowMs - created > 4 * 60 * 60 * 1000;
    } else {
        return false;
    }

    if (year === null || month === null || day === null) return false;
    if (month < 0 || month > 11 || day < 1 || day > 31) return false;
    if (month === 1 && day > 29) return false;
    if ([3, 5, 8, 10].includes(month) && day > 30) return false;

    let hour = timeMatch ? Number(timeMatch[1]) : 23;
    let minute = timeMatch ? Number(timeMatch[2]) : 59;
    let expiresAtEndOfDay = !timeMatch;
    if (!timeMatch) {
        const closeMinutes = closingMinutesForDate(text, year, month, day, schedules);
        if (closeMinutes != null && closeMinutes < 1440) {
            hour = Math.floor(closeMinutes / 60);
            minute = closeMinutes % 60;
            expiresAtEndOfDay = false;
        }
    }
    if (hour > 23 || minute > 59) return false;

    const moment = zonedWallTime(year, month + 1, day, hour, minute);
    if (expiresAtEndOfDay) moment.setTime(moment.getTime() + (59 * 1000) + 999);
    const expected = `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return !Number.isNaN(moment.getTime())
        && jerusalemDateKey(moment) === expected
        && moment.getTime() <= nowMs;
}
