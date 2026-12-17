import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { http } from '../../api/http';
import { isAppointmentNoticeExpired, NoticeSchedule } from '../../utils/notificationExpiry';

const chimedNotificationIds = new Set<number>();
let reminderChimePrimedForUserId: number | null = null;
let reminderChimePlaying = false;

function playReminderChimeOnce(): void {
    if (reminderChimePlaying) return;
    reminderChimePlaying = true;

    try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.12);
        gain.gain.setValueAtTime(0.15, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        const release = () => {
            reminderChimePlaying = false;
            ctx.close().catch(() => undefined);
        };
        osc.onended = release;
        osc.start(ctx.currentTime);
        osc.stop(ctx.currentTime + 0.35);
    } catch {
        reminderChimePlaying = false;
    }
}

const NavbarNotifications: React.FC = () => {
    const { user } = useAuth();
    const [notifications, setNotifications] = useState<any[]>([]);
    const [noticeSchedules, setNoticeSchedules] = useState<NoticeSchedule[]>([]);
    const [notificationsReady, setNotificationsReady] = useState<boolean>(false);
    const [isNotifOpen, setIsNotifOpen] = useState<boolean>(false);
    const [noticeClock, setNoticeClock] = useState<number>(() => Date.now());

    useEffect(() => {
        const clockId = window.setInterval(() => setNoticeClock(Date.now()), 15000);
        return () => window.clearInterval(clockId);
    }, []);

    const visibleNotifications = notifications.filter((notification) => !isAppointmentNoticeExpired(notification, noticeClock, noticeSchedules));
    const unreadCount = visibleNotifications.filter((n) => !n.isRead).length;

    useEffect(() => {
        if (user?.role !== 'CLIENT' || !notificationsReady) return;

        const unreadIds = visibleNotifications
            .filter((notification) => !notification.isRead)
            .map((notification) => Number(notification.id))
            .filter((id) => Number.isFinite(id));

        if (reminderChimePrimedForUserId !== user.id) {
            unreadIds.forEach((id) => chimedNotificationIds.add(id));
            reminderChimePrimedForUserId = user.id;
            return;
        }

        const freshIds = unreadIds.filter((id) => !chimedNotificationIds.has(id));
        freshIds.forEach((id) => chimedNotificationIds.add(id));
        if (freshIds.length > 0) {
            playReminderChimeOnce();
        }
    }, [visibleNotifications, notificationsReady, user?.role, user?.id]);

    useEffect(() => {
        if (!user || user.role === 'SUPER_ADMIN') {
            setNotifications([]);
            setNoticeSchedules([]);
            setNotificationsReady(false);
            return;
        }

        const fetchNotifications = async () => {
            try {
                const res = await http.get('/business/notifications/my');
                const list = Array.isArray(res.data.notifications) ? res.data.notifications : [];
                const schedules: NoticeSchedule[] = Array.isArray(res.data.schedules) ? res.data.schedules : [];
                setNoticeSchedules(schedules);
                setNotifications(list.filter((notification: { title?: string; message?: string; type?: string; createdAt?: string }) => !isAppointmentNoticeExpired(notification, Date.now(), schedules)));
                setNotificationsReady(true);
            } catch { }
        };

        fetchNotifications();
        const intervalId = setInterval(fetchNotifications, 15000);
        return () => clearInterval(intervalId);
    }, [user]);

    const handleToggleNotifications = async () => {
        const nextState = !isNotifOpen;
        setIsNotifOpen(nextState);
        if (nextState && unreadCount > 0) {
            try {
                await http.put('/business/notifications/read-all');
                setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
            } catch { }
        }
    };

    if (!user || user.role === 'SUPER_ADMIN') return null;

    return (
        <div className="relative">
            <button
                type="button"
                onClick={handleToggleNotifications}
                className="relative flex items-center justify-center w-10 h-10 rounded-xl border border-gray-200 hover:bg-gray-50 active:scale-[0.95] transition-all bg-white shadow-sm cursor-pointer"
                title="התראות ותזכורות"
            >
                <svg className="w-5 h-5 text-slate-700" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                </svg>
                {unreadCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 bg-red-500 text-white text-[10px] font-black rounded-full flex items-center justify-center shadow">
                        {unreadCount}
                    </span>
                )}
            </button>

            {isNotifOpen && (
                <div
                    dir="rtl"
                    className={`absolute left-0 mt-2 bg-white z-[60] overflow-hidden text-right ${user.role === 'BUSINESS_OWNER'
                        ? 'w-80 sm:w-96 rounded-3xl shadow-2xl border border-slate-200'
                        : 'w-72 sm:w-80 rounded-2xl shadow-2xl border border-gray-100'
                        }`}
                >
                    <div className={`px-4 py-3 border-b flex items-center justify-between ${user.role === 'BUSINESS_OWNER' ? 'bg-slate-900 border-slate-800' : 'bg-gray-50 border-gray-100'}`}>
                        <span className={`text-xs font-black ${user.role === 'BUSINESS_OWNER' ? 'text-white' : 'text-gray-800'}`}>התראות ותזכורות</span>
                        <button
                            type="button"
                            onClick={() => setIsNotifOpen(false)}
                            className={`text-xs font-bold cursor-pointer ${user.role === 'BUSINESS_OWNER' ? 'text-slate-300 hover:text-white' : 'text-gray-400 hover:text-gray-600'}`}
                        >
                            ✕
                        </button>
                    </div>
                    <div className={`${user.role === 'BUSINESS_OWNER' ? 'max-h-96' : 'max-h-72'} overflow-y-auto divide-y divide-gray-50`}>
                        {visibleNotifications.length === 0 ? (
                            <p className="text-xs text-gray-400 text-center py-8 font-medium">אין התראות חדשות כרגע.</p>
                        ) : (
                            visibleNotifications.map((n: any) => {
                                const ownerView = user.role === 'BUSINESS_OWNER';
                                const typeLabel = n.type === 'BOOKING'
                                    ? 'תור'
                                    : n.type === 'CANCEL'
                                        ? 'ביטול'
                                        : n.type === 'REMINDER'
                                            ? 'תזכורת'
                                            : n.type === 'WAITLIST'
                                                ? 'המתנה'
                                                : 'עדכון';
                                return (
                                    <div key={n.id} className={ownerView ? `px-4 py-3.5 ${n.isRead ? 'bg-white' : 'bg-sky-50/80'}` : 'p-3.5 hover:bg-gray-50/70 transition-colors'}>
                                        {ownerView && (
                                            <span className="inline-block mb-1.5 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-black">{typeLabel}</span>
                                        )}
                                        <p className={ownerView ? 'text-sm font-black text-slate-900 leading-snug' : 'text-xs font-black text-gray-900'}>{n.title}</p>
                                        <p className={ownerView ? 'text-xs text-slate-600 mt-1 leading-relaxed whitespace-pre-line' : 'text-[11px] text-gray-600 mt-0.5 leading-relaxed'}>{n.message}</p>
                                        <span className="text-[9px] text-gray-400 block mt-1.5">
                                            {(() => {
                                                const when = new Date(n.createdAt);
                                                if (Number.isNaN(when.getTime())) return '';
                                                const parts = new Intl.DateTimeFormat('en-GB', {
                                                    timeZone: 'Asia/Jerusalem',
                                                    day: '2-digit',
                                                    month: '2-digit',
                                                    hour: '2-digit',
                                                    minute: '2-digit',
                                                    hourCycle: 'h23',
                                                }).formatToParts(when);
                                                const pick = (type: string) => parts.find((part) => part.type === type)?.value || '';
                                                return `נשלח בתאריך: ${pick('day')}.${pick('month')}, ${pick('hour')}:${pick('minute')}`;
                                            })()}
                                        </span>
                                    </div>
                                );
                            })
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export default NavbarNotifications;
