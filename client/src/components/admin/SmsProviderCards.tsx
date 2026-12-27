import React, { useEffect, useState } from 'react';
import axiosClient from '../../api/axiosClient';
import { showToast } from '../common/GlobalAlertModal';

const TWILIO_BILLING_URL = 'https://console.twilio.com/us1/billing';

const SmsProviderCards: React.FC = () => {
  const [smsBalance, setSmsBalance] = useState<any>(null);
  const [smsBalanceLoading, setSmsBalanceLoading] = useState(false);
  const [manualSmsPool, setManualSmsPool] = useState('0');
  const [savingSmsPool, setSavingSmsPool] = useState(false);
  const [demandAlerts, setDemandAlerts] = useState<any[]>([]);

  const refreshSmsBalance = async (quiet = false) => {
    try {
      setSmsBalanceLoading(true);
      const res = await axiosClient.get('/admin/sms-provider-balance');
      setSmsBalance(res.data || null);
      if (res.data?.manualSmsPool !== undefined && res.data?.manualSmsPool !== null) {
        setManualSmsPool(String(res.data.manualSmsPool));
      }
      const awaiting = Boolean(res.data?.awaitingKeys) || res.data?.configured === false;
      if (!quiet && res.data?.error && !awaiting) showToast(res.data.error);
    } catch (err: any) {
      setSmsBalance({ error: err.response?.data?.error || 'לא הצלחנו לקרוא את יתרת ספק ה-SMS.' });
      if (!quiet) showToast(err.response?.data?.error || 'רענון יתרת ספק ה-SMS נכשל.');
    } finally {
      setSmsBalanceLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    axiosClient.get('/admin/sms-provider-balance')
      .then((res) => {
        if (!active) return;
        setSmsBalance(res.data || null);
        if (res.data?.manualSmsPool !== undefined && res.data?.manualSmsPool !== null) {
          setManualSmsPool(String(res.data.manualSmsPool));
        }
      })
      .catch((err) => {
        if (!active) return;
        setSmsBalance({ error: err.response?.data?.error || 'לא הצלחנו לקרוא את יתרת ספק ה-SMS.' });
      });
    axiosClient.get('/admin/sms-demand-alerts')
      .then((res) => {
        if (active) setDemandAlerts(Array.isArray(res.data?.alerts) ? res.data.alerts : []);
      })
      .catch(() => {
        if (active) setDemandAlerts([]);
      });
    return () => {
      active = false;
    };
  }, []);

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

  const rawError = String(smsBalance?.error || '');
  const awaitingTwilio = Boolean(smsBalance?.awaitingKeys) || smsBalance?.configured === false || rawError.includes('TWILIO_ACCOUNT_SID');
  const visibleError = awaitingTwilio ? '' : rawError;

  return (
    <section className="bg-white p-6 rounded-3xl border border-gray-100 shadow-xs">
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
            className="h-10 px-4 inline-flex items-center bg-blue-600 hover:bg-blue-700 text-white text-xs font-black rounded-xl"
          >
            פתח את Twilio לטעינת יתרה
          </a>
          <button
            type="button"
            onClick={() => refreshSmsBalance(false)}
            disabled={smsBalanceLoading}
            className="h-10 px-4 bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:bg-slate-100 text-xs font-black rounded-xl cursor-pointer shrink-0"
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
      {demandAlerts.length > 0 && (
        <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-2">
          <p className="text-sm font-black text-amber-900">התראות ביקוש למלאי SMS</p>
          {demandAlerts.map((alert) => (
            <p key={alert.id} className="text-sm text-amber-800">
              {alert.businessName} ביקש {alert.requestedQty} הודעות, ובמאגר היו {alert.availableQty}. כדאי לרכוש חבילה נוספת.
            </p>
          ))}
        </div>
      )}
      <div className="mt-4 rounded-2xl border border-slate-100 bg-slate-50 p-4">
        <p className="text-sm font-black text-slate-800">מאגר הודעות SMS של הפלטפורמה</p>
        <p className="text-sm text-slate-500 mt-1">אפשר לעדכן כאן חבילות SMS שנרכשו, גם לפני חיבור מפתחות Twilio.</p>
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
            className="h-10 px-4 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-xs font-black rounded-xl cursor-pointer"
          >
            {savingSmsPool ? 'שומר...' : 'שמירת מאגר'}
          </button>
        </div>
      </div>
    </section>
  );
};

export default SmsProviderCards;
