import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import Navbar from '../components/layout/Navbar';
import { showToast } from '../components/common/GlobalAlertModal';

const statusLabel = (status?: string) => {
  if (status === 'ACTIVE') return 'מנוי פעיל';
  if (status === 'SUSPENDED') return 'מנוי מושעה';
  return 'תקופת ניסיון';
};

const BusinessSubscription: React.FC = () => {
  const navigate = useNavigate();
  const [business, setBusiness] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    axiosClient
      .get('/business/my-business')
      .then((res) => setBusiness(res.data?.business || null))
      .catch(() => setBusiness(null))
      .finally(() => setLoading(false));
  }, []);

  const quota = Number(business?.smsQuota || 0);
  const sent = Number(business?.smsUsedThisMonth || 0);
  const remaining = Math.max(0, quota - sent);
  const trialEnd = business?.trialEndsAt ? new Date(business.trialEndsAt) : null;
  const trialLabel = trialEnd && !Number.isNaN(trialEnd.getTime())
    ? trialEnd.toLocaleDateString('he-IL')
    : 'לא הוגדר תאריך סיום';

  const sendToAdmin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (message.trim().length < 5) {
      showToast('כתבו פנייה קצרה למנהל המערכת.');
      return;
    }
    try {
      setSending(true);
      await axiosClient.post('/business/contact-admin', { message: message.trim() });
      setMessage('');
      showToast('הפנייה נשלחה למנהל המערכת.');
    } catch (err: any) {
      showToast(err.response?.data?.error || 'לא הצלחנו לשלוח את הפנייה.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col font-sans" dir="rtl">
      <Navbar />
      <main className="flex-1 max-w-3xl w-full mx-auto px-4 py-8 space-y-5">
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          className="text-xs font-black text-gray-500 hover:text-gray-800 cursor-pointer"
        >
          חזרה ללוח הבקרה
        </button>
        <div>
          <h1 className="text-2xl font-black text-gray-900">מנוי, מכסות ותמיכה</h1>
          <p className="text-xs text-gray-500 mt-1">הנתונים נלקחים ישירות מהחשבון של העסק</p>
        </div>

        {loading ? (
          <div className="bg-white rounded-3xl border border-gray-100 p-8 text-sm font-bold text-gray-400">טוען נתוני מנוי...</div>
        ) : !business ? (
          <div className="bg-white rounded-3xl border border-gray-100 p-8 text-sm font-bold text-gray-600">לא נמצא עסק משויך לחשבון.</div>
        ) : (
          <>
            <section className="bg-white rounded-3xl border border-gray-100 shadow-sm p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold text-gray-400">העסק</p>
                  <h2 className="text-lg font-black text-gray-900">{business.name}</h2>
                </div>
                <span className="px-3 py-1 rounded-full bg-slate-900 text-white text-xs font-black">
                  {statusLabel(business.subscriptionStatus)}
                </span>
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <div className="rounded-2xl bg-gray-50 border border-gray-100 p-4">
                  <p className="text-[11px] font-bold text-gray-400">תעריף מנוי</p>
                  <p className="text-lg font-black text-gray-900 mt-1">₪{business.monthlyFee ?? 99}</p>
                  <p className="text-[11px] text-gray-500">לחודש</p>
                </div>
                <div className="rounded-2xl bg-gray-50 border border-gray-100 p-4">
                  <p className="text-[11px] font-bold text-gray-400">תזכורות שנשלחו החודש</p>
                  <p className="text-lg font-black text-gray-900 mt-1">{sent}</p>
                  <p className="text-[11px] text-gray-500">מתוך {quota} • נותרו {remaining}</p>
                </div>
                <div className="rounded-2xl bg-gray-50 border border-gray-100 p-4">
                  <p className="text-[11px] font-bold text-gray-400">סיום תקופת הניסיון</p>
                  <p className="text-lg font-black text-gray-900 mt-1">{business.subscriptionStatus === 'TRIAL' ? trialLabel : 'הסתיימה'}</p>
                  <p className="text-[11px] text-gray-500">
                    {business.subscriptionStatus === 'ACTIVE' ? 'המנוי פעיל' : 'לפי התאריך השמור במערכת'}
                  </p>
                </div>
              </div>
            </section>

            <section className="bg-white rounded-3xl border border-gray-100 shadow-sm p-6">
              <h2 className="text-base font-black text-gray-900">פנייה למנהל המערכת</h2>
              <p className="text-xs text-gray-500 mt-1 mb-4">ההודעה נשלחת ישירות למנהל המערכת, כולל סטטוס המנוי ומכסת התזכורות.</p>
              <form onSubmit={sendToAdmin} className="space-y-3">
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  maxLength={1000}
                  rows={5}
                  placeholder="לדוגמה: אשמח להפעיל מנוי חודשי או להרחיב את מכסת התזכורות."
                  className="w-full px-4 py-3 border border-gray-200 rounded-2xl text-sm font-semibold text-gray-800 bg-gray-50 focus:outline-none focus:border-blue-500"
                />
                <button
                  type="submit"
                  disabled={sending}
                  className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 text-white text-xs font-black rounded-xl cursor-pointer"
                >
                  {sending ? 'שולח...' : 'שליחת פנייה'}
                </button>
              </form>
            </section>
          </>
        )}
      </main>
    </div>
  );
};

export default BusinessSubscription;
