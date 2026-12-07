import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import Navbar from '../components/layout/Navbar';
import { showToast } from '../components/common/GlobalAlertModal';

const statusLabel = (status: string) => {
  if (status === 'PAID' || status === 'COMPLETED') return 'הושלם';
  if (status === 'CANCELED') return 'בוטל';
  if (status === 'NO_SHOW') return 'לא הגיע';
  if (status === 'CONFIRMED') return 'מאושר';
  if (status === 'PENDING') return 'ממתין';
  return status;
};

const StaffHistory: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [businessName, setBusinessName] = useState('');
  const [rows, setRows] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>(null);

  useEffect(() => {
    axiosClient.get('/staff/my-history')
      .then((res) => {
        setBusinessName(res.data?.businessName || '');
        setRows(res.data?.appointments || []);
        setSummary(res.data?.monthlySummary || null);
      })
      .catch((err) => {
        showToast(err.response?.data?.error || 'טעינת היסטוריית התורים נכשלה.');
      })
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans" dir="rtl">
      <Navbar />
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        <section className="bg-white p-6 rounded-3xl border border-slate-100 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="inline-block px-3 py-1 bg-indigo-50 text-indigo-700 text-[11px] font-black rounded-full">
                אזור איש צוות{businessName ? ` • ${businessName}` : ''}
              </span>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 mt-2">היסטוריית התורים שלי</h1>
              <p className="text-xs text-slate-500 mt-1">צפייה בלבד. אין אפשרות למחוק תורים מההיסטוריה האישית.</p>
            </div>
            <Link to="/staff-dashboard" className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-black rounded-xl">
              חזרה ליומן
            </Link>
          </div>
        </section>

        {loading ? (
          <div className="bg-white p-12 rounded-3xl border border-slate-100 text-center text-sm font-black text-slate-500">
            טוען את היסטוריית התורים...
          </div>
        ) : (
          <section className="bg-white p-6 rounded-3xl border border-slate-100 shadow-xs space-y-4">
            {summary && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="rounded-2xl bg-slate-50 p-3">
                  <p className="text-[10px] font-bold text-slate-400">{summary.monthLabel}</p>
                  <p className="text-lg font-black">{summary.total}</p>
                  <p className="text-[10px] font-bold text-slate-500">תורים החודש</p>
                </div>
                <div className="rounded-2xl bg-emerald-50 p-3">
                  <p className="text-lg font-black text-emerald-800">{summary.completed}</p>
                  <p className="text-[10px] font-bold text-emerald-700">הושלמו</p>
                </div>
                <div className="rounded-2xl bg-slate-50 p-3">
                  <p className="text-lg font-black">{summary.canceled}</p>
                  <p className="text-[10px] font-bold text-slate-500">בוטלו</p>
                </div>
                <div className="rounded-2xl bg-amber-50 p-3">
                  <p className="text-lg font-black text-amber-800">{summary.noShow}</p>
                  <p className="text-[10px] font-bold text-amber-700">לא הגיעו</p>
                </div>
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-right text-xs">
                <thead className="text-slate-400 font-black">
                  <tr>
                    <th className="py-2">תאריך</th>
                    <th className="py-2">לקוח</th>
                    <th className="py-2">שירות</th>
                    <th className="py-2">סטטוס</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.length === 0 ? (
                    <tr><td colSpan={4} className="py-6 text-slate-400">אין תורים קודמים להצגה.</td></tr>
                  ) : rows.map((row) => (
                    <tr key={row.id}>
                      <td className="py-2 font-bold">
                        <span dir="ltr" className="inline-block">{new Date(row.date).toLocaleDateString('he-IL')} {row.startTime}</span>
                      </td>
                      <td className="py-2 font-black">{row.clientName}</td>
                      <td className="py-2 font-bold">{row.serviceName}</td>
                      <td className="py-2 font-bold">{statusLabel(row.status)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>
    </div>
  );
};

export default StaffHistory;
