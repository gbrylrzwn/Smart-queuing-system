import React, { useEffect, useRef, useState } from 'react';
import {
  formatHebrewFullDate,
  hebrewDateParts,
  hebrewDayInfo,
  hebrewDayLabel,
  hebrewMonthsOfYear,
  hebrewYearLabel,
  isoFromHebrewDate,
} from '../../utils/hebrewCalendar';

type HebrewDatePickerProps = {
  value: string;
  onChange: (isoDate: string) => void;
  min?: string;
  className?: string;
};

const WEEKDAYS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];

const shiftMonth = (year: number, monthKey: string, delta: number) => {
  const months = hebrewMonthsOfYear(year);
  const index = months.findIndex((item) => item.key === monthKey);
  const nextIndex = (index < 0 ? 0 : index) + delta;
  if (nextIndex >= 0 && nextIndex < months.length) {
    return { year, monthKey: months[nextIndex].key };
  }
  if (nextIndex < 0) {
    const previous = hebrewMonthsOfYear(year - 1);
    const last = previous[previous.length - 1];
    return last ? { year: year - 1, monthKey: last.key } : { year, monthKey };
  }
  const following = hebrewMonthsOfYear(year + 1);
  const first = following[0];
  return first ? { year: year + 1, monthKey: first.key } : { year, monthKey };
};

const HebrewDatePicker: React.FC<HebrewDatePickerProps> = ({ value, onChange, min, className }) => {
  const parts = hebrewDateParts(value);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const [view, setView] = useState<{ year: number; monthKey: string } | null>(
    parts ? { year: parts.year, monthKey: parts.monthKey } : null
  );

  useEffect(() => {
    if (parts) setView({ year: parts.year, monthKey: parts.monthKey });
  }, [parts?.year, parts?.monthKey]);

  useEffect(() => {
    if (!open) return undefined;
    const close = (event: MouseEvent) => {
      const target = event.target as Node;
      if (popoverRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const openCalendar = () => {
    if (parts) setView({ year: parts.year, monthKey: parts.monthKey });
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect) {
      const width = 292;
      const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
      const estimatedHeight = 320;
      const below = rect.bottom + 6;
      const top = below + estimatedHeight > window.innerHeight ? Math.max(8, rect.top - estimatedHeight - 6) : below;
      setPosition({ top, left });
    }
    setOpen((current) => !current);
  };

  const months = view ? hebrewMonthsOfYear(view.year) : [];
  const month = view ? months.find((item) => item.key === view.monthKey) : undefined;
  const firstIso = view && month ? isoFromHebrewDate(view.year, month.key, 1) : null;
  const leadingBlanks = firstIso ? new Date(`${firstIso}T12:00:00`).getDay() : 0;
  const label = parts ? formatHebrewFullDate(value) : '';

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={openCalendar}
        className={`w-full px-3 py-2 border border-gray-200 bg-white rounded-xl text-xs font-black text-gray-900 text-right cursor-pointer ${className || ''}`}
      >
        {label || 'בחרו תאריך'}
      </button>
      {open && view && month && (
        <div
          ref={popoverRef}
          dir="rtl"
          style={{ top: position.top, left: position.left }}
          className="fixed z-[80] w-[292px] bg-white border border-gray-200 rounded-2xl shadow-2xl p-3"
        >
          <div className="flex items-center justify-between gap-2 mb-2">
            <button
              type="button"
              aria-label="החודש הקודם"
              onClick={() => setView(shiftMonth(view.year, view.monthKey, -1))}
              className="px-2 py-1 rounded-lg bg-gray-100 text-[11px] font-black text-gray-700 cursor-pointer"
            >
              הקודם
            </button>
            <span className="text-xs font-black text-gray-900 text-center">
              {month.name} {hebrewYearLabel(view.year)}
            </span>
            <button
              type="button"
              aria-label="החודש הבא"
              onClick={() => setView(shiftMonth(view.year, view.monthKey, 1))}
              className="px-2 py-1 rounded-lg bg-gray-100 text-[11px] font-black text-gray-700 cursor-pointer"
            >
              הבא
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-black text-gray-400 mb-1">
            {WEEKDAYS.map((day) => (
              <div key={day}>{day}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: leadingBlanks }, (_, index) => (
              <div key={`empty-${index}`} className="h-9" />
            ))}
            {Array.from({ length: month.days }, (_, index) => {
              const day = index + 1;
              const iso = isoFromHebrewDate(view.year, month.key, day);
              const info = iso ? hebrewDayInfo(iso) : null;
              const selected = iso === value;
              const disabled = Boolean(min && iso && iso < min);
              return (
                <button
                  key={day}
                  type="button"
                  disabled={!iso || disabled}
                  title={info?.holiday || info?.dateLabel || ''}
                  onClick={() => {
                    if (!iso) return;
                    onChange(iso);
                    setOpen(false);
                  }}
                  className={`h-9 rounded-lg border text-[11px] font-black leading-none cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                    selected
                      ? 'bg-slate-900 text-white border-slate-900'
                      : info?.holiday
                        ? 'bg-red-50 text-red-700 border-red-100'
                        : 'bg-white text-gray-800 border-gray-100 hover:border-slate-400'
                  }`}
                >
                  {hebrewDayLabel(day)}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
};

export default HebrewDatePicker;
