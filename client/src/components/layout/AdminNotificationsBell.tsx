import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { http } from '../../api/http';

type AdminNotification = {
    id: number;
    title: string;
    message: string;
    type?: string;
    link?: string;
    isRead: boolean;
    createdAt?: string;
};

const NOTIFICATION_TIME_FORMATTER = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jerusalem',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
});

const POLL_MS = 20000;

function formatNotificationTime(value?: string): string {
    if (!value) return '';
    const when = new Date(value);
    if (Number.isNaN(when.getTime())) return '';
    const parts = NOTIFICATION_TIME_FORMATTER.formatToParts(when);
    const pick = (type: string) => parts.find((part) => part.type === type)?.value || '';
    return `${pick('day')}.${pick('month')}, ${pick('hour')}:${pick('minute')}`;
}

function typeLabel(notification: AdminNotification): string {
    const type = String(notification.type || '').toUpperCase();
    if (type === 'SMS_DEMAND') return 'מלאי SMS';
    if (type === 'PAYMENT') return 'גבייה';
    if (type === 'REGISTRATION') return 'עסק חדש';
    if (type === 'SUPPORT') return 'תמיכה';
    const text = `${notification.title || ''} ${notification.message || ''}`;
    if (/ביקוש|מלאי SMS|מאגר המרכזי/.test(text)) return 'מלאי SMS';
    if (/פנייה|תמיכה|מכסת SMS/.test(text)) return 'תמיכה';
    if (/תשלום|עסקה|נסלק/.test(text)) return 'גבייה';
    if (/הרשמת עסק|עסק חדש/.test(text)) return 'עסק חדש';
    return 'עדכון';
}

function fallbackLink(notification: AdminNotification): string {
    const stored = String(notification.link || '').trim();
    if (stored.startsWith('/admin')) return stored;
    if (notification.type === 'SMS_DEMAND') return '/admin?tab=links';
    if (notification.type === 'PAYMENT') return '/admin/billing';
    if (notification.type === 'SUPPORT') return '/admin?tab=support';
    return '/admin';
}

const AdminNotificationsBell: React.FC = () => {
    const { user } = useAuth();
    const navigate = useNavigate();
    const rootRef = useRef<HTMLDivElement | null>(null);
    const [notifications, setNotifications] = useState<AdminNotification[]>([]);
    const [unreadCount, setUnreadCount] = useState<number>(0);
    const [isOpen, setIsOpen] = useState<boolean>(false);
    const [markingAll, setMarkingAll] = useState<boolean>(false);

    useEffect(() => {
        if (user?.role !== 'SUPER_ADMIN') {
            setNotifications([]);
            setUnreadCount(0);
            setIsOpen(false);
            return;
        }

        let active = true;

        const fetchNotifications = async () => {
            try {
                const res = await http.get('/admin/notifications');
                if (!active) return;
                const list = Array.isArray(res.data?.notifications) ? res.data.notifications : [];
                setNotifications(list);
                setUnreadCount(Number(res.data?.unreadCount ?? list.filter((item: AdminNotification) => !item.isRead).length));
            } catch {
                /* keep last known inbox if a poll fails */
            }
        };

        fetchNotifications();
        const intervalId = window.setInterval(() => {
            if (document.hidden) return;
            fetchNotifications();
        }, POLL_MS);

        const onVisible = () => {
            if (!document.hidden) fetchNotifications();
        };
        document.addEventListener('visibilitychange', onVisible);

        return () => {
            active = false;
            window.clearInterval(intervalId);
            document.removeEventListener('visibilitychange', onVisible);
        };
    }, [user?.role, user?.id]);

    useEffect(() => {
        if (!isOpen) return;
        const onPointerDown = (event: MouseEvent) => {
            if (!rootRef.current?.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setIsOpen(false);
        };
        document.addEventListener('mousedown', onPointerDown);
        document.addEventListener('keydown', onKeyDown);
        return () => {
            document.removeEventListener('mousedown', onPointerDown);
            document.removeEventListener('keydown', onKeyDown);
        };
    }, [isOpen]);

    const handleMarkAllRead = async () => {
        if (unreadCount === 0 || markingAll) return;
        const previousNotifications = notifications;
        const previousCount = unreadCount;
        setMarkingAll(true);
        setNotifications((prev) => prev.map((item) => ({ ...item, isRead: true })));
        setUnreadCount(0);
        try {
            await http.put('/admin/notifications/read-all');
        } catch {
            setNotifications(previousNotifications);
            setUnreadCount(previousCount);
        } finally {
            setMarkingAll(false);
        }
    };

    const handleOpenNotification = async (notification: AdminNotification) => {
        const previousNotifications = notifications;
        const previousCount = unreadCount;
        if (!notification.isRead) {
            setNotifications((prev) => prev.map((item) => (item.id === notification.id ? { ...item, isRead: true } : item)));
            setUnreadCount((count) => Math.max(0, count - 1));
            try {
                const res = await http.put(`/admin/notifications/${notification.id}/read`);
                if (typeof res.data?.unreadCount === 'number') {
                    setUnreadCount(res.data.unreadCount);
                }
            } catch {
                setNotifications(previousNotifications);
                setUnreadCount(previousCount);
            }
        }
        setIsOpen(false);
        navigate(fallbackLink(notification));
    };

    if (!user || user.role !== 'SUPER_ADMIN') return null;

    return (
        <div className="relative" ref={rootRef}>
            <button
                type="button"
                onClick={() => setIsOpen((open) => !open)}
                className="relative flex items-center justify-center w-10 h-10 rounded-xl border border-gray-200 hover:bg-gray-50 active:scale-[0.95] transition-all bg-white shadow-sm cursor-pointer"
                title="התראות מערכת"
                aria-label="התראות מערכת"
                aria-expanded={isOpen}
            >
                <Bell className="w-5 h-5 text-slate-700" strokeWidth={2} aria-hidden="true" />
                {unreadCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 bg-red-500 text-white text-[10px] font-black rounded-full flex items-center justify-center shadow">
                        {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                )}
            </button>

            {isOpen && (
                <div
                    dir="rtl"
                    className="absolute left-0 mt-2 w-80 sm:w-96 rounded-3xl shadow-2xl border border-slate-200 bg-white z-[60] overflow-hidden text-right"
                >
                    <div className="px-4 py-3 border-b bg-slate-900 border-slate-800 flex items-center justify-between gap-3">
                        <span className="text-xs font-black text-white">התראות מערכת</span>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={handleMarkAllRead}
                                disabled={unreadCount === 0 || markingAll}
                                className="text-[11px] font-bold text-slate-200 hover:text-white disabled:text-slate-500 disabled:cursor-default cursor-pointer"
                            >
                                סמן הכל כנקרא
                            </button>
                            <button
                                type="button"
                                onClick={() => setIsOpen(false)}
                                className="text-xs font-bold text-slate-300 hover:text-white cursor-pointer"
                                aria-label="סגור התראות"
                            >
                                ✕
                            </button>
                        </div>
                    </div>
                    <div className="max-h-96 overflow-y-auto divide-y divide-gray-50">
                        {notifications.length === 0 ? (
                            <p className="text-xs text-gray-400 text-center py-8 font-medium">אין התראות חדשות כרגע.</p>
                        ) : (
                            notifications.map((notification) => (
                                <button
                                    key={notification.id}
                                    type="button"
                                    onClick={() => handleOpenNotification(notification)}
                                    className={`w-full text-right px-4 py-3.5 transition-colors cursor-pointer ${notification.isRead ? 'bg-white hover:bg-slate-50' : 'bg-sky-50/80 hover:bg-sky-50'}`}
                                >
                                    <span className="inline-block mb-1.5 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-black">
                                        {typeLabel(notification)}
                                    </span>
                                    <p className="text-sm font-black text-slate-900 leading-snug">{notification.title}</p>
                                    <p className="text-xs text-slate-600 mt-1 leading-relaxed whitespace-pre-line line-clamp-3">{notification.message}</p>
                                    <span className="text-[9px] text-gray-400 block mt-1.5">
                                        {formatNotificationTime(notification.createdAt)}
                                    </span>
                                </button>
                            ))
                        )}
                    </div>
                </div>
            )}
        </div>
    );
};

export default AdminNotificationsBell;
