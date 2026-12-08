import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/layout/Navbar';
import { showToast } from '../components/common/GlobalAlertModal';
import InfrastructureQuickLinks, { TWILIO_BILLING_URL } from '../components/admin/InfrastructureQuickLinks';
import { bankAccountError, bankBranchError, mobilePhoneError } from '../utils/validation';

const DETAIL_FIELDS: { key: string; label: string }[] = [
  { key: 'payerName', label: 'שם בעל הכרטיס' },
  { key: 'payerBusinessId', label: 'ת.ז / ח.פ' },
  { key: 'cardLast4', label: '4 ספרות אחרונות' },
  { key: 'installments', label: 'תשלומים' },
  { key: 'senderPhone', label: 'טלפון מעביר' },
  { key: 'referenceNumber', label: 'מספר אישור עסקה' },
  { key: 'transferDate', label: 'תאריך העברה' },
  { key: 'transferredAmount', label: 'סכום שהועבר' },
  { key: 'checkDrawer', label: 'שם המושך' },
  { key: 'checkBank', label: 'בנק' },
  { key: 'checkBranch', label: 'סניף' },
  { key: 'checkAccount', label: 'חשבון' },
  { key: 'checkNumber', label: 'מספר צ׳ק' },
  { key: 'checkDueDate', label: 'תאריך פירעון' },
];

const formatDetailValue = (key: string, value: string) => {
  if (key === 'cardLast4') return `•••• ${value}`;
  if (key === 'installments') return value === '1' ? 'תשלום אחד' : `${value} תשלומים`;
  if (key === 'transferredAmount' && Number.isFinite(Number(value))) return `₪${Number(value).toLocaleString('he-IL')}`;
  if ((key === 'transferDate' || key === 'checkDueDate') && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date.toLocaleDateString('he-IL');
  }
  return value;
};

const AdminBilling: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [businesses, setBusinesses] = useState<any[]>([]);
  const [billingData, setBillingData] = useState<any>({
    summary: { totalCollected: 0, totalPending: 0, totalFailed: 0 },
    payments: [],
  });
  const [selectedBizId, setSelectedBizId] = useState<string>('');
  const [payAmount, setPayAmount] = useState<string>('99');
  const [payMethod, setPayMethod] = useState<string>('BANK_TRANSFER');
  const [payRef, setPayRef] = useState<string>('');
  const [payStatus, setPayStatus] = useState<string>('PAID');
  const [payDueDate, setPayDueDate] = useState<string>('');
  const [payNotes, setPayNotes] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [ownPrice, setOwnPrice] = useState<string>('99');
  const [managedPrice, setManagedPrice] = useState<string>('149');
  const [waitingRoomPrice, setWaitingRoomPrice] = useState<string>('49');
  const [kioskPrice, setKioskPrice] = useState<string>('39');
  const [smsUnitPrice, setSmsUnitPrice] = useState<string>('0.29');
  const [smsProviderAlert, setSmsProviderAlert] = useState(false);
  const [resettingSmsAlert, setResettingSmsAlert] = useState(false);
  const [smsBalance, setSmsBalance] = useState<any>(null);
  const [smsBalanceLoading, setSmsBalanceLoading] = useState(false);
  const [manualSmsPool, setManualSmsPool] = useState('0');
  const [savingSmsPool, setSavingSmsPool] = useState(false);
  const [savingPrices, setSavingPrices] = useState<boolean>(false);
  const [bankName, setBankName] = useState('');
  const [bankBranch, setBankBranch] = useState('');
  const [bankAccount, setBankAccount] = useState('');
  const [beneficiary, setBeneficiary] = useState('');
  const [bitPhone, setBitPhone] = useState('');
  const [savingReceiving, setSavingReceiving] = useState(false);
  const [receivingErrors, setReceivingErrors] = useState<Record<string, string>>({});
  const [receivingAudit, setReceivingAudit] = useState<{ updatedBy?: string | null; receivingUpdatedAt?: string | null; updatedAt?: string | null }>({});
  const [showManual, setShowManual] = useState(false);
  const [paymentFilter, setPaymentFilter] = useState<'ALL' | 'PAID' | 'AWAITING' | 'FAILED'>('ALL');

  const fetchBillingAndBusinesses = async () => {
    try {
      setLoading(true);
      const [overviewRes, billingRes, settingsRes, alertRes, balanceRes] = await Promise.all([
        axiosClient.get('/admin/overview'),
        axiosClient.get('/admin/billing'),
        axiosClient.get('/admin/settings'),
        axiosClient.get('/admin/sms-provider-alert').catch(() => ({ data: { exhausted: false } })),
        axiosClient.get('/admin/sms-provider-balance').catch((err) => ({ data: { error: err.response?.data?.error || 'לא הצלחנו לקרוא את יתרת ספק ה-SMS.' } })),
      ]);
      const bizList = overviewRes.data.businesses || [];
      setBusinesses(bizList);
      setBillingData(billingRes.data);
      setSmsProviderAlert(Boolean(alertRes.data?.exhausted));
      setSmsBalance(balanceRes.data || null);
      if (balanceRes.data?.manualSmsPool !== undefined && balanceRes.data?.manualSmsPool !== null) {
        setManualSmsPool(String(balanceRes.data.manualSmsPool));
      }

      if (bizList.length > 0 && !selectedBizId) {
        setSelectedBizId(String(bizList[0].id));
        setPayAmount(String(bizList[0].monthlyFee ?? 99));
      }
      const settings = settingsRes.data?.settings;
      if (settings) {
        setOwnPrice(String(settings.ownGatewayMonthlyPrice ?? 99));
        setManagedPrice(String(settings.managedGatewayMonthlyPrice ?? 149));
        setWaitingRoomPrice(String(settings.waitingRoomAddonPrice ?? 49));
        setKioskPrice(String(settings.kioskAddonPrice ?? 39));
        setSmsUnitPrice(String(settings.smsUnitPrice ?? 0.29));
        setBankName(settings.receivingBankName || '');
        setBankBranch(settings.receivingBankBranch || '');
        setBankAccount(settings.receivingBankAccount || '');
        setBeneficiary(settings.receivingBeneficiaryName || '');
        setBitPhone(settings.bitPayboxPhone || '');
        setReceivingAudit({
          updatedBy: settings.updatedBy || null,
          receivingUpdatedAt: settings.receivingUpdatedAt || null,
          updatedAt: settings.updatedAt || null,
        });
      }
    } catch (err: any) {
      showToast(err.response?.data?.error || 'אין לך הרשאה לצפות בעמוד הגבייה.');
      navigate('/');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!user) return;
    if (user.role !== 'SUPER_ADMIN') {
      navigate('/', { replace: true });
      return;
    }
    fetchBillingAndBusinesses();
  }, [user?.id, user?.role]);

  const refreshSmsBalance = async () => {
    try {
      setSmsBalanceLoading(true);
      const res = await axiosClient.get('/admin/sms-provider-balance');
      setSmsBalance(res.data || null);
      if (res.data?.manualSmsPool !== undefined && res.data?.manualSmsPool !== null) {
        setManualSmsPool(String(res.data.manualSmsPool));
      }
      const awaiting = Boolean(res.data?.awaitingKeys) || res.data?.configured === false;
      if (res.data?.error && !awaiting) showToast(res.data.error);
    } catch (err: any) {
      showToast(err.response?.data?.error || 'רענון יתרת ספק ה-SMS נכשל.');
    } finally {
      setSmsBalanceLoading(false);
    }
  };

  const saveManualSmsPool = async () => {
    const pool = Number(manualSmsPool);
    if (!Number.isFinite(pool) || pool < 0) {
      showToast('יש להזין מספר הודעות תקין.');
      return;
    }
    try {
      setSavingSmsPool(true);
      const res = await axiosClient.put('/admin/sms-manual-pool', { pool: Math.floor(pool) });
      setManualSmsPool(String(res.data?.manualSmsPool ?? Math.floor(pool)));
      setSmsBalance((current: any) => ({ ...(current || {}), manualSmsPool: res.data?.manualSmsPool ?? Math.floor(pool) }));
      showToast(res.data?.message || 'מאגר ה-SMS הידני עודכן.');
    } catch (err: any) {
      showToast(err.response?.data?.error || 'שמירת מאגר ה-SMS נכשלה.');
    } finally {
      setSavingSmsPool(false);
    }
  };

  const handleSavePriceList = async (e: React.FormEvent) => {
    e.preventDefault();
    const ownGatewayMonthlyPrice = Number(ownPrice);
    const managedGatewayMonthlyPrice = Number(managedPrice);
    const waitingRoomAddonPrice = Number(waitingRoomPrice);
    const kioskAddonPrice = Number(kioskPrice);
    const smsUnit = Number(smsUnitPrice);
    const prices = [ownGatewayMonthlyPrice, managedGatewayMonthlyPrice, waitingRoomAddonPrice, kioskAddonPrice, smsUnit];
    if (prices.some((price) => !Number.isFinite(price) || price < 0)) {
      showToast('יש להזין תעריפים תקינים.');
      return;
    }
    try {
      setSavingPrices(true);
      const res = await axiosClient.put('/admin/settings', {
        ownGatewayMonthlyPrice,
        managedGatewayMonthlyPrice,
        waitingRoomAddonPrice,
        kioskAddonPrice,
        smsUnitPrice: smsUnit,
      });
      showToast(res.data?.message || 'המחירון נשמר.');
      await fetchBillingAndBusinesses();
    } catch (err: any) {
      showToast(err.response?.data?.error || 'שמירת המחירון נכשלה.');
    } finally {
      setSavingPrices(false);
    }
  };

  const handleSaveReceiving = async (e: React.FormEvent) => {
    e.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (bankBranch.trim()) {
      const branchProblem = bankBranchError(bankBranch);
      if (branchProblem) nextErrors.bankBranch = branchProblem;
    }
    if (bankAccount.trim()) {
      const accountProblem = bankAccountError(bankAccount);
      if (accountProblem) nextErrors.bankAccount = accountProblem;
    }
    if (bitPhone.trim()) {
      const phoneProblem = mobilePhoneError(bitPhone);
      if (phoneProblem) nextErrors.bitPhone = phoneProblem;
    }
    setReceivingErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      showToast(Object.values(nextErrors)[0]);
      return;
    }
    try {
      setSavingReceiving(true);
      const res = await axiosClient.put('/admin/settings', {
        receivingBankName: bankName.trim(),
        receivingBankBranch: bankBranch.trim(),
        receivingBankAccount: bankAccount.trim(),
        receivingBeneficiaryName: beneficiary.trim(),
        bitPayboxPhone: bitPhone.trim(),
      });
      showToast(res.data?.message || 'פרטי הקבלה נשמרו.');
      if (res.data?.settings) {
        setReceivingAudit({
          updatedBy: res.data.settings.updatedBy || null,
          receivingUpdatedAt: res.data.settings.receivingUpdatedAt || null,
          updatedAt: res.data.settings.updatedAt || null,
        });
      }
    } catch (err: any) {
      showToast(err.response?.data?.error || 'שמירת פרטי הקבלה נכשלה.');
    } finally {
      setSavingReceiving(false);
    }
  };

  const handleCreatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBizId || !payAmount) return;
    try {
      setSubmitting(true);
      const res = await axiosClient.post('/admin/billing', {
        businessId: Number(selectedBizId),
        amount: Number(payAmount),
        paymentMethod: payMethod,
        referenceNumber: payRef,
        status: payStatus,
        dueDate: payDueDate || null,
        notes: payNotes,
      });
      showToast(res.data?.message || 'התקבול נשמר בהצלחה!');
      setPayRef('');
      setPayNotes('');
      setShowManual(false);
      await fetchBillingAndBusinesses();
    } catch (err: any) {
      showToast(err.response?.data?.error || 'נכשלנו ברישום הגבייה.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkStatus = async (paymentId: number, status: 'PAID' | 'FAILED') => {
    try {
      const res = await axiosClient.put(`/admin/billing/${paymentId}/status`, { status });
      showToast(res.data?.message || 'סטטוס התשלום עודכן.');
      await fetchBillingAndBusinesses();
    } catch (err: any) {
      showToast(err.response?.data?.error || 'נכשלנו בעדכון הסטטוס.');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50" dir="rtl">
        <p className="text-sm font-black text-gray-600">טוען נתוני גבייה ותשלומים...</p>
      </div>
    );
  }
  return (
    <div className="min-h-screen bg-gray-50" dir="rtl">
      <Navbar />
      <div className="py-8 px-4 sm:px-6 lg:px-8">
        <div className="max-w-7xl mx-auto space-y-6">
          {smsProviderAlert && (
            <div className="rounded-3xl border border-red-200 bg-red-50 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-3">
              <p className="text-sm font-black text-red-800 leading-relaxed flex-1">התראת מערכת: נגמרה מכסת המסרונים שרכשת אצל ספק ה-SMS החיצוני — יש לטעון יתרה בחשבון הספק להמשך שליחת הודעות</p>
              <button
                type="button"
                disabled={resettingSmsAlert}
                onClick={async () => {
                  try {
                    setResettingSmsAlert(true);
                    await axiosClient.post('/admin/sms-provider-alert/reset');
                    setSmsProviderAlert(false);
                    showToast('התראת ספק ה-SMS אופסה.');
                  } catch (err: any) {
                    showToast(err.response?.data?.error || 'איפוס ההתראה נכשל.');
                  } finally {
                    setResettingSmsAlert(false);
                  }
                }}
                className="px-4 py-2 bg-red-700 hover:bg-red-800 disabled:bg-red-300 text-white text-[11px] font-black rounded-xl cursor-pointer shrink-0"
              >
                {resettingSmsAlert ? 'מאפס...' : 'אפס התראה לאחר טעינת יתרה'}
              </button>
            </div>
          )}
          {/* כותרת עליונה וכפתור חזרה לניהול הראשי */}
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between bg-white p-6 rounded-3xl shadow-xs border border-gray-100">
            <div className="min-w-0">
              <span className="inline-flex px-3 py-1 bg-emerald-50 text-emerald-700 text-xs font-black rounded-full">
                💳 קופה והנהלת חשבונות (Super Admin)
              </span>
              <h1 className="text-2xl font-black text-gray-900 mt-2">
                מרכז גבייה, תקבולים והסדרת מנויים
              </h1>
              <p className="text-xs text-gray-500 mt-1">
                תיעוד העברות בנקאיות, צ׳קים, ביט/פייבוקס, שליחת דרישות תשלום והפעלת מנויים אוטומטית.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowManual(true)}
                className="h-10 px-4 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black rounded-xl transition-all cursor-pointer"
              >
                תיעוד תקבול ידני
              </button>
              <button
                type="button"
                onClick={() => navigate('/admin')}
                className="h-10 px-4 bg-gray-100 hover:bg-gray-200 text-gray-800 text-xs font-black rounded-xl transition-all cursor-pointer"
              >
                ← חזרה למרכז השליטה
              </button>
              <button
                type="button"
                onClick={fetchBillingAndBusinesses}
                className="h-10 px-4 bg-gray-900 hover:bg-gray-800 text-white text-xs font-black rounded-xl transition-all cursor-pointer"
              >
                🔄 רענן קופה
              </button>
            </div>
          </div>

          {/* כרטיסי סיכום קופת הפלטפורמה */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-emerald-600 text-white p-6 rounded-3xl shadow-lg">
              <p className="text-xs font-bold text-emerald-100">סך כספים שנפרעו לחשבון הבנק</p>
              <p className="text-3xl font-black mt-2">
                ₪{billingData.summary.totalCollected.toLocaleString()}
              </p>
              <p className="text-[11px] text-emerald-100 mt-1">תקבולים מאושרים שנכנסו לקופה</p>
            </div>

            <div className="bg-white p-6 rounded-3xl border border-amber-200 shadow-xs">
              <p className="text-xs font-bold text-amber-700">צ׳קים דחויים ודרישות בהמתנה</p>
              <p className="text-3xl font-black text-amber-600 mt-2">
                ₪{billingData.summary.totalPending.toLocaleString()}
              </p>
              <p className="text-[11px] text-gray-500 mt-1">ממתינים לפירעון / אישור העברה</p>
            </div>

            <div className="bg-white p-6 rounded-3xl border border-red-100 shadow-xs">
              <p className="text-xs font-bold text-red-600">חיובים שחזרו / נכשלו</p>
              <p className="text-3xl font-black text-red-500 mt-2">
                ₪{billingData.summary.totalFailed.toLocaleString()}
              </p>
              <p className="text-[11px] text-gray-500 mt-1">דורשים הסדרה מול בעל העסק</p>
            </div>
          </div>
          <section className="bg-white p-6 rounded-3xl border border-gray-100 shadow-xs">
            {(() => {
              const rawError = String(smsBalance?.error || '');
              const awaitingTwilio = Boolean(smsBalance?.awaitingKeys) || smsBalance?.configured === false || rawError.includes('TWILIO_ACCOUNT_SID');
              const visibleError = awaitingTwilio ? '' : rawError;
              return (
                <>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-black text-gray-900">יתרת ספק SMS חיצוני</h2>
                <p className="text-xs text-gray-500 mt-1">יתרה חיה מחשבון Twilio ומספר הודעות יוצאות משוער שנותרו לפלטפורמה.</p>
                {awaitingTwilio && (
                  <span className="mt-2 inline-flex px-3 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-100 text-[11px] font-black">
                    ממתין לחיבור מפתחות Twilio בשרת
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <a
                  href={TWILIO_BILLING_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-10 px-4 inline-flex items-center bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black rounded-xl"
                >
                  פתח את Twilio לטעינת יתרה
                </a>
                <button
                  type="button"
                  onClick={refreshSmsBalance}
                  disabled={smsBalanceLoading}
                  className="h-10 px-4 bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-black rounded-xl cursor-pointer shrink-0"
                >
                  {smsBalanceLoading ? 'מרענן...' : 'רענן יתרת ספק SMS'}
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
              <div className="rounded-2xl bg-slate-50 border border-slate-100 p-4">
                <p className="text-[11px] font-bold text-slate-500">יתרה חיה</p>
                <p className="text-2xl font-black text-slate-900 mt-1" dir="ltr">
                  {smsBalance?.balance === null || smsBalance?.balance === undefined
                    ? '—'
                    : `${Number(smsBalance.balance).toLocaleString('he-IL', { maximumFractionDigits: 2 })} ${smsBalance.currency || ''}`.trim()}
                </p>
              </div>
              <div className="rounded-2xl bg-emerald-50 border border-emerald-100 p-4">
                <p className="text-[11px] font-bold text-emerald-700">הודעות SMS משוערות שנותרו</p>
                <p className="text-2xl font-black text-emerald-800 mt-1">
                  {smsBalance?.estimatedRemainingSms === null || smsBalance?.estimatedRemainingSms === undefined
                    ? '—'
                    : Number(smsBalance.estimatedRemainingSms).toLocaleString('he-IL')}
                </p>
              </div>
            </div>
            {smsBalance?.estimateBasis && (
              <p className="text-[11px] font-bold text-slate-500 mt-3">{smsBalance.estimateBasis}</p>
            )}
            {visibleError && (
              <p className="text-xs font-bold text-red-600 mt-3">{visibleError}</p>
            )}
            <div className="mt-4 rounded-2xl border border-slate-100 bg-slate-50 p-4">
              <p className="text-xs font-black text-slate-800">מאגר הודעות SMS של הפלטפורמה</p>
              <p className="text-[11px] text-slate-500 mt-1">אפשר לעדכן כאן חבילות SMS שנרכשו, גם לפני חיבור מפתחות Twilio.</p>
              <div className="mt-3 flex flex-col sm:flex-row gap-2 sm:items-end">
                <label className="block text-[11px] font-black text-slate-600 flex-1">
                  מספר הודעות במאגר
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={manualSmsPool}
                    onChange={(event) => setManualSmsPool(event.target.value)}
                    className="mt-1 w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm font-black text-slate-900 bg-white"
                  />
                </label>
                <button
                  type="button"
                  onClick={saveManualSmsPool}
                  disabled={savingSmsPool}
                  className="h-10 px-4 bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 text-white text-xs font-black rounded-xl cursor-pointer"
                >
                  {savingSmsPool ? 'שומר...' : 'שמירת מאגר'}
                </button>
              </div>
            </div>
                </>
              );
            })()}
          </section>
          <InfrastructureQuickLinks />
          <form onSubmit={handleSaveReceiving} className="bg-white p-6 rounded-3xl border border-gray-100 shadow-xs space-y-4">
            <div>
              <h2 className="text-base font-black text-gray-900">פרטי קבלת תשלום</h2>
              <p className="text-xs text-gray-500 mt-1">הפרטים האלה מוצגים לבעל העסק בהעברה בנקאית ובביט / פייבוקס. עדכון חשבון הקבלה שמור למנהל המערכת בלבד.</p>
              {(receivingAudit.updatedBy || receivingAudit.receivingUpdatedAt) && (
                <p className="text-[11px] font-bold text-gray-500 mt-2">
                  עודכן לאחרונה: <span dir="ltr">{receivingAudit.receivingUpdatedAt ? new Date(receivingAudit.receivingUpdatedAt).toLocaleString('he-IL') : (receivingAudit.updatedAt ? new Date(receivingAudit.updatedAt).toLocaleString('he-IL') : '')}</span>
                  {receivingAudit.updatedBy ? ` · עודכן על ידי ${receivingAudit.updatedBy}` : ''}
                </p>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-6 gap-4">
              <label className="block text-[11px] font-black text-gray-700 sm:col-span-2">בנק
                <input value={bankName} onChange={(e) => setBankName(e.target.value)} className="mt-1 w-full px-3 py-2.5 border border-gray-200 rounded-xl text-xs font-black" />
              </label>
              <label className="block text-[11px] font-black text-gray-700 sm:col-span-2">סניף
                <input value={bankBranch} onChange={(e) => setBankBranch(e.target.value.replace(/\D/g, '').slice(0, 3))} className="mt-1 w-full px-3 py-2.5 border border-gray-200 rounded-xl text-xs font-black" dir="ltr" />
                {receivingErrors.bankBranch && <span className="mt-1 block text-[11px] font-bold text-red-600">{receivingErrors.bankBranch}</span>}
              </label>
              <label className="block text-[11px] font-black text-gray-700 sm:col-span-2">חשבון
                <input value={bankAccount} onChange={(e) => setBankAccount(e.target.value.replace(/\D/g, '').slice(0, 10))} className="mt-1 w-full px-3 py-2.5 border border-gray-200 rounded-xl text-xs font-black" dir="ltr" />
                {receivingErrors.bankAccount && <span className="mt-1 block text-[11px] font-bold text-red-600">{receivingErrors.bankAccount}</span>}
              </label>
              <label className="block text-[11px] font-black text-gray-700 sm:col-span-3">שם מוטב
                <input value={beneficiary} onChange={(e) => setBeneficiary(e.target.value)} className="mt-1 w-full px-3 py-2.5 border border-gray-200 rounded-xl text-xs font-black" />
              </label>
              <label className="block text-[11px] font-black text-gray-700 sm:col-span-3">מספר ביט / פייבוקס
                <input value={bitPhone} onChange={(e) => setBitPhone(e.target.value)} className="mt-1 w-full px-3 py-2.5 border border-gray-200 rounded-xl text-xs font-black" dir="ltr" />
                {receivingErrors.bitPhone && <span className="mt-1 block text-[11px] font-bold text-red-600">{receivingErrors.bitPhone}</span>}
              </label>
            </div>
            <div className="flex justify-end">
              <button type="submit" disabled={savingReceiving} className="px-5 py-2.5 bg-slate-900 text-white text-xs font-black rounded-xl cursor-pointer">
                {savingReceiving ? 'שומר...' : 'שמירת פרטי קבלה'}
              </button>
            </div>
          </form>
          <form onSubmit={handleSavePriceList} className="bg-white p-6 rounded-3xl border border-gray-100 shadow-xs space-y-4">
            <div>
              <h2 className="text-base font-black text-gray-900">מחירון מנויים ותוספים</h2>
              <p className="text-xs text-gray-500 mt-1">
                עסק עם מפתח Meshulam / Grow משלו משלם סליקה עצמית. בלי מפתח משלמים סליקה מנוהלת, ותוספים מתווספים לסיכום.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
              <div>
                <label className="block text-[11px] font-black text-gray-700 mb-1">סליקה עצמית (₪ לחודש)</label>
                <input type="number" min={0} value={ownPrice} onChange={(e) => setOwnPrice(e.target.value)} className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-xs font-black text-gray-900" />
              </div>
              <div>
                <label className="block text-[11px] font-black text-gray-700 mb-1">סליקה מנוהלת (₪ לחודש)</label>
                <input type="number" min={0} value={managedPrice} onChange={(e) => setManagedPrice(e.target.value)} className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-xs font-black text-gray-900" />
              </div>
              <div>
                <label className="block text-[11px] font-black text-gray-700 mb-1">מסך המתנה קולי (₪ לחודש)</label>
                <input type="number" min={0} value={waitingRoomPrice} onChange={(e) => setWaitingRoomPrice(e.target.value)} className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-xs font-black text-gray-900" />
              </div>
              <div>
                <label className="block text-[11px] font-black text-gray-700 mb-1">עמדת כניסה (₪ לחודש)</label>
                <input type="number" min={0} value={kioskPrice} onChange={(e) => setKioskPrice(e.target.value)} className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-xs font-black text-gray-900" />
              </div>
              <div>
                <label className="block text-[11px] font-black text-gray-700 mb-1">מחיר להודעת SMS (₪)</label>
                <input type="number" min={0} step="0.01" value={smsUnitPrice} onChange={(e) => setSmsUnitPrice(e.target.value)} className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-xs font-black text-gray-900" />
              </div>
            </div>
            <div className="flex justify-end">
              <button type="submit" disabled={savingPrices} className="px-5 py-2.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-black rounded-xl cursor-pointer">
                {savingPrices ? 'שומר...' : 'שמירת המחירון'}
              </button>
            </div>
          </form>
          {showManual && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" onClick={() => setShowManual(false)}>
          <form
            onSubmit={handleCreatePayment}
            onClick={(e) => e.stopPropagation()}
            className="bg-white p-6 rounded-3xl border border-gray-100 shadow-xl space-y-4 max-w-4xl w-full max-h-[90vh] overflow-y-auto"
          >
            <div className="border-b border-gray-100 pb-4">
              <h2 className="text-base font-black text-gray-900">
                ➕ תיעוד גבייה חדשה / הפקת דרישת תשלום לעסק
              </h2>
              <p className="text-xs text-gray-500 mt-0.5">
                בחר עסק והזן פרטי תשלום — סימון כ"שולם ונפרע" יפעיל את מנוי העסק אוטומטית.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-[11px] font-black text-gray-700 mb-1">בחר עסק משלם</label>
                <select
                  value={selectedBizId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setSelectedBizId(id);
                    const found = businesses.find((b: any) => String(b.id) === id);
                    if (found) setPayAmount(String(found.monthlyFee ?? 99));
                  }}
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-xs font-bold text-gray-900 bg-white"
                >
                  {businesses.map((b: any) => (
                    <option key={b.id} value={b.id}>
                      {b.name} (₪{b.monthlyFee ?? 99}/חודש)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-black text-gray-700 mb-1">סכום לגבייה (₪)</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-xs font-black text-gray-900"
                />
              </div>

              <div>
                <label className="block text-[11px] font-black text-gray-700 mb-1">אמצעי תשלום</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-xs font-bold text-gray-900 bg-white"
                >
                  <option value="CREDIT_CARD">💳 אשראי</option>
                  <option value="BANK_TRANSFER">🏦 העברה בנקאית</option>
                  <option value="BIT_PAYBOX">📱 ביט / פייבוקס</option>
                  <option value="CHECK">🧾 צ׳ק</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-black text-gray-700 mb-1">סטטוס פירעון</label>
                <select
                  value={payStatus}
                  onChange={(e) => setPayStatus(e.target.value)}
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-xs font-bold text-gray-900 bg-white"
                >
                  <option value="PAID">✅ שולם ונפרע (הפעל מנוי מיד)</option>
                  <option value="PENDING">⏳ ממתין לפירעון / צ׳ק דחוי</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-black text-gray-700 mb-1">
                  מספר צ׳ק / אסמכתא / 4 ספרות
                </label>
                <input
                  type="text"
                  value={payRef}
                  onChange={(e) => setPayRef(e.target.value)}
                  placeholder="לדוגמה: אסמכתא 482910"
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-xs font-bold text-gray-900"
                />
              </div>

              <div>
                <label className="block text-[11px] font-black text-gray-700 mb-1">
                  תאריך פירעון (לצ׳ק דחוי)
                </label>
                <input
                  type="date"
                  value={payDueDate}
                  onChange={(e) => setPayDueDate(e.target.value)}
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-xs font-bold text-gray-900"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] font-black text-gray-700 mb-1">הערות פנימיות</label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="פירוט בנק, סניף או הערת גבייה..."
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl text-xs font-bold text-gray-900"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  const biz = businesses.find((b: any) => String(b.id) === selectedBizId);
                  if (!biz) return;
                  const rawPhone = (biz.owner?.phone || '').replace(/\D/g, '');
                  const intlPhone = rawPhone.startsWith('0') ? '972' + rawPhone.slice(1) : rawPhone;
                  const text = `היי ${biz.owner?.name || ''}, מצורפת דרישת תשלום עבור מנוי SmartQueue לעסק "${biz.name}" על סך ₪${payAmount}. נשמח לאישור העברה / הסדרה.`;
                  const waBase = 'https://' + 'wa.me/';
                  window.open(waBase + intlPhone + '?text=' + encodeURIComponent(text), '_blank');
                }}
                className="px-4 py-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-black rounded-xl transition-all cursor-pointer"
              >
                📲 שלח דרישת תשלום בוואטסאפ לעסק
              </button>

              <button
                type="button"
                onClick={() => setShowManual(false)}
                className="px-4 py-2.5 bg-gray-100 text-gray-700 text-xs font-black rounded-xl cursor-pointer"
              >
                סגירה
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-6 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black rounded-xl shadow-md transition-all cursor-pointer"
              >
                {submitting ? 'שומר...' : '💾 שמור תקבול / דרישת תשלום'}
              </button>
            </div>
          </form>
          </div>
          )}
          <div className="bg-white rounded-3xl shadow-xs border border-gray-100 overflow-hidden">
            <div className="p-5 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <h2 className="text-base font-black text-gray-900">
                יומן תקבולים והפקדות ({billingData.payments.length})
              </h2>
              <div className="flex flex-wrap gap-1 bg-gray-100 p-1 rounded-xl">
                {[
                  { id: 'ALL', label: 'הכל' },
                  { id: 'PAID', label: 'שולם' },
                  { id: 'AWAITING', label: 'ממתין לאישור' },
                  { id: 'FAILED', label: 'נכשל' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setPaymentFilter(tab.id as 'ALL' | 'PAID' | 'AWAITING' | 'FAILED')}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-black cursor-pointer ${paymentFilter === tab.id ? 'bg-white text-indigo-700 shadow-xs' : 'text-gray-500'}`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead className="bg-gray-50 text-gray-500 font-black border-b">
                  <tr>
                    <th className="py-3.5 px-4">תאריך</th>
                    <th className="py-3.5 px-4">שם העסק</th>
                    <th className="py-3.5 px-4">אמצעי תשלום</th>
                    <th className="py-3.5 px-4">אסמכתא / צ׳ק</th>
                    <th className="py-3.5 px-4">סכום (₪)</th>
                    <th className="py-3.5 px-4">סטטוס פירעון</th>
                    <th className="py-3.5 px-4">פעולות</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {billingData.payments.filter((p: any) => {
                    if (paymentFilter === 'PAID') return p.status === 'PAID';
                    if (paymentFilter === 'FAILED') return p.status === 'FAILED';
                    if (paymentFilter === 'AWAITING') return p.status === 'PENDING' || p.status === 'PENDING_APPROVAL' || p.status === 'PENDING_GATEWAY';
                    return true;
                  }).length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-gray-400 font-bold">
                        טרם נרשמו תקבולים ביומן הגבייה.
                      </td>
                    </tr>
                  ) : (
                    billingData.payments.filter((p: any) => {
                      if (paymentFilter === 'PAID') return p.status === 'PAID';
                      if (paymentFilter === 'FAILED') return p.status === 'FAILED';
                      if (paymentFilter === 'AWAITING') return p.status === 'PENDING' || p.status === 'PENDING_APPROVAL' || p.status === 'PENDING_GATEWAY';
                      return true;
                    }).map((p: any) => (
                      <tr key={p.id} className="hover:bg-gray-50/70 transition-colors">
                        <td className="py-3.5 px-4 text-gray-600 font-bold">
                          {new Date(p.createdAt).toLocaleDateString('he-IL')}
                        </td>
                        <td className="py-3.5 px-4 font-black text-gray-900">{p.business?.name}</td>
                        <td className="py-3.5 px-4 font-bold text-gray-700">
                          {p.paymentMethod === 'BANK_TRANSFER'
                            ? '🏦 העברה בנקאית'
                            : p.paymentMethod === 'CHECK'
                            ? '🧾 צ׳ק'
                            : p.paymentMethod === 'BIT_PAYBOX'
                            ? '📱 ביט / פייבוקס'
                            : '💳 אשראי'}
                        </td>
                        <td className="py-3.5 px-4 text-gray-600 font-bold align-top">
                          {p.referenceNumber || '-'}
                          {p.receiptNumber && (
                            <span className="block text-[10px] text-emerald-700 mt-1">קבלה: {p.receiptNumber}</span>
                          )}
                          {p.dueDate && (
                            <span className="block text-[10px] text-amber-700">
                              פירעון: {new Date(p.dueDate).toLocaleDateString('he-IL')}
                            </span>
                          )}
                          {p.notesHeadline && (
                            <span className="block text-[10px] text-gray-500 mt-1">{p.notesHeadline}</span>
                          )}
                          {p.methodDetails && (
                            <span className="block text-[10px] text-gray-600 mt-1 leading-relaxed">
                              {DETAIL_FIELDS.filter((field) => p.methodDetails[field.key]).map((field) => (
                                <span key={field.key} className="block">
                                  {field.label}: {formatDetailValue(field.key, String(p.methodDetails[field.key]))}
                                </span>
                              ))}
                            </span>
                          )}
                          {!p.methodDetails && (p.payerName || p.senderPhone || p.transferDate) && (
                            <span className="block text-[10px] text-gray-500 mt-1 leading-relaxed">
                              {p.payerName ? `משלם: ${p.payerName}` : ''}
                              {p.payerBusinessId ? ` • ת.ז / ח.פ ${p.payerBusinessId}` : ''}
                              {p.senderPhone ? ` • טלפון מעביר: ${p.senderPhone}` : ''}
                              {p.transferDate ? ` • תאריך העברה: ${new Date(p.transferDate).toLocaleDateString('he-IL')}` : ''}
                            </span>
                          )}
                          {p.proofUrl && (
                            <a href={p.proofUrl} target="_blank" rel="noopener noreferrer" className="block text-[10px] text-indigo-700 font-black mt-1">
                              {p.paymentMethod === 'CHECK' ? 'צילום צ׳ק' : 'צילום אישור'}
                            </a>
                          )}
                        </td>
                        <td className="py-3.5 px-4 font-black text-indigo-600 text-sm">
                          ₪{p.amount.toLocaleString()}
                        </td>
                        <td className="py-3.5 px-4">
                          <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-black ${
                              p.status === 'PAID'
                                ? 'bg-emerald-100 text-emerald-800'
                                : p.status === 'PENDING' || p.status === 'PENDING_APPROVAL' || p.status === 'PENDING_GATEWAY'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-red-100 text-red-800'
                            }`}
                          >
                            {p.status === 'PAID'
                              ? '✅ נפרע לחשבון'
                              : p.status === 'PENDING' || p.status === 'PENDING_APPROVAL' || p.status === 'PENDING_GATEWAY'
                              ? '⏳ ממתין לאישור'
                              : '❌ נכשל / חזר'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          {(p.status === 'PENDING' || p.status === 'PENDING_APPROVAL' || p.status === 'PENDING_GATEWAY') && (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleMarkStatus(p.id, 'PAID')}
                                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-black text-[10px] cursor-pointer"
                              >
                                אשר תקבול והפעל מנוי
                              </button>
                              <button
                                type="button"
                                onClick={() => handleMarkStatus(p.id, 'FAILED')}
                                className="px-2.5 py-1 bg-red-50 hover:bg-red-100 text-red-700 rounded-lg font-black text-[10px] cursor-pointer"
                              >
                                חזר
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AdminBilling;
