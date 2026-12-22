import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/layout/Navbar';
import { showConfirm, showToast } from '../components/common/GlobalAlertModal';

const STATUS_OPTIONS = [
    { id: 'ALL', label: 'כל הסטטוסים' },
    { id: 'COMPLETED', label: 'הושלם' },
    { id: 'CANCELED', label: 'בוטל' },
    { id: 'NO_SHOW', label: 'לא הגיע' },
    { id: 'UNPAID', label: 'לא שילם' },
];

const statusLabel = (status: string) => STATUS_OPTIONS.find((item) => item.id === status)?.label || status;

const statusClass = (status: string) => {
    if (status === 'COMPLETED') return 'bg-emerald-100 text-emerald-800';
    if (status === 'CANCELED') return 'bg-slate-100 text-slate-700';
    if (status === 'NO_SHOW') return 'bg-amber-100 text-amber-800';
    return 'bg-red-100 text-red-700';
};

const formatMoney = (value: number) => {
    const amount = Math.abs(Number(value) || 0).toLocaleString('he-IL');
    return `\u2066₪${amount}\u2069`;
};

const BusinessHistory: React.FC = () => {
    const { user } = useAuth();
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [query, setQuery] = useState('');
    const [status, setStatus] = useState('ALL');
    const [staff, setStaff] = useState('');
    const [service, setService] = useState('');
    const [from, setFrom] = useState('');
    const [to, setTo] = useState('');
    const [staffOptions, setStaffOptions] = useState<string[]>([]);
    const [serviceOptions, setServiceOptions] = useState<string[]>([]);
    const [appointments, setAppointments] = useState<any[]>([]);
    const [clients, setClients] = useState<any[]>([]);
    const [businessName, setBusinessName] = useState('');
    const [clearing, setClearing] = useState(false);
    const [trashOpen, setTrashOpen] = useState(false);
    const [trashRows, setTrashRows] = useState<any[]>([]);
    const [trashCount, setTrashCount] = useState(0);
    const [trashLoading, setTrashLoading] = useState(false);
    const [restoringId, setRestoringId] = useState<number | null>(null);

    const loadTrash = async () => {
        const res = await axiosClient.get('/business/history', { params: { trash: '1' } });
        const list = res.data?.appointments || [];
        setTrashRows(list);
        setTrashCount(list.length);
        return list;
    };

    const loadHistory = async (filters?: { q?: string; status?: string; staff?: string; service?: string; from?: string; to?: string }) => {
        const next = {
            q: filters?.q ?? query,
            status: filters?.status ?? status,
            staff: filters?.staff ?? staff,
            service: filters?.service ?? service,
            from: filters?.from ?? from,
            to: filters?.to ?? to,
        };
        setLoading(true);
        try {
            const [res] = await Promise.all([
                axiosClient.get('/business/history', { params: next }),
                loadTrash().catch(() => undefined),
            ]);
            setAppointments(res.data?.appointments || []);
            setClients(res.data?.clients || []);
            setStaffOptions(res.data?.staffOptions || []);
            setServiceOptions(res.data?.serviceOptions || []);
            setBusinessName(res.data?.business?.name || '');
        } catch (err: any) {
            showToast(err.response?.data?.error || 'טעינת היסטוריית התורים נכשלה.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (!user) return;
        if (user.role !== 'BUSINESS_OWNER') {
            navigate('/', { replace: true });
            return;
        }
        loadHistory();
    }, [user?.id, user?.role]);

    const confirmDelete = (message: string, title = 'העברה לסל מחזור', confirmText = 'כן, העבר לסל') => showConfirm({
        title,
        message,
        confirmText,
        cancelText: 'ביטול',
        isDanger: true,
    });

    const deleteRow = async (id: number) => {
        const ok = await confirmDelete('להעביר את הרשומה הזו לסל מחזור? אפשר לשחזר אותה אחר כך.');
        if (!ok) return;
        try {
            await axiosClient.delete(`/business/history/${id}`);
            showToast('הרשומה הועברה לסל המחזור.');
            await loadHistory();
        } catch (err: any) {
            showToast(err.response?.data?.error || 'העברת הרשומה לסל נכשלה.');
        }
    };

    const clearAllHistory = async () => {
        const ok = await confirmDelete('להעביר את כל היסטוריית התורים הקודמים לסל מחזור? תורים עתידיים פעילים לא יועברו. אפשר לשחזר רשומות מהסל.');
        if (!ok) return;
        try {
            setClearing(true);
            const res = await axiosClient.delete('/business/history');
            showToast(res.data?.message || 'היסטוריית התורים הועברה לסל המחזור.');
            await loadHistory();
        } catch (err: any) {
            showToast(err.response?.data?.error || 'העברת ההיסטוריה לסל נכשלה.');
        } finally {
            setClearing(false);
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
            setRestoringId(id);
            await axiosClient.post(`/business/history/${id}/restore`);
            showToast('הרשומה שוחזרה להיסטוריה.');
            await loadHistory();
        } catch (err: any) {
            showToast(err.response?.data?.error || 'שחזור הרשומה נכשל.');
        } finally {
            setRestoringId(null);
        }
    };

    const emptyTrash = async () => {
        const ok = await confirmDelete('לרוקן את סל המחזור לצמיתות? הרשומות שבסל יימחקו ולא ניתן יהיה לשחזר אותן.', 'ריקון סל המחזור', 'כן, רוקן לצמיתות');
        if (!ok) return;
        try {
            setClearing(true);
            const res = await axiosClient.delete('/business/history/trash');
            showToast(res.data?.message || 'סל המחזור רוקן.');
            await loadHistory();
        } catch (err: any) {
            showToast(err.response?.data?.error || 'ריקון הסל נכשל.');
        } finally {
            setClearing(false);
        }
    };

    return (
        <div className="min-h-screen bg-gray-50" dir="rtl">
            <Navbar />
            <div className="py-6 sm:py-8 px-3 sm:px-6 lg:px-8">
                <div className="max-w-7xl mx-auto space-y-5">
                    <div className="bg-white p-5 sm:p-6 rounded-3xl border border-gray-100 shadow-xs">
                        <span className="px-3.5 py-1 bg-blue-50 text-blue-700 text-sm font-black rounded-full">היסטוריית העסק</span>
                        <h1 className="text-2xl sm:text-3xl font-black text-gray-900 mt-2.5">תורים קודמים ולקוחות חוזרים</h1>
                        <p className="text-base text-gray-600 mt-1.5">
                            {businessName ? `${businessName} · ` : ''}חיפוש לפי לקוח, טלפון, איש צוות ושירות, וסינון לפי סטטוס וטווח תאריכים.
                        </p>
                        <form
                            className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 items-end"
                            onSubmit={(event) => {
                                event.preventDefault();
                                loadHistory();
                            }}
                        >
                            <label className="text-sm font-bold text-gray-700 sm:col-span-2">חיפוש לקוח או טלפון
                                <input
                                    value={query}
                                    onChange={(event) => setQuery(event.target.value)}
                                    placeholder="שם לקוח או טלפון"
                                    className="mt-1.5 w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold bg-gray-50 focus:bg-white focus:outline-none focus:border-blue-500"
                                />
                            </label>
                            <label className="text-sm font-bold text-gray-700">סטטוס
                                <select value={status} onChange={(event) => setStatus(event.target.value)} className="mt-1.5 w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold bg-white">
                                    {STATUS_OPTIONS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
                                </select>
                            </label>
                            <label className="text-sm font-bold text-gray-700">איש צוות
                                <select value={staff} onChange={(event) => setStaff(event.target.value)} className="mt-1.5 w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold bg-white">
                                    <option value="">כל אנשי הצוות</option>
                                    {staffOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                                </select>
                            </label>
                            <label className="text-sm font-bold text-gray-700">שירות
                                <select value={service} onChange={(event) => setService(event.target.value)} className="mt-1.5 w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold bg-white">
                                    <option value="">כל השירותים</option>
                                    {serviceOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                                </select>
                            </label>
                            <label className="text-sm font-bold text-gray-700">מתאריך
                                <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="mt-1.5 w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold bg-white" dir="ltr" />
                            </label>
                            <label className="text-sm font-bold text-gray-700">עד תאריך
                                <input type="date" value={to} onChange={(event) => setTo(event.target.value)} className="mt-1.5 w-full px-3.5 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold bg-white" dir="ltr" />
                            </label>
                            <button type="submit" className="w-full min-h-[42px] px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-sm font-black rounded-xl cursor-pointer transition-colors">הצג היסטוריה</button>
                        </form>
                    </div>

                    <div className="bg-white rounded-3xl border border-gray-100 shadow-xs overflow-hidden">
                        <div className="p-5 sm:p-6 border-b border-gray-100">
                            <h2 className="text-lg font-black text-gray-900">לקוחות חוזרים וסיכום ביקורים</h2>
                            <p className="text-sm text-gray-500 mt-1">סך ביקורים והוצאה לפי הסינון הנוכחי. הוצאה נספרת רק בתורים שהושלמו ושולמו.</p>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[640px] text-right text-sm">
                                <thead className="bg-gray-50 text-gray-500 font-black">
                                    <tr>
                                        <th className="py-3 px-4">לקוח</th>
                                        <th className="py-3 px-4">טלפון</th>
                                        <th className="py-3 px-4">ביקורים</th>
                                        <th className="py-3 px-4">סה״כ הוצאה</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {clients.length === 0 ? (
                                        <tr><td colSpan={4} className="py-6 px-4 text-gray-400">אין לקוחות תואמים לסינון.</td></tr>
                                    ) : clients.map((client) => (
                                        <tr key={client.key}>
                                            <td className="py-3 px-4 font-black text-gray-900">{client.name}</td>
                                            <td className="py-3 px-4 font-bold text-gray-600" dir="ltr">{client.phone || '—'}</td>
                                            <td className="py-3 px-4 font-black">{client.visits}</td>
                                            <td className="py-3 px-4 font-black text-emerald-700"><span dir="ltr" className="inline-block">{formatMoney(client.spend)}</span></td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>

                    <div className="bg-white rounded-3xl border border-gray-100 shadow-xs overflow-hidden">
                        <div className="p-5 sm:p-6 border-b border-gray-100 flex items-center justify-between gap-3">
                            <div>
                                <h2 className="text-lg font-black text-gray-900">{`תורים קודמים (${appointments.length})`}</h2>
                                <p className="text-sm text-gray-500 mt-1">מחיקה מעבירה את הרשומה לסל מחזור.</p>
                            </div>
                            <div className="flex items-center gap-2">
                                {loading && <span className="text-sm font-bold text-gray-400">טוען...</span>}
                                <button
                                    type="button"
                                    onClick={openTrash}
                                    className="px-3.5 py-2 rounded-xl text-sm font-black cursor-pointer border bg-amber-50 text-amber-800 border-amber-100"
                                >
                                    {`סל מחזור (${trashCount})`}
                                </button>
                                {appointments.length > 0 ? (
                                    <button
                                        type="button"
                                        onClick={clearAllHistory}
                                        disabled={clearing}
                                        className="px-3.5 py-2 bg-red-600 hover:bg-red-700 disabled:bg-gray-300 text-white rounded-xl text-sm font-black cursor-pointer"
                                    >
                                        {clearing ? 'מעביר...' : 'מחיקת כל ההיסטוריה'}
                                    </button>
                                ) : null}
                            </div>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[860px] text-right text-sm">
                                <thead className="bg-gray-50 text-gray-500 font-black">
                                    <tr>
                                        <th className="py-3 px-4">תאריך</th>
                                        <th className="py-3 px-4">לקוח</th>
                                        <th className="py-3 px-4">איש צוות</th>
                                        <th className="py-3 px-4">שירות</th>
                                        <th className="py-3 px-4">סטטוס</th>
                                        <th className="py-3 px-4">סכום</th>
                                        <th className="py-3 px-4">פעולה</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {appointments.length === 0 ? (
                                        <tr><td colSpan={7} className="py-8 px-4 text-gray-400">אין תורים קודמים תואמים.</td></tr>
                                    ) : appointments.map((row) => (
                                        <tr key={row.id} className="hover:bg-gray-50/70">
                                            <td className="py-3 px-4 font-bold text-gray-700">
                                                <span dir="ltr" className="inline-block">{new Date(row.date).toLocaleDateString('he-IL')} {row.startTime}</span>
                                            </td>
                                            <td className="py-3 px-4">
                                                <p className="font-black text-gray-900">{row.clientName}</p>
                                                <p className="text-[11px] text-gray-500" dir="ltr">{row.clientPhone}</p>
                                            </td>
                                            <td className="py-3 px-4 font-bold">{row.staffName}</td>
                                            <td className="py-3 px-4 font-bold">{row.serviceName}</td>
                                            <td className="py-3 px-4">
                                                <span className={`px-2 py-1 rounded-full text-[10px] font-black ${statusClass(row.status)}`}>{statusLabel(row.status)}</span>
                                            </td>
                                            <td className="py-3 px-4 font-black"><span dir="ltr" className="inline-block">{formatMoney(row.spend)}</span></td>
                                            <td className="py-3 px-4">
                                                <button type="button" onClick={() => deleteRow(row.id)} className="px-3 py-1.5 bg-red-50 text-red-700 border border-red-100 rounded-xl text-[11px] font-black cursor-pointer">
                                                    מחיקה
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            </div>
            {trashOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" onClick={() => setTrashOpen(false)}>
                    <div className="bg-white w-full max-w-5xl max-h-[88vh] rounded-3xl border border-gray-100 shadow-xl overflow-hidden flex flex-col" onClick={(event) => event.stopPropagation()} dir="rtl">
                        <div className="p-4 sm:p-5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <h2 className="text-sm font-black text-gray-900">{`סל מחזור (${trashRows.length})`}</h2>
                                <p className="text-[11px] text-gray-500 mt-1">אפשר לשחזר כל רשומה, או לרוקן את הסל לצמיתות.</p>
                            </div>
                            <div className="flex items-center gap-2">
                                <button type="button" onClick={() => setTrashOpen(false)} className="px-3 py-1.5 bg-slate-100 text-slate-800 rounded-xl text-[11px] font-black cursor-pointer">
                                    חזרה להיסטוריה
                                </button>
                                {trashRows.length > 0 ? (
                                    <button type="button" onClick={emptyTrash} disabled={clearing} className="px-3 py-1.5 bg-red-600 hover:bg-red-700 disabled:bg-gray-300 text-white rounded-xl text-[11px] font-black cursor-pointer">
                                        {clearing ? 'מרוקן...' : 'ריקון הסל לצמיתות'}
                                    </button>
                                ) : null}
                            </div>
                        </div>
                        <div className="overflow-auto">
                            <table className="w-full min-w-[860px] text-right text-xs">
                                <thead className="bg-gray-50 text-gray-500 font-black">
                                    <tr>
                                        <th className="py-3 px-4">תאריך</th>
                                        <th className="py-3 px-4">לקוח</th>
                                        <th className="py-3 px-4">איש צוות</th>
                                        <th className="py-3 px-4">שירות</th>
                                        <th className="py-3 px-4">סטטוס</th>
                                        <th className="py-3 px-4">סכום</th>
                                        <th className="py-3 px-4">פעולה</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {trashLoading ? (
                                        <tr><td colSpan={7} className="py-8 px-4 text-gray-400">טוען את סל המחזור...</td></tr>
                                    ) : trashRows.length === 0 ? (
                                        <tr><td colSpan={7} className="py-8 px-4 text-gray-400">סל המחזור ריק.</td></tr>
                                    ) : trashRows.map((row) => (
                                        <tr key={row.id}>
                                            <td className="py-3 px-4 font-bold text-gray-700">
                                                <span dir="ltr" className="inline-block">{new Date(row.date).toLocaleDateString('he-IL')} {row.startTime}</span>
                                            </td>
                                            <td className="py-3 px-4">
                                                <p className="font-black text-gray-900">{row.clientName}</p>
                                                <p className="text-[11px] text-gray-500" dir="ltr">{row.clientPhone}</p>
                                            </td>
                                            <td className="py-3 px-4 font-bold">{row.staffName}</td>
                                            <td className="py-3 px-4 font-bold">{row.serviceName}</td>
                                            <td className="py-3 px-4">
                                                <span className={`px-2 py-1 rounded-full text-[10px] font-black ${statusClass(row.status)}`}>{statusLabel(row.status)}</span>
                                            </td>
                                            <td className="py-3 px-4 font-black"><span dir="ltr" className="inline-block">{formatMoney(row.spend)}</span></td>
                                            <td className="py-3 px-4">
                                                <button type="button" disabled={restoringId === row.id} onClick={() => restoreRow(row.id)} className="px-3 py-1.5 bg-emerald-50 text-emerald-800 border border-emerald-100 rounded-xl text-[11px] font-black cursor-pointer">
                                                    {restoringId === row.id ? 'משחזר...' : 'שחזור'}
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
        </div>
    );
};

export default BusinessHistory;
