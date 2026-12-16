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

const TrafficPanel: React.FC = () => {
  const [stats, setStats] = useState<TrafficStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    axiosClient
      .get('/admin/traffic-stats')
      .then((response) => {
        if (!cancelled) setStats(response.data as TrafficStats);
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
  }, []);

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
  const maxBar = Math.max(
    1,
    ...stats.days.map((day) => Math.max(day.uniqueVisitors, day.pageViews, day.mobileVisitors, day.desktopVisitors)),
  );
  const deviceTotal = Math.max(1, stats.todayMobileVisitors + stats.todayDesktopVisitors);
  const mobileShare = Math.round((stats.todayMobileVisitors / deviceTotal) * 100);

  const cards = [
    { label: 'מבקרים היום', value: formatCount(stats.todayUniqueVisitors), hint: 'ייחודיים לפי יום ירושלים', tone: 'text-indigo-600' },
    { label: 'צפיות היום', value: formatCount(stats.todayPageViews), hint: 'כניסות סשן שנמדדו היום', tone: 'text-sky-600' },
    { label: 'מבקרים החודש', value: formatCount(stats.last30DaysUniqueVisitors), hint: 'סכום ייחודיים יומיים ב-30 הימים האחרונים', tone: 'text-violet-600' },
    { label: 'סה״כ מבקרים מצטבר', value: formatCount(stats.totalUniqueVisitors), hint: 'סכום המבקרים הייחודיים היומיים', tone: 'text-slate-900' },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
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
          <p className="text-xs font-bold text-gray-400">פילוח מכשירים היום</p>
          <div className="mt-3 grid grid-cols-2 gap-4">
            <div>
              <p className="text-[11px] font-bold text-gray-500">מובייל</p>
              <p className="text-3xl font-black text-fuchsia-600 mt-1">
                <span dir="ltr" className="inline-block">{formatCount(stats.todayMobileVisitors)}</span>
              </p>
            </div>
            <div>
              <p className="text-[11px] font-bold text-gray-500">מחשב</p>
              <p className="text-3xl font-black text-slate-800 mt-1">
                <span dir="ltr" className="inline-block">{formatCount(stats.todayDesktopVisitors)}</span>
              </p>
            </div>
          </div>
          <div className="mt-4 h-2 rounded-full bg-slate-100 overflow-hidden flex" dir="ltr">
            <div className="h-full bg-fuchsia-500" style={{ width: `${stats.todayMobileVisitors + stats.todayDesktopVisitors > 0 ? mobileShare : 0}%` }} />
            <div className="h-full bg-slate-700" style={{ width: `${stats.todayMobileVisitors + stats.todayDesktopVisitors > 0 ? 100 - mobileShare : 0}%` }} />
          </div>
          <p className="text-[11px] text-gray-500 mt-2">
            ב-30 הימים האחרונים: {formatCount(stats.last30DaysMobileVisitors)} מובייל ו-{formatCount(stats.last30DaysDesktopVisitors)} מחשב.
          </p>
        </div>

        <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-xs">
          <p className="text-xs font-bold text-gray-400">אחוז המרה להרשמה</p>
          <p className="text-3xl font-black text-emerald-600 mt-2">
            <span dir="ltr" className="inline-block">{formatPercent(stats.conversionRate)}</span>
          </p>
          <p className="text-[11px] text-gray-500 mt-1 leading-relaxed">
            {formatCount(stats.periodRegistrations)} נרשמים חדשים (לקוחות ובעלי עסקים) מול {formatCount(periodVisitors)} מבקרים ייחודיים ב-14 הימים האחרונים.
          </p>
          <p className="text-[11px] text-gray-400 mt-3 leading-relaxed">
            גולש שחוזר ביום אחר נספר שוב בסיכום החודשי והמצטבר. בתוך אותו יום הוא נספר פעם אחת, לפי המכשיר שממנו נכנס לראשונה.
          </p>
        </div>
      </div>

      <div className="bg-white rounded-3xl border border-gray-100 shadow-xs p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="text-sm font-black text-gray-900">מגמה יומית — 14 הימים האחרונים</h2>
          <div className="flex items-center gap-3 text-[11px] font-bold text-gray-500">
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-fuchsia-500" /> מובייל</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-slate-700" /> מחשב</span>
            <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-sky-400" /> צפיות</span>
          </div>
        </div>
        <div className="overflow-x-auto">
          <div className="min-w-[640px] h-48 flex items-end gap-2">
            {stats.days.map((day) => (
              <div key={day.date} className="flex-1 flex flex-col items-center gap-2 min-w-0">
                <div className="w-full h-36 flex items-end justify-center gap-1">
                  <div className="h-full flex items-end" title={`${formatDay(day.date)}: ${formatCount(day.mobileVisitors)} מובייל`}>
                    <div
                      className="w-2.5 sm:w-3 rounded-t-md bg-fuchsia-500"
                      style={{ height: `${day.mobileVisitors > 0 ? Math.max(8, (day.mobileVisitors / maxBar) * 100) : 0}%` }}
                    />
                  </div>
                  <div className="h-full flex items-end" title={`${formatDay(day.date)}: ${formatCount(day.desktopVisitors)} מחשב`}>
                    <div
                      className="w-2.5 sm:w-3 rounded-t-md bg-slate-700"
                      style={{ height: `${day.desktopVisitors > 0 ? Math.max(8, (day.desktopVisitors / maxBar) * 100) : 0}%` }}
                    />
                  </div>
                  <div className="h-full flex items-end" title={`${formatDay(day.date)}: ${formatCount(day.pageViews)} צפיות`}>
                    <div
                      className="w-2.5 sm:w-3 rounded-t-md bg-sky-400"
                      style={{ height: `${day.pageViews > 0 ? Math.max(8, (day.pageViews / maxBar) * 100) : 0}%` }}
                    />
                  </div>
                </div>
                <span className="text-[10px] font-bold text-gray-400 whitespace-nowrap">{formatDay(day.date)}</span>
              </div>
            ))}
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
                <th className="py-3 px-4 font-black">צפיות</th>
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
                  <td className="py-3.5 px-4 font-bold text-sky-600">
                    <span dir="ltr" className="inline-block">{formatCount(day.pageViews)}</span>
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
