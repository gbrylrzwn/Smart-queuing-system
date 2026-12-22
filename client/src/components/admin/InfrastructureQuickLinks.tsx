import React, { useEffect, useState } from 'react';
import { showToast } from '../common/GlobalAlertModal';

export const TWILIO_BILLING_URL = 'https://console.twilio.com/us1/billing';

const STORAGE_KEY = 'smartqueue.admin.infrastructureQuickLinks';
const MAX_CUSTOM_LINKS = 30;
const MAX_LABEL_LENGTH = 80;

type PortalCard = {
  id: string;
  title: string;
  description: string;
  href: string;
  action: string;
};

type CustomLink = {
  id: string;
  label: string;
  url: string;
};

const PORTALS: PortalCard[] = [
  { id: 'twilio', title: 'Twilio', description: 'ספק SMS. כאן טוענים יתרה לחשבון ההודעות.', href: TWILIO_BILLING_URL, action: 'כניסה' },
  { id: 'grow', title: 'Meshulam / Grow', description: 'מסוף הסליקה והחשבוניות של הפלטפורמה.', href: 'https://meshulam.co.il/business/login', action: 'כניסה' },
  { id: 'google-cloud', title: 'Google Cloud Console', description: 'יומן גוגל, אימות ומפתחות API.', href: 'https://console.cloud.google.com/', action: 'כניסה' },
  { id: 'search-console', title: 'Google Search Console', description: 'הופעה בחיפוש ומעקב אחר האתר.', href: 'https://search.google.com/search-console', action: 'כניסה' },
  { id: 'vercel', title: 'Vercel', description: 'פריסת ממשק האתר.', href: 'https://vercel.com/dashboard', action: 'כניסה' },
  { id: 'render', title: 'Render', description: 'פריסת השרת ומסד הנתונים.', href: 'https://dashboard.render.com/', action: 'כניסה' },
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
    <section id="infrastructure-links" className="space-y-5 scroll-mt-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {PORTALS.map((portal) => (
          <article key={portal.id} className="bg-white rounded-3xl border border-gray-100 shadow-xs p-5 flex flex-col gap-3 min-h-[168px]">
            <div className="w-10 h-10 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                <path strokeLinecap="round" strokeLinejoin="round" d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
              </svg>
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-black text-gray-900">{portal.title}</h2>
              <p className="text-xs text-gray-500 mt-1 leading-relaxed">{portal.description}</p>
            </div>
            <ExternalLink
              href={portal.href}
              className="inline-flex items-center justify-center gap-1.5 w-auto self-start min-h-9 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black"
            >
              <span>{portal.action}</span>
              <span aria-hidden="true">↗</span>
            </ExternalLink>
          </article>
        ))}
      </div>

      <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-xs space-y-4">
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
