import React, { useMemo, useState } from 'react';

type TourStep = { title: string; body: string };

const TOURS: Record<string, TourStep[]> = {
  ADMIN: [
    {
      title: 'ניהול עסקים',
      body: 'בטבלה רואים את העסקים הפעילים. עריכת פרטים נשמרת מיד ומופיעה בשורה בלי לרענן את כל המסך.',
    },
    {
      title: 'מנויים והשעיה',
      body: 'הפעלה, השעיה וחזרה לניסיון נכנסות לתוקף מיד. תעריף ומכסת הודעות נשמרים מתוך כרטיס העסק.',
    },
    {
      title: 'תמחור סליקה',
      body: 'במסך הגבייה קובעים את מחיר הסליקה העצמית ואת מחיר הסליקה המנוהלת. העסקים במסלול האוטומטי מתעדכנים לפי הבחירה.',
    },
    {
      title: 'דוחות ופניות',
      body: 'התרשימים נשענים על תשלומים ותזכורות שנשמרו במערכת. פניות מבעלי עסקים מסומנות כנקראו אחרי הטיפול.',
    },
  ],
  BUSINESS_OWNER: [
    {
      title: 'היומן',
      body: 'לוח הבקרה מציג את התורים לפי היום שנבחר, בלוח לועזי או בלוח עברי.',
    },
    {
      title: 'מנוי וסליקה',
      body: 'בעמוד המנוי רואים את המכסה ואת התעריף. חיבור סליקת Meshulam / Grow משלכם מעדכן את המחיר החודשי.',
    },
  ],
  STAFF: [
    {
      title: 'היומן האישי',
      body: 'כאן מופיעים רק התורים ששובצו אליך, יחד עם המשמרות וההפסקות שלך.',
    },
  ],
  CLIENT: [
    {
      title: 'קביעת תור',
      body: 'מחפשים עסק, בוחרים שירות ושעה פנויה, ועוקבים אחרי התור בעמוד התורים שלי.',
    },
  ],
};

const storageKey = (role: string) => `sq-onboarding-done-${role}`;

type OnboardingTourProps = {
  role?: string | null;
  autoOpen?: boolean;
};

const OnboardingTour: React.FC<OnboardingTourProps> = ({ role, autoOpen = true }) => {
  const normalized = role === 'SUPER_ADMIN' || role === 'ADMIN' ? 'ADMIN' : role || '';
  const steps = useMemo(() => TOURS[normalized] || [], [normalized]);
  const [open, setOpen] = useState(() => {
    if (!autoOpen || normalized === 'ADMIN' || !normalized || steps.length === 0) return false;
    try {
      return window.localStorage.getItem(storageKey(normalized)) !== '1';
    } catch {
      return false;
    }
  });
  const [index, setIndex] = useState(0);

  if (!normalized || steps.length === 0) return null;

  const finish = () => {
    try {
      window.localStorage.setItem(storageKey(normalized), '1');
    } catch {
      // ההדרכה פשוט נסגרת אם הדפדפן חוסם אחסון מקומי
    }
    setOpen(false);
    setIndex(0);
  };

  const step = steps[Math.min(index, steps.length - 1)];

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setIndex(0);
          setOpen(true);
        }}
        className="px-4 py-2.5 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-black rounded-xl transition-all cursor-pointer"
      >
        הדרכה
      </button>
      {open && step && (
        <div className="fixed inset-0 z-[70] bg-slate-900/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-4" dir="rtl">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-100 text-right space-y-4">
            <p className="text-[11px] font-black text-indigo-600">
              היכרות עם המערכת · {index + 1} מתוך {steps.length}
            </p>
            <h2 className="text-lg font-black text-slate-900">{step.title}</h2>
            <p className="text-sm text-slate-600 leading-relaxed">{step.body}</p>
            <div className="flex items-center justify-between gap-2 pt-1">
              <button type="button" onClick={finish} className="text-xs font-bold text-slate-400 cursor-pointer">
                דלג
              </button>
              <div className="flex items-center gap-2">
                {index > 0 && (
                  <button
                    type="button"
                    onClick={() => setIndex((current) => Math.max(0, current - 1))}
                    className="px-3 py-2 rounded-xl bg-slate-100 text-xs font-black text-slate-700 cursor-pointer"
                  >
                    הקודם
                  </button>
                )}
                {index < steps.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setIndex((current) => current + 1)}
                    className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black cursor-pointer"
                  >
                    הבא
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={finish}
                    className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-black cursor-pointer"
                  >
                    סיום
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default OnboardingTour;
