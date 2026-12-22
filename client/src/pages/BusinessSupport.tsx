import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Headphones, Mail, MessageCircle, Phone, Send } from 'lucide-react';
import axiosClient from '../api/axiosClient';
import Navbar from '../components/layout/Navbar';
import { showToast } from '../components/common/GlobalAlertModal';
import { SupportImageButton, SupportImagePreview, SupportMessageImage } from '../components/support/SupportImageAttachment';

type SupportPhone = { label: string; display: string; international: string };
type SupportContact = {
  phone: string;
  email: string;
  name: string;
  supportEmail?: string | null;
  phones?: SupportPhone[];
};

const statusLabel = (status?: string | null) => {
  if (status === 'RESOLVED') return 'טופל / נסגר';
  if (status === 'IN_PROGRESS') return 'בטיפול';
  if (status === 'AWAITING_BUSINESS') return 'ממתין לתגובת עסק';
  if (status === 'ARCHIVED') return 'ארכיון';
  if (status === 'OPEN') return 'חדש / לא נקרא';
  return 'אין פנייה פתוחה';
};

const statusBadgeClass = (status?: string | null) => {
  if (status === 'RESOLVED') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (status === 'IN_PROGRESS') return 'bg-blue-50 text-blue-700 border-blue-200';
  if (status === 'AWAITING_BUSINESS') return 'bg-amber-50 text-amber-800 border-amber-200';
  if (status === 'OPEN') return 'bg-indigo-50 text-indigo-700 border-indigo-200';
  return 'bg-slate-100 text-slate-600 border-slate-200';
};

const bubbleTime = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('he-IL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

const BusinessSupport: React.FC = () => {
  const navigate = useNavigate();
  const [businessName, setBusinessName] = useState('');
  const [message, setMessage] = useState('');
  const [pendingImage, setPendingImage] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [supportContact, setSupportContact] = useState<SupportContact | null>(null);
  const [supportMessages, setSupportMessages] = useState<any[]>([]);
  const [supportStatus, setSupportStatus] = useState<string | null>(null);
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  const applySupportPayload = (data: any) => {
    if (!data) return;
    if (data.contact) setSupportContact(data.contact);
    if (Array.isArray(data.messages)) setSupportMessages(data.messages);
    setSupportStatus(data.status || null);
  };

  useEffect(() => {
    axiosClient
      .get('/business/my-business')
      .then((res) => {
        setBusinessName(res.data?.business?.name || '');
      })
      .catch(() => undefined);
  }, []);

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
    const timer = window.setInterval(loadThread, 8000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [supportMessages.length]);

  const sendToAdmin = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (message.trim().length < 5 && !pendingImage) {
      showToast('כתבו פנייה קצרה או צרפו תמונה.');
      return;
    }
    try {
      setSending(true);
      const res = await axiosClient.post(
        '/business/contact-admin',
        { message: message.trim(), image: pendingImage },
        { timeout: 60000 }
      );
      applySupportPayload(res.data);
      setMessage('');
      setPendingImage(null);
      showToast('הפנייה נשלחה למנהל המערכת.');
    } catch (err: any) {
      showToast(err.response?.data?.error || 'לא הצלחנו לשלוח את הפנייה.');
    } finally {
      setSending(false);
    }
  };

  const outbound = message.trim() || `שלום, אני פונה בנוגע לעסק "${businessName || 'שלי'}".`;
  const supportEmail = supportContact?.supportEmail || supportContact?.email || '';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans" dir="rtl">
      <Navbar />

      <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-6 py-4 sm:py-6 flex flex-col min-h-0">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => navigate('/business-subscription?tab=support')}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-blue-600 cursor-pointer transition-colors"
          >
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            חזרה למנוי ולתמיכה
          </button>
          <span className={`px-3 py-1 rounded-full border text-[11px] font-black ${statusBadgeClass(supportStatus)}`}>
            {statusLabel(supportStatus)}
          </span>
        </div>

        <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[calc(100vh-11rem)]">
          {/* צד פרטי התקשרות וערוצים נוספים */}
          <aside className="lg:col-span-4 xl:col-span-3 bg-white rounded-3xl border border-slate-200/80 shadow-xs p-5 flex flex-col justify-between gap-5 h-fit lg:h-full">
            <div className="space-y-4">
              <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
                <div className="w-11 h-11 rounded-2xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <Headphones className="w-5 h-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h1 className="text-base font-black text-slate-900">תמיכת SmartQueue</h1>
                  <p className="text-xs text-slate-500 truncate">
                    {supportContact?.name || 'מנהל המערכת'}
                  </p>
                </div>
              </div>

              <div className="space-y-2.5 text-xs">
                <p className="text-[11px] font-black text-slate-400">פרטי התקשרות ישירים</p>
                {(supportContact?.phones || []).map((item) => (
                  <div key={item.label} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                    <span className="inline-flex items-center gap-1.5 font-bold text-slate-600">
                      <Phone className="w-3.5 h-3.5 text-blue-600" aria-hidden="true" />
                      {item.label}
                    </span>
                    <a href={`tel:+${item.international}`} className="font-black text-slate-900 hover:text-blue-600" dir="ltr">
                      {item.display}
                    </a>
                  </div>
                ))}
                {supportEmail && (
                  <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                    <span className="inline-flex items-center gap-1.5 font-bold text-slate-600 shrink-0">
                      <Mail className="w-3.5 h-3.5 text-sky-600" aria-hidden="true" />
                      אימייל
                    </span>
                    <a href={`mailto:${supportEmail}`} className="font-black text-slate-900 hover:text-sky-600 truncate" dir="ltr">
                      {supportEmail}
                    </a>
                  </div>
                )}
              </div>

              <div className="pt-2 space-y-2">
                <p className="text-[11px] font-black text-slate-400">ערוצים נוספים</p>
                <div className="flex flex-wrap gap-2">
                  {supportContact?.phone && (
                    <a
                      href={`https://wa.me/${supportContact.phone}?text=${encodeURIComponent(outbound)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      וואטסאפ
                    </a>
                  )}
                  {supportEmail && (
                    <a
                      href={`mailto:${supportEmail}?subject=${encodeURIComponent(`פנייה לתמיכה - ${businessName}`)}&body=${encodeURIComponent(outbound)}`}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold transition-colors"
                    >
                      <Mail className="w-3.5 h-3.5 text-sky-600" aria-hidden="true" />
                      אימייל
                    </a>
                  )}
                </div>
              </div>
            </div>

            <div className="rounded-2xl bg-blue-50/70 border border-blue-100 p-3.5 text-[11px] text-slate-600 leading-relaxed">
              כל ההתכתבות נשמרת בשרשור אחד מסודר, כולל צילומי מסך ותשובות מנהל המערכת.
            </div>
          </aside>

          {/* אזור הצ'אט הראשי הרחב */}
          <section className="lg:col-span-8 xl:col-span-9 bg-white rounded-3xl border border-slate-200/80 shadow-xs flex flex-col min-h-[70vh] lg:h-[calc(100vh-11rem)] overflow-hidden">
            <header className="px-6 py-4 border-b border-slate-100 bg-white flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0 text-right">
                <h2 className="text-base font-black text-slate-900">התכתבות באפליקציה</h2>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {businessName ? `עסק: ${businessName} • ` : ''}שיחה ישירה עם {supportContact?.name || 'מנהל המערכת'}
                </p>
              </div>
              <span className="text-[11px] font-bold text-slate-400 tabular-nums shrink-0">
                {supportMessages.length} הודעות
              </span>
            </header>

            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-3 bg-slate-50/70 custom-scrollbar">
              {supportMessages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center py-16 space-y-2">
                  <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
                    <Headphones className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <p className="text-sm font-black text-slate-700">אין עדיין הודעות בשרשור</p>
                  <p className="text-xs text-slate-400 max-w-sm">
                    כתבו כאן כל שאלה בנוגע למנוי, למכסות SMS או להגדרות העסק — ואפשר גם לצרף תמונה או צילום מסך.
                  </p>
                </div>
              ) : (
                supportMessages.map((item, index) => {
                  const day = new Date(item.createdAt).toLocaleDateString('he-IL');
                  const previousDay =
                    index > 0 ? new Date(supportMessages[index - 1].createdAt).toLocaleDateString('he-IL') : '';
                  const mine = !item.fromAdmin && !item.isAutoReply;
                  return (
                    <React.Fragment key={item.id}>
                      {day !== previousDay && (
                        <div className="flex items-center justify-center py-2">
                          <span className="px-3 py-1 rounded-full bg-white border border-slate-200/80 text-[10px] font-black text-slate-500 shadow-2xs">
                            {day}
                          </span>
                        </div>
                      )}
                      <div className={`flex ${mine ? 'justify-start' : 'justify-end'}`}>
                        <div
                          className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-4 py-3 text-xs sm:text-sm shadow-2xs ${
                            mine
                              ? 'bg-blue-600 text-white rounded-tr-md'
                              : item.isAutoReply
                                ? 'bg-violet-50 border border-violet-200/80 text-slate-800 rounded-tl-md'
                                : 'bg-white border border-slate-200/80 text-slate-800 rounded-tl-md'
                          }`}
                        >
                          <p className={`text-[11px] font-black mb-1 ${mine ? 'text-blue-100' : item.isAutoReply ? 'text-violet-700' : 'text-slate-900'}`}>
                            {item.isAutoReply
                              ? 'עוזר המערכת האוטומטי • מענה ראשוני'
                              : item.fromAdmin
                                ? 'מנהל המערכת'
                                : 'אתם'}
                          </p>
                          <SupportMessageImage src={item.imageUrl} />
                          {item.body ? (
                            <p className={`mt-1 whitespace-pre-line break-words leading-relaxed ${mine ? 'text-white' : 'text-slate-700'}`}>
                              {item.body}
                            </p>
                          ) : null}
                          <p
                            className={`text-[10px] mt-1.5 text-left tabular-nums ${mine ? 'text-blue-100/90' : 'text-slate-400'}`}
                            dir="ltr"
                          >
                            {bubbleTime(item.createdAt)}
                          </p>
                        </div>
                      </div>
                    </React.Fragment>
                  );
                })
              )}
              <div ref={threadEndRef} />
            </div>

            <form onSubmit={sendToAdmin} className="p-4 bg-white border-t border-slate-100 space-y-3 shrink-0">
              <SupportImagePreview preview={pendingImage} onClear={() => setPendingImage(null)} />
              <div className="flex items-end gap-2.5">
                <SupportImageButton disabled={sending} onPick={setPendingImage} />
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                      e.preventDefault();
                      sendToAdmin();
                    }
                  }}
                  maxLength={1000}
                  rows={2}
                  placeholder="כתבו הודעה למנהל המערכת... (Ctrl+Enter לשליחה מהירה)"
                  className="flex-1 px-4 py-2.5 border border-slate-200 rounded-2xl text-sm font-medium text-slate-800 bg-slate-50 focus:bg-white focus:outline-none focus:border-blue-500 resize-none"
                />
                <button
                  type="submit"
                  disabled={sending}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[42px] px-5 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-xs font-black rounded-2xl cursor-pointer shrink-0 shadow-xs transition-colors"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{sending ? 'שולח...' : 'שליחה'}</span>
                </button>
              </div>
            </form>
          </section>
        </div>
      </main>
    </div>
  );
};

export default BusinessSupport;
