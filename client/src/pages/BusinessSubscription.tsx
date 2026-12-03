import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import Navbar from '../components/layout/Navbar';
import { showToast } from '../components/common/GlobalAlertModal';
import QueueScreenLaunch from '../components/business/QueueScreenLaunch';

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
  const [savingClearing, setSavingClearing] = useState(false);
  const [addonSaving, setAddonSaving] = useState<string | null>(null);
  const [addonPrices, setAddonPrices] = useState({ waitingRoomAddonPrice: 49, kioskAddonPrice: 39 });
  const [clearing, setClearing] = useState({
    clearingApiKey: '',
    clearingPageCode: '',
    clearingSandbox: true,
    ownGatewayMonthlyPrice: 99,
    managedGatewayMonthlyPrice: 149,
    feeSource: 'TIER',
  });

  useEffect(() => {
    Promise.all([
      axiosClient.get('/business/my-business'),
      axiosClient.get('/business/clearing-settings'),
    ])
      .then(([businessRes, clearingRes]) => {
        setBusiness(businessRes.data?.business || null);
        const prices = businessRes.data?.addonPrices || {};
        setAddonPrices({
          waitingRoomAddonPrice: Number(prices.waitingRoomAddonPrice ?? 49),
          kioskAddonPrice: Number(prices.kioskAddonPrice ?? 39),
        });
        const data = clearingRes.data || {};
        setClearing({
          clearingApiKey: data.clearingApiKey || '',
          clearingPageCode: data.clearingPageCode || '',
          clearingSandbox: data.clearingSandbox !== false,
          ownGatewayMonthlyPrice: Number(data.ownGatewayMonthlyPrice ?? 99),
          managedGatewayMonthlyPrice: Number(data.managedGatewayMonthlyPrice ?? 149),
          feeSource: data.feeSource || 'TIER',
        });
      })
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

  const hasOwnDraft = Boolean(clearing.clearingApiKey.trim() && clearing.clearingPageCode.trim());
  const livePrice = hasOwnDraft ? clearing.ownGatewayMonthlyPrice : clearing.managedGatewayMonthlyPrice;
  const waitingOn = Boolean(business?.hasWaitingRoomAddon);
  const kioskOn = Boolean(business?.hasKioskAddon);
  const addonSum = (waitingOn ? addonPrices.waitingRoomAddonPrice : 0) + (kioskOn ? addonPrices.kioskAddonPrice : 0);
  const monthlyTotal = livePrice + addonSum;

  const toggleAddon = async (key: 'hasWaitingRoomAddon' | 'hasKioskAddon', next: boolean) => {
    const previous = Boolean(business?.[key]);
    setBusiness((current: any) => (current ? { ...current, [key]: next } : current));
    try {
      setAddonSaving(key);
      const res = await axiosClient.put('/business/addons', { [key]: next });
      const saved = res.data?.business;
      if (saved) {
        setBusiness((current: any) => (current ? {
          ...current,
          hasWaitingRoomAddon: Boolean(saved.hasWaitingRoomAddon),
          hasKioskAddon: Boolean(saved.hasKioskAddon),
          kioskDisplayPin: saved.kioskDisplayPin || current.kioskDisplayPin,
          displayAccessEnabled: Boolean(saved.displayAccessEnabled),
        } : current));
      }
      if (res.data?.addonPrices) {
        setAddonPrices({
          waitingRoomAddonPrice: Number(res.data.addonPrices.waitingRoomAddonPrice ?? 49),
          kioskAddonPrice: Number(res.data.addonPrices.kioskAddonPrice ?? 39),
        });
      }
    } catch (err: any) {
      setBusiness((current: any) => (current ? { ...current, [key]: previous } : current));
      showToast(err.response?.data?.error || 'לא הצלחנו לעדכן את התוסף.');
    } finally {
      setAddonSaving(null);
    }
  };

  const saveClearing = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      setSavingClearing(true);
      const res = await axiosClient.put('/business/clearing-credentials', {
        clearingApiKey: clearing.clearingApiKey.trim(),
        clearingPageCode: clearing.clearingPageCode.trim(),
        clearingSandbox: clearing.clearingSandbox,
      });
      const saved = res.data?.business || {};
      setBusiness((current: any) => (current ? { ...current, monthlyFee: saved.monthlyFee } : current));
      setClearing((current) => ({
        ...current,
        clearingApiKey: saved.clearingApiKey || '',
        clearingPageCode: saved.clearingPageCode || '',
        clearingSandbox: saved.clearingSandbox !== false,
        ownGatewayMonthlyPrice: Number(saved.ownGatewayMonthlyPrice ?? current.ownGatewayMonthlyPrice),
        managedGatewayMonthlyPrice: Number(saved.managedGatewayMonthlyPrice ?? current.managedGatewayMonthlyPrice),
        feeSource: saved.feeSource || current.feeSource,
      }));
      showToast(res.data?.message || 'פרטי הסליקה נשמרו.');
    } catch (err: any) {
      showToast(err.response?.data?.error || 'לא הצלחנו לשמור את פרטי הסליקה.');
    } finally {
      setSavingClearing(false);
    }
  };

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
                <div className={`rounded-2xl border p-4 ${hasOwnDraft ? 'bg-emerald-50 border-emerald-100' : 'bg-amber-50 border-amber-100'}`}>
                  <p className="text-[11px] font-bold text-gray-400">תעריף מנוי</p>
                  <p className="text-lg font-black text-gray-900 mt-1">₪{livePrice}</p>
                  <p className="text-[11px] text-gray-500">
                    {hasOwnDraft ? 'סליקה עצמית לחודש' : 'סליקה מנוהלת לחודש'}
                  </p>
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
              <div className="rounded-2xl bg-slate-900 text-white p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-bold text-slate-300">סה״כ מנוי חודשי</p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    בסיס ₪{livePrice}{addonSum > 0 ? ` + תוספים ₪${addonSum}` : ''}
                  </p>
                </div>
                <p className="text-2xl font-black">₪{monthlyTotal}</p>
              </div>
            </section>

            <section className="bg-white rounded-3xl border border-gray-100 shadow-sm p-6 space-y-4">
              <div>
                <h2 className="text-base font-black text-gray-900">תוספים לעסקים גדולים</h2>
                <p className="text-xs text-gray-500 mt-1">כל תוסף מופעל בנפרד. עסק שלא הפעיל תוסף לא יראה אותו בשאר המסכים.</p>
              </div>
              <div className="space-y-3">
                <div className="rounded-2xl border border-gray-100 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-black text-gray-900">מסך המתנה קולי</p>
                    <p className="text-[11px] text-gray-500 mt-1">₪{addonPrices.waitingRoomAddonPrice} לחודש • קריאה למסך ולטלפון של הלקוח</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleAddon('hasWaitingRoomAddon', !waitingOn)}
                    disabled={addonSaving === 'hasWaitingRoomAddon'}
                    className={`px-4 py-2 rounded-xl text-xs font-black cursor-pointer ${waitingOn ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-700'}`}
                  >
                    {addonSaving === 'hasWaitingRoomAddon' ? 'מעדכן...' : waitingOn ? 'פעיל' : 'כבוי'}
                  </button>
                </div>
                <div className="rounded-2xl border border-gray-100 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-black text-gray-900">עמדת כניסה</p>
                    <p className="text-[11px] text-gray-500 mt-1">₪{addonPrices.kioskAddonPrice} לחודש • מספר תור מיידי לאורחים</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleAddon('hasKioskAddon', !kioskOn)}
                    disabled={addonSaving === 'hasKioskAddon'}
                    className={`px-4 py-2 rounded-xl text-xs font-black cursor-pointer ${kioskOn ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-700'}`}
                  >
                    {addonSaving === 'hasKioskAddon' ? 'מעדכן...' : kioskOn ? 'פעיל' : 'כבוי'}
                  </button>
                </div>
              </div>
              {(waitingOn || kioskOn) && business?.id && (
                <QueueScreenLaunch
                  businessId={business.id}
                  waitingRoom={waitingOn}
                  kiosk={kioskOn}
                  pin={String(business.kioskDisplayPin || '')}
                  displayAccessEnabled={Boolean(business.displayAccessEnabled)}
                  onPinSaved={(kioskDisplayPin) => setBusiness((current: any) => (current ? { ...current, kioskDisplayPin } : current))}
                  onAccessSaved={(displayAccessEnabled, kioskDisplayPin) => setBusiness((current: any) => (
                    current
                      ? { ...current, displayAccessEnabled, ...(kioskDisplayPin ? { kioskDisplayPin } : {}) }
                      : current
                  ))}
                />
              )}
            </section>

            <section className="bg-white rounded-3xl border border-gray-100 shadow-sm p-6 space-y-4">
              <div>
                <h2 className="text-base font-black text-gray-900">סליקת אשראי Meshulam / Grow</h2>
                <p className="text-xs text-gray-500 mt-1">
                  חיבור סליקה של העסק מוריד את המנוי ל-₪{clearing.ownGatewayMonthlyPrice} לחודש. בלי מפתח אישי הסליקה מנוהלת ב-₪{clearing.managedGatewayMonthlyPrice} לחודש.
                </p>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div className={`rounded-2xl border p-4 ${hasOwnDraft ? 'border-emerald-300 bg-emerald-50' : 'border-gray-100 bg-gray-50'}`}>
                  <p className="text-[11px] font-bold text-emerald-700">סליקה עצמית</p>
                  <p className="text-xl font-black text-gray-900 mt-1">₪{clearing.ownGatewayMonthlyPrice}</p>
                  <p className="text-[11px] text-gray-500">כשמפתח וקוד העמוד שמורים</p>
                </div>
                <div className={`rounded-2xl border p-4 ${hasOwnDraft ? 'border-gray-100 bg-gray-50' : 'border-amber-300 bg-amber-50'}`}>
                  <p className="text-[11px] font-bold text-amber-700">סליקה מנוהלת</p>
                  <p className="text-xl font-black text-gray-900 mt-1">₪{clearing.managedGatewayMonthlyPrice}</p>
                  <p className="text-[11px] text-gray-500">כשמשתמשים בסליקה של הפלטפורמה</p>
                </div>
              </div>
              <form onSubmit={saveClearing} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-black text-gray-700 mb-1">מפתח סליקה (API Key)</label>
                  <input
                    type="password"
                    value={clearing.clearingApiKey}
                    onChange={(e) => setClearing((current) => ({ ...current, clearingApiKey: e.target.value }))}
                    placeholder="השאירו ריק כדי להשתמש בסליקה המנוהלת"
                    className="w-full px-4 py-3 border border-gray-200 rounded-2xl text-sm font-semibold text-gray-800 bg-gray-50 focus:outline-none focus:border-blue-500"
                    dir="ltr"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-black text-gray-700 mb-1">קוד עמוד סליקה (Page Code)</label>
                  <input
                    type="text"
                    value={clearing.clearingPageCode}
                    onChange={(e) => setClearing((current) => ({ ...current, clearingPageCode: e.target.value }))}
                    placeholder="קוד העמוד מ-Meshulam / Grow"
                    className="w-full px-4 py-3 border border-gray-200 rounded-2xl text-sm font-semibold text-gray-800 bg-gray-50 focus:outline-none focus:border-blue-500"
                    dir="ltr"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs font-bold text-gray-700">
                  <input
                    type="checkbox"
                    checked={clearing.clearingSandbox}
                    onChange={(e) => setClearing((current) => ({ ...current, clearingSandbox: e.target.checked }))}
                  />
                  מצב בדיקה (Sandbox) — החיוב לא יורד בכרטיס אמיתי
                </label>
                <p className="text-[11px] font-bold text-gray-500">
                  התעריף שיוצג אחרי השמירה: ₪{livePrice} לחודש
                </p>
                <button
                  type="submit"
                  disabled={savingClearing}
                  className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 disabled:bg-gray-300 text-white text-xs font-black rounded-xl cursor-pointer"
                >
                  {savingClearing ? 'שומר...' : 'שמירת פרטי סליקה'}
                </button>
              </form>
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
