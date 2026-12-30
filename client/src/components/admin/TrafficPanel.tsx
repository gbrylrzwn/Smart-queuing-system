import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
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

type SiteVisitorRow = {
  id: number;
  userId: number | null;
  name: string | null;
  phone: string | null;
  deviceType: string;
  location: string | null;
  visitCount: number;
  pageViews: number;
  firstVisitAt: string;
  lastVisitAt: string;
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
  totalVisits: number;
  totalPageViews: number;
  conversionRate: number;
  periodRegistrations: number;
  days: TrafficDay[];
  visitors: SiteVisitorRow[];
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

const formatVisitDate = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('he-IL', {
    timeZone: 'Asia/Jerusalem',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
};

const visitorIdentity = (visitor: SiteVisitorRow) => {
  if (visitor.userId && (visitor.name || visitor.phone)) {
    return {
      title: visitor.name || 'משתמש מחובר',
      detail: visitor.phone || '',
    };
  }
  return {
    title: `אורח אנונימי #${visitor.id}`,
    detail: '',
  };
};

const deviceLabel = (deviceType: string) => (deviceType === 'MOBILE' ? 'מובייל' : 'מחשב');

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

const exactChartScale = (rawMax: number) => {
  const max = Math.max(1, Math.round(Number(rawMax) || 0));
  const ticks: number[] = [];
  if (max <= 20) {
    for (let value = 0; value <= max; value += 1) ticks.push(value);
    return { max, ticks };
  }
  const roughStep = max / 5;
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(roughStep, 1e-9)));
  const residual = roughStep / magnitude;
  const niceResidual = residual < 1.5 ? 1 : residual < 3 ? 2 : residual < 7 ? 5 : 10;
  const step = Math.max(1, Math.round(niceResidual * magnitude));
  for (let value = 0; value < max; value += step) ticks.push(value);
  if (ticks[ticks.length - 1] !== max) ticks.push(max);
  return { max, ticks };
};

const getChartScrollMetrics = (element: HTMLDivElement) => {
  const maxScroll = Math.max(0, element.scrollWidth - element.clientWidth);
  if (maxScroll <= 1) return { maxScroll: 0, offsetFromLeft: 0 };
  const rtl = getComputedStyle(element).direction === 'rtl';
  let offsetFromLeft = element.scrollLeft;
  if (rtl) {
    offsetFromLeft = element.scrollLeft < 0
      ? maxScroll + element.scrollLeft
      : maxScroll - element.scrollLeft;
  }
  return {
    maxScroll,
    offsetFromLeft: Math.min(maxScroll, Math.max(0, offsetFromLeft)),
  };
};

const TrafficPanel: React.FC = () => {
  const today = jerusalemToday();
  const [from, setFrom] = useState(() => shiftKey(jerusalemToday(), -13));
  const [to, setTo] = useState(() => jerusalemToday());
  const [stats, setStats] = useState<TrafficStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [chartScrollMode, setChartScrollMode] = useState(false);
  const [canScrollChartLeft, setCanScrollChartLeft] = useState(false);
  const [canScrollChartRight, setCanScrollChartRight] = useState(false);
  const chartScrollRef = useRef<HTMLDivElement | null>(null);

  const updateChartScrollState = useCallback(() => {
    const element = chartScrollRef.current;
    if (!element || !chartScrollMode) {
      setCanScrollChartLeft(false);
      setCanScrollChartRight(false);
      return;
    }
    const { maxScroll, offsetFromLeft } = getChartScrollMetrics(element);
    setCanScrollChartLeft(offsetFromLeft > 1);
    setCanScrollChartRight(offsetFromLeft < maxScroll - 1);
  }, [chartScrollMode]);

  const scrollChart = (direction: 'left' | 'right') => {
    const element = chartScrollRef.current;
    if (!element) return;
    const amount = Math.max(168, Math.round(element.clientWidth * 0.65));
    element.scrollBy({
      left: direction === 'left' ? -amount : amount,
      behavior: 'smooth',
    });
  };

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
        if (!cancelled) setError(err.response?.data?.error || 'לא הצלחנו לטעון את סטטיסטיקת תנועת המבקרים.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [from, to]);

  useEffect(() => {
    const element = chartScrollRef.current;
    if (!element) return;
    if (chartScrollMode) element.scrollLeft = 0;
    updateChartScrollState();
  }, [chartScrollMode, from, to, stats, loading, updateChartScrollState]);

  useEffect(() => {
    const element = chartScrollRef.current;
    if (!element || !chartScrollMode) return;
    const handleScroll = () => updateChartScrollState();
    element.addEventListener('scroll', handleScroll, { passive: true });
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(handleScroll) : null;
    observer?.observe(element);
    window.addEventListener('resize', handleScroll);
    handleScroll();
    return () => {
      element.removeEventListener('scroll', handleScroll);
      observer?.disconnect();
      window.removeEventListener('resize', handleScroll);
    };
  }, [chartScrollMode, stats, loading, updateChartScrollState]);

  if (loading) {
    return (
      <div className="bg-white rounded-3xl border border-gray-100 shadow-xs p-8 text-center text-sm font-bold text-slate-500">
        טוען סטטיסטיקת תנועת מבקרים...
      </div>
    );
  }

  if (error || !stats) {
    return (
      <div className="bg-white rounded-3xl border border-red-100 shadow-xs p-8 text-center text-sm font-bold text-red-600">
        {error || 'לא הצלחנו לטעון את סטטיסטיקת תנועת המבקרים.'}
      </div>
    );
  }

  const periodVisitors = stats.days.reduce((sum, day) => sum + day.uniqueVisitors, 0);
  const rangeMobile = stats.days.reduce((sum, day) => sum + day.mobileVisitors, 0);
  const rangeDesktop = stats.days.reduce((sum, day) => sum + day.desktopVisitors, 0);
  const maxBar = Math.max(0, ...stats.days.map((day) => day.mobileVisitors + day.desktopVisitors));
  const chartScale = exactChartScale(maxBar);
  const chartPlotHeight = chartScale.max <= 20 ? Math.max(160, chartScale.max * 16) : 160;
  const deviceTotal = Math.max(1, rangeMobile + rangeDesktop);
  const mobileShare = Math.round((rangeMobile / deviceTotal) * 100);

  const cards = [
    { label: 'סך מבקרים ייחודיים', value: formatCount(stats.totalUniqueVisitors), hint: 'כל מבקר נספר פעם אחת, גם אם חזר בימים אחרים', tone: 'text-indigo-600' },
    { label: 'סך ביקורים', value: formatCount(stats.totalVisits), hint: 'סך הכניסות לאתר של כל המבקרים', tone: 'text-violet-600' },
    { label: 'סך צפיות', value: formatCount(stats.totalPageViews), hint: 'סך הצפיות בדפים של כל המבקרים', tone: 'text-slate-900' },
  ];

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-3xl border border-gray-100 shadow-xs p-4 sm:p-5">
        <h2 className="text-sm font-black text-gray-900">סטטיסטיקת תנועת מבקרים</h2>
        <p className="text-[11px] text-gray-500 mt-1">נתוני גלישה כלליים ותיעוד ביקורים מצטבר, לפי הטווח שנבחר.</p>
      </div>
      <form
        className="bg-white rounded-3xl border border-gray-100 shadow-xs p-4 sm:p-5 flex flex-wrap items-end justify-start gap-4"
        onSubmit={(event) => event.preventDefault()}
      >
        <label className="text-[11px] font-black text-gray-600 w-full max-w-[220px]">מתאריך
          <input type="date" value={from} max={to || today} onChange={(event) => event.target.value && setFrom(event.target.value)} className="mt-1 w-full max-w-[220px] px-3 py-2 border border-gray-200 rounded-xl text-xs font-bold" dir="ltr" />
        </label>
        <label className="text-[11px] font-black text-gray-600 w-full max-w-[220px]">עד תאריך
          <input type="date" value={to} min={from} max={today} onChange={(event) => event.target.value && setTo(event.target.value)} className="mt-1 w-full max-w-[220px] px-3 py-2 border border-gray-200 rounded-xl text-xs font-bold" dir="ltr" />
        </label>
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
            מבקרים חדשים בטווח, לפי המכשיר שממנו נכנסו בפעם הראשונה.
          </p>
        </div>

        <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-xs">
          <p className="text-xs font-bold text-gray-400">אחוז המרה להרשמה</p>
          <p className="text-3xl font-black text-emerald-600 mt-2">
            <span dir="ltr" className="inline-block">{formatPercent(stats.conversionRate)}</span>
          </p>
          <p className="text-[11px] text-gray-500 mt-1 leading-relaxed">
            {formatCount(stats.periodRegistrations)} נרשמים חדשים (לקוחות ובעלי עסקים) מול {formatCount(periodVisitors)} מבקרים חדשים בטווח שנבחר.
          </p>
          <p className="text-[11px] text-gray-400 mt-3 leading-relaxed">
            כל מבקר נספר פעם אחת בלבד, גם אם חזר לאתר בימים אחרים. ביקורים וצפיות נוספים נספרים בכרטיסי המבקר.
          </p>
        </div>
      </div>

      <div className="bg-white rounded-3xl border border-gray-100 shadow-xs p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="text-sm font-black text-gray-900">מגמה יומית לפי הטווח שנבחר</h2>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-3 text-[11px] font-bold text-gray-500">
              <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-fuchsia-500" /> מובייל</span>
              <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-slate-700" /> מחשב</span>
            </div>
            <div className="inline-flex rounded-xl border border-gray-200 bg-gray-50 p-0.5" role="group" aria-label="מצב תצוגת הגרף">
              <button
                type="button"
                onClick={() => setChartScrollMode(false)}
                aria-pressed={!chartScrollMode}
                className={`px-2.5 py-1.5 rounded-[10px] text-[11px] font-black transition-colors ${
                  chartScrollMode ? 'text-gray-500 hover:text-gray-700' : 'bg-white text-gray-900 shadow-xs'
                }`}
              >
                מותאם למסך
              </button>
              <button
                type="button"
                onClick={() => setChartScrollMode(true)}
                aria-pressed={chartScrollMode}
                className={`px-2.5 py-1.5 rounded-[10px] text-[11px] font-black transition-colors ${
                  chartScrollMode ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                גלילה אופקית
              </button>
            </div>
          </div>
        </div>
        <div className="flex items-stretch gap-2 pt-3 pb-2">
          <div className="relative w-11 shrink-0" style={{ height: chartPlotHeight }} aria-hidden="true">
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
          <div className="relative min-w-0 flex-1">
            {chartScrollMode ? (
              <>
                <button
                  type="button"
                  aria-label="גלול שמאלה"
                  disabled={!canScrollChartLeft}
                  onClick={() => scrollChart('left')}
                  className="absolute left-1 top-[42%] z-20 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white/95 text-slate-700 shadow-sm transition-colors hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-35"
                >
                  <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="גלול ימינה"
                  disabled={!canScrollChartRight}
                  onClick={() => scrollChart('right')}
                  className="absolute right-1 top-[42%] z-20 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-slate-200 bg-white/95 text-slate-700 shadow-sm transition-colors hover:bg-slate-50 disabled:pointer-events-none disabled:opacity-35"
                >
                  <ChevronRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </>
            ) : null}
            <div
              ref={chartScrollRef}
              onScroll={chartScrollMode ? updateChartScrollState : undefined}
              className={`min-w-0 ${chartScrollMode ? 'traffic-chart-scroll overflow-x-scroll overflow-y-hidden scroll-smooth overscroll-x-contain pb-1' : 'overflow-x-hidden overflow-y-hidden'}`}
            >
              <div className={chartScrollMode ? 'w-max min-w-full' : 'w-full'}>
                <div className={`relative ${chartScrollMode ? 'w-max min-w-full' : ''}`} style={{ height: chartPlotHeight }}>
                  <div className="pointer-events-none absolute inset-0" aria-hidden="true">
                    {chartScale.ticks.map((tick) => (
                      <div
                        key={tick}
                        className="absolute inset-x-0 border-t border-slate-100"
                        style={{ bottom: `${(tick / chartScale.max) * 100}%` }}
                      />
                    ))}
                  </div>
                  <div className={`relative z-10 flex h-full items-end ${chartScrollMode ? 'w-max gap-2' : 'gap-1 sm:gap-2'}`}>
                    {stats.days.map((day) => {
                      const dayTotal = day.mobileVisitors + day.desktopVisitors;
                      return (
                        <div
                          key={day.date}
                          data-chart-day={day.date}
                          className={`flex h-full items-end justify-center ${chartScrollMode ? 'w-14 shrink-0' : 'min-w-0 flex-1'}`}
                          title={`${formatDay(day.date)}: ${formatCount(dayTotal)} מבקרים חדשים (${formatCount(day.mobileVisitors)} מובייל, ${formatCount(day.desktopVisitors)} מחשב)`}
                        >
                          <div
                            className={`flex flex-col justify-end overflow-hidden rounded-t-md ${chartScrollMode ? 'w-6' : 'w-3 sm:w-4'}`}
                            style={{ height: `${(dayTotal / chartScale.max) * 100}%` }}
                          >
                            {day.mobileVisitors > 0 ? (
                              <div
                                className="w-full bg-fuchsia-500"
                                style={{ height: `${(day.mobileVisitors / dayTotal) * 100}%` }}
                              />
                            ) : null}
                            {day.desktopVisitors > 0 ? (
                              <div
                                className="w-full bg-slate-700"
                                style={{ height: `${(day.desktopVisitors / dayTotal) * 100}%` }}
                              />
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
                <div className={`mt-2 flex ${chartScrollMode ? 'w-max gap-2' : 'gap-1 sm:gap-2'}`}>
                  {stats.days.map((day) => (
                    <span
                      key={day.date}
                      className={`text-center text-[10px] font-bold text-gray-400 whitespace-nowrap ${
                        chartScrollMode ? 'w-14 shrink-0 overflow-hidden' : 'min-w-0 flex-1 overflow-hidden'
                      }`}
                    >
                      {formatDay(day.date)}
                    </span>
                  ))}
                </div>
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
                <th className="py-3 px-4 font-black">מבקרים חדשים</th>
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

      <div className="bg-white rounded-3xl border border-gray-100 shadow-xs overflow-hidden" dir="rtl">
        <div className="px-4 sm:px-6 py-4 border-b border-gray-100">
          <h2 className="text-sm font-black text-gray-900">תיעוד ביקורים מצטבר</h2>
          <p className="text-[11px] text-gray-500 mt-1">כל מבקר מופיע פעם אחת, עם פרטי זיהוי, מיקום משוער, ביקורים וצפיות לפי שעון ישראל.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-right text-xs">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="py-3 px-4 font-black">פרטי מבקר</th>
                <th className="py-3 px-4 font-black">מיקום משוער</th>
                <th className="py-3 px-4 font-black">סוג מכשיר</th>
                <th className="py-3 px-4 font-black">מספר ביקורים</th>
                <th className="py-3 px-4 font-black">סך צפיות</th>
                <th className="py-3 px-4 font-black">ביקור ראשון</th>
                <th className="py-3 px-4 font-black">ביקור אחרון</th>
              </tr>
            </thead>
            <tbody>
              {(stats.visitors || []).length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 px-4 text-center font-bold text-gray-400">
                    עדיין אין מבקרים רשומים.
                  </td>
                </tr>
              ) : (
                (stats.visitors || []).map((visitor) => {
                  const identity = visitorIdentity(visitor);
                  return (
                    <tr key={visitor.id} className="border-t border-gray-100">
                      <td className="py-3.5 px-4">
                        <p className="font-black text-indigo-600">{identity.title}</p>
                        {identity.detail ? (
                          <p className="mt-0.5 font-bold text-gray-500">
                            <span dir="ltr" className="inline-block">{identity.detail}</span>
                          </p>
                        ) : null}
                      </td>
                      <td className="py-3.5 px-4 font-bold text-gray-700">{visitor.location || 'לא זמין'}</td>
                      <td className="py-3.5 px-4 font-bold text-gray-700">{deviceLabel(visitor.deviceType)}</td>
                      <td className="py-3.5 px-4 font-bold text-violet-600">
                        <span dir="ltr" className="inline-block">{formatCount(visitor.visitCount)}</span>
                      </td>
                      <td className="py-3.5 px-4 font-bold text-slate-800">
                        <span dir="ltr" className="inline-block">{formatCount(visitor.pageViews)}</span>
                      </td>
                      <td className="py-3.5 px-4 font-bold text-gray-700">{formatVisitDate(visitor.firstVisitAt)}</td>
                      <td className="py-3.5 px-4 font-bold text-gray-700">{formatVisitDate(visitor.lastVisitAt)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default TrafficPanel;
