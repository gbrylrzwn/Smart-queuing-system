import React, { useEffect, useState } from 'react';
import axiosClient from '../../api/axiosClient';
import { showToast } from '../common/GlobalAlertModal';

type Props = {
  businessId: number;
  waitingRoom: boolean;
  kiosk: boolean;
  pin: string;
  onPinSaved: (pin: string) => void;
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

const openScreen = (url: string, windowName: string) => {
  const opened = window.open(url, windowName, 'popup=yes,width=1440,height=900');
  if (!opened) {
    showToast('הדפדפן חסם את החלון. אשרו חלונות קופצים או פתחו את הקישור ידנית.');
  }
};

const QueueScreenLaunch: React.FC<Props> = ({ businessId, waitingRoom, kiosk, pin, onPinSaved }) => {
  const [draft, setDraft] = useState(pin);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(pin);
  }, [pin]);

  if (!waitingRoom && !kiosk) return null;

  const origin = window.location.origin;
  const waitingUrl = `${origin}/waiting-room/${businessId}`;
  const kioskUrl = `${origin}/kiosk/${businessId}`;

  const savePin = async () => {
    if (!/^\d{4}$/.test(draft)) {
      showToast('קוד הגישה חייב להיות 4 ספרות.');
      return;
    }
    try {
      setSaving(true);
      const res = await axiosClient.put('/business/addons', { kioskDisplayPin: draft });
      const saved = String(res.data?.business?.kioskDisplayPin || draft);
      onPinSaved(saved);
      showToast('קוד הגישה נשמר.');
    } catch (err: any) {
      showToast(err.response?.data?.error || 'לא הצלחנו לשמור את קוד הגישה.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-emerald-100 bg-emerald-50/60 p-4 space-y-3">
      <div>
        <p className="text-sm font-black text-emerald-900">מסכי המתנה ועמדת כניסה</p>
        <p className="text-[11px] font-bold text-emerald-800/80 mt-0.5">
          פתחו את המסך בחלון נפרד מהמחשב שלכם, או הזינו את קוד 4 הספרות בכל טלוויזיה או טאבלט.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {waitingRoom && (
          <button
            type="button"
            onClick={() => openScreen(waitingUrl, 'smartqueue-waiting-room')}
            className="px-4 py-2 bg-emerald-600 text-white text-xs font-black rounded-xl cursor-pointer"
          >
            פתיחת מסך המתנה
          </button>
        )}
        {kiosk && (
          <button
            type="button"
            onClick={() => openScreen(kioskUrl, 'smartqueue-kiosk')}
            className="px-4 py-2 bg-slate-900 text-white text-xs font-black rounded-xl cursor-pointer"
          >
            פתיחת עמדת הכניסה
          </button>
        )}
      </div>
      <div className="grid sm:grid-cols-2 gap-2">
        {waitingRoom && (
          <div className="rounded-xl bg-white border border-emerald-100 p-3">
            <p className="text-[11px] font-black text-gray-500">קישור למסך ההמתנה</p>
            <p className="text-[11px] font-bold text-gray-800 break-all mt-1" dir="ltr">{waitingUrl}</p>
            <button
              type="button"
              onClick={async () => {
                try {
                  await copyText(waitingUrl);
                  showToast('קישור מסך ההמתנה הועתק.');
                } catch {
                  showToast('לא הצלחנו להעתיק את הקישור.');
                }
              }}
              className="mt-2 text-[11px] font-black text-emerald-700 cursor-pointer"
            >
              העתקת קישור
            </button>
          </div>
        )}
        {kiosk && (
          <div className="rounded-xl bg-white border border-emerald-100 p-3">
            <p className="text-[11px] font-black text-gray-500">קישור לעמדת הכניסה</p>
            <p className="text-[11px] font-bold text-gray-800 break-all mt-1" dir="ltr">{kioskUrl}</p>
            <button
              type="button"
              onClick={async () => {
                try {
                  await copyText(kioskUrl);
                  showToast('קישור עמדת הכניסה הועתק.');
                } catch {
                  showToast('לא הצלחנו להעתיק את הקישור.');
                }
              }}
              className="mt-2 text-[11px] font-black text-emerald-700 cursor-pointer"
            >
              העתקת קישור
            </button>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">
          <span className="block text-[11px] font-black text-gray-700 mb-1">קוד גישה בן 4 ספרות</span>
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value.replace(/\D/g, '').slice(0, 4))}
            inputMode="numeric"
            maxLength={4}
            dir="ltr"
            className="w-28 px-3 py-2 rounded-xl border border-emerald-200 bg-white text-lg font-black tracking-[0.3em] text-center"
          />
        </label>
        <button
          type="button"
          onClick={savePin}
          disabled={saving}
          className="px-4 py-2 bg-white border border-emerald-200 text-emerald-800 text-xs font-black rounded-xl cursor-pointer disabled:opacity-60"
        >
          {saving ? 'שומר...' : 'שמירת קוד'}
        </button>
      </div>
    </div>
  );
};

export default QueueScreenLaunch;
