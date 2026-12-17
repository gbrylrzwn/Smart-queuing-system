import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
    axiosClient.get('/business/my-business').then((res) => {
      setBusinessName(res.data?.business?.name || '');
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    let active = true;
    const loadThread = () => {
      axiosClient.get('/business/support-thread').then((res) => {
        if (active) applySupportPayload(res.data);
      }).catch(() => undefined);
    };
    loadThread();
    const timer = window.setInterval(loadThread, 8000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ block: 'nearest' });
  }, [supportMessages.length]);

  const sendToAdmin = async (event: React.FormEvent) => {
    event.preventDefault();
    if (message.trim().length < 5 && !pendingImage) {
      showToast('כתבו פנייה קצרה או צרפו תמונה.');
      return;
    }
    try {
      setSending(true);
      const res = await axiosClient.post('/business/contact-admin', { message: message.trim(), image: pendingImage }, { timeout: 60000 });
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

  return (
    <div className="min-h-screen bg-[#e7ddd4] flex flex-col font-sans" dir="rtl">
      <Navbar />
      <main className="flex-1 w-full max-w-3xl mx-auto px-3 sm:px-4 py-4 flex flex-col gap-3 min-h-0">
        <button
          type="button"
          onClick={() => navigate('/business-subscription')}
          className="text-xs font-black text-gray-600 hover:text-gray-900 cursor-pointer text-right"
        >
          חזרה למנוי ולערוצי התמיכה
        </button>

        <section className="bg-white rounded-3xl border border-gray-100 shadow-sm flex flex-col min-h-[70vh] overflow-hidden">
          <header className="px-4 py-3 border-b border-gray-100 bg-emerald-700 text-white">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 text-right">
                <h1 className="text-base font-black">צ'אט תמיכה</h1>
                <p className="text-[11px] text-emerald-50 mt-0.5">
                  {supportContact?.name || 'מנהל המערכת'} • {statusLabel(supportStatus)}
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-white/15 text-[11px] font-black shrink-0">
                {statusLabel(supportStatus)}
              </span>
            </div>
            {(supportContact?.phones?.length || supportContact?.supportEmail || supportContact?.email) && (
              <div className="mt-2 space-y-0.5 text-[11px] text-emerald-50">
                {(supportContact.phones || []).map((item) => (
                  <p key={item.label}>
                    {item.label}: <a href={`tel:+${item.international}`} className="underline" dir="ltr">{item.display}</a>
                  </p>
                ))}
                {(supportContact.supportEmail || supportContact.email) && (
                  <p>
                    אימייל לתמיכה:{' '}
                    <a href={`mailto:${supportContact.supportEmail || supportContact.email}`} className="underline" dir="ltr">
                      {supportContact.supportEmail || supportContact.email}
                    </a>
                  </p>
                )}
              </div>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {supportContact?.phone && (
                <a
                  href={`https://wa.me/${supportContact.phone}?text=${encodeURIComponent(outbound)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-xl bg-white text-emerald-800 text-[11px] font-black"
                >
                  וואטסאפ
                </a>
              )}
              <button
                type="button"
                onClick={async () => {
                  if (!supportContact?.phone) {
                    showToast('לא הוגדר מספר תמיכה.');
                    return;
                  }
                  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
                  if (!mobile) {
                    try {
                      await navigator.clipboard.writeText(`${supportContact.phone}\n${outbound}`);
                      showToast('המספר וההודעה הועתקו ללוח. אפשר להדביק אותם במסרון.');
                    } catch {
                      showToast(`מספר התמיכה: ${supportContact.phone}`);
                    }
                    return;
                  }
                  window.location.href = `sms:+${supportContact.phone}?body=${encodeURIComponent(outbound)}`;
                }}
                className="px-3 py-1.5 rounded-xl bg-emerald-900 text-white text-[11px] font-black cursor-pointer"
              >
                מסרון (SMS)
              </button>
              {(supportContact?.supportEmail || supportContact?.email) && (
                <a
                  href={`mailto:${supportContact.supportEmail || supportContact.email}?subject=${encodeURIComponent(`פנייה לתמיכה - ${businessName}`)}&body=${encodeURIComponent(outbound)}`}
                  className="px-3 py-1.5 rounded-xl bg-sky-600 text-white text-[11px] font-black"
                >
                  אימייל
                </a>
              )}
            </div>
          </header>

          <div className="flex-1 overflow-y-auto px-3 py-4 space-y-2 bg-[#efe7df]">
            {supportMessages.length === 0 ? (
              <p className="text-xs text-gray-500 font-bold text-center py-10">עדיין אין הודעות. כתבו כאן למנהל המערכת.</p>
            ) : supportMessages.map((item, index) => {
              const day = new Date(item.createdAt).toLocaleDateString('he-IL');
              const previousDay = index > 0 ? new Date(supportMessages[index - 1].createdAt).toLocaleDateString('he-IL') : '';
              const mine = !item.fromAdmin && !item.isAutoReply;
              return (
                <React.Fragment key={item.id}>
                  {day !== previousDay && (
                    <p className="text-center text-[10px] font-black text-gray-500 py-1">{day}</p>
                  )}
                  <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs shadow-sm ${mine ? 'mr-auto bg-emerald-100' : item.isAutoReply ? 'ml-auto bg-violet-50 border border-violet-100' : 'ml-auto bg-white'}`}>
                    <p className="font-black text-gray-900">
                      {item.isAutoReply ? 'עוזר המערכת האוטומטי • מענה ראשוני' : item.fromAdmin ? 'מנהל המערכת' : 'אתם'}
                    </p>
                    <SupportMessageImage src={item.imageUrl} />
                    {item.body ? <p className="text-gray-800 mt-1 whitespace-pre-line break-words leading-relaxed">{item.body}</p> : null}
                    <p className="text-[10px] text-gray-400 mt-1 text-left" dir="ltr">{bubbleTime(item.createdAt)}</p>
                  </div>
                </React.Fragment>
              );
            })}
            <div ref={threadEndRef} />
          </div>

          <form onSubmit={sendToAdmin} className="p-3 bg-white border-t border-gray-100 space-y-2">
            <SupportImagePreview preview={pendingImage} onClear={() => setPendingImage(null)} />
            <div className="flex items-end gap-2">
              <SupportImageButton disabled={sending} onPick={setPendingImage} />
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                maxLength={1000}
                rows={2}
                placeholder="כתבו למנהל המערכת..."
                className="flex-1 px-3 py-2 border border-gray-200 rounded-2xl text-sm font-semibold text-gray-800 bg-gray-50 focus:outline-none focus:border-emerald-600"
              />
              <button
                type="submit"
                disabled={sending}
                className="px-4 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:bg-gray-300 text-white text-xs font-black rounded-2xl cursor-pointer shrink-0"
              >
                {sending ? 'שולח...' : 'שליחה'}
              </button>
            </div>
          </form>
        </section>
      </main>
    </div>
  );
};

export default BusinessSupport;
