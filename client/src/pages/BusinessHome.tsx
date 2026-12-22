import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/layout/Navbar';
import { showConfirm, showToast } from '../components/common/GlobalAlertModal';

const BusinessHome: React.FC = () => {
    const navigate = useNavigate();
    const { user } = useAuth();

    const [financialData, setFinancialData] = useState<any>(null);
    const [businessInfo, setBusinessBusiness] = useState<any>(null);
    const [todayAppointments, setTodayAppointments] = useState<any>([]);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);

    const fetchBusinessHomeData = async () => {
        try {
            setLoading(true);
            setError(null);

            // 1. שליפת פרופיל העסק המעודכן
            const businessRes = await axiosClient.get('/business/my-business');
            const bData = businessRes.data.business;
            setBusinessBusiness(bData);

            // 2. שליפת הדוח הכספי מה-Endpoint הפיננסי
            const financeRes = await axiosClient.get('/appointments/financial-report');
            setFinancialData(financeRes.data);

            // 3. הגדרת תאריך היום ושליפת התורים בסדר הכרונולוגי הנכון עם העברת Token מאובטח
            if (bData) {
                const todayStr = new Date().toISOString().split('T')[0]; // מפיק תאריך בפורמט YYYY-MM-DD

                // שליפת הטוקן מה-localStorage כדי למנוע חסימת 401 מה-Middleware של השרת
                const token = localStorage.getItem('token');

                const appRes = await axiosClient.get(`/appointments/business/${bData.id}?date=${todayStr}`, {
                    headers: {
                        Authorization: `Bearer ${token}`
                    }
                });

                setTodayAppointments(appRes.data.appointments || []);
            }


        } catch (err: any) {
            console.error("Error loading business home:", err);
            setError('נכשלנו בטעינת נתוני הבית של העסק. אנא ודא שהשרת פעיל.');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchBusinessHomeData();
    }, []);

    const handleMarkAsPaid = async (appId: number, price: number) => {
        const ok = await showConfirm({
            title: 'אישור קבלת תשלום',
            message: `האם לאשר קבלת תשלום על סך ₪${price}?`,
            confirmText: 'כן, אשר תשלום',
            cancelText: 'ביטול',
            isDanger: false,
        });
        if (!ok) return;

        try {
            await axiosClient.put(`/appointments/${appId}/mark-as-paid`);
            showToast('התשלום נקלט בהצלחה והתווסף למרכז הפיננסי!');
            fetchBusinessHomeData(); // ריענון דינמי מיידי של המסך
        } catch (err) {
            showToast('נכשלנו בעדכון התשלום בשרת.');
        }
    };

    if (loading) return <div className="text-center py-20 text-gray-500 font-sans">טוען את מרכז הניהול העסקי...</div>;

    if (!businessInfo) {
        return (
            <div className="min-h-screen bg-gray-50 flex flex-col font-sans" dir="rtl">
                <Navbar />
                <div className="text-center py-16 bg-white rounded-3xl border max-w-xl mx-auto p-8 mt-12 shadow-sm">
                    <span className="text-4xl block mb-4 text-center">🏬</span>
                    <h3 className="text-xl font-black text-gray-900 mb-2">טרם הוקם פרופיל עסקי במערכת</h3>
                    <p className="text-xs text-gray-400 mb-6">כדי לראות נתונים פיננסיים וגרפים, עליך להקים פרופיל עסק תחילה.</p>
                    <button onClick={() => navigate('/create-business')} className="py-2.5 px-6 text-xs font-bold rounded-xl text-white bg-blue-600 hover:bg-blue-700 shadow-md">הקם עסק עכשיו</button>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-gray-50 flex flex-col font-sans" dir="rtl">
            <Navbar />

            <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6" dir="rtl">

                {/* כותרת ברוכים הבאים יוקרתית */}
                <div className="text-right bg-white p-6 rounded-2xl border border-slate-100 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                        <h1 className="text-2xl font-black text-slate-900">מרכז ניהול עסקי פרימיום</h1>
                        <p className="text-xs text-slate-500 mt-1">
                            שלום <span className="font-bold text-slate-800">{user?.name}</span> | עסק אקטיבי:{' '}
                            <span className="font-black text-blue-600">{businessInfo.name}</span>
                        </p>
                    </div>
                    <span className="inline-flex items-center gap-1.5 self-start sm:self-auto px-3 py-1.5 rounded-xl bg-blue-50 text-blue-700 border border-blue-100 text-xs font-black">
                        תורים להיום: {todayAppointments.length}
                    </span>
                </div>

                {error && <div className="p-4 bg-red-50 text-red-700 border border-red-200 rounded-xl text-xs text-right">{error}</div>}

                {/* 💵 כרטיסי KPI פיננסיים ותפעוליים — שורה אחת מאוזנת של 4 עמודות */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">

                    <div className="h-full flex flex-col justify-between bg-gradient-to-br from-emerald-500 to-teal-600 p-5 rounded-2xl text-white shadow-md relative overflow-hidden text-right">
                        <span className="text-[11px] font-black tracking-wide text-emerald-100 block">💵 הכנסה בפועל (סולק)</span>
                        <span className="text-3xl font-black block my-2.5 tabular-nums">₪{(financialData?.confirmedCash || 0).toLocaleString('he-IL')}</span>
                        <div className="space-y-0.5">
                            <span className="text-[11px] text-emerald-50 font-semibold block">מתוך {financialData?.paidAppointmentsCount || 0} תורים</span>
                            <span className="text-[10px] text-emerald-100/90 block leading-snug">{financialData?.revenueCalculationMode === 'INVOICES_ONLY' ? 'לפי חשבוניות וקבלות שהופקו' : 'לפי תורים שעבר זמנם, למעט ביטול, אי-הגעה ולא שילם'}</span>
                        </div>
                    </div>

                    <div className="h-full flex flex-col justify-between bg-white p-5 rounded-2xl border border-slate-100 shadow-xs relative text-right">
                        <span className="text-[11px] font-black tracking-wide text-slate-400 block">📈 צפי הכנסות משוער</span>
                        <span className="text-3xl font-black block my-2.5 text-slate-800 tabular-nums">₪{(financialData?.estimatedRevenue || 0).toLocaleString('he-IL')}</span>
                        <span className="text-[11px] text-slate-400 font-medium block">פוטנציאל מכלל התורים ביומן</span>
                    </div>

                    <div className="h-full flex flex-col justify-between bg-white p-5 rounded-2xl border border-slate-100 shadow-xs relative text-right">
                        <span className="text-[11px] font-black tracking-wide text-slate-400 block">📅 סך הכל תורים</span>
                        <span className="text-3xl font-black block my-2.5 text-blue-600 tabular-nums">{financialData?.totalAppointments || 0}</span>
                        <span className="text-[11px] text-slate-400 font-medium block">תורים משוריינים במערכת</span>
                    </div>

                    <div className="h-full flex flex-col justify-between bg-white p-5 rounded-2xl border border-slate-100 shadow-xs relative text-right">
                        <span className="text-[11px] font-black tracking-wide text-slate-400 block">👥 אנשי צוות פעילים</span>
                        <span className="text-3xl font-black block my-2.5 text-purple-600 tabular-nums">{businessInfo.staff?.length || 0}</span>
                        <span className="text-[11px] text-slate-400 font-medium block">עובדים מסונכרנים ביומן</span>
                    </div>

                </div>

                {/* 📈 פילוח כספי נוכחי - בפועל מול פוטנציאל */}
                <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-xs text-right">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-6">
                        <h3 className="text-sm font-black text-slate-800">📈 פילוח כספי נוכחי - בפועל מול פוטנציאל</h3>
                        <span className="text-xs font-black text-emerald-700 bg-emerald-50 border border-emerald-100 px-2.5 py-1 rounded-lg tabular-nums">
                            {financialData?.estimatedRevenue
                                ? `${Math.min(100, Math.round((financialData.confirmedCash / financialData.estimatedRevenue) * 100))}% מימוש`
                                : '0% מימוש'}
                        </span>
                    </div>

                    <div className="space-y-5 max-w-2xl" dir="rtl">
                        <div>
                            <div className="flex justify-between text-xs font-bold mb-1.5">
                                <span className="text-emerald-600">💵 מזומן אקטיבי שנכנס</span>
                                <span className="text-slate-800 tabular-nums">₪{(financialData?.confirmedCash || 0).toLocaleString('he-IL')}</span>
                            </div>
                            <div className="w-full bg-slate-100 h-3.5 rounded-full overflow-hidden">
                                <div
                                    className="bg-emerald-500 h-full rounded-full transition-all duration-1000"
                                    style={{ width: `${financialData?.estimatedRevenue ? Math.min(100, (financialData.confirmedCash / financialData.estimatedRevenue) * 100) : 0}%` }}
                                />
                            </div>
                        </div>

                        <div>
                            <div className="flex justify-between text-xs font-bold mb-1.5">
                                <span className="text-slate-500">📊 פוטנציאל תורים פתוח ביומן</span>
                                <span className="text-slate-800 tabular-nums">₪{(financialData?.estimatedRevenue || 0).toLocaleString('he-IL')}</span>
                            </div>
                            <div className="w-full bg-slate-100 h-3.5 rounded-full overflow-hidden">
                                <div className="bg-blue-500 h-full rounded-full w-full" />
                            </div>
                        </div>
                    </div>
                </div>

            </main>
        </div>
    );
};

export default BusinessHome;

