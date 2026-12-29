import React, { useEffect, useState } from 'react';
import axiosClient from '../../api/axiosClient';

type TrafficDay = {
  date: string;
  uniqueVisitors: number;
  pageViews: number;
  mobileVisitors: number;
  desktopVisitors: number;
  registrations: number;
  conversionRate: number;
};

type TrafficStats = {
  todayUniqueVisitors: number;
  todayPageViews: number;
  todayMobileVisitors: number;
  todayDesktopVisitors: number;
  last30DaysUniqueVisitors: number;
  last30DaysMobileVisitors: number;
  last30DaysDesktopVisitors: number;
  totalUniqueVisitors: number;
  conversionRate: number;
  periodRegistrations: number;
  days: TrafficDay[];
};

const formatCount = (value: number) => Number(value || 0).toLocaleString('he-IL');

const formatPercent = (value: number) =>
  `${Number(value || 0).toLocaleString('he-IL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

const formatDay = (dateKey: string) => {
  const [year, month, day] = dateKey.split('-').map(Number);
  if (!year || !month || !day) return dateKey;
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('he-IL', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
};

const jerusalemToday = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jerusalem',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());

const shiftKey = (dateKey: string, days: number) => {
  const [year, month, day] = dateKey.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  const nextMonth = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const nextDay = String(utc.getUTCDate()).padStart(2, '0');
  return `${utc.getUTCFullYear()}-${nextMonth}-${nextDay}`;
};

const niceChartScale = (rawMax: number) => {
  const maxValue = Math.max(1, Math.ceil(Number(rawMax) || 0));
  const roughStep = maxValue / 4;
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(roughStep, 1e-9)));
  const residual = roughStep / magnitude;
  const niceResidual = residual < 1.5 ? 1 : residual < 3 ? 2 : residual < 7 ? 5 : 10;
  const step = Math.max(1, Math.round(niceResidual * magnitude));
  const max = Math.ceil(maxValue / step) * step;
  const ticks: number[] = [];
  for (let value = 0; value <= max; value += step) {
    ticks.push(value);
  }
  if (ticks[ticks.length - 1] !== max) ticks.push(max);
  return { max, ticks };
};

const TrafficPanel: React.FC = () => {
  const today = jerusalemToday();
  const [from, setFrom] = useState(() => shiftKey(jerusalemToday(), -13));
  const [to, setTo] = useState(() => jerusalemToday());
  const [stats, setStats] = useState<TrafficStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    axiosClient
      .get('/admin/traffic-stats', { params: { from, to } })
      .then((response) => {
        if (!cancelled) {
          setStats(response.data as TrafficStats);
          setError('');
        }
      })
      .catch((err: { response?: { data?: { error?: string } } }) => {
        if (!cancelled) setError(err.response?.data?.error || 'לא הצלחנו לטעון את נתוני התנועה.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [from, to]);

  if (loading) {
    return (
      <div className="bg-white rounded-3xl border border-gray-100 shadow-xs p-8 text-center text-sm font-bold text-slate-500">
        טוען נתוני תנועה...
      </div>
    );
  }

  if (error || !stats) {
    return (
      <div className="bg-white rounded-3xl border border-red-100 shadow-xs p-8 text-center text-sm font-bold text-red-600">
        {error || 'לא הצלחנו לטעון את נתוני התנועה.'}
      </div>
    );
  }

  const periodVisitors = stats.days.reduce((sum, day) => sum + day.uniqueVisitors, 0);
  const rangeMobile = stats.days.reduce((sum, day) => sum + day.mobileVisitors, 0);
  const rangeDesktop = stats.days.reduce((sum, day) => sum + day.desktopVisitors, 0);
  const maxBar = Math.max(1, ...stats.days.map((day) => Math.max(day.uniqueVisitors, day.mobileVisitors, day.desktopVisitors)));
  const chartScale = niceChartScale(maxBar);
  const deviceTotal = Math.max(1, rangeMobile + rangeDesktop);
  const mobileShare = Math.round((rangeMobile / deviceTotal) * 100);

  const cards = [
    { label: 'מבקרים היום', value: formatCount(stats.todayUniqueVisitors), hint: 'ייחודיים לפי יום ירושלים', tone: 'text-indigo-600' },
    { label: 'מבקרים בטווח', value: formatCount(periodVisitors), hint: 'סכום ייחודיים יומיים בטווח שנבחר', tone: 'text-violet-600' },
    { label: 'סה״כ מבקרים מצטבר', value: formatCount(stats.totalUniqueVisitors), hint: 'סכום המבקרים הייחודיים היומיים', tone: 'text-slate-900' },
  ];

  return (
    <div className="space-y-6">
      <form
        className="bg-white rounded-3xl border border-gray-100 shadow-xs p-4 sm:p-5 flex flex-col lg:flex-row lg:items-end gap-3"
        onSubmit={(event) => event.preventDefault()}
      >
        <label className="text-[11px] font-black text-gray-600 flex-1">מתאריך
          <input type="date" value={from} max={to || today} onChange={(event) => event.target.value && setFrom(event.target.value)} className="mt-1 w-full px-3 py-2 border border-gray-200 rounded-xl text-xs font-bold" dir="ltr" />
        </label>
        <label className="text-[11px] font-black text-gray-600 flex-1">עד תאריך
          <input type="date" value={to} min={from} max={today} onChange={(event) => event.target.value && setTo(event.target.value)} className="mt-1 w-full px-3 py-2 border border-gray-200 rounded-xl text-xs font-bold" dir="ltr" />
        </label>
        <div className="flex flex-wrap gap-2">
          {[
            { id: 7, label: '7 ימים' },
            { id: 14, label: '14 ימים' },
            { id: 30, label: '30 ימים' },
          ].map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => {
                setTo(today);
                setFrom(shiftKey(today, 1 - preset.id));
              }}
              className="min-h-9 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-black cursor-pointer"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </form>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {cards.map((card) => (
          <div key={card.label} className="bg-white p-6 rounded-3xl border border-gray-100 shadow-xs">
            <p className="text-xs font-bold text-gray-400">{card.label}</p>
            <p className={`text-3xl font-black mt-2 ${card.tone}`}>
              <span dir="ltr" className="inline-block">{card.value}</span>
            </p>
            <p className="text-[11px] text-gray-500 mt-1">{card.hint}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-xs">
          <p className="text-xs font-bold text-gray-400">פילוח מכשירים בטווח שנבחר</p>
          <div className="mt-3 grid grid-cols-2 gap-4">
            <div>
              <p className="text-[11px] font-bold text-gray-500">מובייל</p>
              <p className="text-3xl font-black text-fuchsia-600 mt-1">
                <span dir="ltr" className="inline-block">{formatCount(rangeMobile)}</span>
              </p>
            </div>
            <div>
              <p className="text-[11px] font-bold text-gray-500">מחשב</p>
              <p className="text-3xl font-black text-slate-800 mt-1">
                <span dir="ltr" className="inline-block">{formatCount(rangeDesktop)}</span>
              </p>
            </div>
          </div>
          <div className="mt-4 h-2 rounded-full bg-slate-100 overflow-hidden flex" dir="ltr">
            <div className="h-full bg-fuchsia-500" style={{ width: `${rangeMobile + rangeDesktop > 0 ? mobileShare : 0}%` }} />
            <div className="h-full bg-slate-700" style={{ width: `${rangeMobile + rangeDesktop > 0 ? 100 - mobileShare : 0}%` }} />
          </div>
          <p className="text-[11px] text-gray-500 mt-2">
            המבקרים הייחודיים בטווח, לפי המכשיר שממנו נכנסו לראשונה באותו יום.
          </p>
        </div>

        <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-xs">
          <p className="text-xs font-bold text-gray-400">אחוז המרה להרשמה</p>
          <p className="text-3xl font-black text-emerald-600 mt-2">
            <span dir="ltr" className="inline-block">{formatPercent(stats.conversionRate)}</span>
          </p>
          <p className="text-[11px] text-gray-500 mt-1 leading-relaxed">
            {formatCount(stats.periodRegistrations)} נרשמים חדשים (לקוחות ובעלי עסקים) מול {formatCount(periodVisitors)} מבקרים ייחודיים בטווח שנבחר.
          </p>
          <p className="text-[11px] text-gray-400 mt-3 leading-relaxed">
            גולש שחוזר ביום אחר נספר שוב בסיכום החודשי והמצטבר. בתוך אותו יום הוא נספר פעם אחת, לפי המכשיר שממנו נכנס לראשונה.
          </p>
        </div>
      </div>

      <div className="bg-white rounded-3xl border border-gray-100 shadow-xs p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="text-sm font-black text-gray-900">מגמה יומית לפי הטווח שנבחר</h2>
          <div className="flex items-center gap-3 text-[11px] font-bold text-gray-500">
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-fuchsia-500" /> מובייל</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-slate-700" /> מחשב</span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <div className="min-w-[640px] flex items-stretch gap-2 pt-3 pb-2">
            <div className="relative h-40 w-11 shrink-0" aria-hidden="true">
              {chartScale.ticks.map((tick) => (
                <span
                  key={tick}
                  className="absolute inset-x-0 -translate-y-1/2 text-left text-[10px] font-bold text-gray-400 tabular-nums"
                  style={{ top: `${100 - (tick / chartScale.max) * 100}%` }}
                  dir="ltr"
                >
                  {formatCount(tick)}
                </span>
              ))}
            </div>
            <div className="min-w-0 flex-1">
              <div className="relative h-40">
                <div className="pointer-events-none absolute inset-0" aria-hidden="true">
                  {chartScale.ticks.map((tick) => (
                    <div
                      key={tick}
                      className="absolute inset-x-0 border-t border-slate-100"
                      style={{ bottom: `${(tick / chartScale.max) * 100}%` }}
                    />
                  ))}
                </div>
                <div className="relative z-10 flex h-full items-end gap-2">
                  {stats.days.map((day) => (
                    <div key={day.date} className="flex h-full min-w-0 flex-1 items-end justify-center gap-1">
                      <div className="flex h-full items-end" title={`${formatDay(day.date)}: ${formatCount(day.mobileVisitors)} מובייל`}>
                        <div
                          className="w-2.5 sm:w-3 rounded-t-md bg-fuchsia-500"
                          style={{ height: `${(day.mobileVisitors / chartScale.max) * 100}%` }}
                        />
                      </div>
                      <div className="flex h-full items-end" title={`${formatDay(day.date)}: ${formatCount(day.desktopVisitors)} מחשב`}>
                        <div
                          className="w-2.5 sm:w-3 rounded-t-md bg-slate-700"
                          style={{ height: `${(day.desktopVisitors / chartScale.max) * 100}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="mt-2 flex gap-2">
                {stats.days.map((day) => (
                  <span key={day.date} className="min-w-0 flex-1 text-center text-[10px] font-bold text-gray-400 whitespace-nowrap">
                    {formatDay(day.date)}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-3xl border border-gray-100 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-right text-xs">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="py-3 px-4 font-black">תאריך</th>
                <th className="py-3 px-4 font-black">מבקרים ייחודיים</th>
                <th className="py-3 px-4 font-black">מובייל</th>
                <th className="py-3 px-4 font-black">מחשב</th>
                <th className="py-3 px-4 font-black">נרשמים</th>
                <th className="py-3 px-4 font-black">אחוז המרה</th>
              </tr>
            </thead>
            <tbody>
              {[...stats.days].reverse().map((day) => (
                <tr key={day.date} className="border-t border-gray-100">
                  <td className="py-3.5 px-4 font-bold text-gray-700">{formatDay(day.date)}</td>
                  <td className="py-3.5 px-4 font-black text-indigo-600">
                    <span dir="ltr" className="inline-block">{formatCount(day.uniqueVisitors)}</span>
                  </td>
                  <td className="py-3.5 px-4 font-bold text-fuchsia-600">
                    <span dir="ltr" className="inline-block">{formatCount(day.mobileVisitors)}</span>
                  </td>
                  <td className="py-3.5 px-4 font-bold text-slate-700">
                    <span dir="ltr" className="inline-block">{formatCount(day.desktopVisitors)}</span>
                  </td>
                  <td className="py-3.5 px-4 font-bold text-gray-700">
                    <span dir="ltr" className="inline-block">{formatCount(day.registrations)}</span>
                  </td>
                  <td className="py-3.5 px-4 font-black text-emerald-600">
                    <span dir="ltr" className="inline-block">{formatPercent(day.conversionRate)}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default TrafficPanel;
