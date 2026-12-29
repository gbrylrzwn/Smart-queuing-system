import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import Navbar from '../components/layout/Navbar';
import { showConfirm, showToast } from '../components/common/GlobalAlertModal';
import StarRating from '../components/common/StarRating';

const MyAppointments: React.FC = () => {
  const navigate = useNavigate();

  const [appointments, setAppointments] = useState<any[]>([]);
  const [waitlist, setWaitlist] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [appToCancel, setAppToCancel] = useState<any | null>(null);
  const [appToReview, setAppToReview] = useState<any | null>(null);
  const [reviewRating, setReviewRating] = useState<number>(0);
  const [reviewComment, setReviewComment] = useState<string>('');
  const [reviewSubmitting, setReviewSubmitting] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'active' | 'history'>('active');

  const fetchMyAppointments = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      if (!silent) setError(null);
      const response = await axiosClient.get('/appointments/my-orders');
      setAppointments(response.data.appointments || []);
      setWaitlist(response.data.waitlist || []);
    } catch (err: any) {
      if (!silent) setError('נכשלנו בטעינת רשימת התורים שלך. אנא נסה שנית.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchMyAppointments(false);
    const timerId = window.setInterval(() => {
      fetchMyAppointments(true);
    }, 20000);
    return () => window.clearInterval(timerId);
  }, []);

  useEffect(() => {
    const timerId = window.setInterval(async () => {
      try {
        const res = await axiosClient.get('/appointments/my-live');
        const updates = res.data?.updates || [];
        setAppointments((prev) => prev.map((app) => {
          const hit = updates.find((item: any) => item.id === app.id);
          if (!hit) return app;
          return {
            ...app,
            calledAt: hit.calledAt,
            queueTicketNumber: hit.queueTicketNumber,
            business: { ...app.business, hasWaitingRoomAddon: hit.hasWaitingRoomAddon },
          };
        }));
      } catch {
        // רענון שקט של קריאה לתור
      }
    }, 3000);
    return () => window.clearInterval(timerId);
  }, []);

  const handleCancelConfirm = async () => {
    if (!appToCancel) return;
    try {
      setActionLoading(true);
      await axiosClient.put(`/appointments/${appToCancel.id}/cancel`);
      setAppointments((prev) => prev.filter((item) => item.id !== appToCancel.id));
      setAppToCancel(null);
      showToast('התור בוטל בהצלחה והמשבצת שוחררה במערכת.');
    } catch (err: any) {
      showToast(err.response?.data?.error || 'נכשלנו בביטול התור.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteCard = (appointmentId: number) => {
    setAppointments((prev) => prev.filter((item) => item.id !== appointmentId));
  };

  const openReviewModal = (appointment: any) => {
    setAppToReview(appointment);
    setReviewRating(0);
    setReviewComment('');
  };

  const closeReviewModal = () => {
    if (reviewSubmitting) return;
    setAppToReview(null);
    setReviewRating(0);
    setReviewComment('');
  };

  const handleSubmitReview = async () => {
    if (!appToReview) return;
    if (reviewRating < 1 || reviewRating > 5) {
      showToast('יש לבחור דירוג בין 1 ל-5 כוכבים.');
      return;
    }

    try {
      setReviewSubmitting(true);
      const response = await axiosClient.post('/reviews', {
        appointmentId: appToReview.id,
        rating: reviewRating,
        comment: reviewComment.trim() || undefined,
      });
      const savedReview = response.data?.review || { rating: reviewRating, comment: reviewComment.trim() || null };
      setAppointments((prev) => prev.map((item) => (
        item.id === appToReview.id ? { ...item, review: savedReview } : item
      )));
      setAppToReview(null);
      setReviewRating(0);
      setReviewComment('');
      showToast('תודה! הדירוג שלך נשמר בהצלחה.');
    } catch (err: any) {
      showToast(err.response?.data?.error || 'לא הצלחנו לשמור את הדירוג.');
    } finally {
      setReviewSubmitting(false);
    }
  };

  const handleClearHistory = async () => {
    const ok = await showConfirm({
      title: 'ניקוי היסטוריית תורים',
      message: 'למחוק את כל התורים שעברו, התורים שבוטלו ואת ההתראות שפג תוקפן? תורים פעילים יישארו.',
      confirmText: 'מחק היסטוריה',
      cancelText: 'ביטול',
      isDanger: true,
    });
    if (!ok) return;

    try {
      setActionLoading(true);
      await axiosClient.delete('/appointments/my-history');
      setAppointments((prev) => prev.filter((item) => !isHistoryAppointment(item)));
      showToast('היסטוריית התורים נמחקה בהצלחה.');
    } catch (err: any) {
      showToast(err.response?.data?.error || 'לא הצלחנו לנקות את היסטוריית התורים.');
    } finally {
      setActionLoading(false);
    }
  };

  const isAppointmentExpired = (app: any) => {
    const end = new Date(app.date);
    const [endH, endM] = (app.endTime || '23:59').split(':').map(Number);
    end.setHours(endH, endM, 0, 0);
    return end.getTime() <= Date.now();
  };

  const isHistoryAppointment = (app: any) =>
    app.status === 'CANCELED' || app.status === 'PAID' || isAppointmentExpired(app);

  const visibleAppointments = appointments
    .filter((app) => (activeTab === 'history' ? isHistoryAppointment(app) : !isHistoryAppointment(app)))
    .sort((a, b) => {
      const aTime = new Date(a.date).getTime();
      const bTime = new Date(b.date).getTime();
      if (aTime !== bTime) return activeTab === 'history' ? bTime - aTime : aTime - bTime;
      const aStart = String(a.startTime || '');
      const bStart = String(b.startTime || '');
      return activeTab === 'history' ? bStart.localeCompare(aStart) : aStart.localeCompare(bStart);
    });

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col font-sans relative" dir="rtl">
      <Navbar />

      <main className="flex-1 max-w-md w-full mx-auto px-4 py-8 flex flex-col items-center relative">
        <button
          onClick={() => navigate('/')}
          className="absolute top-6 left-4 w-10 h-10 bg-white rounded-full flex items-center justify-center text-gray-800 shadow-md border border-gray-100 hover:bg-gray-50 active:scale-95 transition-all text-base font-black z-30 cursor-pointer"
          title="חזרה לדף הבית"
        >
          ➔
        </button>

        <div className="w-full text-right mb-5 pr-2" dir="rtl">
          <h2 className="text-xl font-black text-gray-900 text-right">התורים שלי</h2>
          <p className="text-xs text-gray-400 font-semibold mt-0.5 text-right">תורים פעילים והיסטוריית טיפולים</p>
        </div>

        <div className="w-full mb-5 grid grid-cols-2 gap-1 p-1 bg-white border border-gray-100 rounded-2xl shadow-sm" dir="rtl" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'active'}
            onClick={() => setActiveTab('active')}
            className={`py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer ${activeTab === 'active'
              ? 'bg-gray-900 text-white shadow-sm'
              : 'text-gray-500 hover:bg-gray-50'
              }`}
          >
            תורים פעילים
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            onClick={() => setActiveTab('history')}
            className={`py-2.5 rounded-xl text-xs font-black transition-all cursor-pointer ${activeTab === 'history'
              ? 'bg-gray-900 text-white shadow-sm'
              : 'text-gray-500 hover:bg-gray-50'
              }`}
          >
            היסטוריית תורים
          </button>
        </div>

        {activeTab === 'history' && (
          <button
            type="button"
            disabled={actionLoading}
            onClick={handleClearHistory}
            className="w-full mb-4 py-2.5 bg-white hover:bg-red-50 border border-red-100 text-red-600 text-xs font-black rounded-2xl shadow-sm transition-all active:scale-[0.99] cursor-pointer disabled:opacity-40"
          >
            נקה היסטוריית תורים
          </button>
        )}

        {error && <div className="mb-6 w-full p-4 bg-red-50 text-red-600 border border-red-100 rounded-2xl text-xs font-bold text-right" dir="rtl">{error}</div>}

        {loading ? (
          <div className="text-center py-12 text-xs font-bold text-gray-400 animate-pulse">טוען את התורים שלך...</div>
        ) : visibleAppointments.length === 0 && !(activeTab === 'active' && waitlist.length > 0) ? (
          <div className="text-center py-16 bg-white rounded-3xl border border-gray-100 shadow-sm p-8 w-full" dir="rtl">
            <span className="text-4xl block mb-3 text-center">{activeTab === 'history' ? '🗂️' : '📱'}</span>
            <h4 className="text-sm font-bold text-gray-700 text-center">
              {activeTab === 'history' ? 'אין עדיין היסטוריית תורים' : 'אין לך תורים עתידיים'}
            </h4>
            <p className="text-xs text-gray-400 max-w-xs mx-auto mt-1 leading-relaxed text-center">
              {activeTab === 'history'
                ? 'תורים שבוטלו, שולמו או שמועדם עבר יופיעו כאן.'
                : 'כל התורים שתזמין באפליקציה יופיעו וינוהלו ישירות מתוך מסך זה.'}
            </p>
          </div>
        ) : (
          <div className="space-y-4 w-full" dir="rtl">
            {activeTab === 'active' && waitlist.map((item) => (
              <div key={`wait-${item.id}`} className="bg-amber-50 rounded-2xl border border-amber-200 shadow-sm p-5 text-right w-full" dir="rtl">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h4 className="text-base font-black text-gray-900">{item.business?.name}</h4>
                    <p className="text-sm font-bold text-gray-600 mt-1">{item.service?.name}</p>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg text-sm font-black bg-amber-500 text-white">ברשימת המתנה</span>
                </div>
                <p className="text-xs font-bold text-gray-700 mt-3">
                  תאריך: {new Date(item.date).toLocaleDateString('he-IL')}
                </p>
                <p className="text-[11px] text-amber-800 mt-2 leading-relaxed">
                  אם יתפנה מקום ביום זה, התור יישמר אוטומטית ותישלח אליך הודעה. אם היום יעבור בלי מקום פנוי, נעדכן אותך והרשומה תרד מהרשימה.
                </p>
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    disabled={actionLoading}
                    onClick={async () => {
                      try {
                        setActionLoading(true);
                        await axiosClient.delete(`/appointments/waitlist/${item.id}`);
                        setWaitlist((prev) => prev.filter((entry) => entry.id !== item.id));
                        showToast('ההמתנה בוטלה.');
                      } catch (err: any) {
                        showToast(err.response?.data?.error || 'לא הצלחנו לבטל את ההמתנה.');
                      } finally {
                        setActionLoading(false);
                      }
                    }}
                    className="px-3 py-1.5 bg-white hover:bg-amber-100 border border-amber-200 text-amber-800 text-[10px] font-black rounded-xl cursor-pointer disabled:opacity-40"
                  >
                    בטל המתנה
                  </button>
                </div>
              </div>
            ))}
            {visibleAppointments.map((app) => {
              const appDate = new Date(app.date).toLocaleDateString('he-IL');
              const isCanceled = app.status === 'CANCELED';
              const isHistory = isHistoryAppointment(app);
              const showTicket = Boolean(app.business?.hasWaitingRoomAddon && app.queueTicketNumber);
              const showCalled = Boolean(app.business?.hasWaitingRoomAddon && app.calledAt && !isHistory);
              return (
                <div
                  key={app.id}
                  className={`bg-white rounded-2xl border border-gray-100 shadow-sm p-5 relative transition-all flex flex-col justify-between text-right w-full ${isCanceled ? 'opacity-50 bg-gray-50/50' : 'hover:shadow-md'
                    }`}
                  dir="rtl"
                >
                  {showCalled && (
                    <div className="mb-3 rounded-xl bg-emerald-500 text-white px-3 py-2 text-xs font-black shadow-lg shadow-emerald-200">
                      נקראת לעמדה! מספר {app.queueTicketNumber || ''} — גשו לעמדת השירות
                    </div>
                  )}
                  <div className="flex items-start justify-between gap-4 w-full" dir="rtl">
                    <div className="flex-1 text-right">
                      <h4 className="text-sm font-black text-gray-900 text-right">
                        {app.staffName || 'גבריאל'} — {app.business?.name}
                      </h4>
                      <p className="text-xs font-bold text-gray-500 text-right mt-1">
                        {app.service?.name} ({app.service?.durationMinutes} דקות)
                      </p>
                    </div>
                    <div className="flex flex-col items-end flex-shrink-0 select-none">
                      {app.status === 'CONFIRMED' && (
                        <span className="px-2.5 py-1 rounded-lg text-[9px] font-black bg-blue-50 text-blue-600 border border-blue-100 shadow-2xs">📅 מאושר</span>
                      )}
                      {app.status === 'PENDING' && (
                        <span className="px-2.5 py-1 rounded-lg text-[9px] font-black bg-amber-50 text-amber-600 border border-amber-100 shadow-2xs animate-pulse">⏳ בקשה פתוחה</span>
                      )}
                      {app.status === 'CANCELED' && (
                        <span className="px-2.5 py-1 rounded-lg text-[9px] font-black bg-red-50 text-red-600 border border-red-100 shadow-2xs">❌ מבוטל</span>
                      )}
                      {app.status === 'PAID' && (
                        <span className="px-2.5 py-1 rounded-lg text-[9px] font-black bg-emerald-500 text-white shadow-3xs">💵 בוצע ושולם</span>
                      )}
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-gray-50/80 space-y-1.5 text-right w-full" dir="rtl">
                    <div className="flex items-center gap-2 text-xs font-semibold text-gray-600 text-right">
                      <span className="text-gray-400 w-16 text-right">תאריך:</span>
                      <span className="text-gray-800 text-right font-bold">{appDate}</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-gray-600 text-right">
                      <span className="text-gray-400 w-16 text-right">שעה:</span>
                      <span className="text-cyan-600 text-right font-black">{app.startTime || app.time}</span>
                    </div>
                    {showTicket && (
                      <div className="flex items-center gap-2 text-xs font-semibold text-gray-600 text-right">
                        <span className="text-gray-400 w-16 text-right">מספר:</span>
                        <span className="text-emerald-700 text-right font-black">{app.queueTicketNumber}</span>
                      </div>
                    )}
                    <div className="flex items-center gap-2 text-xs font-semibold text-gray-600 text-right">
                      <span className="text-gray-400 w-16 text-right">מטפל:</span>
                      <span className="text-gray-700 text-right">{app.staffName || 'גבריאל'}</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-gray-600 text-right">
                      <span className="text-gray-400 w-16 text-right">עלות:</span>
                      <span className="text-gray-900 text-right font-black">₪{app.service?.price}</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs font-semibold text-gray-600 text-right">
                      <span className="text-gray-400 w-16 text-right">כתובת:</span>
                      <div className="flex items-center gap-1.5">
                        <span className="text-gray-700 text-right truncate max-w-[150px]">{app.business?.address}</span>
                        {!isHistory && (

                          <button
                            type="button"
                            onClick={() => {
                              const address = [
                                app.business?.name,
                                app.business?.address
                              ].filter(Boolean).join(', ');

                              const hasCoordinates =
                                typeof app.business?.latitude === 'number' &&
                                typeof app.business?.longitude === 'number';

                              const query = hasCoordinates
                                ? `ll=${app.business.latitude},${app.business.longitude}`
                                : `q=${encodeURIComponent(address)}`;

                              const wazeUrl = `https://waze.com/ul?${query}&navigate=yes`;

                              window.open(
                                wazeUrl,
                                '_blank',
                                'noopener,noreferrer'
                              );
                            }}
                            className="inline-flex items-center justify-center gap-1 bg-sky-100 hover:bg-sky-200 text-sky-700 text-[10px] font-extrabold px-1.5 py-0.5 rounded-md transition-all active:scale-95 shadow-2xs cursor-pointer"
                          >
                            <svg
                              viewBox="0 0 24 24"
                              fill="currentColor"
                              className="w-3 h-3 shrink-0"
                              aria-hidden="true"
                            >
                              <path d="M12 2C6.8 2 2.6 5.9 2.6 10.7c0 2.3 1 4.4 2.6 5.9-.3.9-.9 1.7-1.7 2.2-.3.2-.4.6-.2.9.1.2.4.3.6.3 1.7 0 3.3-.6 4.6-1.6 1.1.4 2.3.6 3.5.6 5.2 0 9.4-3.9 9.4-8.7S17.2 2 12 2zm-2.8 7.5c.6 0 1 .4 1 1s-.4 1-1 1-1-.4-1-1 .4-1 1-1zm5.6 0c.6 0 1 .4 1 1s-.4 1-1 1-1-.4-1-1 .4-1 1-1zm-2.8 5.2c-1.8 0-3.3-1.1-3.9-2.6-.1-.3 0-.7.4-.8.3-.1.7 0 .8.4.4 1 1.4 1.7 2.7 1.7s2.3-.7 2.7-1.7c.1-.3.5-.5.8-.4.3.1.5.5.4.8-.6 1.5-2.1 2.6-3.9 2.6z" />
                            </svg>
                            ניווט בוויז
                          </button>

                        )}
                      </div>
                    </div>

                    {isHistory && (
                      <div className="mt-4 pt-2.5 border-t border-gray-100 flex items-center justify-between gap-2 w-full">
                        <div className="flex items-center">
                          {app.status === 'PAID' && app.review?.rating ? (
                            <div className="flex items-center gap-2">
                              <StarRating value={Number(app.review.rating)} size="sm" />
                              <span className="text-[10px] font-black text-amber-600">{Number(app.review.rating)} כוכבים</span>
                            </div>
                          ) : app.status === 'PAID' ? (
                            <button
                              type="button"
                              disabled={actionLoading || reviewSubmitting}
                              onClick={() => openReviewModal(app)}
                              className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 border border-amber-100 text-amber-700 text-[10px] font-black rounded-xl transition-all active:scale-95 cursor-pointer disabled:opacity-40"
                            >
                              דרג שירות
                            </button>
                          ) : null}
                        </div>
                        <button type="button" disabled={actionLoading} onClick={() => handleDeleteCard(app.id)} className="px-3 py-1.5 bg-red-50 hover:bg-red-100 border border-red-100 text-red-600 text-[10px] font-black rounded-xl transition-all active:scale-95 flex items-center gap-1 shadow-3xs cursor-pointer disabled:opacity-40">
                          🗑️ מחק כרטיס מהמסך
                        </button>
                      </div>
                    )}

                    {!isHistory && app.status !== 'PENDING' && (
                      <div className="mt-4 pt-2.5 border-t border-gray-100 flex items-center justify-end gap-2 w-full">
                        <button type="button" disabled={actionLoading} onClick={() => setAppToCancel(app)} className="px-3 py-1.5 bg-gray-50 hover:bg-gray-100 border border-gray-200 text-gray-600 text-[10px] font-bold rounded-xl transition-all active:scale-95 cursor-pointer disabled:opacity-40">
                          ❌ ביטול תור
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {appToCancel && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50 animate-fade-in" dir="rtl">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full border border-gray-100 shadow-xl text-right">
            <h3 className="text-sm font-black text-gray-900">בטוח שברצונך לבטל?</h3>
            <p className="text-xs text-gray-400 mt-1">המשבצת תתפנה ולקוחות אחרים יוכלו לשריין אותה.</p>
            <div className="mt-5 flex gap-3 justify-end">
              <button onClick={() => setAppToCancel(null)} className="px-4 py-2 text-xs font-bold text-gray-500 hover:bg-gray-50 rounded-xl">הישאר</button>
              <button onClick={handleCancelConfirm} disabled={actionLoading} className="px-4 py-2 text-xs font-black text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-md disabled:opacity-50">כן, בטל תור</button>
            </div>
          </div>
        </div>
      )}

      {appToReview && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50 animate-fade-in" dir="rtl">
          <div className="bg-white rounded-3xl p-6 max-w-sm w-full border border-gray-100 shadow-xl text-right">
            <h3 className="text-sm font-black text-gray-900">דרג שירות</h3>
            <p className="text-xs text-gray-400 mt-1">
              {appToReview.business?.name} · {appToReview.service?.name}
            </p>
            <div className="mt-5">
              <StarRating value={reviewRating} onChange={setReviewRating} />
              <p className="text-[11px] text-gray-400 font-semibold text-center mt-2">
                {reviewRating > 0 ? `${reviewRating} מתוך 5 כוכבים` : 'בחרו בין כוכב אחד לחמישה'}
              </p>
            </div>
            <label className="block mt-4 text-right">
              <span className="text-[11px] font-bold text-gray-500">הערה (אופציונלי)</span>
              <textarea
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value.slice(0, 500))}
                rows={3}
                placeholder="ספרו בקצרה איך היה השירות..."
                className="mt-1.5 w-full px-3 py-2 border border-gray-200 rounded-xl text-xs font-medium text-gray-800 text-right focus:outline-none focus:ring-2 focus:ring-amber-300 resize-none"
              />
            </label>
            <div className="mt-5 flex gap-3 justify-end">
              <button type="button" onClick={closeReviewModal} disabled={reviewSubmitting} className="px-4 py-2 text-xs font-bold text-gray-500 hover:bg-gray-50 rounded-xl disabled:opacity-40">ביטול</button>
              <button type="button" onClick={handleSubmitReview} disabled={reviewSubmitting || reviewRating < 1} className="px-4 py-2 text-xs font-black text-white bg-gray-900 hover:bg-gray-800 rounded-xl shadow-md disabled:opacity-40">
                {reviewSubmitting ? 'שומר...' : 'שלח דירוג'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MyAppointments;
