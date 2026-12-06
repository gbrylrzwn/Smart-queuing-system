import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import Navbar from '../components/layout/Navbar';
import { showToast } from '../components/common/GlobalAlertModal';

type PayMethod = 'CREDIT' | 'BIT_PAYBOX' | 'BANK_TRANSFER' | 'CHECK';
type SmsBundle = 'NONE' | 'SMS_100' | 'SMS_500';

const VAT_RATE = 0.18;

const formatIls = (value: number) => {
  const amount = Math.abs(Number(value) || 0).toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return value < 0 ? `-₪${amount}` : `₪${amount}`;
};

const formatPaidUntil = (value?: string | null) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('he-IL');
};

const formatCardNumber = (value: string) =>
  value.replace(/\D/g, '').slice(0, 16).replace(/(.{4})/g, '$1 ').trim();

const formatExpiry = (value: string) => {
  const digits = value.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
};

const luhnOk = (digits: string) => {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = Number(digits[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return digits.length === 16 && sum % 10 === 0;
};

const expiryOk = (value: string) => {
  const match = /^(\d{2})\/(\d{2})$/.exec(value);
  if (!match) return false;
  const month = Number(match[1]);
  const year = 2000 + Number(match[2]);
  if (month < 1 || month > 12) return false;
  return new Date(year, month, 1).getTime() > Date.now();
};

const receiptHtml = (currentReceipt: any) => {
  const rows = (currentReceipt.lines || []).map((line: any) => (
    `<tr><td style="padding:6px 0">${line.label || ''}</td><td dir="ltr" style="padding:6px 0;text-align:left">${formatIls(Number(line.amount || 0))}</td></tr>`
  )).join('');
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>קבלה ${currentReceipt.number || ''}</title></head><body style="font-family:Arial,sans-serif;padding:24px"><h1>קבלה ${currentReceipt.number || ''}</h1><p>${currentReceipt.businessName || ''}</p><p>מנוי משולם ומוגן עד ${formatPaidUntil(currentReceipt.paidUntil)}</p><table style="width:100%;border-collapse:collapse">${rows}</table><p dir="ltr"><strong>סה״כ ${formatIls(Number(currentReceipt.amount || 0))}</strong></p></body></html>`;
};

const downloadReceipt = (currentReceipt: any) => {
  if (!currentReceipt) return;
  const blob = new Blob([receiptHtml(currentReceipt)], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `receipt-${currentReceipt.number || 'smartqueue'}.html`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

const printReceipt = (currentReceipt: any) => {
  if (!currentReceipt) return;
  const win = window.open('', '_blank', 'noopener,noreferrer');
  if (!win) {
    downloadReceipt(currentReceipt);
    return;
  }
  win.document.write(receiptHtml(currentReceipt));
  win.document.close();
  win.focus();
  win.print();
};

const fieldClass = 'mt-1 w-full px-3 py-2.5 border border-gray-200 rounded-xl text-sm font-bold text-gray-900 bg-gray-50 focus:outline-none focus:border-indigo-500';

const BusinessCheckout: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const waitingParam = searchParams.get('waiting');
  const kioskParam = searchParams.get('kiosk');
  const smsParam = searchParams.get('sms');
  const paymentReturnId = searchParams.get('subscriptionPayment');
  const cancelFlag = searchParams.get('cancel') || '';

  const [business, setBusiness] = useState<any>(null);
  const [billingConfig, setBillingConfig] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [payWaiting, setPayWaiting] = useState(waitingParam === '1');
  const [payKiosk, setPayKiosk] = useState(kioskParam === '1');
  const [smsBundle, setSmsBundle] = useState<SmsBundle>(smsParam === 'SMS_100' || smsParam === 'SMS_500' ? smsParam : 'NONE');
  const [method, setMethod] = useState<PayMethod>('CREDIT');
  const [paying, setPaying] = useState(false);
  const [paymentState, setPaymentState] = useState<any>(null);
  const [receipt, setReceipt] = useState<any>(null);

  const [payerName, setPayerName] = useState('');
  const [payerBusinessId, setPayerBusinessId] = useState('');
  const [cardNumber, setCardNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvv, setCvv] = useState('');
  const [installments, setInstallments] = useState(1);
  const [senderPhone, setSenderPhone] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [transferDate, setTransferDate] = useState('');
  const [transferredAmount, setTransferredAmount] = useState('');
  const [checkDrawer, setCheckDrawer] = useState('');
  const [checkBank, setCheckBank] = useState('');
  const [checkBranch, setCheckBranch] = useState('');
  const [checkAccount, setCheckAccount] = useState('');
  const [checkNumber, setCheckNumber] = useState('');
  const [checkDueDate, setCheckDueDate] = useState('');
  const [proofData, setProofData] = useState('');
  const [proofName, setProofName] = useState('');

  useEffect(() => {
    Promise.all([
      axiosClient.get('/business/my-business'),
      axiosClient.get('/business/subscription-billing').catch(() => ({ data: null })),
    ]).then(([businessRes, billingRes]) => {
      const loaded = businessRes.data?.business || null;
      setBusiness(loaded);
      setBillingConfig(billingRes.data || null);
      if (waitingParam === null) setPayWaiting(Boolean(loaded?.hasWaitingRoomAddon));
      if (kioskParam === null) setPayKiosk(Boolean(loaded?.hasKioskAddon));
      const ownerName = loaded?.owner?.name || '';
      if (ownerName) {
        setPayerName((current) => current || ownerName);
        setCheckDrawer((current) => current || ownerName);
      }
    }).catch(() => setBusiness(null))
      .finally(() => setLoading(false));
  }, [waitingParam, kioskParam]);

  useEffect(() => {
    const paymentId = Number(paymentReturnId);
    if (!paymentId) return;
    let active = true;
    axiosClient.post(`/business/subscription-payment/${paymentId}/confirm`, {
      cancel: cancelFlag,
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
  }, [paymentReturnId, cancelFlag]);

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

  const hasOwn = Boolean(String(business?.clearingApiKey || '').trim() && String(business?.clearingPageCode || '').trim());
  const baseRate = Number(billingConfig?.quote?.baseRate ?? (hasOwn ? 99 : 149));
  const waitingPrice = Number(billingConfig?.quote?.waitingPrice ?? 49);
  const kioskPrice = Number(billingConfig?.quote?.kioskPrice ?? 39);
  const sms100Price = Number(billingConfig?.quote?.sms100Price ?? 29);
  const sms500Price = Number(billingConfig?.quote?.sms500Price ?? 99);
  const baseLabel = billingConfig?.quote?.lines?.find((line: any) => line.key === 'base')?.label || (hasOwn ? 'מנוי סליקה עצמית' : 'מנוי סליקה מנוהלת');
  const cycleLocked = Boolean(
    business?.subscriptionStatus === 'ACTIVE'
    && business?.subscriptionPaidUntil
    && new Date(business.subscriptionPaidUntil).getTime() > Date.now(),
  );
  const waitingDue = payWaiting && !(cycleLocked && business?.paidWaitingRoomAddon) ? waitingPrice : 0;
  const kioskDue = payKiosk && !(cycleLocked && business?.paidKioskAddon) ? kioskPrice : 0;
  const baseDue = cycleLocked ? 0 : baseRate;
  const smsDue = smsBundle === 'SMS_100' ? sms100Price : smsBundle === 'SMS_500' ? sms500Price : 0;
  const dueTotal = Number((baseDue + waitingDue + kioskDue + smsDue).toFixed(2));
  const net = Number((dueTotal / (1 + VAT_RATE)).toFixed(2));
  const vat = Number((dueTotal - net).toFixed(2));
  const receiving = billingConfig?.receiving || {};
  const smsLabel = smsBundle === 'SMS_100' ? '+100 SMS' : smsBundle === 'SMS_500' ? '+500 SMS' : '';

  useEffect(() => {
    if (dueTotal > 0) setTransferredAmount(String(dueTotal));
  }, [dueTotal]);

  const protectedUntil = useMemo(() => {
    const now = new Date();
    const current = business?.subscriptionPaidUntil ? new Date(business.subscriptionPaidUntil) : null;
    const currentValid = current && !Number.isNaN(current.getTime()) && current.getTime() > now.getTime() ? current : null;
    const upgradeOnly = cycleLocked && baseDue === 0 && dueTotal > 0;
    if (upgradeOnly && currentValid) return currentValid.toISOString();
    const base = currentValid || now;
    return new Date(base.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
  }, [business?.subscriptionPaidUntil, cycleLocked, baseDue, dueTotal]);

  const summaryLines = receipt?.lines?.length ? receipt.lines : [
    { key: 'base', label: baseLabel, amount: baseDue, included: baseDue === 0 && cycleLocked },
    { key: 'waiting', label: 'תוסף מסך המתנה', amount: waitingDue, included: payWaiting && waitingDue === 0 },
    { key: 'kiosk', label: 'תוסף עמדת כניסה', amount: kioskDue, included: payKiosk && kioskDue === 0 },
    ...(smsBundle !== 'NONE' ? [{ key: 'sms', label: `חבילת ${smsLabel}`, amount: smsDue, included: false }] : []),
  ].filter((line) => line.included || Number(line.amount) > 0 || line.key === 'base');

  const displayTotal = receipt ? Number(receipt.amount || dueTotal) : dueTotal;
  const displayNet = Number((displayTotal / (1 + VAT_RATE)).toFixed(2));
  const displayVat = Number((displayTotal - displayNet).toFixed(2));
  const guaranteeDate = formatPaidUntil(receipt?.paidUntil || business?.subscriptionPaidUntil || protectedUntil);
  const settled = paymentState?.status === 'PAID' || Boolean(receipt?.number);

  const copyValue = async (value: string, label: string) => {
    if (!value) {
      showToast('הפרט עדיין לא הוגדר.');
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
      showToast(`${label} הועתק.`);
    } catch {
      showToast(value);
    }
  };

  const readProof = (file?: File) => {
    if (!file) {
      setProofData('');
      setProofName('');
      return;
    }
    if (!file.type.startsWith('image/') || file.size > 5 * 1024 * 1024) {
      showToast('אפשר להעלות צילום עד 5MB.');
      return;
    }
    setProofName(file.name);
    const reader = new FileReader();
    reader.onload = () => setProofData(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const selectMethod = (next: PayMethod) => {
    setMethod(next);
    setProofData('');
    setProofName('');
  };

  const submit = async () => {
    if (dueTotal <= 0) {
      showToast('אין סכום לתשלום במחזור הנוכחי.');
      return;
    }
    const cardDigits = cardNumber.replace(/\D/g, '');
    const idDigits = payerBusinessId.replace(/\D/g, '');
    if (method === 'CREDIT') {
      if (payerName.trim().length < 2 || idDigits.length < 5) {
        showToast('יש להזין שם מלא של בעל הכרטיס ות.ז או ח.פ.');
        return;
      }
      if (!luhnOk(cardDigits)) {
        showToast('מספר הכרטיס צריך להיות 16 ספרות תקינות.');
        return;
      }
      if (!expiryOk(expiry)) {
        showToast('תוקף הכרטיס צריך להיות בפורמט MM/YY ועדיין בתוקף.');
        return;
      }
      if (cvv.replace(/\D/g, '').length < 3) {
        showToast('יש להזין CVV בן 3 או 4 ספרות.');
        return;
      }
    }
    if (method === 'BIT_PAYBOX' && (senderPhone.replace(/\D/g, '').length < 9 || referenceNumber.trim().length < 2)) {
      showToast('יש למלא מספר טלפון מעביר ומספר אישור עסקה.');
      return;
    }
    if (method === 'BANK_TRANSFER' && (!transferDate || referenceNumber.trim().length < 2 || !transferredAmount)) {
      showToast('יש למלא תאריך העברה, סכום שהועבר ומספר אסמכתא.');
      return;
    }
    if (method === 'CHECK') {
      if (checkDrawer.trim().length < 2 || checkBank.trim().length < 2) {
        showToast('יש למלא שם מושך ושם בנק.');
        return;
      }
      if (checkBranch.replace(/\D/g, '').length < 1 || checkAccount.replace(/\D/g, '').length < 2 || checkNumber.trim().length < 2 || !checkDueDate) {
        showToast('יש למלא סניף, חשבון, מספר צ׳ק ותאריך פירעון.');
        return;
      }
    }

    const payload: Record<string, unknown> = {
      method,
      includeWaitingRoom: payWaiting,
      includeKiosk: payKiosk,
      smsBundle,
      proofImage: proofData || undefined,
    };
    if (method === 'CREDIT') {
      payload.payerName = payerName.trim();
      payload.payerBusinessId = idDigits;
      payload.cardLast4 = cardDigits.slice(-4);
      payload.installments = installments;
    }
    if (method === 'BIT_PAYBOX') {
      payload.senderPhone = senderPhone.trim();
      payload.referenceNumber = referenceNumber.trim();
    }
    if (method === 'BANK_TRANSFER') {
      payload.transferDate = transferDate;
      payload.transferredAmount = Number(transferredAmount);
      payload.referenceNumber = referenceNumber.trim();
    }
    if (method === 'CHECK') {
      payload.checkDrawer = checkDrawer.trim();
      payload.checkBank = checkBank.trim();
      payload.checkBranch = checkBranch.trim();
      payload.checkAccount = checkAccount.trim();
      payload.checkNumber = checkNumber.trim();
      payload.checkDueDate = checkDueDate;
    }

    try {
      setPaying(true);
      const res = await axiosClient.post('/business/subscription-payment', payload);
      setCardNumber('');
      setCvv('');
      setExpiry('');
      if (res.data?.paymentUrl && !res.data?.activated) {
        window.location.href = res.data.paymentUrl;
        return;
      }
      if (res.data?.business) setBusiness((current: any) => (current ? { ...current, ...res.data.business } : res.data.business));
      setPaymentState(res.data?.payment || null);
      setReceipt(res.data?.receipt || null);
      showToast(res.data?.message || 'התשלום עודכן.');
    } catch (err: any) {
      showToast(err.response?.data?.error || 'לא הצלחנו לשלוח את התשלום.');
    } finally {
      setPaying(false);
    }
  };

  const methods: { id: PayMethod; title: string; hint: string }[] = [
    { id: 'CREDIT', title: 'כרטיס אשראי', hint: 'חיוב מיידי ומאובטח' },
    { id: 'BIT_PAYBOX', title: 'ביט / פייבוקס', hint: 'Bit / PayBox' },
    { id: 'BANK_TRANSFER', title: 'העברה בנקאית', hint: 'דיווח לאימות קופה' },
    { id: 'CHECK', title: 'תשלום בצ׳ק', hint: 'המחאה' },
  ];

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col font-sans" dir="rtl">
      <Navbar />
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 py-8">
        <button type="button" onClick={() => navigate('/business-subscription')} className="text-xs font-black text-gray-500 hover:text-gray-800 cursor-pointer">
          חזרה לסיכום המנוי
        </button>
        <div className="mt-3 mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[11px] font-black text-indigo-700">תשלום מאובטח</p>
            <h1 className="text-2xl font-black text-gray-900 mt-1">קופת תשלום מאובטחת</h1>
            <p className="text-xs text-gray-500 mt-1">{business?.name || 'מנוי SmartQueue'} • אישור התשלום נועל מחזור של 30 יום</p>
          </div>
        </div>

        {loading ? (
          <div className="bg-white rounded-3xl border border-gray-100 p-8 text-sm font-bold text-gray-400">טוען את הקופה...</div>
        ) : !business ? (
          <div className="bg-white rounded-3xl border border-gray-100 p-8 text-sm font-bold text-gray-600">לא נמצא עסק משויך לחשבון.</div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
            <aside className="lg:col-span-2 lg:col-start-4 lg:sticky lg:top-6">
              <section className="bg-white rounded-3xl border border-gray-100 shadow-sm p-5 space-y-4">
                <h2 className="text-base font-black text-gray-900">סיכום הזמנה</h2>
                <div className="divide-y divide-gray-100 border border-gray-100 rounded-2xl">
                  {summaryLines.map((line: any) => (
                    <div key={line.key || line.label} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                      <span className="font-bold text-gray-800">{line.label}</span>
                      <span dir="ltr" className="inline-block font-black text-gray-900">
                        {line.included && Number(line.amount) === 0 ? 'כלול' : formatIls(Number(line.amount || 0))}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="space-y-2 text-sm">
                  <div className="flex items-center justify-between text-gray-500">
                    <span className="font-bold">לפני מע״מ</span>
                    <span dir="ltr" className="inline-block font-black">{formatIls(receipt ? displayNet : net)}</span>
                  </div>
                  <div className="flex items-center justify-between text-gray-500">
                    <span className="font-bold">מע״מ (18%)</span>
                    <span dir="ltr" className="inline-block font-black">{formatIls(receipt ? displayVat : vat)}</span>
                  </div>
                  <div className="flex items-center justify-between rounded-2xl bg-slate-900 text-white px-4 py-3">
                    <span className="text-xs font-bold">סה״כ לתשלום</span>
                    <span dir="ltr" className="inline-block text-xl font-black">{formatIls(displayTotal)}</span>
                  </div>
                </div>
                <div className="rounded-2xl bg-emerald-50 border border-emerald-100 px-4 py-3">
                  <p className="text-sm font-black text-emerald-800">מנוי משולם ומוגן עד {guaranteeDate}</p>
                  <p className="text-[11px] text-emerald-700 mt-1">אחרי אישור התשלום המחזור ננעל ולא ניתן לקצר אותו.</p>
                </div>
              </section>
            </aside>

            <section className="lg:col-span-3 lg:col-start-1 lg:row-start-1 bg-white rounded-3xl border border-gray-100 shadow-sm p-5 sm:p-6 space-y-5">
              {settled ? (
                <div className="space-y-4">
                  <div className="rounded-2xl bg-emerald-50 border border-emerald-100 p-5 space-y-2">
                    <p className="text-lg font-black text-emerald-800">התשלום אושר</p>
                    <p className="text-sm font-black text-emerald-800">מנוי משולם ומוגן עד {formatPaidUntil(business?.subscriptionPaidUntil || receipt?.paidUntil)}</p>
                    <p className="text-xs text-emerald-700">קבלה {receipt?.number || paymentState?.receiptNumber || ''}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => printReceipt(receipt || { number: paymentState?.receiptNumber, businessName: business?.name, amount: paymentState?.amount, paidUntil: business?.subscriptionPaidUntil, lines: summaryLines })} className="px-4 py-2.5 bg-emerald-700 text-white text-xs font-black rounded-xl cursor-pointer">הדפסת קבלה</button>
                    <button type="button" onClick={() => downloadReceipt(receipt || { number: paymentState?.receiptNumber, businessName: business?.name, amount: paymentState?.amount, paidUntil: business?.subscriptionPaidUntil, lines: summaryLines })} className="px-4 py-2.5 bg-white border border-emerald-200 text-emerald-800 text-xs font-black rounded-xl cursor-pointer">הורדת קבלה</button>
                    <button type="button" onClick={() => navigate('/business-subscription')} className="px-4 py-2.5 bg-gray-100 text-gray-800 text-xs font-black rounded-xl cursor-pointer">חזרה למנוי</button>
                  </div>
                </div>
              ) : paymentState && (paymentState.status === 'PENDING_APPROVAL' || paymentState.status === 'PENDING') ? (
                <div className="rounded-2xl bg-amber-50 border border-amber-100 p-5 space-y-2">
                  <p className="text-lg font-black text-amber-800">הדיווח נשלח וממתין לאימות קופה</p>
                  <p className="text-xs text-amber-700">מנהל המערכת יאשר את התקבול והמנוי יינעל ל-30 יום. אפשר לעקוב אחרי הסטטוס בעמוד המנוי.</p>
                  {paymentState.referenceNumber && <p className="text-xs font-bold text-amber-900">אסמכתא: {paymentState.referenceNumber}</p>}
                  <button type="button" onClick={() => navigate('/business-subscription')} className="mt-2 px-4 py-2.5 bg-white border border-amber-200 text-amber-900 text-xs font-black rounded-xl cursor-pointer">חזרה למנוי</button>
                </div>
              ) : (
                <>
                  <div>
                    <h2 className="text-base font-black text-gray-900">בחירת אמצעי תשלום</h2>
                    <p className="text-xs text-gray-500 mt-1">כרטיס אשראי נסלק מיד. ביט, העברה וצ׳ק נשמרים לאישור מנהל המערכת.</p>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {methods.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => selectMethod(option.id)}
                        className={`px-3 py-3 rounded-2xl text-right cursor-pointer border ${method === option.id ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-gray-50 border-gray-100 text-gray-800'}`}
                      >
                        <span className="block text-xs font-black">{option.title}</span>
                        <span className={`block text-[10px] mt-1 ${method === option.id ? 'text-indigo-100' : 'text-gray-500'}`}>{option.hint}</span>
                      </button>
                    ))}
                  </div>

                  {method === 'CREDIT' && (
                    <div className="space-y-3">
                      <div className="grid sm:grid-cols-2 gap-3">
                        <label className="block text-[11px] font-black text-gray-700">שם מלא של בעל הכרטיס
                          <input value={payerName} onChange={(e) => setPayerName(e.target.value)} autoComplete="cc-name" className={fieldClass} />
                        </label>
                        <label className="block text-[11px] font-black text-gray-700">ת.ז / ח.פ
                          <input value={payerBusinessId} onChange={(e) => setPayerBusinessId(e.target.value.replace(/\D/g, '').slice(0, 9))} inputMode="numeric" autoComplete="off" className={fieldClass} dir="ltr" />
                        </label>
                      </div>
                      <label className="block text-[11px] font-black text-gray-700">מספר כרטיס
                        <input value={cardNumber} onChange={(e) => setCardNumber(formatCardNumber(e.target.value))} inputMode="numeric" autoComplete="cc-number" placeholder="0000 0000 0000 0000" className={fieldClass} dir="ltr" />
                      </label>
                      <div className="grid grid-cols-2 gap-3">
                        <label className="block text-[11px] font-black text-gray-700">תוקף
                          <input value={expiry} onChange={(e) => setExpiry(formatExpiry(e.target.value))} inputMode="numeric" autoComplete="cc-exp" placeholder="MM/YY" className={fieldClass} dir="ltr" />
                        </label>
                        <label className="block text-[11px] font-black text-gray-700">CVV
                          <input value={cvv} onChange={(e) => setCvv(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" autoComplete="cc-csc" placeholder="000" className={fieldClass} dir="ltr" />
                        </label>
                      </div>
                      <label className="block text-[11px] font-black text-gray-700">תשלומים
                        <select value={installments} onChange={(e) => setInstallments(Number(e.target.value))} className={fieldClass}>
                          {Array.from({ length: 12 }, (_, index) => index + 1).map((count) => (
                            <option key={count} value={count}>
                              {count === 1 ? 'תשלום אחד' : `${count} תשלומים (${formatIls(dueTotal / count)} כל אחד)`}
                            </option>
                          ))}
                        </select>
                      </label>
                      <p className="text-[11px] font-bold text-gray-500">מספר הכרטיס המלא וקוד ה-CVV לא נשמרים במערכת. החיוב עובר לסליקה המאובטחת.</p>
                    </div>
                  )}

                  {method === 'BIT_PAYBOX' && (
                    <div className="space-y-3">
                      <div className="rounded-2xl bg-slate-50 border border-slate-100 p-4 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-[11px] font-bold text-gray-500">מספר ביט / פייבוקס</p>
                          <p className="text-sm font-black text-gray-900" dir="ltr">{receiving.bitPhone || 'לא הוגדר'}</p>
                        </div>
                        <button type="button" onClick={() => copyValue(String(receiving.bitPhone || ''), 'מספר ביט / פייבוקס')} className="px-3 py-2 rounded-xl bg-white border border-gray-200 text-[11px] font-black cursor-pointer">העתק</button>
                      </div>
                      <div className="grid sm:grid-cols-2 gap-3">
                        <label className="block text-[11px] font-black text-gray-700">מספר טלפון מעביר
                          <input value={senderPhone} onChange={(e) => setSenderPhone(e.target.value)} className={fieldClass} dir="ltr" />
                        </label>
                        <label className="block text-[11px] font-black text-gray-700">מספר אישור עסקה
                          <input value={referenceNumber} onChange={(e) => setReferenceNumber(e.target.value)} className={fieldClass} />
                        </label>
                      </div>
                      <label className="block text-[11px] font-black text-gray-700">צילום מסך (אופציונלי)
                        <input type="file" accept="image/*" onChange={(e) => readProof(e.target.files?.[0])} className="mt-1 block w-full text-xs" />
                        {proofName && <span className="block mt-1 text-[11px] font-bold text-gray-500">{proofName}</span>}
                      </label>
                    </div>
                  )}

                  {method === 'BANK_TRANSFER' && (
                    <div className="space-y-3">
                      <div className="rounded-2xl bg-slate-50 border border-slate-100 p-4 space-y-2 text-sm">
                        {[
                          ['בנק', receiving.bankName],
                          ['סניף', receiving.branch],
                          ['חשבון', receiving.account],
                          ['שם מוטב', receiving.beneficiary],
                        ].map(([label, value]) => (
                          <div key={String(label)} className="flex items-center justify-between gap-2">
                            <span className="font-bold text-gray-600">{label}: <span className="font-black text-gray-900">{value || 'לא הוגדר'}</span></span>
                            <button type="button" onClick={() => copyValue(String(value || ''), String(label))} className="px-2 py-1 rounded-lg bg-white border border-gray-200 text-[11px] font-black cursor-pointer">העתק</button>
                          </div>
                        ))}
                      </div>
                      <div className="grid sm:grid-cols-3 gap-3">
                        <label className="block text-[11px] font-black text-gray-700">תאריך העברה
                          <input type="date" value={transferDate} onChange={(e) => setTransferDate(e.target.value)} className={fieldClass} />
                        </label>
                        <label className="block text-[11px] font-black text-gray-700">סכום שהועבר
                          <input type="number" min={0} step="0.01" value={transferredAmount} onChange={(e) => setTransferredAmount(e.target.value)} className={fieldClass} />
                        </label>
                        <label className="block text-[11px] font-black text-gray-700">מספר אסמכתא
                          <input value={referenceNumber} onChange={(e) => setReferenceNumber(e.target.value)} className={fieldClass} />
                        </label>
                      </div>
                      <label className="block text-[11px] font-black text-gray-700">צילום אישור העברה (אופציונלי)
                        <input type="file" accept="image/*" onChange={(e) => readProof(e.target.files?.[0])} className="mt-1 block w-full text-xs" />
                        {proofName && <span className="block mt-1 text-[11px] font-bold text-gray-500">{proofName}</span>}
                      </label>
                    </div>
                  )}

                  {method === 'CHECK' && (
                    <div className="space-y-3">
                      <div className="grid sm:grid-cols-2 gap-3">
                        <label className="block text-[11px] font-black text-gray-700">שם המושך
                          <input value={checkDrawer} onChange={(e) => setCheckDrawer(e.target.value)} className={fieldClass} />
                        </label>
                        <label className="block text-[11px] font-black text-gray-700">שם הבנק
                          <input value={checkBank} onChange={(e) => setCheckBank(e.target.value)} className={fieldClass} />
                        </label>
                        <label className="block text-[11px] font-black text-gray-700">מספר סניף
                          <input value={checkBranch} onChange={(e) => setCheckBranch(e.target.value)} className={fieldClass} dir="ltr" />
                        </label>
                        <label className="block text-[11px] font-black text-gray-700">מספר חשבון
                          <input value={checkAccount} onChange={(e) => setCheckAccount(e.target.value)} className={fieldClass} dir="ltr" />
                        </label>
                        <label className="block text-[11px] font-black text-gray-700">מספר צ׳ק
                          <input value={checkNumber} onChange={(e) => setCheckNumber(e.target.value)} className={fieldClass} dir="ltr" />
                        </label>
                        <label className="block text-[11px] font-black text-gray-700">תאריך פירעון
                          <input type="date" value={checkDueDate} onChange={(e) => setCheckDueDate(e.target.value)} className={fieldClass} />
                        </label>
                      </div>
                      <label className="block text-[11px] font-black text-gray-700">צילום חזית הצ׳ק (אופציונלי)
                        <input type="file" accept="image/*" onChange={(e) => readProof(e.target.files?.[0])} className="mt-1 block w-full text-xs" />
                        {proofName && <span className="block mt-1 text-[11px] font-bold text-gray-500">{proofName}</span>}
                      </label>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={paying || dueTotal <= 0}
                    onClick={submit}
                    className="w-full px-5 py-3.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-gray-300 text-white text-sm font-black rounded-2xl cursor-pointer"
                  >
                    {paying ? 'מעבד תשלום...' : method === 'CREDIT' ? 'תשלום מאובטח' : 'שליחת דיווח לאימות'}
                  </button>
                  {dueTotal <= 0 && (
                    <p className="text-[11px] font-bold text-gray-500">אין סכום לתשלום במחזור הנוכחי. אפשר לחזור לסיכום המנוי.</p>
                  )}
                </>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
};

export default BusinessCheckout;
