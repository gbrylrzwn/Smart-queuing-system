import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import Navbar from '../components/layout/Navbar';
import { showConfirm, showToast } from '../components/common/GlobalAlertModal';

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
  const [trashOpen, setTrashOpen] = useState(false);
  const [trashRows, setTrashRows] = useState<any[]>([]);
  const [trashCount, setTrashCount] = useState(0);
  const [trashLoading, setTrashLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [clearing, setClearing] = useState(false);

  const loadHistory = async () => {
    const res = await axiosClient.get('/staff/my-history');
    setBusinessName(res.data?.businessName || '');
    setRows(res.data?.appointments || []);
    setSummary(res.data?.monthlySummary || null);
    setTrashCount(Number(res.data?.trashCount || 0));
  };

  const loadTrash = async () => {
    const res = await axiosClient.get('/staff/my-history', { params: { trash: '1' } });
    const list = res.data?.appointments || [];
    setTrashRows(list);
    setTrashCount(Number(res.data?.trashCount ?? list.length));
  };

  useEffect(() => {
    loadHistory()
      .catch((err) => {
        showToast(err.response?.data?.error || 'טעינת היסטוריית התורים נכשלה.');
      })
      .finally(() => setLoading(false));
  }, []);

  const hideRow = async (id: number) => {
    const ok = await showConfirm({
      title: 'העברה לסל מחזור',
      message: 'להסתיר את הרשומה מההיסטוריה האישית? הרישום החשבונאי של העסק נשמר, ואפשר לשחזר את הרשומה מהסל.',
      confirmText: 'כן, העבר לסל',
      cancelText: 'ביטול',
      isDanger: true,
    });
    if (!ok) return;
    try {
      setBusyId(id);
      await axiosClient.delete(`/staff/my-history/${id}`);
      showToast('הרשומה הועברה לסל המחזור האישי.');
      await loadHistory();
      if (trashOpen) await loadTrash();
    } catch (err: any) {
      showToast(err.response?.data?.error || 'העברת הרשומה לסל נכשלה.');
    } finally {
      setBusyId(null);
    }
  };

  const openTrash = async () => {
    setTrashOpen(true);
    setTrashLoading(true);
    try {
      await loadTrash();
    } catch (err: any) {
      showToast(err.response?.data?.error || 'טעינת סל המחזור נכשלה.');
    } finally {
      setTrashLoading(false);
    }
  };

  const restoreRow = async (id: number) => {
    try {
      setBusyId(id);
      await axiosClient.post(`/staff/my-history/${id}/restore`);
      showToast('הרשומה שוחזרה להיסטוריה האישית.');
      await Promise.all([loadHistory(), loadTrash()]);
    } catch (err: any) {
      showToast(err.response?.data?.error || 'שחזור הרשומה נכשל.');
    } finally {
      setBusyId(null);
    }
  };

  const emptyTrash = async () => {
    const ok = await showConfirm({
      title: 'ריקון סל המחזור',
      message: 'לרוקן את סל המחזור האישי? הרשומות לא יוצגו שוב ברשימה שלך. הרישומים של העסק נשמרים.',
      confirmText: 'כן, רוקן את הסל',
      cancelText: 'ביטול',
      isDanger: true,
    });
    if (!ok) return;
    try {
      setClearing(true);
      const res = await axiosClient.delete('/staff/my-history/trash');
      showToast(res.data?.message || 'סל המחזור האישי רוקן.');
      setTrashRows([]);
      await loadHistory();
    } catch (err: any) {
      showToast(err.response?.data?.error || 'ריקון הסל נכשל.');
    } finally {
      setClearing(false);
    }
  };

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
              <p className="text-xs text-slate-500 mt-1">מחיקה מעבירה רשומה לסל המחזור האישי. הרישומים החשבונאיים של העסק נשמרים.</p>
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={openTrash} className="px-4 py-2 bg-amber-50 text-amber-800 border border-amber-100 text-xs font-black rounded-xl cursor-pointer">
                {`סל מחזור (${trashCount})`}
              </button>
              <Link to="/staff-dashboard" className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-black rounded-xl">
                חזרה ליומן
              </Link>
            </div>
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
                    <th className="py-2">פעולה</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.length === 0 ? (
                    <tr><td colSpan={5} className="py-6 text-slate-400">אין תורים קודמים להצגה.</td></tr>
                  ) : rows.map((row) => (
                    <tr key={row.id}>
                      <td className="py-2 font-bold">
                        <span dir="ltr" className="inline-block">{new Date(row.date).toLocaleDateString('he-IL')} {row.startTime}</span>
                      </td>
                      <td className="py-2 font-black">{row.clientName}</td>
                      <td className="py-2 font-bold">{row.serviceName}</td>
                      <td className="py-2 font-bold">{statusLabel(row.status)}</td>
                      <td className="py-2">
                        <button type="button" disabled={busyId === row.id} onClick={() => hideRow(row.id)} className="px-3 py-1.5 bg-red-50 text-red-700 border border-red-100 rounded-xl text-[11px] font-black cursor-pointer">
                          {busyId === row.id ? 'מעביר...' : 'מחיקה'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
        {trashOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" onClick={() => setTrashOpen(false)}>
            <div className="bg-white w-full max-w-3xl max-h-[88vh] rounded-3xl border border-slate-100 shadow-xl overflow-hidden flex flex-col" onClick={(event) => event.stopPropagation()}>
              <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-black text-slate-900">{`סל מחזור (${trashRows.length})`}</h2>
                  <p className="text-[11px] text-slate-500 mt-1">שחזור מחזיר את הרשומה לרשימה האישית. ריקון הסל לא מוחק את רישומי העסק.</p>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => setTrashOpen(false)} className="px-3 py-1.5 bg-slate-100 text-slate-800 rounded-xl text-[11px] font-black cursor-pointer">
                    חזרה להיסטוריה
                  </button>
                  {trashRows.length > 0 ? (
                    <button type="button" onClick={emptyTrash} disabled={clearing} className="px-3 py-1.5 bg-red-600 text-white rounded-xl text-[11px] font-black cursor-pointer">
                      {clearing ? 'מרוקן...' : 'ריקון הסל'}
                    </button>
                  ) : null}
                </div>
              </div>
              <div className="overflow-auto p-4">
                <table className="w-full min-w-[520px] text-right text-xs">
                  <thead className="text-slate-400 font-black">
                    <tr>
                      <th className="py-2">תאריך</th>
                      <th className="py-2">לקוח</th>
                      <th className="py-2">שירות</th>
                      <th className="py-2">סטטוס</th>
                      <th className="py-2">פעולה</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {trashLoading ? (
                      <tr><td colSpan={5} className="py-6 text-slate-400">טוען את סל המחזור...</td></tr>
                    ) : trashRows.length === 0 ? (
                      <tr><td colSpan={5} className="py-6 text-slate-400">סל המחזור ריק.</td></tr>
                    ) : trashRows.map((row) => (
                      <tr key={row.id}>
                        <td className="py-2 font-bold"><span dir="ltr" className="inline-block">{new Date(row.date).toLocaleDateString('he-IL')} {row.startTime}</span></td>
                        <td className="py-2 font-black">{row.clientName}</td>
                        <td className="py-2 font-bold">{row.serviceName}</td>
                        <td className="py-2 font-bold">{statusLabel(row.status)}</td>
                        <td className="py-2">
                          <button type="button" disabled={busyId === row.id} onClick={() => restoreRow(row.id)} className="px-3 py-1.5 bg-emerald-50 text-emerald-800 border border-emerald-100 rounded-xl text-[11px] font-black cursor-pointer">
                            {busyId === row.id ? 'משחזר...' : 'שחזור'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default StaffHistory;
