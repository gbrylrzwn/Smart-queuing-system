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
