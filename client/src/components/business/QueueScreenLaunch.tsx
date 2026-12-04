import React, { useEffect, useRef, useState } from 'react';
import axiosClient from '../../api/axiosClient';
import { useAuth } from '../../context/AuthContext';
import { showToast } from '../common/GlobalAlertModal';

type Props = {
  businessId: number;
  waitingRoom: boolean;
  kiosk: boolean;
  pin: string;
  displayAccessEnabled: boolean;
  onPinSaved: (pin: string) => void;
  onAccessSaved: (enabled: boolean, pin?: string) => void;
};

const copyText = async (value: string) => {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }
  const area = document.createElement('textarea');
  area.value = value;
  area.setAttribute('readonly', 'true');
  area.style.position = 'fixed';
  area.style.left = '-9999px';
  document.body.appendChild(area);
  area.select();
  document.execCommand('copy');
  document.body.removeChild(area);
};

const randomPin = () => {
  const buffer = new Uint32Array(1);
  crypto.getRandomValues(buffer);
  return String(buffer[0] % 10000).padStart(4, '0');
};

type ScreenStatusRowProps = {
  title: string;
  addonLabel: string;
  addonActive: boolean;
  accessActive: boolean;
  url: string;
  loginUrl: string;
  businessId: number;
  pin: string;
};

const screenShareMessage = (title: string, url: string, loginUrl: string, businessId: number, pin: string) =>
  [
    `שם המסך: ${title}`,
    `קישור ישיר למסך: ${url}`,
    `קישור כניסה: ${loginUrl}`,
    `מזהה העסק: ${businessId}`,
    `קוד גישה: ${pin || 'לא הוגדר'}`,
  ].join('\n');

const isMobileDevice = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

const ScreenStatusRow: React.FC<ScreenStatusRowProps> = ({
  title,
  addonLabel,
  addonActive,
  accessActive,
  url,
  loginUrl,
  businessId,
  pin,
}) => {
  const live = addonActive && accessActive;
  const [shareOpen, setShareOpen] = useState(false);
  const shareRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!shareOpen) return;
    const onPointer = (event: MouseEvent) => {
      if (!shareRef.current?.contains(event.target as Node)) setShareOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShareOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [shareOpen]);

  const message = () => screenShareMessage(title, url, loginUrl, businessId, pin);

  const shareByWhatsApp = () => {
    const waLink = `https://wa.me/?text=${encodeURIComponent(message())}`;
    window.open(waLink, '_blank', 'noopener,noreferrer');
    setShareOpen(false);
  };

  const shareBySms = async () => {
    const text = message();
    try {
      await copyText(text);
      if (isMobileDevice()) {
        window.location.href = `sms:?body=${encodeURIComponent(text)}`;
      } else {
        showToast('פרטי המסך הועתקו ללוח. אפשר להדביק אותם במסרון.');
      }
    } catch {
      showToast('לא הצלחנו להעתיק את פרטי המסך.');
    }
    setShareOpen(false);
  };

  const shareByEmail = () => {
    const subject = `חיבור מסך: ${title}`;
    window.location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message())}`;
    setShareOpen(false);
  };

  const copyAccessDetails = async () => {
    try {
      await copyText(message());
      showToast('הקישור ופרטי ההתחברות הועתקו.');
    } catch {
      showToast('לא הצלחנו להעתיק את הקישור ופרטי ההתחברות.');
    }
    setShareOpen(false);
  };

  return (
    <div className="rounded-xl bg-white border border-slate-200 p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-black text-slate-900">{title}</p>
        <span className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-black ${live ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
          {live ? 'פעיל' : 'לא פעיל'}
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <span className={`px-2 py-1 rounded-lg text-[10px] font-black ${addonActive ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-50 text-gray-500'}`}>
          {addonLabel}: {addonActive ? 'פעיל' : 'לא פעיל'}
        </span>
        <span className={`px-2 py-1 rounded-lg text-[10px] font-black ${accessActive ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-50 text-gray-500'}`}>
          גישה חיצונית: {accessActive ? 'פעילה' : 'לא פעילה'}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        <div className={`relative ${shareOpen ? 'z-30' : ''}`} ref={shareRef}>
          <button
            type="button"
            onClick={() => setShareOpen((open) => !open)}
            aria-expanded={shareOpen}
            aria-haspopup="menu"
            className="px-3 py-1.5 bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-black rounded-xl hover:bg-emerald-100 transition-all cursor-pointer"
          >
            שתף מסך
          </button>
          {shareOpen && (
            <div className="absolute right-0 top-full mt-2 z-40 w-64 bg-white border border-gray-100 rounded-2xl shadow-xl p-1.5 space-y-1 text-right" role="menu">
              <button type="button" onClick={shareByWhatsApp} className="w-full px-3 py-2 rounded-xl text-xs font-black text-emerald-700 bg-emerald-50 hover:bg-emerald-100 cursor-pointer">וואטסאפ</button>
              <button type="button" onClick={shareBySms} className="w-full px-3 py-2 rounded-xl text-xs font-black text-sky-700 bg-sky-50 hover:bg-sky-100 cursor-pointer">מסרון (SMS)</button>
              <button type="button" onClick={shareByEmail} className="w-full px-3 py-2 rounded-xl text-xs font-black text-blue-700 bg-blue-50 hover:bg-blue-100 cursor-pointer">אימייל</button>
              <button type="button" onClick={copyAccessDetails} className="w-full px-3 py-2 rounded-xl text-xs font-black text-slate-700 bg-slate-50 hover:bg-slate-100 cursor-pointer">העתק קישור ופרטי התחברות</button>
            </div>
          )}
        </div>
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="px-3 py-1.5 bg-slate-900 text-white text-[11px] font-black rounded-xl"
        >
          פתיחת מסך
        </a>
      </div>
    </div>
  );
};

const QueueScreenLaunch: React.FC<Props> = ({
  businessId,
  waitingRoom,
  kiosk,
  pin,
  displayAccessEnabled,
  onPinSaved,
  onAccessSaved,
}) => {
  const { user } = useAuth();
  const [draft, setDraft] = useState(pin);
  const [showPin, setShowPin] = useState(false);
  const [editing, setEditing] = useState(false);
  const [savingPin, setSavingPin] = useState(false);
  const [savingAccess, setSavingAccess] = useState(false);

  useEffect(() => {
    setDraft(pin);
  }, [pin]);

  if (user?.role !== 'BUSINESS_OWNER' || (!waitingRoom && !kiosk)) return null;

  const loginUrl = `${window.location.origin}/display-login`;

  const savePin = async (nextPin: string) => {
    if (!/^\d{4}$/.test(nextPin)) {
      showToast('קוד הגישה חייב להיות 4 ספרות.');
      return;
    }
    try {
      setSavingPin(true);
      const res = await axiosClient.put('/business/addons', { kioskDisplayPin: nextPin });
      const saved = String(res.data?.business?.kioskDisplayPin || nextPin);
      onPinSaved(saved);
      setDraft(saved);
      setEditing(false);
      showToast('קוד הגישה נשמר. מסכים שכבר היו מחוברים יתנתקו.');
    } catch (err: any) {
      showToast(err.response?.data?.error || 'לא הצלחנו לשמור את קוד הגישה.');
    } finally {
      setSavingPin(false);
    }
  };

  const toggleAccess = async () => {
    const next = !displayAccessEnabled;
    try {
      setSavingAccess(true);
      const res = await axiosClient.put('/business/addons', { displayAccessEnabled: next });
      const saved = res.data?.business;
      onAccessSaved(Boolean(saved?.displayAccessEnabled), saved?.kioskDisplayPin || undefined);
      showToast(next ? 'הגישה למסכים החיצוניים הופעלה.' : 'המסכים החיצוניים נותקו.');
    } catch (err: any) {
      showToast(err.response?.data?.error || 'לא הצלחנו לעדכן את גישת המסכים.');
    } finally {
      setSavingAccess(false);
    }
  };

  const shareAccess = async () => {
    const text = `חיבור מסכי העסק\nקישור: ${loginUrl}\nמזהה העסק: ${businessId}\nקוד גישה: ${pin || draft}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'חיבור מסכי עסק', text, url: loginUrl });
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }
    try {
      await copyText(text);
      showToast('הקישור והקוד הועתקו.');
    } catch {
      showToast('לא הצלחנו לשתף את הקישור והקוד.');
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
      <div>
        <p className="text-sm font-black text-slate-900">חיבור מסכי עסק חיצוניים (טלוויזיה / טאבלט)</p>
        <p className="text-[11px] font-bold text-slate-500 mt-0.5">
          הקישור לא מופיע בתפריט הלקוחות. כשהמתג כבוי, אף מסך חיצוני לא יכול להתחבר או להישאר מחובר.
        </p>
      </div>

      <div className="space-y-2">
        <ScreenStatusRow
          title="מסך אולם המתנה (טלוויזיה)"
          addonLabel="תוסף אולם המתנה"
          addonActive={waitingRoom}
          accessActive={displayAccessEnabled}
          url={`${window.location.origin}/waiting-room/${businessId}`}
          loginUrl={loginUrl}
          businessId={businessId}
          pin={pin || draft}
        />
        <ScreenStatusRow
          title="עמדת שירות בכניסה (קיוסק)"
          addonLabel="תוסף עמדת כניסה"
          addonActive={kiosk}
          accessActive={displayAccessEnabled}
          url={`${window.location.origin}/kiosk/${businessId}`}
          loginUrl={loginUrl}
          businessId={businessId}
          pin={pin || draft}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white border border-slate-200 px-3 py-2.5">
        <span className="text-xs font-black text-slate-800">אפשר גישה למסכים חיצוניים</span>
        <button
          type="button"
          onClick={toggleAccess}
          disabled={savingAccess}
          className={`px-4 py-2 rounded-xl text-xs font-black cursor-pointer disabled:opacity-60 ${displayAccessEnabled ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-700'}`}
        >
          {savingAccess ? 'מעדכן...' : displayAccessEnabled ? 'פעיל' : 'כבוי'}
        </button>
      </div>

      <div className="grid sm:grid-cols-2 gap-2">
        <div className="rounded-xl bg-white border border-slate-200 p-3">
          <p className="text-[11px] font-black text-gray-500">מזהה העסק</p>
          <p className="text-sm font-black text-gray-900 mt-1" dir="ltr">{businessId}</p>
        </div>
        <div className="rounded-xl bg-white border border-slate-200 p-3">
          <p className="text-[11px] font-black text-gray-500">קישור כניסה למסכים</p>
          <p className="text-[11px] font-bold text-gray-800 break-all mt-1" dir="ltr">{loginUrl}</p>
          <button
            type="button"
            onClick={async () => {
              try {
                await copyText(loginUrl);
                showToast('קישור הכניסה הועתק.');
              } catch {
                showToast('לא הצלחנו להעתיק את הקישור.');
              }
            }}
            className="mt-2 text-[11px] font-black text-emerald-700 cursor-pointer"
          >
            העתקת קישור
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <label className="block">
          <span className="block text-[11px] font-black text-gray-700 mb-1">קוד גישה</span>
          <span className="flex items-center gap-1">
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value.replace(/\D/g, '').slice(0, 4))}
              readOnly={!editing}
              type={showPin ? 'text' : 'password'}
              inputMode="numeric"
              maxLength={4}
              autoComplete="off"
              dir="ltr"
              className="w-28 px-3 py-2 rounded-xl border border-slate-200 bg-white text-lg font-black tracking-[0.3em] text-center"
            />
            <button
              type="button"
              onClick={() => setShowPin((current) => !current)}
              className="px-2 py-2 text-[11px] font-black text-slate-600 cursor-pointer"
            >
              {showPin ? 'הסתר' : 'הצג'}
            </button>
          </span>
        </label>
        <button
          type="button"
          onClick={async () => {
            try {
              await copyText(editing ? draft : pin);
              showToast('קוד הגישה הועתק.');
            } catch {
              showToast('לא הצלחנו להעתיק את הקוד.');
            }
          }}
          className="px-3 py-2 bg-white border border-slate-200 text-slate-700 text-xs font-black rounded-xl cursor-pointer"
        >
          העתקה
        </button>
        {editing ? (
          <button
            type="button"
            onClick={() => savePin(draft)}
            disabled={savingPin}
            className="px-3 py-2 bg-slate-900 text-white text-xs font-black rounded-xl cursor-pointer disabled:opacity-60"
          >
            {savingPin ? 'שומר...' : 'שמירה'}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="px-3 py-2 bg-white border border-slate-200 text-slate-800 text-xs font-black rounded-xl cursor-pointer"
          >
            עריכה
          </button>
        )}
        <button
          type="button"
          onClick={() => savePin(randomPin())}
          disabled={savingPin}
          className="px-3 py-2 bg-white border border-slate-200 text-slate-800 text-xs font-black rounded-xl cursor-pointer disabled:opacity-60"
        >
          קוד חדש
        </button>
      </div>

      <button
        type="button"
        onClick={shareAccess}
        className="px-4 py-2 bg-emerald-600 text-white text-xs font-black rounded-xl cursor-pointer"
      >
        שתף קישור וקוד אליי
      </button>
    </div>
  );
};

export default QueueScreenLaunch;
