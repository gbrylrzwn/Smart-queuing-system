import { useEffect, useState } from 'react';

const JERUSALEM_TZ = 'Asia/Jerusalem';

const pad = (value: number) => String(value).padStart(2, '0');

export const jerusalemNowParts = (now: Date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: JERUSALEM_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value || '0');
  const hour = pick('hour') === 24 ? 0 : pick('hour');
  return {
    key: `${pick('year')}-${pad(pick('month'))}-${pad(pick('day'))}`,
    minutes: hour * 60 + pick('minute'),
  };
};

export const appointmentDayKeyInJerusalem = (value: string | Date) => {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: JERUSALEM_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(parsed);
};

/** שעת ההתחלה של התור כבר הגיעה לפי שעון ירושלים. */
export const hasAppointmentStartArrived = (
  app: { date: string | Date; startTime?: string },
  now: Date = new Date()
) => {
  const [hour, minute] = String(app.startTime || '').split(':').map(Number);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return false;
  const wall = jerusalemNowParts(now);
  const dayKey = appointmentDayKeyInJerusalem(app.date);
  if (!dayKey) return false;
  if (dayKey < wall.key) return true;
  if (dayKey > wall.key) return false;
  return wall.minutes >= hour * 60 + minute;
};

/** חמש הדקות הראשונות מתחילת תור מאושר, לפי שעון ירושלים. */
export const isLiveEntryWindow = (
  app: { date: string | Date; startTime?: string; status?: string },
  now: Date = new Date()
) => {
  const status = String(app.status || '').toUpperCase();
  if (status !== 'CONFIRMED') return false;
  const [hour, minute] = String(app.startTime || '').split(':').map(Number);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return false;
  const wall = jerusalemNowParts(now);
  if (appointmentDayKeyInJerusalem(app.date) !== wall.key) return false;
  const elapsed = wall.minutes - (hour * 60 + minute);
  return elapsed >= 0 && elapsed < 5;
};

export const useJerusalemClock = (intervalMs = 15000) => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timerId = window.setInterval(() => setNow(new Date()), intervalMs);
    return () => window.clearInterval(timerId);
  }, [intervalMs]);
  return now;
};
