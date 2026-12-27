import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Headphones,
  Mail,
  MessageCircle,
  MessagesSquare,
  Monitor,
  Phone,
  Settings2,
  Sliders,
  Tablet,
} from 'lucide-react';
import axiosClient from '../api/axiosClient';
import Navbar from '../components/layout/Navbar';
import { showToast } from '../components/common/GlobalAlertModal';
import { formatHebrewFullDate } from '../utils/hebrewCalendar';
import { printReceiptPdf, whatsappReceiptLink } from '../utils/digitalReceipt';

type SubscriptionTab = 'subscription' | 'integrations' | 'support';

const parseTab = (value: string | null): SubscriptionTab => {
  if (value === 'integrations' || value === 'support') return value;
  return 'subscription';
};

const statusLabel = (status?: string) => {
  if (status === 'ACTIVE') return 'מנוי פעיל';
  if (status === 'SUSPENDED') return 'מנוי מושעה';
  return 'תקופת ניסיון';
};

const supportStatusLabel = (status?: string | null) => {
  if (status === 'RESOLVED') return 'טופל / נסגר';
  if (status === 'IN_PROGRESS') return 'בטיפול';
  if (status === 'AWAITING_BUSINESS') return 'ממתין לתגובת עסק';
  if (status === 'ARCHIVED') return 'ארכיון';
  if (status === 'OPEN') return 'חדש / לא נקרא';
  return 'אין פנייה פתוחה';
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

const TABS: Array<{ id: SubscriptionTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'subscription', label: 'המנוי ומכסות SMS', icon: CreditCard },
  { id: 'integrations', label: 'ממשקים ותשלומים', icon: Sliders },
  { id: 'support', label: 'יצירת קשר ותמיכה', icon: Headphones },
];

const BusinessSubscription: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = parseTab(searchParams.get('tab'));

  const selectTab = (tab: SubscriptionTab) => {
    const next = new URLSearchParams(searchParams);
    if (tab === 'subscription') {
      next.delete('tab');
    } else {
      next.set('tab', tab);
    }
    setSearchParams(next, { replace: true });
  };

  const [business, setBusiness] = useState<any>(null);
  const [billingConfig, setBillingConfig] = useState<any>(null);
  const [smsBundle, setSmsBundle] = useState<'NONE' | 'SMS_100' | 'SMS_500'>('NONE');
  const [paymentState, setPaymentState] = useState<any>(null);
  const [receipt, setReceipt] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [requestingTrial, setRequestingTrial] = useState(false);
  const [smsTopUp, setSmsTopUp] = useState<number>(100);
  const [customSmsQty, setCustomSmsQty] = useState('');
  const [checkingInventory, setCheckingInventory] = useState(false);
  const [inventoryNotice, setInventoryNotice] = useState('');
  const [receipts, setReceipts] = useState<any[]>([]);
  const [supportContact, setSupportContact] = useState<{
    phone: string;
    email: string;
    name: string;
    supportEmail?: string | null;
    phones?: { label: string; display: string; international: string }[];
  } | null>(null);
  const [supportMessages, setSupportMessages] = useState<any[]>([]);
  const [supportStatus, setSupportStatus] = useState<string | null>(null);
  const [savingClearing, setSavingClearing] = useState(false);
  const [addonSaving, setAddonSaving] = useState<string | null>(null);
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
        setBillingConfig(billingRes.data || null);
        setReceipts(Array.isArray(billingRes.data?.receipts) ? billingRes.data.receipts : []);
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
    const timer = window.setInterval(loadThread, 12000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const paymentId = Number(searchParams.get('subscriptionPayment'));
    if (!paymentId) return;
    let active = true;
    axiosClient
      .post(`/business/subscription-payment/${paymentId}/confirm`, {
        cancel: searchParams.get('cancel') || '',
      })
      .then((res) => {
        if (!active) return;
        setPaymentState(res.data?.payment || null);
        setReceipt(res.data?.receipt || null);
        if (res.data?.business) {
          setBusiness((current: any) => (current ? { ...current, ...res.data.business } : res.data.business));
        }
        if (res.data?.message) showToast(res.data.message);
      })
      .catch((err) => {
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
      axiosClient
        .get('/business/subscription-billing')
        .then((res) => {
          const latest = res.data?.latestPayment;
          setBillingConfig(res.data || null);
          if (latest && latest.id === paymentState.id) {
            setPaymentState(latest);
            if (res.data?.business) {
              setBusiness((current: any) => (current ? { ...current, ...res.data.business } : current));
            }
            if (latest.status === 'PAID') {
              axiosClient
                .get(`/business/subscription-payment/${latest.id}/receipt`)
                .then((receiptRes) => setReceipt(receiptRes.data?.receipt || null))
                .catch(() => undefined);
            }
          }
        })
        .catch(() => undefined);
    }, 8000);
    return () => window.clearInterval(timer);
  }, [paymentState?.id, paymentState?.status]);

  const quota = Math.max(Number(business?.smsQuota || 0), Number(business?.paidMonthlySmsQuota || 0));
  const sent = Number(business?.smsUsedThisMonth || 0);
  const remaining = Math.max(0, quota - sent);
  const smsPercent = quota > 0 ? Math.min(100, Math.round((sent / quota) * 100)) : 0;

  const trialEnd = business?.trialEndsAt ? new Date(business.trialEndsAt) : null;
  const trialDateKey =
    trialEnd && !Number.isNaN(trialEnd.getTime())
      ? new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Jerusalem',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(trialEnd)
      : '';
  const trialGregorian =
    trialEnd && trialDateKey
      ? trialEnd.toLocaleDateString('he-IL', {
          timeZone: 'Asia/Jerusalem',
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        })
      : 'לא הוגדר תאריך סיום';
  const trialHebrew = trialDateKey ? formatHebrewFullDate(trialDateKey) : '';
  const trialDaysLeft =
    trialEnd && !Number.isNaN(trialEnd.getTime())
      ? Math.ceil((trialEnd.getTime() - Date.now()) / 86400000)
      : null;
  const trialRemainingLabel =
    trialDaysLeft === null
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
  const cycleLocked = paidCycleActive(business);
  const baseRate = Number(billingConfig?.quote?.baseRate ?? livePrice);
  const smsUnitPrice = Number(billingConfig?.quote?.smsUnitPrice ?? 0.29);
  const sms100Price = Number(billingConfig?.quote?.sms100Price ?? 29);
  const sms500Price = Number(billingConfig?.quote?.sms500Price ?? 99);
  const baseLabel =
    billingConfig?.quote?.lines?.find((line: any) => line.key === 'base')?.label ||
    (hasOwnDraft ? 'מנוי סליקה עצמית' : 'מנוי סליקה מנוהלת');
  const baseDue = cycleLocked ? 0 : baseRate;
  const smsDue = smsBundle === 'SMS_100' ? sms100Price : smsBundle === 'SMS_500' ? sms500Price : 0;
  const dueTotal = Number((baseDue + smsDue).toFixed(2));

  const ensureSmsInventory = async (qty: number) => {
    if (qty <= 0) return true;
    try {
      setCheckingInventory(true);
      const res = await axiosClient.get('/business/sms-inventory', { params: { qty } });
      if (res.data?.sufficient) {
        setInventoryNotice('');
        return true;
      }
      const message = `אין כרגע מספיק הודעות SMS במלאי המרכזי. ביקשתם ${qty} הודעות, ובמאגר נותרו ${Number(res.data?.availableQty || 0)}. התשלום נעצר ונשלחה התראת ביקוש למנהל המערכת.`;
      setInventoryNotice(message);
      showToast(message);
      return false;
    } catch (err: any) {
      const message = err.response?.data?.error || 'לא הצלחנו לבדוק את מלאי ה-SMS.';
      setInventoryNotice(message);
      showToast(message);
      return false;
    } finally {
      setCheckingInventory(false);
    }
  };

  const goToCheckout = async () => {
    if (dueTotal <= 0) {
      showToast('אין סכום לתשלום במחזור הנוכחי.');
      return;
    }
    const bundleQty = smsBundle === 'SMS_100' ? 100 : smsBundle === 'SMS_500' ? 500 : 0;
    if (!(await ensureSmsInventory(bundleQty))) return;
    const params = new URLSearchParams({
      waiting: waitingOn ? '1' : '0',
      kiosk: kioskOn ? '1' : '0',
      sms: smsBundle,
    });
    navigate(`/business-checkout?${params.toString()}`);
  };

  const toggleAddon = async (key: 'hasWaitingRoomAddon' | 'hasKioskAddon', next: boolean) => {
    const previous = Boolean(business?.[key]);
    setBusiness((current: any) => (current ? { ...current, [key]: next } : current));
    try {
      setAddonSaving(key);
      const res = await axiosClient.put('/business/addons', { [key]: next });
      const saved = res.data?.business;
      if (saved) {
        setBusiness((current: any) =>
          current
            ? {
                ...current,
                hasWaitingRoomAddon: Boolean(saved.hasWaitingRoomAddon),
                hasKioskAddon: Boolean(saved.hasKioskAddon),
                kioskDisplayPin: saved.kioskDisplayPin || current.kioskDisplayPin,
                displayAccessEnabled: Boolean(saved.displayAccessEnabled),
                subscriptionPaidUntil: saved.subscriptionPaidUntil ?? current.subscriptionPaidUntil,
                paidWaitingRoomAddon: saved.paidWaitingRoomAddon ?? current.paidWaitingRoomAddon,
                paidKioskAddon: saved.paidKioskAddon ?? current.paidKioskAddon,
                paidMonthlySmsQuota: saved.paidMonthlySmsQuota ?? current.paidMonthlySmsQuota,
                pendingDowngradeJson: Object.prototype.hasOwnProperty.call(saved, 'pendingDowngradeJson')
                  ? saved.pendingDowngradeJson
                  : current.pendingDowngradeJson,
                subscriptionStatus: saved.subscriptionStatus || current.subscriptionStatus,
              }
            : current
        );
      }
      const label = key === 'hasWaitingRoomAddon' ? 'מסך המתנה קולי' : 'עמדת קיוסק';
      showToast(next ? `${label} הופעל בהצלחה (כלול בחבילה ללא עלות).` : `${label} כובה.`);
    } catch (err: any) {
      setBusiness((current: any) => (current ? { ...current, [key]: previous } : current));
      showToast(err.response?.data?.error || 'לא הצלחנו לעדכן את הממשק.');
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

  const buySmsTopUp = async () => {
    if (!Number.isInteger(purchaseQty) || purchaseQty < 1 || purchaseQty > 10000) {
      showToast('יש להזין כמות הודעות בין 1 ל-10000.');
      return;
    }
    if (!(await ensureSmsInventory(purchaseQty))) return;
    navigate(`/business-checkout?smsOnly=1&smsQty=${purchaseQty}`);
  };

  const supportEmail = supportContact?.supportEmail || supportContact?.email || '';
  const defaultSupportMessage = `שלום, אני פונה בנוגע לעסק "${business?.name || 'שלי'}".`;
  const lastSupportMsg = supportMessages.length > 0 ? supportMessages[supportMessages.length - 1] : null;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans" dir="rtl">
      <Navbar />
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <button
              type="button"
              onClick={() => navigate('/dashboard')}
              className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-600 hover:text-blue-600 cursor-pointer transition-colors mb-2"
            >
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
              חזרה ללוח הבקרה
            </button>
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900">מנוי, מכסות ותמיכה</h1>
            <p className="text-base text-slate-600 mt-1.5">ניהול חבילת המנוי, מכסת הודעות SMS, ממשקי תורים, סליקה ותמיכה ישירה.</p>
          </div>
          {business && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-3.5 py-1.5 rounded-full bg-slate-900 text-white text-sm font-black">
                {statusLabel(business.subscriptionStatus)}
              </span>
              {cycleLocked && (
                <span className="px-3.5 py-1.5 rounded-full bg-emerald-100 text-emerald-800 text-sm font-black">
                  מוגן עד {formatPaidUntil(business.subscriptionPaidUntil)}
                </span>
              )}
            </div>
          )}
        </div>

        {/* תפריט טאבים פנימי נקי */}
        <div
          role="tablist"
          aria-label="קטגוריות מנוי ותמיכה"
          className="bg-white p-1.5 rounded-2xl border border-slate-200/80 shadow-2xs grid grid-cols-1 sm:grid-cols-3 gap-1.5"
        >
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => selectTab(tab.id)}
                className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-black transition-all cursor-pointer ${
                  active
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {loading ? (
          <div className="bg-white rounded-3xl border border-slate-100 p-10 text-center text-sm font-bold text-slate-400">
            טוען נתוני מנוי...
          </div>
        ) : !business ? (
          <div className="bg-white rounded-3xl border border-slate-100 p-10 text-center text-sm font-bold text-slate-600">
            לא נמצא עסק משויך לחשבון.
          </div>
        ) : (
          <>
            {/* ===================== טאב 1: המנוי ומכסות SMS ===================== */}
            {activeTab === 'subscription' && (
              <div className="space-y-6">
                <section className="bg-white rounded-3xl border border-slate-100 shadow-xs p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
                    <div>
                      <p className="text-sm font-bold text-slate-500">עסק פעיל</p>
                      <h2 className="text-xl font-black text-slate-900">{business.name}</h2>
                    </div>
                    <div className="rounded-2xl bg-slate-900 text-white px-5 py-3 flex items-center gap-4">
                      <div className="text-right">
                        <p className="text-sm font-bold text-slate-200">סה״כ מנוי חודשי</p>
                        <p className="text-xs text-slate-300">מסך המתנה וקיוסק כלולים (₪0)</p>
                      </div>
                      <p className="text-2xl font-black tabular-nums">₪{livePrice}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
                    {/* כרטיס 1: תעריף המנוי */}
                    <div
                      className={`h-full flex flex-col justify-between rounded-2xl border p-5 ${
                        hasOwnDraft ? 'bg-emerald-50/70 border-emerald-200/70' : 'bg-amber-50/70 border-amber-200/70'
                      }`}
                    >
                      <div>
                        <p className="text-sm font-bold text-slate-600">תעריף מנוי חודשי</p>
                        <p className="text-3xl font-black text-slate-900 mt-2 tabular-nums">₪{livePrice}</p>
                        <p className="text-sm font-bold text-slate-600 mt-1">
                          {hasOwnDraft ? 'סליקה עצמית לחודש' : 'סליקה מנוהלת לחודש'}
                        </p>
                      </div>
                      <div className="mt-4 pt-3 border-t border-black/5">
                        <button
                          type="button"
                          onClick={() => selectTab('integrations')}
                          className="text-sm font-black text-blue-700 hover:underline cursor-pointer"
                        >
                          ניהול הגדרות סליקה וממשקים ←
                        </button>
                      </div>
                    </div>

                    {/* כרטיס 2: תוקף המנוי / ניסיון */}
                    <div className="h-full flex flex-col justify-between rounded-2xl bg-slate-50 border border-slate-200/70 p-5">
                      <div>
                        <p className="text-sm font-bold text-slate-600">
                          {business.subscriptionStatus === 'TRIAL' ? 'סיום תקופת הניסיון' : 'תוקף המנוי'}
                        </p>
                        {business.subscriptionStatus === 'TRIAL' ? (
                          <>
                            <p className="text-xl font-black text-slate-900 mt-2">{trialGregorian}</p>
                            {trialHebrew && <p className="text-sm font-bold text-slate-600 mt-1">לוח עברי: {trialHebrew}</p>}
                            <p className="text-sm font-black text-amber-700 mt-1.5">{trialRemainingLabel}</p>
                          </>
                        ) : (
                          <>
                            <p className="text-xl font-black text-slate-900 mt-2">
                              {cycleLocked ? `פעיל עד ${formatPaidUntil(business.subscriptionPaidUntil)}` : statusLabel(business.subscriptionStatus)}
                            </p>
                            <p className="text-sm text-slate-600 mt-1">
                              {business.subscriptionStatus === 'ACTIVE'
                                ? 'כל השירותים וממשקי התורים פתוחים לשימוש'
                                : 'לפי התאריך השמור במערכת'}
                            </p>
                          </>
                        )}
                      </div>
                      {business.subscriptionStatus === 'TRIAL' && (
                        <button
                          type="button"
                          onClick={requestTrialExtension}
                          disabled={requestingTrial}
                          className="mt-4 w-full px-3.5 py-2.5 bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 text-white text-sm font-black rounded-xl cursor-pointer transition-colors"
                        >
                          {requestingTrial ? 'שולח בקשה...' : 'בקש הארכת תקופת ניסיון'}
                        </button>
                      )}
                    </div>

                    {/* כרטיס 3: יתרת SMS */}
                    <div className="h-full flex flex-col justify-between rounded-2xl bg-slate-50 border border-slate-200/70 p-5">
                      <div>
                        <p className="text-xs font-bold text-slate-500">יתרת הודעות SMS החודש</p>
                        <div className="flex items-baseline justify-between mt-2">
                          <span className="text-3xl font-black text-slate-900 tabular-nums">{remaining}</span>
                          <span className="text-xs font-bold text-slate-500 tabular-nums">
                            נוצלו {sent} מתוך {quota}
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden mt-3">
                          <div
                            className={`h-full rounded-full transition-all ${smsPercent >= 85 ? 'bg-red-500' : 'bg-blue-600'}`}
                            style={{ width: `${smsPercent}%` }}
                          />
                        </div>
                      </div>
                      <p className="text-[11px] font-bold text-slate-500 mt-3">
                        תעריף תוספת: {formatIls(smsUnitPrice)} להודעה
                      </p>
                    </div>
                  </div>

                  {/* רכישה / בקשת חבילת SMS */}
                  <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-base font-black text-slate-900">רכישת תוספת מכסת SMS</h3>
                        <p className="text-base text-slate-500 mt-0.5">בחרו חבילה מוכנה או הזינו כמות ידנית. המחיר מחושב בזמן אמת והתשלום מתבצע בקופה מאובטחת.</p>
                      </div>
                      <span className="px-3 py-1 rounded-xl bg-white border border-slate-200 text-base font-black text-slate-800 tabular-nums">
                        {Number.isFinite(purchaseQty) && purchaseQty > 0
                          ? `${purchaseQty} הודעות • ${formatIls(purchasePrice)}`
                          : 'הזינו כמות תקינה'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                      <div className="md:col-span-4 flex flex-wrap gap-2">
                        {([100, 250, 500] as const).map((amount) => (
                          <button
                            key={amount}
                            type="button"
                            onClick={() => {
                              setSmsTopUp(amount);
                              setCustomSmsQty('');
                            }}
                            className={`flex-1 min-w-[80px] px-3 py-2.5 rounded-xl text-base font-black cursor-pointer border transition-colors ${
                              !customSmsQty && smsTopUp === amount
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            +{amount} SMS
                          </button>
                        ))}
                      </div>
                      <label className="md:col-span-3 block text-base font-black text-slate-600">
                        כמות מותאמת
                        <input
                          type="number"
                          min={1}
                          max={10000}
                          value={customSmsQty}
                          onChange={(event) => setCustomSmsQty(event.target.value.replace(/\D/g, '').slice(0, 5))}
                          placeholder="למשל 750"
                          className="mt-1 w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-base font-black"
                        />
                      </label>
                      <div className="md:col-span-5 flex flex-col sm:flex-row gap-2">
                        <button
                          type="button"
                          onClick={buySmsTopUp}
                          disabled={checkingInventory}
                          className="flex-1 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-base font-black rounded-xl cursor-pointer transition-colors"
                        >
                          {checkingInventory ? 'בודק מלאי...' : 'רכישה בקופה מאובטחת'}
                        </button>
                      </div>
                    </div>
                    {inventoryNotice && (
                      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                        <p className="text-base font-black text-amber-900">חוסר זמני במלאי SMS</p>
                        <p className="text-base text-amber-800 mt-1">{inventoryNotice}</p>
                      </div>
                    )}
                  </div>
                </section>

                {/* סיכום חבילה ותוספים לתשלום */}
                <section id="subscription-wizard" className="bg-white rounded-3xl border border-slate-100 shadow-xs p-6 space-y-5">
                  <div>
                    <h2 className="text-base font-black text-slate-900">סיכום חבילה ותשלום מנוי</h2>
                    <p className="text-xs text-slate-500 mt-1">
                      מסך ההמתנה ועמדת הקיוסק כלולים במנוי ללא תוספת תשלום. ניתן לצרף חבילת SMS אופציונלית ולהמשיך לקופה.
                    </p>
                  </div>

                  {(paymentState || receipt) &&
                    (paymentState?.status === 'PAID' || receipt ? (
                      <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="text-base font-black text-emerald-800">
                            מנוי משולם ומוגן עד {formatPaidUntil(business?.subscriptionPaidUntil || receipt?.paidUntil)}
                          </p>
                          <p className="text-base text-emerald-700 mt-0.5">
                            קבלה {receipt?.number || paymentState?.receiptNumber || ''}
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              printReceiptPdf(
                                receipt || {
                                  number: paymentState?.receiptNumber,
                                  businessName: business?.name,
                                  amount: paymentState?.amount,
                                  paidUntil: business?.subscriptionPaidUntil,
                                  lines: [],
                                }
                              )
                            }
                            className="px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white text-base font-black rounded-xl cursor-pointer transition-colors"
                          >
                            הורדת PDF
                          </button>
                          <a
                            href={whatsappReceiptLink(receipt || { number: paymentState?.receiptNumber, amount: paymentState?.amount }, business?.owner?.phone)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-4 py-2.5 bg-white border border-emerald-200 text-emerald-800 text-base font-black rounded-xl"
                          >
                            שליחה בוואטסאפ
                          </a>
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4">
                        <p className="text-sm font-black text-amber-800">ממתין לאימות קופה</p>
                        <p className="text-sm text-amber-700 mt-1">
                          הדיווח נשמר. המנוי יינעל ל-30 יום אחרי אישור הסליקה.
                        </p>
                        {paymentState?.referenceNumber && (
                          <p className="text-xs font-bold text-amber-900 mt-2">אסמכתא: {paymentState.referenceNumber}</p>
                        )}
                      </div>
                    ))}

                  <div className="rounded-2xl border border-slate-100 divide-y divide-slate-100">
                    <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                      <span className="font-black text-slate-900">{baseLabel}</span>
                      <span dir="ltr" className="inline-block font-black text-slate-900 tabular-nums">
                        {baseDue === 0 && cycleLocked ? 'כלול' : formatIls(baseDue)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                      <span className="font-bold text-slate-700">מסך המתנה קולי</span>
                      <span className="inline-flex items-center gap-1 font-black text-emerald-700 text-xs bg-emerald-50 px-2.5 py-1 rounded-full">
                        ₪0 • כלול בחבילה
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                      <span className="font-bold text-slate-700">עמדת קיוסק</span>
                      <span className="inline-flex items-center gap-1 font-black text-emerald-700 text-xs bg-emerald-50 px-2.5 py-1 rounded-full">
                        ₪0 • כלול בחבילה
                      </span>
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-black text-slate-700 mb-2">חבילת SMS אופציונלית</p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {[
                        { id: 'NONE', label: 'בלי תוספת' },
                        { id: 'SMS_100', label: `+100 SMS • ${formatIls(sms100Price)}` },
                        { id: 'SMS_500', label: `+500 SMS • ${formatIls(sms500Price)}` },
                      ].map((option) => (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => setSmsBundle(option.id as 'NONE' | 'SMS_100' | 'SMS_500')}
                          className={`px-3 py-2.5 rounded-xl text-xs font-black cursor-pointer border transition-all ${
                            smsBundle === option.id
                              ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl bg-slate-900 text-white px-5 py-4">
                    <div>
                      <span className="text-xs font-bold text-slate-300 block">סה״כ לתשלום במחזור הנוכחי</span>
                      <span dir="ltr" className="inline-block text-2xl font-black tabular-nums mt-0.5">
                        {formatIls(dueTotal)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={goToCheckout}
                      disabled={dueTotal <= 0 || checkingInventory}
                      className="px-6 py-3 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 disabled:text-slate-400 text-white text-sm font-black rounded-xl shadow-md cursor-pointer transition-colors"
                    >
                      {checkingInventory ? 'בודק מלאי...' : 'מעבר לקופת תשלום מאובטחת'}
                    </button>
                  </div>
                </section>

                <section className="bg-white rounded-3xl border border-slate-100 shadow-xs p-6 space-y-4">
                  <div>
                    <h2 className="text-base font-black text-slate-900">היסטוריית תשלומים וקבלות</h2>
                    <p className="text-base text-slate-500 mt-1">כל קבלה דיגיטלית זמינה לצפייה, להורדת PDF ולשליחה בוואטסאפ.</p>
                  </div>
                  {receipts.length === 0 ? (
                    <p className="text-base font-bold text-slate-500">עדיין לא הופקו קבלות דיגיטליות.</p>
                  ) : (
                    <div className="space-y-3">
                      {receipts.map((item) => (
                        <div key={item.id || item.number} className="rounded-2xl border border-slate-100 bg-slate-50 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                          <div>
                            <p className="text-base font-black text-slate-900">קבלה {item.number}</p>
                            <p className="text-base text-slate-600 mt-0.5">
                              {item.issuedAt ? new Date(item.issuedAt).toLocaleString('he-IL') : ''} · {formatIls(Number(item.amount || 0))}
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button type="button" onClick={() => navigate(`/receipt/${encodeURIComponent(item.number)}?token=${encodeURIComponent(item.viewToken || '')}`)} className="px-3 py-2.5 bg-white border border-slate-200 text-slate-800 text-base font-black rounded-xl cursor-pointer">
                              צפייה
                            </button>
                            <button type="button" onClick={() => printReceiptPdf(item)} className="px-3 py-2.5 bg-blue-600 text-white text-base font-black rounded-xl cursor-pointer">
                              PDF
                            </button>
                            <a href={whatsappReceiptLink(item, business?.owner?.phone)} target="_blank" rel="noopener noreferrer" className="px-3 py-2.5 bg-emerald-600 text-white text-base font-black rounded-xl">
                              וואטסאפ
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}

            {/* ===================== טאב 2: ממשקים ותשלומים ===================== */}
            {activeTab === 'integrations' && (
              <div className="space-y-6">
                <section className="bg-white rounded-3xl border border-slate-100 shadow-xs p-6 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
                    <div>
                      <h2 className="text-base font-black text-slate-900">ממשקי תורים ומסכים חיצוניים</h2>
                      <p className="text-xs text-slate-500 mt-1">
                        מסך ההמתנה הקולי ועמדת הקיוסק כלולים בחבילה שלך ללא תוספת תשלום. ניתן להפעיל או לכבות כל אחד מהם עצמאית בכל עת.
                      </p>
                    </div>
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-black">
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      ₪0 • כלול בחבילה
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* מתג מסך המתנה קולי */}
                    <div className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 transition-colors ${waitingOn ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200/80 bg-white'}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${waitingOn ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                            <Monitor className="w-5 h-5" aria-hidden="true" />
                          </div>
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-black text-slate-900">מסך המתנה קולי</p>
                              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">
                                ₪0 / כלול
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                              תצוגת תורים חיה לטלוויזיה בחדר ההמתנה עם קריאה קולית והתראה לנייד של הלקוח.
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                        <span className={`text-xs font-black ${waitingOn ? 'text-emerald-700' : 'text-slate-500'}`}>
                          {addonSaving === 'hasWaitingRoomAddon' ? 'מעדכן...' : waitingOn ? 'פעיל' : 'כבוי'}
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={waitingOn}
                          aria-label="הפעלה או כיבוי של מסך המתנה קולי"
                          onClick={() => toggleAddon('hasWaitingRoomAddon', !waitingOn)}
                          disabled={addonSaving === 'hasWaitingRoomAddon'}
                          className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
                            waitingOn ? 'bg-emerald-600' : 'bg-slate-300'
                          }`}
                        >
                          <span
                            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                              waitingOn ? '-translate-x-6' : '-translate-x-1'
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    {/* מתג עמדת קיוסק */}
                    <div className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 transition-colors ${kioskOn ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200/80 bg-white'}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3">
                          <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${kioskOn ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                            <Tablet className="w-5 h-5" aria-hidden="true" />
                          </div>
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-black text-slate-900">עמדת קיוסק</p>
                              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">
                                ₪0 / כלול
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                              עמדת קבלה עצמאית לטאבלט לסימון הגעה אוטומטי והנפקת מספר תור מיידי לאורחים.
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                        <span className={`text-xs font-black ${kioskOn ? 'text-emerald-700' : 'text-slate-500'}`}>
                          {addonSaving === 'hasKioskAddon' ? 'מעדכן...' : kioskOn ? 'פעיל' : 'כבוי'}
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={kioskOn}
                          aria-label="הפעלה או כיבוי של עמדת קיוסק"
                          onClick={() => toggleAddon('hasKioskAddon', !kioskOn)}
                          disabled={addonSaving === 'hasKioskAddon'}
                          className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
                            kioskOn ? 'bg-emerald-600' : 'bg-slate-300'
                          }`}
                        >
                          <span
                            className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                              kioskOn ? '-translate-x-6' : '-translate-x-1'
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-2xl border border-blue-100 bg-blue-50/60 p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 text-xs font-bold text-slate-700 leading-relaxed">
                      <Settings2 className="w-4 h-4 text-blue-600 shrink-0" aria-hidden="true" />
                      <span>
                        ניהול קישורי המסך החיצוני וקוד הגישה (PIN) נמצא ב
                        <span className="font-black text-slate-900"> הגדרות חשבון → פרופיל העסק וחיבורים</span>
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('/profile?tab=connections')}
                      className="px-4 py-2 rounded-xl bg-white hover:bg-blue-50 border border-blue-200 text-blue-700 text-xs font-black cursor-pointer whitespace-nowrap transition-colors"
                    >
                      להגדרות החיבורים
                    </button>
                  </div>
                </section>

                {/* סליקת אשראי Meshulam / Grow */}
                <section className="bg-white rounded-3xl border border-slate-100 shadow-xs p-6 space-y-5">
                  <div className="pb-4 border-b border-slate-100">
                    <h2 className="text-base font-black text-slate-900">סליקת אשראי Meshulam / Grow</h2>
                    <p className="text-xs text-slate-500 mt-1">
                      חיבור סליקה אישית של העסק מוריד את המנוי ל-₪{clearing.ownGatewayMonthlyPrice} לחודש. ללא מפתח אישי הסליקה מנוהלת ב-₪{clearing.managedGatewayMonthlyPrice} לחודש.
                    </p>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div className={`rounded-2xl border p-4 ${hasOwnDraft ? 'border-emerald-300 bg-emerald-50/70' : 'border-slate-200 bg-slate-50'}`}>
                      <p className="text-xs font-bold text-emerald-700">סליקה עצמית</p>
                      <p className="text-2xl font-black text-slate-900 mt-1 tabular-nums">₪{clearing.ownGatewayMonthlyPrice}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">כשמפתח API וקוד העמוד שמורים</p>
                    </div>
                    <div className={`rounded-2xl border p-4 ${hasOwnDraft ? 'border-slate-200 bg-slate-50' : 'border-amber-300 bg-amber-50/70'}`}>
                      <p className="text-xs font-bold text-amber-700">סליקה מנוהלת</p>
                      <p className="text-2xl font-black text-slate-900 mt-1 tabular-nums">₪{clearing.managedGatewayMonthlyPrice}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">כשמשתמשים בסליקה של הפלטפורמה</p>
                    </div>
                  </div>

                  <form onSubmit={saveClearing} className="space-y-4">
                    <div className="grid sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-black text-slate-700 mb-1.5">מפתח סליקה (API Key)</label>
                        <input
                          type="password"
                          value={clearing.clearingApiKey}
                          onChange={(e) => setClearing((current) => ({ ...current, clearingApiKey: e.target.value }))}
                          placeholder="השאירו ריק לסליקה מנוהלת"
                          className="w-full px-4 py-2.5 border border-slate-200 rounded-xl text-sm font-semibold text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-500"
                          dir="ltr"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-black text-slate-700 mb-1.5">קוד עמוד סליקה (Page Code)</label>
                        <input
                          type="text"
                          value={clearing.clearingPageCode}
                          onChange={(e) => setClearing((current) => ({ ...current, clearingPageCode: e.target.value }))}
                          placeholder="קוד העמוד מ-Meshulam / Grow"
                          className="w-full px-4 py-2.5 border border-slate-200 rounded-xl text-sm font-semibold text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-500"
                          dir="ltr"
                        />
                      </div>
                    </div>

                    <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={clearing.clearingSandbox}
                        onChange={(e) => setClearing((current) => ({ ...current, clearingSandbox: e.target.checked }))}
                        className="rounded accent-blue-600"
                      />
                      מצב בדיקה (Sandbox) — החיוב לא יורד בכרטיס אמיתי
                    </label>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                      <p className="text-xs font-bold text-slate-500">
                        התעריף החודשי לאחר השמירה: <span className="font-black text-slate-900">₪{livePrice}</span> לחודש
                      </p>
                      <button
                        type="submit"
                        disabled={savingClearing}
                        className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-xs font-black rounded-xl cursor-pointer transition-colors"
                      >
                        {savingClearing ? 'שומר...' : 'שמירת פרטי סליקה'}
                      </button>
                    </div>
                  </form>
                </section>
              </div>
            )}

            {/* ===================== טאב 3: יצירת קשר ותמיכה ===================== */}
            {activeTab === 'support' && (
              <div className="space-y-6">
                <section className="bg-white rounded-3xl border border-slate-100 shadow-xs p-6 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-100">
                    <div>
                      <h2 className="text-base font-black text-slate-900">יצירת קשר עם מנהל המערכת</h2>
                      <p className="text-xs text-slate-500 mt-1">
                        צוות התמיכה זמין עבורך בוואטסאפ, באימייל או בהתכתבות ישירה במרכז ההודעות של האפליקציה.
                      </p>
                    </div>
                    <span className="px-3 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-black shrink-0">
                      סטטוס פנייה: {supportStatusLabel(supportStatus)}
                    </span>
                  </div>

                  {/* פרטי התקשרות */}
                  {(supportContact?.phones?.length || supportEmail) && (
                    <div className="grid sm:grid-cols-2 gap-3">
                      {(supportContact?.phones || []).map((item) => (
                        <div key={item.label} className="rounded-2xl border border-slate-100 bg-slate-50/70 p-4 flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
                            <Phone className="w-4 h-4" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-[11px] font-bold text-slate-400">{item.label}</p>
                            <a href={`tel:+${item.international}`} className="text-sm font-black text-slate-900 hover:text-blue-600" dir="ltr">
                              {item.display}
                            </a>
                          </div>
                        </div>
                      ))}
                      {supportEmail && (
                        <div className="rounded-2xl border border-slate-100 bg-slate-50/70 p-4 flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
                            <Mail className="w-4 h-4" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-[11px] font-bold text-slate-400">אימייל לתמיכה</p>
                            <a href={`mailto:${supportEmail}`} className="text-sm font-black text-slate-900 hover:text-sky-600 truncate block" dir="ltr">
                              {supportEmail}
                            </a>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* כפתורי תקשורת קומפקטיים ואלגנטיים (ללא כפתור SMS) */}
                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={() => navigate('/business-support')}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-2xs transition-colors cursor-pointer"
                    >
                      <MessagesSquare className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>התכתבות באפליקציה</span>
                    </button>

                    <a
                      href={
                        supportContact?.phone
                          ? `https://wa.me/${supportContact.phone}?text=${encodeURIComponent(defaultSupportMessage)}`
                          : undefined
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(event) => {
                        if (!supportContact?.phone) {
                          event.preventDefault();
                          showToast('לא הוגדר מספר תמיכה.');
                        }
                      }}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-2xs transition-colors"
                    >
                      <MessageCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>וואטסאפ</span>
                    </a>

                    <a
                      href={
                        supportEmail
                          ? `mailto:${supportEmail}?subject=${encodeURIComponent(`פנייה לתמיכה - ${business.name}`)}&body=${encodeURIComponent(defaultSupportMessage)}`
                          : undefined
                      }
                      onClick={(event) => {
                        if (!supportEmail) {
                          event.preventDefault();
                          showToast('למנהל המערכת אין כתובת אימייל.');
                        }
                      }}
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold shadow-2xs transition-colors"
                    >
                      <Mail className="w-4 h-4 text-sky-600 shrink-0" aria-hidden="true" />
                      <span>אימייל</span>
                    </a>
                  </div>
                </section>

                {/* כרטיס כניסה למרכז ההודעות הייעודי */}
                <section className="bg-white rounded-3xl border border-slate-100 shadow-xs p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-center gap-2">
                      <MessagesSquare className="w-4 h-4 text-blue-600 shrink-0" aria-hidden="true" />
                      <h3 className="text-sm font-black text-slate-900">
                        מרכז ההודעות של SmartQueue ({supportMessages.length} הודעות)
                      </h3>
                    </div>
                    {lastSupportMsg ? (
                      <p className="text-xs text-slate-500 truncate max-w-xl">
                        <span className="font-bold text-slate-700">
                          {lastSupportMsg.isAutoReply
                            ? 'עוזר המערכת: '
                            : lastSupportMsg.fromAdmin
                              ? 'מנהל המערכת: '
                              : 'אתם: '}
                        </span>
                        {lastSupportMsg.body || 'צורפה תמונה'}
                      </p>
                    ) : (
                      <p className="text-xs text-slate-500">
                        עדיין אין הודעות בשרשור. פתחו את מרכז ההודעות המלא לכתיבת פנייה וצירוף תמונות בנוחות.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/business-support')}
                    className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black cursor-pointer shrink-0 transition-colors"
                  >
                    <MessagesSquare className="w-4 h-4" aria-hidden="true" />
                    <span>פתח מסך הודעות מלא</span>
                  </button>
                </section>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
};

export default BusinessSubscription;
