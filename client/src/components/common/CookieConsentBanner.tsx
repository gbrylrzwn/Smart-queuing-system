import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { readCookieConsent, setCookieConsent, type CookieConsent } from '../../utils/siteVisit';

export const CookieConsentBanner: React.FC = () => {
  const { user } = useAuth();
  const [visible, setVisible] = useState(() => readCookieConsent() == null);

  if (user?.role === 'SUPER_ADMIN' || !visible) return null;

  const choose = (value: CookieConsent) => {
    setCookieConsent(value);
    setVisible(false);
  };

  return (
    <div
      dir="rtl"
      role="dialog"
      aria-labelledby="cookie-consent-title"
      className="fixed inset-x-0 bottom-0 z-[80] border-t border-slate-200 bg-white/95 backdrop-blur-sm shadow-[0_-8px_30px_rgba(15,23,42,0.08)]"
    >
      <div className="max-w-7xl mx-auto px-4 py-3 sm:py-4 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-6">
        <div className="flex-1 min-w-0">
          <p id="cookie-consent-title" className="text-sm font-black text-slate-900">
            עוגיות באתר
          </p>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed">
            עוגיות הכרחיות שומרות על התחברות ועל תפקוד האתר. מדידת תנועת מבקרים, באמצעות מזהה אנונימי בלי שם או טלפון, מופעלת רק אם תבחרו לאשר הכול.{' '}
            <a href="/privacy" className="font-bold text-blue-700 underline underline-offset-2">
              מדיניות הפרטיות
            </a>
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => choose('essential')}
            className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-black text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            הכרחיות בלבד
          </button>
          <button
            type="button"
            onClick={() => choose('all')}
            className="px-3.5 py-2 rounded-xl bg-slate-900 text-xs font-black text-white hover:bg-slate-800 cursor-pointer"
          >
            אישור הכל
          </button>
        </div>
      </div>
    </div>
  );
};
