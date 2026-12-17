import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import Navbar from '../components/layout/Navbar';
import { showToast } from '../components/common/GlobalAlertModal';
import { SupportImageButton, SupportImagePreview, SupportMessageImage } from '../components/support/SupportImageAttachment';
import { formatHebrewFullDate } from '../utils/hebrewCalendar';
const statusLabel = (status?: string) => {
  if (status === 'ACTIVE') return 'מנוי פעיל';
  if (status === 'SUSPENDED') return 'מנוי מושעה';
  return 'תקופת ניסיון';
};

const formatPaidUntil = (value?: string | null) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('he-IL');
};

const paidCycleActive = (record: any) => {
  if (!record || record.subscriptionStatus !== 'ACTIVE' || !record.subscriptionPaidUntil) return false;
  const until = new Date(record.subscriptionPaidUntil);
  return !Number.isNaN(until.getTime()) && until.getTime() > Date.now();
};

const formatIls = (value: number) => {
  const amount = Math.abs(Number(value) || 0).toLocaleString('he-IL', { maximumFractionDigits: 2 });
  return value < 0 ? `-₪${amount}` : `₪${amount}`;
};

const parsePending = (raw?: string | null) => {
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return {};
  }
};

const BusinessSubscription: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [business, setBusiness] = useState<any>(null);
  const [billingConfig, setBillingConfig] = useState<any>(null);
  const [smsBundle, setSmsBundle] = useState<'NONE' | 'SMS_100' | 'SMS_500'>('NONE');
  const [payWaiting, setPayWaiting] = useState(false);
  const [payKiosk, setPayKiosk] = useState(false);
  const [paying, setPaying] = useState(false);
  const [paymentState, setPaymentState] = useState<any>(null);
  const [receipt, setReceipt] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState('');
  const [pendingImage, setPendingImage] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [requestingTrial, setRequestingTrial] = useState(false);
  const [smsTopUp, setSmsTopUp] = useState<number>(100);
  const [customSmsQty, setCustomSmsQty] = useState('');
  const [requestingSms, setRequestingSms] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [supportContact, setSupportContact] = useState<{
    phone: string;
    email: string;
    name: string;
    supportEmail?: string | null;
    phones?: { label: string; display: string; international: string }[];
  } | null>(null);
  const [supportMessages, setSupportMessages] = useState<any[]>([]);
  const [supportStatus, setSupportStatus] = useState<string | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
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
      axiosClient.get('/business/subscription-billing').catch(() => ({ data: null })),
    ])
      .then(([businessRes, clearingRes, billingRes]) => {
        const loaded = businessRes.data?.business || null;
        setBusiness(loaded);
        setPayWaiting(Boolean(loaded?.hasWaitingRoomAddon));
        setPayKiosk(Boolean(loaded?.hasKioskAddon));
        setBillingConfig(billingRes.data || null);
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

  const applySupportPayload = (data: any) => {
    if (!data) return;
    if (data.contact) setSupportContact(data.contact);
    if (Array.isArray(data.messages)) setSupportMessages(data.messages);
    setSupportStatus(data.status || null);
  };

  useEffect(() => {
    let active = true;
    const loadThread = () => {
      axiosClient
        .get('/business/support-thread')
        .then((res) => {
          if (active) applySupportPayload(res.data);
        })
        .catch(() => undefined);
    };
    loadThread();
    const timer = window.setInterval(loadThread, 8000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ block: 'nearest' });
  }, [supportMessages.length]);

  useEffect(() => {
    const paymentId = Number(searchParams.get('subscriptionPayment'));
    if (!paymentId) return;
    let active = true;
    axiosClient.post(`/business/subscription-payment/${paymentId}/confirm`, {
      cancel: searchParams.get('cancel') || '',
    }).then((res) => {
      if (!active) return;
      setPaymentState(res.data?.payment || null);
      setReceipt(res.data?.receipt || null);
      if (res.data?.business) setBusiness((current: any) => (current ? { ...current, ...res.data.business } : res.data.business));
      if (res.data?.message) showToast(res.data.message);
    }).catch((err) => {
      if (active) showToast(err.response?.data?.error || 'לא הצלחנו לאמת את התשלום.');
    });
    return () => {
      active = false;
    };
  }, [searchParams]);

  useEffect(() => {
    if (!paymentState?.id) return;
    if (paymentState.status !== 'PENDING_APPROVAL' && paymentState.status !== 'PENDING') return;
    const timer = window.setInterval(() => {
      axiosClient.get('/business/subscription-billing').then((res) => {
        const latest = res.data?.latestPayment;
        setBillingConfig(res.data || null);
        if (latest && latest.id === paymentState.id) {
          setPaymentState(latest);
          if (res.data?.business) setBusiness((current: any) => (current ? { ...current, ...res.data.business } : current));
          if (latest.status === 'PAID') {
            axiosClient.get(`/business/subscription-payment/${latest.id}/receipt`).then((receiptRes) => {
              setReceipt(receiptRes.data?.receipt || null);
            }).catch(() => undefined);
          }
        }
      }).catch(() => undefined);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [paymentState?.id, paymentState?.status]);

  const quota = Math.max(Number(business?.smsQuota || 0), Number(business?.paidMonthlySmsQuota || 0));
  const sent = Number(business?.smsUsedThisMonth || 0);
  const remaining = Math.max(0, quota - sent);
  const trialEnd = business?.trialEndsAt ? new Date(business.trialEndsAt) : null;
  const trialDateKey = trialEnd && !Number.isNaN(trialEnd.getTime())
    ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(trialEnd)
    : '';
  const trialGregorian = trialEnd && trialDateKey
    ? trialEnd.toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'long', year: 'numeric' })
    : 'לא הוגדר תאריך סיום';
  const trialHebrew = trialDateKey ? formatHebrewFullDate(trialDateKey) : '';
  const trialDaysLeft = trialEnd && !Number.isNaN(trialEnd.getTime())
    ? Math.ceil((trialEnd.getTime() - Date.now()) / 86400000)
    : null;
  const trialRemainingLabel = trialDaysLeft === null
    ? 'לא הוגדר תאריך סיום'
    : trialDaysLeft <= 0
      ? 'התקופה הסתיימה'
      : trialDaysLeft === 1
        ? 'נותר יום אחד'
        : `נותרו ${trialDaysLeft} ימים`;

  const hasOwnDraft = Boolean(clearing.clearingApiKey.trim() && clearing.clearingPageCode.trim());
  const livePrice = hasOwnDraft ? clearing.ownGatewayMonthlyPrice : clearing.managedGatewayMonthlyPrice;
  const waitingOn = Boolean(business?.hasWaitingRoomAddon);
  const kioskOn = Boolean(business?.hasKioskAddon);
  const addonSum = (waitingOn ? addonPrices.waitingRoomAddonPrice : 0) + (kioskOn ? addonPrices.kioskAddonPrice : 0);
  const monthlyTotal = livePrice + addonSum;
  const cycleLocked = paidCycleActive(business);
  const pending = parsePending(business?.pendingDowngradeJson);
  const baseRate = Number(billingConfig?.quote?.baseRate ?? livePrice);
  const waitingPrice = Number(billingConfig?.quote?.waitingPrice ?? addonPrices.waitingRoomAddonPrice);
  const kioskPrice = Number(billingConfig?.quote?.kioskPrice ?? addonPrices.kioskAddonPrice);
  const smsUnitPrice = Number(billingConfig?.quote?.smsUnitPrice ?? 0.29);
  const sms100Price = Number(billingConfig?.quote?.sms100Price ?? 29);
  const sms500Price = Number(billingConfig?.quote?.sms500Price ?? 99);
  const baseLabel = billingConfig?.quote?.lines?.find((line: any) => line.key === 'base')?.label || (hasOwnDraft ? 'מנוי סליקה עצמית' : 'מנוי סליקה מנוהלת');
  const waitingDue = payWaiting && !(cycleLocked && business?.paidWaitingRoomAddon) ? waitingPrice : 0;
  const kioskDue = payKiosk && !(cycleLocked && business?.paidKioskAddon) ? kioskPrice : 0;
  const baseDue = cycleLocked ? 0 : baseRate;
  const smsDue = smsBundle === 'SMS_100' ? sms100Price : smsBundle === 'SMS_500' ? sms500Price : 0;
  const dueTotal = Number((baseDue + waitingDue + kioskDue + smsDue).toFixed(2));
  const scheduleWaiting = cycleLocked && Boolean(business?.paidWaitingRoomAddon) && !payWaiting;
  const scheduleKiosk = cycleLocked && Boolean(business?.paidKioskAddon) && !payKiosk;
  const canScheduleRemoval = dueTotal <= 0 && (scheduleWaiting || scheduleKiosk);

  const goToCheckout = () => {
    if (dueTotal <= 0) {
      showToast('אין סכום לתשלום במחזור הנוכחי.');
      return;
    }
    const params = new URLSearchParams({
      waiting: payWaiting ? '1' : '0',
      kiosk: payKiosk ? '1' : '0',
      sms: smsBundle,
    });
    navigate(`/business-checkout?${params.toString()}`);
  };

  const scheduleRemoval = async () => {
    try {
      setPaying(true);
      const res = await axiosClient.post('/business/subscription-payment', {
        method: 'BANK_TRANSFER',
        includeWaitingRoom: payWaiting,
        includeKiosk: payKiosk,
        smsBundle,
      });
      if (res.data?.business) setBusiness((current: any) => (current ? { ...current, ...res.data.business } : res.data.business));
      showToast(res.data?.message || 'הסרת התוסף תיכנס לתוקף בסוף המחזור.');
    } catch (err: any) {
      showToast(err.response?.data?.error || 'לא הצלחנו לשמור את ההסרה.');
    } finally {
      setPaying(false);
    }
  };

  const downloadReceipt = (currentReceipt: any) => {
    if (!currentReceipt) return;
    const rows = (currentReceipt.lines || []).map((line: any) => (
      `<tr><td>${line.label || ''}</td><td dir="ltr">${formatIls(Number(line.amount || 0))}</td></tr>`
    )).join('');
    const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>קבלה ${currentReceipt.number || ''}</title></head><body style="font-family:Arial,sans-serif;padding:24px"><h1>קבלה ${currentReceipt.number || ''}</h1><p>${currentReceipt.businessName || ''}</p><p>מנוי משולם ומוגן עד ${formatPaidUntil(currentReceipt.paidUntil)}</p><table>${rows}</table><p dir="ltr">סה״כ ${formatIls(Number(currentReceipt.amount || 0))}</p></body></html>`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `receipt-${currentReceipt.number || 'smartqueue'}.html`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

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
          subscriptionPaidUntil: saved.subscriptionPaidUntil ?? current.subscriptionPaidUntil,
          paidWaitingRoomAddon: saved.paidWaitingRoomAddon ?? current.paidWaitingRoomAddon,
          paidKioskAddon: saved.paidKioskAddon ?? current.paidKioskAddon,
          paidMonthlySmsQuota: saved.paidMonthlySmsQuota ?? current.paidMonthlySmsQuota,
          pendingDowngradeJson: Object.prototype.hasOwnProperty.call(saved, 'pendingDowngradeJson') ? saved.pendingDowngradeJson : current.pendingDowngradeJson,
          subscriptionStatus: saved.subscriptionStatus || current.subscriptionStatus,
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
      if (err.response?.status === 402) {
        if (key === 'hasWaitingRoomAddon') setPayWaiting(true);
        if (key === 'hasKioskAddon') setPayKiosk(true);
        document.getElementById('subscription-wizard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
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
    if (message.trim().length < 5 && !pendingImage) {
      showToast('כתבו פנייה קצרה או צרפו תמונה.');
      return;
    }
    try {
      setSending(true);
      const res = await axiosClient.post('/business/contact-admin', { message: message.trim(), image: pendingImage }, { timeout: 60000 });
      applySupportPayload(res.data);
      setMessage('');
      setPendingImage(null);
      showToast('הפנייה נשלחה למנהל המערכת.');
    } catch (err: any) {
      showToast(err.response?.data?.error || 'לא הצלחנו לשלוח את הפנייה.');
    } finally {
      setSending(false);
    }
  };

  const requestTrialExtension = async () => {
    if (!business || business.subscriptionStatus !== 'TRIAL') return;
    const lines = [
      `שלום, אבקש להאריך את תקופת הניסיון של העסק "${business.name}" (מזהה #${business.id}).`,
      `תאריך סיום לועזי: ${trialGregorian}.`,
      trialHebrew ? `תאריך סיום עברי: ${trialHebrew}.` : 'תאריך סיום עברי: לא הוגדר.',
      trialRemainingLabel,
    ];
    try {
      setRequestingTrial(true);
      const res = await axiosClient.post('/business/contact-admin', { message: lines.join('\n') });
      applySupportPayload(res.data);
      showToast('הבקשה להארכת תקופת הניסיון נשלחה למנהל המערכת.');
    } catch (err: any) {
      showToast(err.response?.data?.error || 'לא הצלחנו לשלוח את הבקשה.');
    } finally {
      setRequestingTrial(false);
    }
  };

  const purchaseQty = (() => {
    const typed = customSmsQty.trim();
    if (typed) {
      const parsed = Number(typed);
      return Number.isInteger(parsed) ? parsed : NaN;
    }
    return smsTopUp;
  })();
  const purchasePrice = Number.isFinite(purchaseQty) ? Number((purchaseQty * smsUnitPrice).toFixed(2)) : 0;

  const buySmsTopUp = () => {
    if (!Number.isInteger(purchaseQty) || purchaseQty < 1 || purchaseQty > 10000) {
      showToast('יש להזין כמות הודעות בין 1 ל-10000.');
      return;
    }
    navigate(`/business-checkout?smsOnly=1&smsQty=${purchaseQty}`);
  };

  const requestSmsTopUp = async () => {
    if (!business || requestingSms) return;
    if (!Number.isInteger(purchaseQty) || purchaseQty < 1 || purchaseQty > 10000) {
      showToast('יש להזין כמות הודעות בין 1 ל-10000.');
      return;
    }
    try {
      setRequestingSms(true);
      const res = await axiosClient.post('/business/sms-quota-request', { amount: purchaseQty });
      applySupportPayload(res.data);
      showToast(res.data?.message || 'הבקשה לתוספת מכסת SMS נשלחה למנהל המערכת.');
    } catch (err: any) {
      showToast(err.response?.data?.error || 'לא הצלחנו לשלוח את בקשת המכסה.');
    } finally {
      setRequestingSms(false);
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
                <div className="flex flex-col items-end gap-2">
                  <span className="px-3 py-1 rounded-full bg-slate-900 text-white text-xs font-black">
                    {statusLabel(business.subscriptionStatus)}
                  </span>
                  {cycleLocked && (
                    <span className="px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-black">
                      מנוי משולם ומוגן עד {formatPaidUntil(business.subscriptionPaidUntil)}
                    </span>
                  )}
                </div>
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
                  <div className="mt-3 pt-3 border-t border-gray-200 space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {([100, 250, 500] as const).map((amount) => (
                        <button
                          key={amount}
                          type="button"
                          onClick={() => {
                            setSmsTopUp(amount);
                            setCustomSmsQty('');
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer border ${!customSmsQty && smsTopUp === amount ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-gray-200'}`}
                        >
                          +{amount} SMS
                        </button>
                      ))}
                    </div>
                    <label className="block text-[11px] font-black text-gray-600">
                      כמות מותאמת
                      <input
                        type="number"
                        min={1}
                        max={10000}
                        value={customSmsQty}
                        onChange={(event) => setCustomSmsQty(event.target.value.replace(/\D/g, '').slice(0, 5))}
                        placeholder="למשל 750"
                        className="mt-1 w-full px-2.5 py-1.5 border border-gray-200 rounded-lg text-xs font-black"
                      />
                    </label>
                    <p className="text-[11px] font-black text-slate-700">
                      {Number.isFinite(purchaseQty) && purchaseQty > 0 ? `${purchaseQty} הודעות • ${formatIls(purchasePrice)}` : 'הזינו כמות תקינה'}
                    </p>
                    <button
                      type="button"
                      onClick={buySmsTopUp}
                      className="w-full px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-black rounded-xl cursor-pointer"
                    >
                      רכישת תוספת SMS בקופה
                    </button>
                    <button
                      type="button"
                      onClick={requestSmsTopUp}
                      disabled={requestingSms}
                      className="w-full px-3 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 text-white text-[11px] font-black rounded-xl cursor-pointer"
                    >
                      {requestingSms ? 'שולח בקשה...' : 'בקש תוספת מכסת SMS ממנהל המערכת'}
                    </button>
                  </div>
                </div>
                <div className="rounded-2xl bg-gray-50 border border-gray-100 p-4">
                  <p className="text-[11px] font-bold text-gray-400">סיום תקופת הניסיון</p>
                  {business.subscriptionStatus === 'TRIAL' ? (
                    <>
                      <p className="text-lg font-black text-gray-900 mt-1">{trialGregorian}</p>
                      {trialHebrew && <p className="text-[11px] font-bold text-gray-700 mt-1">לוח עברי: {trialHebrew}</p>}
                      <p className="text-[11px] font-black text-amber-700 mt-1">{trialRemainingLabel}</p>
                      <button
                        type="button"
                        onClick={requestTrialExtension}
                        disabled={requestingTrial}
                        className="mt-3 w-full px-3 py-2 bg-amber-600 hover:bg-amber-700 disabled:bg-gray-300 text-white text-[11px] font-black rounded-xl cursor-pointer"
                      >
                        {requestingTrial ? 'שולח בקשה...' : 'בקש הארכת תקופת ניסיון'}
                      </button>
                    </>
                  ) : (
                    <>
                      <p className="text-lg font-black text-gray-900 mt-1">הסתיימה</p>
                      <p className="text-[11px] text-gray-500">
                        {business.subscriptionStatus === 'ACTIVE' ? 'המנוי פעיל' : 'לפי התאריך השמור במערכת'}
                      </p>
                    </>
                  )}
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
                    {addonSaving === 'hasWaitingRoomAddon' ? 'מעדכן...' : pending.waitingRoom === false ? 'יוסר בסוף המחזור' : waitingOn ? 'פעיל' : 'כבוי'}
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
                    {addonSaving === 'hasKioskAddon' ? 'מעדכן...' : pending.kiosk === false ? 'יוסר בסוף המחזור' : kioskOn ? 'פעיל' : 'כבוי'}
                  </button>
                </div>
              </div>
              <div className="rounded-2xl border border-blue-100 bg-blue-50/70 p-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs font-bold text-slate-700 leading-relaxed">
                  ניהול חיבור המסך החיצוני וקוד הגישה נמצא ב
                  <span className="font-black text-slate-900"> הגדרות חשבון -&gt; פרופיל העסק וחיבורים</span>
                </p>
                <button
                  type="button"
                  onClick={() => navigate('/profile?tab=connections')}
                  className="px-4 py-2 rounded-xl bg-white border border-blue-200 text-blue-700 text-xs font-black cursor-pointer whitespace-nowrap"
                >
                  להגדרות החשבון
                </button>
              </div>
            </section>

            <section id="subscription-wizard" className="bg-white rounded-3xl border border-gray-100 shadow-sm p-6 space-y-4">
              <div>
                <h2 className="text-base font-black text-gray-900">סיכום חבילה ותוספים לתשלום</h2>
                <p className="text-xs text-gray-500 mt-1">בחרו את התוספים וחבילת ה-SMS, ואז המשיכו לקופה המאובטחת להשלמת התשלום.</p>
              </div>

              {(paymentState || receipt) && (
                paymentState?.status === 'PAID' || receipt ? (
                  <div className="rounded-2xl bg-emerald-50 border border-emerald-100 p-4 space-y-2">
                    <p className="text-sm font-black text-emerald-800">מנוי משולם ומוגן עד {formatPaidUntil(business?.subscriptionPaidUntil || receipt?.paidUntil)}</p>
                    <p className="text-xs text-emerald-700">קבלה {receipt?.number || paymentState?.receiptNumber || ''}</p>
                    <button type="button" onClick={() => downloadReceipt(receipt || { number: paymentState?.receiptNumber, businessName: business?.name, amount: paymentState?.amount, paidUntil: business?.subscriptionPaidUntil, lines: [] })} className="px-4 py-2 bg-emerald-700 text-white text-xs font-black rounded-xl cursor-pointer">
                      הורדת קבלה
                    </button>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-amber-50 border border-amber-100 p-4">
                    <p className="text-sm font-black text-amber-800">ממתין לאימות קופה</p>
                    <p className="text-xs text-amber-700 mt-1">הדיווח נשמר. המנוי יינעל ל-30 יום אחרי אישור מנהל המערכת.</p>
                    {paymentState?.referenceNumber && <p className="text-xs font-bold text-amber-900 mt-2">אסמכתא: {paymentState.referenceNumber}</p>}
                  </div>
                )
              )}

              <div className="space-y-3">
                  <div className="rounded-2xl border border-gray-100 divide-y divide-gray-100">
                    <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                      <span className="font-black text-gray-900">{baseLabel}</span>
                      <span dir="ltr" className="inline-block font-black text-gray-900">{baseDue === 0 && cycleLocked ? 'כלול' : formatIls(baseDue)}</span>
                    </div>
                    <label className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                      <span className="font-bold text-gray-800">
                        <input type="checkbox" className="ms-2" checked={payWaiting} onChange={(e) => setPayWaiting(e.target.checked)} />
                        תוסף מסך המתנה
                        {cycleLocked && business?.paidWaitingRoomAddon && payWaiting ? ' • כלול במחזור' : ''}
                        {cycleLocked && business?.paidWaitingRoomAddon && !payWaiting ? ' • יוסר בסוף המחזור' : ''}
                      </span>
                      <span dir="ltr" className="inline-block font-black">{formatIls(waitingDue)}</span>
                    </label>
                    <label className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                      <span className="font-bold text-gray-800">
                        <input type="checkbox" className="ms-2" checked={payKiosk} onChange={(e) => setPayKiosk(e.target.checked)} />
                        תוסף עמדת כניסה
                        {cycleLocked && business?.paidKioskAddon && payKiosk ? ' • כלול במחזור' : ''}
                        {cycleLocked && business?.paidKioskAddon && !payKiosk ? ' • יוסר בסוף המחזור' : ''}
                      </span>
                      <span dir="ltr" className="inline-block font-black">{formatIls(kioskDue)}</span>
                    </label>
                  </div>
                  <div>
                    <p className="text-[11px] font-black text-gray-700 mb-2">חבילת SMS אופציונלית</p>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { id: 'NONE', label: 'בלי תוספת' },
                        { id: 'SMS_100', label: `+100 SMS • ${formatIls(sms100Price)}` },
                        { id: 'SMS_500', label: `+500 SMS • ${formatIls(sms500Price)}` },
                      ].map((option) => (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => setSmsBundle(option.id as 'NONE' | 'SMS_100' | 'SMS_500')}
                          className={`px-2 py-2 rounded-xl text-[11px] font-black cursor-pointer ${smsBundle === option.id ? 'bg-indigo-600 text-white' : 'bg-gray-100 text-gray-700'}`}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-slate-900 text-white px-4 py-3 flex items-center justify-between">
                    <span className="text-xs font-bold">סה״כ לתשלום</span>
                    <span dir="ltr" className="inline-block text-xl font-black">{formatIls(dueTotal)}</span>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-end gap-2">
                    {canScheduleRemoval && (
                      <button type="button" disabled={paying} onClick={scheduleRemoval} className="px-5 py-3 bg-white border border-gray-200 text-gray-800 text-sm font-black rounded-2xl cursor-pointer">
                        {paying ? 'שומר...' : 'אישור הסרה בסוף המחזור'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={goToCheckout}
                      disabled={dueTotal <= 0}
                      className="px-6 py-3.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-gray-300 text-white text-sm font-black rounded-2xl shadow-md cursor-pointer"
                    >
                      מעבר לקופת תשלום מאובטחת
                    </button>
                  </div>
                </div>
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

            <section className="bg-white rounded-3xl border border-gray-100 shadow-sm p-4 sm:p-6 space-y-4 min-w-0">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-base font-black text-gray-900">יצירת קשר עם מנהל המערכת</h2>
                  <p className="text-xs text-gray-500 mt-1">ארבעה ערוצים. ההתכתבות באפליקציה נשמרת כשרשור, כולל תשובות המנהל.</p>
                </div>
                <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-[11px] font-black shrink-0">
                  {supportStatus === 'RESOLVED' ? 'טופל / נסגר' : supportStatus === 'IN_PROGRESS' ? 'בטיפול' : supportStatus === 'AWAITING_BUSINESS' ? 'ממתין לתגובת עסק' : supportStatus === 'ARCHIVED' ? 'ארכיון' : supportStatus === 'OPEN' ? 'חדש / לא נקרא' : 'אין פנייה פתוחה'}
                </span>
              </div>

              {(supportContact?.phones?.length || supportContact?.supportEmail || supportContact?.email) && (
                <div className="rounded-2xl border border-gray-100 bg-white p-3 space-y-1 text-xs">
                  <p className="font-black text-gray-800">פרטי התמיכה של מנהל המערכת</p>
                  {(supportContact.phones || []).map((item) => (
                    <p key={item.label} className="text-gray-600">
                      <span className="font-black">{item.label}: </span>
                      <a href={`tel:+${item.international}`} className="text-indigo-700" dir="ltr">{item.display}</a>
                    </p>
                  ))}
                  {(supportContact.supportEmail || supportContact.email) && (
                    <p className="text-gray-600">
                      <span className="font-black">אימייל לתמיכה: </span>
                      <a href={`mailto:${supportContact.supportEmail || supportContact.email}`} className="text-sky-700" dir="ltr">
                        {supportContact.supportEmail || supportContact.email}
                      </a>
                    </p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    setComposerOpen(true);
                    window.setTimeout(() => {
                      document.getElementById('in-app-support')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }, 30);
                  }}
                  className="min-w-0 px-3 py-3 rounded-2xl bg-indigo-600 text-white text-xs font-black cursor-pointer"
                >
                  התכתבות באפליקציה
                </button>
                <a
                  href={supportContact?.phone ? `https://wa.me/${supportContact.phone}?text=${encodeURIComponent(message.trim() || `שלום, אני פונה בנוגע לעסק "${business.name}".`)}` : undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(event) => {
                    if (!supportContact?.phone) {
                      event.preventDefault();
                      showToast('לא הוגדר מספר תמיכה.');
                    }
                  }}
                  className="min-w-0 px-3 py-3 rounded-2xl bg-emerald-600 text-white text-xs font-black text-center"
                >
                  וואטסאפ
                </a>
                <button
                  type="button"
                  onClick={async () => {
                    if (!supportContact?.phone) {
                      showToast('לא הוגדר מספר תמיכה.');
                      return;
                    }
                    const body = message.trim() || `שלום, אני פונה בנוגע לעסק "${business.name}".`;
                    const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
                    if (!mobile) {
                      try {
                        await navigator.clipboard.writeText(`${supportContact.phone}\n${body}`);
                        showToast('המספר וההודעה הועתקו ללוח. אפשר להדביק אותם במסרון.');
                      } catch {
                        showToast(`מספר התמיכה: ${supportContact.phone}`);
                      }
                      return;
                    }
                    try {
                      await navigator.clipboard.writeText(body);
                    } catch {
                      /* המסרון ייפתח גם בלי העתקה */
                    }
                    window.location.href = `sms:+${supportContact.phone}?body=${encodeURIComponent(body)}`;
                  }}
                  className="min-w-0 px-3 py-3 rounded-2xl bg-slate-900 text-white text-xs font-black cursor-pointer"
                >
                  מסרון (SMS)
                </button>
                <a
                  href={supportContact?.email ? `mailto:${supportContact.email}?subject=${encodeURIComponent(`פנייה לתמיכה - ${business.name}`)}&body=${encodeURIComponent(message.trim() || `שלום, אני פונה בנוגע לעסק "${business.name}".`)}` : undefined}
                  onClick={(event) => {
                    if (!supportContact?.email) {
                      event.preventDefault();
                      showToast('למנהל המערכת אין כתובת אימייל.');
                    }
                  }}
                  className="min-w-0 px-3 py-3 rounded-2xl bg-sky-600 text-white text-xs font-black text-center"
                >
                  אימייל
                </a>
              </div>

              <button
                type="button"
                onClick={() => navigate('/business-support')}
                className="w-full px-3 py-2.5 rounded-2xl border border-indigo-200 bg-indigo-50 text-indigo-800 text-xs font-black cursor-pointer"
              >
                פתיחת צ'אט התמיכה
              </button>

              <div id="in-app-support" className="rounded-2xl border border-gray-100 bg-gray-50/70 p-3 space-y-2 max-h-80 overflow-y-auto min-w-0">
                {supportMessages.length === 0 ? (
                  <p className="text-xs text-gray-400 font-bold text-center py-6">עדיין אין הודעות. לחצו על התכתבות באפליקציה כדי לכתוב, או פתחו את צ'אט התמיכה.</p>
                ) : supportMessages.map((item) => (
                  <div key={item.id} className={`rounded-2xl px-3 py-2 text-xs min-w-0 ${item.isAutoReply ? 'bg-violet-50 border border-violet-100' : item.fromAdmin ? 'bg-indigo-50 border border-indigo-100' : 'bg-white border border-gray-100'}`}>
                    <p className="font-black text-gray-900">{item.isAutoReply ? 'עוזר המערכת האוטומטי • מענה ראשוני' : item.fromAdmin ? 'מנהל המערכת' : 'אתם'}</p>
                    <SupportMessageImage src={item.imageUrl} />
                    {item.body ? <p className="text-gray-700 mt-1 whitespace-pre-line break-words leading-relaxed">{item.body}</p> : null}
                    <p className="text-[10px] text-gray-400 mt-1">{new Date(item.createdAt).toLocaleString('he-IL')}</p>
                  </div>
                ))}
                <div ref={threadEndRef} />
              </div>

              {composerOpen && (
              <form onSubmit={sendToAdmin} className="space-y-3">
                <SupportImagePreview preview={pendingImage} onClear={() => setPendingImage(null)} />
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  maxLength={1000}
                  rows={4}
                  placeholder="לדוגמה: אשמח להפעיל מנוי חודשי או להרחיב את מכסת התזכורות."
                  className="w-full px-4 py-3 border border-gray-200 rounded-2xl text-sm font-semibold text-gray-800 bg-gray-50 focus:outline-none focus:border-blue-500"
                />
                <div className="flex items-center gap-2">
                  <SupportImageButton disabled={sending} onPick={setPendingImage} />
                  <button
                    type="submit"
                    disabled={sending}
                    className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 text-white text-xs font-black rounded-xl cursor-pointer"
                  >
                    {sending ? 'שולח...' : 'שליחת הודעה'}
                  </button>
                </div>
              </form>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
};

export default BusinessSubscription;
