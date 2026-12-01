export type CalendarSystem = 'gregorian' | 'hebrew';

export type HebrewDayInfo = {
  dayNumber: number;
  dayLabel: string;
  monthName: string;
  dateLabel: string;
  yearLabel: string;
  holiday: string;
};

const STORAGE_KEY = 'sq-calendar-system';
const EMPTY_DAY: HebrewDayInfo = {
  dayNumber: 0,
  dayLabel: '',
  monthName: '',
  dateLabel: '',
  yearLabel: '',
  holiday: '',
};

const hebrewFormatter = new Intl.DateTimeFormat('he-IL-u-ca-hebrew-nu-latn', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

type HebrewParts = { day: number; monthName: string; monthKey: string; year: number; weekday: number };

const partsCache = new Map<string, HebrewParts>();

const pad = (value: number) => String(value).padStart(2, '0');

const dateKeyOf = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

const parseDateKey = (dateKey: string): Date | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateKey);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0);
  return Number.isNaN(date.getTime()) ? null : date;
};

const gematria = (value: number): string => {
  const ones = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'];
  const tens = ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'];
  const hundreds = ['', 'ק', 'ר', 'ש', 'ת'];
  let rest = value;
  let letters = '';

  while (rest >= 400) {
    letters += 'ת';
    rest -= 400;
  }
  if (rest >= 100) {
    letters += hundreds[Math.floor(rest / 100)];
    rest %= 100;
  }
  if (rest === 15) letters += 'טו';
  else if (rest === 16) letters += 'טז';
  else {
    if (rest >= 10) {
      letters += tens[Math.floor(rest / 10)];
      rest %= 10;
    }
    if (rest > 0) letters += ones[rest];
  }

  if (!letters) return '';
  if (letters.length === 1) return `${letters}׳`;
  return `${letters.slice(0, -1)}״${letters.slice(-1)}`;
};

const monthKeyOf = (monthName: string): string => {
  const clean = monthName.replace(/[\u200e\u200f]/g, '').trim();
  if (clean.startsWith('אדר')) {
    if (/ב['׳]/.test(clean)) return 'adar2';
    if (/א['׳]/.test(clean)) return 'adar1';
    return 'adar';
  }
  if (clean.includes('תשרי')) return 'tishrei';
  if (clean.includes('חשוון') || clean.includes('חשון')) return 'cheshvan';
  if (clean.includes('כסלו')) return 'kislev';
  if (clean.includes('טבת')) return 'tevet';
  if (clean.includes('שבט')) return 'shevat';
  if (clean.includes('ניסן')) return 'nisan';
  if (clean.includes('אייר')) return 'iyar';
  if (clean.includes('סיון') || clean.includes('סיוון')) return 'sivan';
  if (clean.includes('תמוז')) return 'tammuz';
  if (clean === 'אב') return 'av';
  if (clean.includes('אלול')) return 'elul';
  return clean;
};

const hebrewParts = (date: Date): HebrewParts => {
  const key = dateKeyOf(date);
  const cached = partsCache.get(key);
  if (cached) return cached;

  const partMap = new Map(hebrewFormatter.formatToParts(date).map((part) => [part.type, part.value]));
  const monthName = (partMap.get('month') || '').replace(/[\u200e\u200f]/g, '').trim();
  const parsed: HebrewParts = {
    day: Number(partMap.get('day')) || 0,
    monthName,
    monthKey: monthKeyOf(monthName),
    year: Number(partMap.get('year')) || 0,
    weekday: date.getDay(),
  };
  partsCache.set(key, parsed);
  return parsed;
};

const shiftWeekday = (weekday: number, dayDelta: number) => (weekday + dayDelta + 70) % 7;

const observedSundayFast = (day: number, weekday: number, canonical: number) =>
  (day === canonical && weekday !== 6) || (day === canonical + 1 && weekday === 0);

const holidayFor = (date: Date, parts: HebrewParts): string => {
  const { day, monthKey, weekday } = parts;

  if (monthKey === 'tishrei') {
    if (day === 1 || day === 2) return 'ראש השנה';
    if (observedSundayFast(day, weekday, 3)) return 'צום גדליה';
    if (day === 10) return 'יום כיפור';
    if (day === 15) return 'סוכות';
    if (day >= 16 && day <= 20) return 'חול המועד סוכות';
    if (day === 21) return 'הושענא רבה';
    if (day === 22) return 'שמיני עצרת';
  }

  if (monthKey === 'cheshvan' && day === 29) return 'סיגד';

  if ((monthKey === 'kislev' && day >= 25) || (monthKey === 'tevet' && day >= 1 && day <= 2)) {
    return 'חנוכה';
  }
  if (monthKey === 'tevet' && day === 3) {
    const before = new Date(date);
    before.setDate(before.getDate() - 3);
    const kislev = hebrewParts(before);
    if (kislev.monthKey === 'kislev' && kislev.day === 29) return 'חנוכה';
  }
  if (monthKey === 'tevet' && day === 10) return 'עשרה בטבת';

  if (monthKey === 'shevat' && day === 15) return 'ט״ו בשבט';

  const purimMonth = monthKey === 'adar' || monthKey === 'adar2';
  if (monthKey === 'adar1' && day === 14) return 'פורים קטן';
  if (monthKey === 'adar1' && day === 15) return 'שושן פורים קטן';
  if (purimMonth) {
    const weekdayOf13 = shiftWeekday(weekday, 13 - day);
    if (weekdayOf13 === 6 ? day === 11 : day === 13) return 'תענית אסתר';
    if (day === 14) return 'פורים';
    if (day === 15) return 'שושן פורים';
  }

  if (monthKey === 'nisan') {
    if (day === 15) return 'פסח';
    if (day >= 16 && day <= 20) return 'חול המועד פסח';
    if (day === 21) return 'שביעי של פסח';
    const weekdayOf27 = shiftWeekday(weekday, 27 - day);
    const shoahDay = weekdayOf27 === 5 ? 26 : weekdayOf27 === 0 ? 28 : 27;
    if (day === shoahDay) return 'יום השואה';
  }

  if (monthKey === 'iyar') {
    const weekdayOf5 = shiftWeekday(weekday, 5 - day);
    const independenceDay = weekdayOf5 === 5 ? 4 : weekdayOf5 === 6 ? 3 : weekdayOf5 === 1 ? 6 : 5;
    if (day === independenceDay) return 'יום העצמאות';
    if (day === independenceDay - 1) return 'יום הזיכרון';
    if (day === 14) return 'פסח שני';
    if (day === 18) return 'ל״ג בעומר';
    if (day === 28) return 'יום ירושלים';
  }

  if (monthKey === 'sivan' && day === 6) return 'שבועות';
  if (monthKey === 'tammuz' && observedSundayFast(day, weekday, 17)) return 'י״ז בתמוז';
  if (monthKey === 'av' && observedSundayFast(day, weekday, 9)) return 'תשעה באב';
  if (monthKey === 'av' && day === 15) return 'ט״ו באב';

  return '';
};

export function hebrewDayInfo(dateKey: string): HebrewDayInfo {
  const date = parseDateKey(dateKey);
  if (!date) return EMPTY_DAY;

  const parts = hebrewParts(date);
  if (!parts.day || !parts.monthName) return EMPTY_DAY;

  const dayLabel = gematria(parts.day);
  const yearInMillennium = parts.year % 1000;
  return {
    dayNumber: parts.day,
    dayLabel,
    monthName: parts.monthName,
    dateLabel: `${dayLabel} ${parts.monthName}`,
    yearLabel: `ה׳${gematria(yearInMillennium)}`,
    holiday: holidayFor(date, parts),
  };
}

export function hebrewMonthHeading(year: number, month: number): string {
  const first = hebrewDayInfo(`${year}-${pad(month)}-01`);
  const lastDate = new Date(year, month, 0).getDate();
  const last = hebrewDayInfo(`${year}-${pad(month)}-${pad(lastDate)}`);
  if (!first.monthName) return '';

  const months = first.monthName === last.monthName ? first.monthName : `${first.monthName}–${last.monthName}`;
  const years = first.yearLabel === last.yearLabel ? first.yearLabel : `${first.yearLabel}–${last.yearLabel}`;
  return `${months} ${years}`;
}

export type HebrewDateParts = {
  day: number;
  monthKey: string;
  monthName: string;
  year: number;
  yearLabel: string;
  label: string;
};

export type HebrewMonthOption = {
  key: string;
  name: string;
  days: number;
};

const tishreiCache = new Map<number, string>();
const hebrewMonthsCache = new Map<number, HebrewMonthOption[]>();
const hebrewIsoCache = new Map<string, string>();

export function hebrewDayLabel(day: number): string {
  return gematria(day);
}

export function hebrewYearLabel(year: number): string {
  return `ה׳${gematria(year % 1000)}`;
}

export function formatHebrewFullDate(dateKey: string): string {
  const info = hebrewDayInfo(dateKey);
  if (!info.dateLabel || !info.yearLabel) return '';
  return `${info.dateLabel} ${info.yearLabel}`;
}

export function hebrewDateParts(dateKey: string): HebrewDateParts | null {
  const date = parseDateKey(dateKey);
  if (!date) return null;
  const parts = hebrewParts(date);
  if (!parts.day || !parts.monthName || !parts.year) return null;
  const label = formatHebrewFullDate(dateKey);
  if (!label) return null;
  return {
    day: parts.day,
    monthKey: parts.monthKey,
    monthName: parts.monthName,
    year: parts.year,
    yearLabel: hebrewYearLabel(parts.year),
    label,
  };
}

const tishreiFirstKey = (hebrewYear: number): string | null => {
  const cached = tishreiCache.get(hebrewYear);
  if (cached) return cached;

  const cursor = new Date(hebrewYear - 3761, 7, 1, 12, 0, 0);
  for (let offset = 0; offset < 120; offset += 1) {
    const date = new Date(cursor);
    date.setDate(cursor.getDate() + offset);
    const parts = hebrewParts(date);
    if (parts.year === hebrewYear && parts.monthKey === 'tishrei' && parts.day === 1) {
      const key = dateKeyOf(date);
      tishreiCache.set(hebrewYear, key);
      return key;
    }
  }
  return null;
};

export function hebrewMonthsOfYear(year: number): HebrewMonthOption[] {
  const cached = hebrewMonthsCache.get(year);
  if (cached) return cached;

  const startKey = tishreiFirstKey(year);
  const cursor = startKey ? parseDateKey(startKey) : null;
  if (!cursor) return [];

  const months: HebrewMonthOption[] = [];
  for (let offset = 0; offset < 400; offset += 1) {
    const parts = hebrewParts(cursor);
    if (offset > 0 && parts.year === year + 1 && parts.monthKey === 'tishrei' && parts.day === 1) break;
    const current = months[months.length - 1];
    if (!current || current.key !== parts.monthKey) {
      months.push({ key: parts.monthKey, name: parts.monthName, days: parts.day });
    } else {
      current.days = parts.day;
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  if (months.length > 0) hebrewMonthsCache.set(year, months);
  return months;
}

export function hebrewYearsAround(year: number, radius = 8): number[] {
  const years: number[] = [];
  for (let value = year - radius; value <= year + radius; value += 1) years.push(value);
  return years;
}

const monthInYear = (year: number, monthKey: string): HebrewMonthOption | null => {
  const months = hebrewMonthsOfYear(year);
  const direct = months.find((item) => item.key === monthKey);
  if (direct) return direct;
  if (!monthKey.startsWith('adar')) return null;
  return months.find((item) => item.key === 'adar2')
    || months.find((item) => item.key === 'adar')
    || months.find((item) => item.key.startsWith('adar'))
    || null;
};

export function isoFromHebrewDate(year: number, monthKey: string, day: number): string | null {
  const cacheKey = `${year}|${monthKey}|${day}`;
  const cached = hebrewIsoCache.get(cacheKey);
  if (cached) return cached;

  const month = monthInYear(year, monthKey);
  const origin = month ? parseDateKey(tishreiFirstKey(year) || '') : null;
  if (!month || !origin) return null;

  const safeDay = Math.min(Math.max(day, 1), month.days);
  const months = hebrewMonthsOfYear(year);
  let offset = safeDay - 1;
  for (const item of months) {
    if (item.key === month.key) break;
    offset += item.days;
  }
  origin.setDate(origin.getDate() + offset);
  const iso = dateKeyOf(origin);
  hebrewIsoCache.set(cacheKey, iso);
  return iso;
}

export function loadCalendarSystem(): CalendarSystem {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'hebrew' ? 'hebrew' : 'gregorian';
  } catch {
    return 'gregorian';
  }
}

export function saveCalendarSystem(mode: CalendarSystem): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // הבחירה נשארת בזיכרון המסך אם הדפדפן חוסם אחסון מקומי
  }
}
