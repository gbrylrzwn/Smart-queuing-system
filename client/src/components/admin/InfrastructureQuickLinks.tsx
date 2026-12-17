import React, { useEffect, useState } from 'react';
import { showToast } from '../common/GlobalAlertModal';
import SmsProviderCards from './SmsProviderCards';

export const TWILIO_BILLING_URL = 'https://console.twilio.com/us1/billing';

const STORAGE_KEY = 'smartqueue.admin.infrastructureQuickLinks';
const MAX_CUSTOM_LINKS = 30;
const MAX_LABEL_LENGTH = 80;

type PortalAction = { label: string; href: string };

type EssentialPortal = {
  id: string;
  title: string;
  actions: PortalAction[];
};

type CustomLink = {
  id: string;
  label: string;
  url: string;
};

const ESSENTIAL_PORTALS: EssentialPortal[] = [
  {
    id: 'twilio',
    title: 'ספק הודעות SMS (Twilio Console — טעינת יתרה)',
    actions: [{ label: 'פתיחה', href: TWILIO_BILLING_URL }],
  },
  {
    id: 'grow',
    title: 'מסוף סליקה וחשבוניות (Meshulam / Grow)',
    actions: [{ label: 'פתיחה', href: 'https://meshulam.co.il/business/login' }],
  },
  {
    id: 'google-cloud',
    title: 'מסוף יומן גוגל ואימות (Google Cloud Console)',
    actions: [{ label: 'פתיחה', href: 'https://console.cloud.google.com/' }],
  },
  {
    id: 'search-console',
    title: 'מסוף חיפוש בגוגל (Google Search Console)',
    actions: [{ label: 'פתיחה', href: 'https://search.google.com/search-console' }],
  },
  {
    id: 'deploy',
    title: 'פריסת שרת ומסד נתונים (Vercel / Render)',
    actions: [
      { label: 'Vercel', href: 'https://vercel.com/dashboard' },
      { label: 'Render', href: 'https://dashboard.render.com/' },
    ],
  },
];

const isSafeHttpUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
};

const normalizeUrl = (raw: string) => {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return isSafeHttpUrl(withProtocol) ? withProtocol : '';
};

const loadCustomLinks = (): CustomLink[] => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item) => {
      if (!item || typeof item !== 'object') return [];
      const label = String((item as CustomLink).label || '').trim().slice(0, MAX_LABEL_LENGTH);
      const url = String((item as CustomLink).url || '').trim();
      const id = String((item as CustomLink).id || '').trim();
      if (!id || !label || !isSafeHttpUrl(url)) return [];
      return [{ id, label, url }];
    });
  } catch {
    return [];
  }
};

const saveCustomLinks = (links: CustomLink[]) => {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(links));
};

const ExternalLink: React.FC<{ href: string; className: string; children: React.ReactNode }> = ({ href, className, children }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
    {children}
  </a>
);

const InfrastructureQuickLinks: React.FC = () => {
  const [customLinks, setCustomLinks] = useState<CustomLink[]>(() => loadCustomLinks());
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (window.location.hash.replace('#', '') !== 'infrastructure-links') return;
    const node = document.getElementById('infrastructure-links');
    if (!node) return;
    window.requestAnimationFrame(() => node.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }, []);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY) setCustomLinks(loadCustomLinks());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const persist = (next: CustomLink[]) => {
    setCustomLinks(next);
    saveCustomLinks(next);
  };

  const handleAdd = (event: React.FormEvent) => {
    event.preventDefault();
    const nextLabel = label.trim().slice(0, MAX_LABEL_LENGTH);
    const nextUrl = normalizeUrl(url);
    if (!nextLabel) {
      setFormError('יש להזין שם לקישור.');
      return;
    }
    if (!nextUrl) {
      setFormError('יש להזין כתובת אתר תקינה (http או https).');
      return;
    }
    if (customLinks.some((item) => item.url === nextUrl)) {
      setFormError('הקישור הזה כבר שמור.');
      return;
    }
    if (customLinks.length >= MAX_CUSTOM_LINKS) {
      setFormError(`אפשר לשמור עד ${MAX_CUSTOM_LINKS} קישורים.`);
      return;
    }
    const next = [
      ...customLinks,
      { id: `link-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, label: nextLabel, url: nextUrl },
    ];
    persist(next);
    setLabel('');
    setUrl('');
    setFormError('');
    showToast('הקישור נשמר.');
  };

  const handleRemove = (id: string) => {
    persist(customLinks.filter((item) => item.id !== id));
    showToast('הקישור הוסר.');
  };

  return (
    <div className="space-y-5">
    <SmsProviderCards />
    <section id="infrastructure-links" className="bg-white p-6 rounded-3xl border border-gray-100 shadow-xs space-y-5 scroll-mt-6">
      <div>
        <span className="inline-flex px-3 py-1 bg-slate-100 text-slate-700 text-[11px] font-black rounded-full">
          פורטל תשתיות וניהול חיצוני
        </span>
        <h2 className="text-base font-black text-gray-900 mt-2">פורטל תשתיות וספקים</h2>
        <p className="text-xs text-gray-500 mt-1">
          כניסה בלחיצה אחת למסופי הניהול החיצוניים. כל קישור נפתח בחלון חדש.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {ESSENTIAL_PORTALS.map((portal) => (
          portal.actions.length === 1 ? (
            <ExternalLink
              key={portal.id}
              href={portal.actions[0].href}
              className="rounded-xl border border-slate-200 bg-white hover:bg-slate-100 p-4 flex items-start justify-between gap-3 transition-all duration-200"
            >
              <span className="text-xs font-black text-gray-900 leading-relaxed">{portal.title}</span>
              <span aria-hidden="true" className="text-slate-500 font-black shrink-0">↗</span>
            </ExternalLink>
          ) : (
            <div key={portal.id} className="rounded-2xl border border-gray-100 bg-gray-50 p-4 flex flex-col gap-3">
              <p className="text-xs font-black text-gray-900 leading-relaxed">{portal.title}</p>
              <div className="flex flex-wrap gap-2">
                {portal.actions.map((action) => (
                  <ExternalLink
                    key={action.href}
                    href={action.href}
                    className="inline-flex items-center gap-1.5 min-h-9 px-3.5 bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-black rounded-xl transition-all duration-200"
                  >
                    <span>{action.label}</span>
                    <span aria-hidden="true">↗</span>
                  </ExternalLink>
                ))}
              </div>
            </div>
          )
        ))}
      </div>

      <div className="border-t border-gray-100 pt-4 space-y-3">
        <div>
          <h3 className="text-sm font-black text-gray-900">קישורים מותאמים</h3>
          <p className="text-xs text-gray-500 mt-1">אפשר להצמיד כל פורטל חיצוני עתידי. הקישורים נשמרים בדפדפן של מנהל המערכת.</p>
        </div>

        {customLinks.length === 0 ? (
          <p className="text-xs font-bold text-gray-400">אין עדיין קישורים מותאמים.</p>
        ) : (
          <ul className="space-y-2">
            {customLinks.map((item) => (
              <li key={item.id} className="flex items-stretch gap-2">
                <ExternalLink
                  href={item.url}
                  className="flex-1 min-w-0 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 px-4 py-3 transition-all duration-200"
                >
                  <span className="block text-xs font-black text-gray-900">{item.label}</span>
                  <span dir="ltr" className="block text-[10px] font-bold text-slate-500 truncate text-left mt-1">{item.url}</span>
                </ExternalLink>
                <button
                  type="button"
                  onClick={() => handleRemove(item.id)}
                  className="px-3 bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-black rounded-2xl cursor-pointer shrink-0"
                >
                  הסר
                </button>
              </li>
            ))}
          </ul>
        )}

        <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block text-[11px] font-black text-gray-700">
            שם הקישור
            <input
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              maxLength={MAX_LABEL_LENGTH}
              placeholder="לדוגמה: מסוף דומיין"
              className="mt-1 w-full px-3 py-2.5 border border-gray-200 rounded-xl text-xs font-black text-gray-900"
            />
          </label>
          <label className="block text-[11px] font-black text-gray-700">
            כתובת האתר
            <input
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://"
              dir="ltr"
              className="mt-1 w-full px-3 py-2.5 border border-gray-200 rounded-xl text-xs font-bold text-gray-900 text-left"
            />
          </label>
          {formError && (
            <p className="sm:col-span-2 text-[11px] font-bold text-red-600">{formError}</p>
          )}
          <div className="sm:col-span-2 flex justify-start">
            <button
              type="submit"
              className="min-h-9 px-4 bg-blue-600 hover:bg-blue-700 text-white text-xs font-black rounded-xl transition-all duration-200 cursor-pointer"
            >
              הוסף קישור חדש
            </button>
          </div>
        </form>
      </div>
    </section>
    </div>
  );
};

export default InfrastructureQuickLinks;
