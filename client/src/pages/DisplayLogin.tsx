import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import axiosClient from '../api/axiosClient';

type ScreenChoice = 'waiting-room' | 'kiosk';

const accessKey = (businessId: number | string) => `sq-display-access:${businessId}`;

const DisplayLogin: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [identifier, setIdentifier] = useState(searchParams.get('businessId') || '');
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState<ScreenChoice | null>(null);

  const connect = async (screen: ScreenChoice) => {
    if (submitting) return;
    if (!identifier.trim()) {
      setError('הזינו קישור או מזהה עסק.');
      return;
    }
    if (!/^\d{4}$/.test(pin)) {
      setError('קוד הגישה חייב להיות 4 ספרות.');
      return;
    }
    try {
      setSubmitting(screen);
      setError('');
      const res = await axiosClient.post('/queue/display-login', {
        identifier: identifier.trim(),
        pin,
        screen,
      });
      const businessId = Number(res.data?.businessId);
      const accessToken = String(res.data?.accessToken || '');
      if (!businessId || !accessToken) {
        setError('לא הצלחנו לפתוח את המסך.');
        return;
      }
      sessionStorage.setItem(accessKey(businessId), accessToken);
      navigate(screen === 'kiosk' ? `/kiosk/${businessId}` : `/waiting-room/${businessId}`, { replace: true });
    } catch (err: any) {
      setError(err.response?.data?.error || 'לא הצלחנו לחבר את המסך.');
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-white font-sans flex items-center justify-center p-6" dir="rtl">
      <div className="w-full max-w-md space-y-5">
        <div className="text-center">
          <p className="text-sm font-bold text-emerald-300">מסך חיצוני</p>
          <h1 className="text-3xl font-black mt-1">חיבור טלוויזיה או טאבלט</h1>
          <p className="text-sm font-bold text-slate-400 mt-2">הזינו את מזהה העסק ואת קוד הגישה שקיבלתם מבעל העסק</p>
        </div>

        <label className="block">
          <span className="block text-xs font-black text-slate-300 mb-1">קישור / מזהה העסק</span>
          <input
            value={identifier}
            onChange={(event) => setIdentifier(event.target.value)}
            autoComplete="off"
            dir="ltr"
            placeholder="לדוגמה 12"
            className="w-full px-4 py-3 rounded-2xl bg-slate-900 border border-slate-700 text-white font-bold"
          />
        </label>

        <label className="block">
          <span className="block text-xs font-black text-slate-300 mb-1">קוד גישה</span>
          <span className="flex items-center gap-2">
            <input
              value={pin}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 4))}
              type={showPin ? 'text' : 'password'}
              inputMode="numeric"
              maxLength={4}
              autoComplete="off"
              dir="ltr"
              className="flex-1 px-4 py-3 rounded-2xl bg-slate-900 border border-slate-700 text-white text-2xl font-black tracking-[0.35em] text-center"
            />
            <button
              type="button"
              onClick={() => setShowPin((current) => !current)}
              className="px-3 py-3 rounded-2xl bg-slate-800 text-xs font-black cursor-pointer"
            >
              {showPin ? 'הסתר' : 'הצג'}
            </button>
          </span>
        </label>

        {error && <p className="text-sm font-bold text-red-400 text-center">{error}</p>}

        <div className="grid gap-3">
          <button
            type="button"
            onClick={() => connect('waiting-room')}
            disabled={Boolean(submitting)}
            className="w-full py-4 rounded-2xl bg-emerald-500 text-slate-950 text-sm font-black cursor-pointer disabled:opacity-60"
          >
            {submitting === 'waiting-room' ? 'מתחבר...' : 'הפעל מסך אולם המתנה'}
          </button>
          <button
            type="button"
            onClick={() => connect('kiosk')}
            disabled={Boolean(submitting)}
            className="w-full py-4 rounded-2xl bg-white text-slate-950 text-sm font-black cursor-pointer disabled:opacity-60"
          >
            {submitting === 'kiosk' ? 'מתחבר...' : 'הפעל עמדת קיוסק בכניסה'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default DisplayLogin;
