import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { http } from '../../api/http';
import { SmartQueueLogo } from '../common/SmartQueueLogo';
import { openSmartQueueAssistant, readAiSession } from '../common/assistantEvents';
import { showToast } from '../common/GlobalAlertModal';

type DrawerUser = {
    id?: number;
    name?: string;
    role?: string;
} | null;

interface NavbarDrawerProps {
    open: boolean;
    onClose: () => void;
    user: DrawerUser;
    supportUnread: number;
    onLogout: () => void;
}

type DrawerIconName =
    | 'home' | 'grid' | 'history' | 'calendar' | 'services' | 'users' | 'sliders'
    | 'subscription' | 'invoice' | 'assistant' | 'businesses' | 'chart' | 'billing'
    | 'traffic' | 'support' | 'links' | 'about' | 'privacy' | 'settings' | 'star';

const adminTabFromPath = (pathname: string, search: string) => {
    if (pathname !== '/admin') return '';
    const tabQuery = new URLSearchParams(search).get('tab')?.toLowerCase() || '';
    if (tabQuery === 'financial') return 'financial';
    if (tabQuery === 'traffic') return 'traffic';
    if (tabQuery === 'support') return 'support';
    if (tabQuery === 'history') return 'history';
    if (tabQuery === 'users') return 'users';
    if (tabQuery === 'links' || tabQuery === 'infrastructure') return 'links';
    return 'businesses';
};

const ownerSectionFromPath = (pathname: string, search: string) => {
    if (pathname === '/profile') return 'settings';
    if (pathname !== '/dashboard') return '';
    const section = new URLSearchParams(search).get('section') || '';
    if (section === 'services' || section === 'staff') return section;
    return 'calendar';
};

const DrawerGlyph: React.FC<{ name: DrawerIconName; className?: string }> = ({ name, className = 'w-4 h-4 shrink-0' }) => {
    const common = {
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2,
        strokeLinecap: 'round' as const,
        strokeLinejoin: 'round' as const,
        className,
        'aria-hidden': true as const,
    };
    if (name === 'home') {
        return <svg {...common}><path d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" /></svg>;
    }
    if (name === 'grid') {
        return <svg {...common}><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /></svg>;
    }
    if (name === 'history') {
        return <svg {...common}><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l4 2" /></svg>;
    }
    if (name === 'calendar') {
        return <svg {...common}><rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></svg>;
    }
    if (name === 'services') {
        return <svg {...common}><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" /><path d="M7 7h.01" /></svg>;
    }
    if (name === 'users' || name === 'businesses') {
        return (
            <svg {...common}>
                {name === 'businesses'
                    ? <><path d="M3 21h18" /><path d="M5 21V7l7-4 7 4v14" /><path d="M9 21v-6h6v6" /><path d="M9 9h.01M15 9h.01M9 13h.01M15 13h.01" /></>
                    : <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></>}
            </svg>
        );
    }
    if (name === 'sliders') {
        return <svg {...common}><path d="M4 21v-7" /><path d="M4 10V3" /><path d="M12 21v-9" /><path d="M12 8V3" /><path d="M20 21v-5" /><path d="M20 12V3" /><path d="M2 14h4" /><path d="M10 8h4" /><path d="M18 16h4" /></svg>;
    }
    if (name === 'settings') {
        return <svg {...common}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>;
    }
    if (name === 'subscription') {
        return <svg {...common}><path d="M3 16.5l3.2-8.2L10 12l2-7 2 7 3.8-3.7L21 16.5" /><path d="M4 19.5h16" /></svg>;
    }
    if (name === 'invoice') {
        return <svg {...common}><path d="M9 12h6m-6 4h6m2 5H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5.586a1 1 0 0 1 .707.293l5.414 5.414a1 1 0 0 1 .293.707V19a2 2 0 0 1-2 2z" /></svg>;
    }
    if (name === 'assistant') {
        return <svg {...common}><path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" /><path d="M20 3v4" /><path d="M22 5h-4" /></svg>;
    }
    if (name === 'support') {
        return <svg {...common}><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>;
    }
    if (name === 'chart') {
        return <svg {...common}><path d="M3 3v18h18" /><path d="M7 14l4-4 3 3 5-6" /></svg>;
    }
    if (name === 'star') {
        return <svg {...common}><path d="M12 3.5l2.6 5.3 5.9.9-4.2 4.1 1 5.8L12 16.8 6.7 19.6l1-5.8L3.5 9.7l5.9-.9L12 3.5z" /></svg>;
    }
    if (name === 'billing') {
        return <svg {...common}><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20" /></svg>;
    }
    if (name === 'traffic') {
        return <svg {...common}><path d="M22 12h-4l-3 9L9 3l-3 9H2" /></svg>;
    }
    if (name === 'links') {
        return <svg {...common}><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></svg>;
    }
    if (name === 'privacy') {
        return <svg {...common}><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>;
    }
    return <svg {...common}><circle cx="12" cy="12" r="10" /><path d="M12 16v-4M12 8h.01" /></svg>;
};

const DrawerGroup: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
    <section className="pt-3 mt-1.5 border-t border-slate-100 first:border-t-0 first:mt-0 first:pt-0">
        <p className="px-3 pb-1.5 text-[11px] font-black text-slate-400">{title}</p>
        <div className="flex flex-col gap-0.5">{children}</div>
    </section>
);

const DrawerNavButton: React.FC<{
    label: string;
    icon: DrawerIconName;
    active?: boolean;
    badge?: number;
    onClick: () => void | Promise<void>;
}> = ({ label, icon, active = false, badge = 0, onClick }) => (
    <button
        type="button"
        onClick={onClick}
        aria-current={active ? 'page' : undefined}
        className={`w-full text-right px-3 py-2.5 text-sm rounded-xl transition-all duration-200 flex items-center gap-3 cursor-pointer ${active
            ? 'bg-blue-600 text-white font-black shadow-sm'
            : 'font-bold text-slate-700 hover:bg-slate-200/70'
            } ${badge > 0 ? 'justify-between' : ''}`}
    >
        <span className="flex items-center gap-3 min-w-0">
            <DrawerGlyph name={icon} className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-500'}`} />
            <span className="leading-5 text-right">{label}</span>
        </span>
        {badge > 0 && (
            <span className="min-w-[20px] h-5 px-1.5 bg-red-500 text-white text-[10px] font-black rounded-full flex items-center justify-center shrink-0">
                {badge > 99 ? '99+' : badge}
            </span>
        )}
    </button>
);

const NavbarDrawer: React.FC<NavbarDrawerProps> = ({ open, onClose, user, supportUnread, onLogout }) => {
    const { logout } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const path = location.pathname;
    const adminTab = adminTabFromPath(path, location.search);
    const ownerSection = ownerSectionFromPath(path, location.search);
    const assistantActive = readAiSession().open;
    const go = (href: string) => {
        onClose();
        navigate(href);
    };
    const [isShareOpen, setIsShareOpen] = useState<boolean>(false);
    const [biometricCap, setBiometricCap] = useState<{ supported: boolean; label: string }>({
        supported: false,
        label: '',
    });
    const [deleteStep, setDeleteStep] = useState<'NONE' | 'BUSINESS_CONFIRM' | 'SMS_SENT' | 'ACCOUNT_CONFIRM'>('NONE');
    const [smsCode, setSmsCode] = useState<string>('');
    const [isSendingSms, setIsSendingSms] = useState<boolean>(false);
    const [deleteError, setDeleteError] = useState<string | null>(null);
    const [deleteNotice, setDeleteNotice] = useState<string | null>(null);
    const [loadingAction, setLoadingAction] = useState<boolean>(false);

    useEffect(() => {
        if (!open) return;
        let cancelled = false;
        import('../../utils/passkeyHelper').then(({ getBiometricCapability }) => {
            getBiometricCapability().then((cap) => {
                if (!cancelled) setBiometricCap(cap);
            });
        });
        return () => {
            cancelled = true;
        };
    }, [open]);

    const handleCancelBusiness = async () => {
        try {
            setLoadingAction(true);
            await http.delete('/business/delete-my-business');
            onClose();
            setDeleteStep('NONE');
            window.location.href = '/dashboard';
        } catch (err: any) {
            showToast(err.response?.data?.error || 'נכשלנו בביטול רישום העסק. אנא נסה שנית.');
        } finally {
            setLoadingAction(false);
        }
    };

    const resetDeleteFlow = () => {
        setDeleteStep('NONE');
        setSmsCode('');
        setDeleteError(null);
        setDeleteNotice(null);
    };

    const triggerSmsVerification = async () => {
        setIsSendingSms(true);
        setDeleteError(null);
        try {
            const response = await http.post('/auth/request-account-deletion-otp');
            setDeleteNotice(response.data?.message || 'קוד אימות נשלח אליך ב-SMS.');
            setSmsCode('');
            setDeleteStep('SMS_SENT');
        } catch (err: any) {
            const message = err.response?.data?.error;
            setDeleteError(typeof message === 'string' ? message : 'שליחת קוד האימות ב-SMS נכשלה. נסה שנית.');
        } finally {
            setIsSendingSms(false);
        }
    };

    const handleConfirmDeleteAccount = async () => {
        if (!/^\d{4}$/.test(smsCode)) {
            setDeleteError('יש להזין קוד אימות בן 4 ספרות.');
            return;
        }

        try {
            setLoadingAction(true);
            setDeleteError(null);
            await http.delete('/auth/delete-my-account', { code: smsCode });
            logout();
            localStorage.removeItem('token');
            localStorage.removeItem('user');
            window.location.replace('/login');
        } catch (err: any) {
            const message = err.response?.data?.error;
            setDeleteError(typeof message === 'string' ? message : 'מחיקת החשבון נכשלה. נסה שנית.');
        } finally {
            setLoadingAction(false);
        }
    };

    return (
        <div className={`fixed inset-0 z-[80] transition-all duration-300 ${open ? 'visible' : 'invisible'}`} style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0 }} dir="rtl">
            <div
                className={`absolute inset-0 bg-slate-900/25 backdrop-blur-sm transition-opacity duration-300 ${open ? 'opacity-100' : 'opacity-0'}`}
                onClick={onClose}
            />
            <div
                className={`absolute right-0 top-0 bottom-0 w-72 sm:w-80 bg-white shadow-2xl transition-transform duration-300 border-l border-gray-100 flex flex-col justify-between p-5 overflow-y-auto ${open ? 'translate-x-0' : 'translate-x-full'}`}
            >
                <div>
                    <div className="flex items-center justify-between border-b border-gray-100 pb-4 mb-5">
                        {user ? (
                            <div className="flex items-center gap-3">
                                <div
                                    className={`w-10 h-10 rounded-2xl flex items-center justify-center text-white text-xs font-black shadow-md ${user.role === 'SUPER_ADMIN'
                                        ? 'bg-gradient-to-tr from-indigo-600 to-purple-600 shadow-indigo-500/20'
                                        : 'bg-gradient-to-tr from-blue-500 to-indigo-600 shadow-blue-500/20'
                                        }`}
                                >
                                    {user.role === 'SUPER_ADMIN' ? 'ADMIN' : user.name ? user.name.charAt(0).toUpperCase() : 'U'}
                                </div>
                                <div>
                                    <p className="text-xs text-gray-400 font-bold">
                                        {user.role === 'SUPER_ADMIN'
                                            ? 'מנהל מערכת ראשי'
                                            : user.role === 'BUSINESS_OWNER'
                                                ? 'ניהול עסק'
                                                : user.role === 'STAFF'
                                                    ? 'איש צוות'
                                                    : 'שלום ומבורך'}
                                    </p>
                                    <p className="text-base font-black text-gray-800 truncate max-w-[155px]">{user.name}</p>
                                </div>
                            </div>
                        ) : (
                            <SmartQueueLogo size="sm" />
                        )}
                        <button
                            type="button"
                            onClick={onClose}
                            className="w-8 h-8 rounded-xl hover:bg-gray-50 text-gray-400 flex items-center justify-center text-sm font-bold border border-gray-100 cursor-pointer"
                        >
                            ✕
                        </button>
                    </div>
                    {deleteStep === 'NONE' && (
                        <div className="flex flex-col gap-1.5 animate-fade-in">
                            {!user && (
                                <div className="grid grid-cols-2 gap-2 mb-3 pb-3 border-b border-gray-100">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            onClose();
                                            navigate('/login');
                                        }}
                                        className="min-h-9 py-2 px-3 rounded-xl text-xs font-black text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 transition-all duration-200 cursor-pointer"
                                    >
                                        התחברות
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            onClose();
                                            navigate('/register');
                                        }}
                                        className="min-h-9 py-2 px-3 rounded-xl text-xs font-black text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-all duration-200 cursor-pointer"
                                    >
                                        הרשמה
                                    </button>
                                </div>
                            )}
                            {user?.role === 'STAFF' && (
                                <>
                                    <DrawerNavButton label="היומן שלי" icon="calendar" active={path === '/staff-dashboard'} onClick={() => go('/staff-dashboard')} />
                                    <DrawerNavButton
                                        label="סנכרון ליומן Google"
                                        icon="calendar"
                                        onClick={async () => {
                                            try {
                                                const res = await http.get('/google-calendar/auth-url');
                                                if (res.data?.url) {
                                                    onClose();
                                                    window.location.href = res.data.url;
                                                }
                                            } catch {
                                                showToast('שגיאה בפתיחת חלון ההתחברות ליומן Google. אנא ודא שהשרת פועל.');
                                            }
                                        }}
                                    />
                                    <DrawerNavButton label="היסטוריית התורים שלי" icon="history" active={path === '/staff-history'} onClick={() => go('/staff-history')} />
                                    <DrawerNavButton label="הגדרות ופרטי חשבון" icon="settings" active={path === '/staff-profile'} onClick={() => go('/staff-profile')} />
                                </>
                            )}
                            {user && user.role !== 'SUPER_ADMIN' && user.role !== 'STAFF' && user.role !== 'BUSINESS_OWNER' && (
                                <DrawerNavButton label="דף הבית" icon="home" active={path === '/'} onClick={() => go('/')} />
                            )}
                            {user?.role === 'CLIENT' && (
                                <>
                                    <DrawerNavButton label="התורים שלי" icon="calendar" active={path === '/my-appointments'} onClick={() => go('/my-appointments')} />
                                    <button
                                        onClick={() => {
                                            onClose();
                                            navigate('/favorites');
                                        }}
                                        className={`w-full text-right px-3 py-2.5 text-sm rounded-xl transition-all duration-200 flex items-center gap-3 cursor-pointer ${path === '/favorites' ? 'bg-blue-600 text-white font-black shadow-sm' : 'font-bold text-slate-700 hover:bg-slate-200/70'}`}
                                    >
                                        <svg className={`w-4 h-4 shrink-0 ${path === '/favorites' ? 'text-white' : 'text-slate-500'}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z" />
                                        </svg>
                                        <span>העסקים המועדפים שלי</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            onClose();
                                            openSmartQueueAssistant();
                                        }}
                                        className={`w-full text-right px-3 py-2.5 text-sm rounded-xl transition-all duration-200 flex items-center gap-3 cursor-pointer ${assistantActive ? 'bg-blue-600 text-white font-black shadow-sm' : 'font-bold text-slate-700 hover:bg-slate-200/70'}`}
                                    >
                                        <svg className={`w-4 h-4 shrink-0 ${assistantActive ? 'text-white' : 'text-slate-500'}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
                                        </svg>
                                        <span>עוזר קביעת תורים</span>
                                    </button>
                                    <div className="flex flex-col gap-1">
                                        <button
                                            type="button"
                                            onClick={() => setIsShareOpen(!isShareOpen)}
                                            className="w-full text-right px-3 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-200/70 rounded-xl transition-all duration-200 flex items-center justify-between cursor-pointer"
                                        >
                                            <div className="flex items-center gap-3">
                                                <svg className="w-4 h-4 text-slate-500 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                    <circle cx="18" cy="5" r="3" />
                                                    <circle cx="6" cy="12" r="3" />
                                                    <circle cx="18" cy="19" r="3" />
                                                    <path d="M8.59 13.51l6.83 3.98M15.41 6.51l-6.82 3.98" />
                                                </svg>
                                                <span>שיתוף עם חבר</span>
                                            </div>
                                            <span className="text-xs">{isShareOpen ? '▲' : '▼'}</span>
                                        </button>
                                        {isShareOpen && (
                                            <div className="grid grid-cols-3 gap-1.5 p-2 bg-gray-50 rounded-xl border border-gray-100 mt-1">
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const text = `היי! ממליץ/ה בחום על SmartQueue — אפליקציה נוחה ומהירה לקביעת תורים בקליק אחד:\n${window.location.origin}`;
                                                        const waBase = 'https://' + 'wa.me/';
                                                        window.open(waBase + '?text=' + encodeURIComponent(text), '_blank');
                                                        setIsShareOpen(false);
                                                        onClose();
                                                    }}
                                                    className="flex flex-col items-center justify-center gap-1 min-h-9 py-2 px-1 bg-white hover:bg-slate-100 text-slate-700 rounded-xl border border-slate-200 text-xs font-bold transition-all duration-200 cursor-pointer"
                                                >
                                                    <span>WhatsApp</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const subject = 'הזמנה להצטרף ל-SmartQueue לקביעת תורים';
                                                        const body = `היי!\nממליץ/ה בחום על SmartQueue — אפליקציה נוחה ומהירה לקביעת תורים בקליק אחד:\n${window.location.origin}`;
                                                        window.location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
                                                        setIsShareOpen(false);
                                                        onClose();
                                                    }}
                                                    className="flex flex-col items-center justify-center gap-1 min-h-9 py-2 px-1 bg-white hover:bg-slate-100 text-slate-700 rounded-xl border border-slate-200 text-xs font-bold transition-all duration-200 cursor-pointer"
                                                >
                                                    <span>אימייל</span>
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const text = `היי! ממליץ/ה בחום על SmartQueue — אפליקציה לקביעת תורים בקליק אחד: ${window.location.origin}`;
                                                        window.location.href = `sms:?&body=${encodeURIComponent(text)}`;
                                                        setIsShareOpen(false);
                                                        onClose();
                                                    }}
                                                    className="flex flex-col items-center justify-center gap-1 min-h-9 py-2 px-1 bg-white hover:bg-slate-100 text-slate-700 rounded-xl border border-slate-200 text-xs font-bold transition-all duration-200 cursor-pointer"
                                                >
                                                    <span>SMS</span>
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                </>
                            )}
                            {user?.role === 'BUSINESS_OWNER' && (
                                <>
                                    <DrawerGroup title="ניהול שוטף ויומן">
                                        <DrawerNavButton label="דף הבית" icon="home" active={path === '/business-home'} onClick={() => go('/business-home')} />
                                        <DrawerNavButton label="לוח בקרה וניהול יומן" icon="grid" active={ownerSection === 'calendar'} onClick={() => go('/dashboard')} />
                                        <DrawerNavButton label="היסטוריית תורים ולקוחות" icon="history" active={path === '/business-history'} onClick={() => go('/business-history')} />
                                        <DrawerNavButton
                                            label="סנכרון ליומן Google"
                                            icon="calendar"
                                            onClick={async () => {
                                                try {
                                                    const res = await http.get('/google-calendar/auth-url');
                                                    if (res.data?.url) {
                                                        onClose();
                                                        window.location.href = res.data.url;
                                                    }
                                                } catch {
                                                    showToast('שגיאה בפתיחת חלון ההתחברות ליומן Google. אנא ודא שהשרת פועל.');
                                                }
                                            }}
                                        />
                                    </DrawerGroup>
                                    <DrawerGroup title="הגדרות העסק">
                                        <DrawerNavButton label="שירותים ומחירון" icon="services" active={ownerSection === 'services'} onClick={() => go('/dashboard?section=services')} />
                                        <DrawerNavButton label="צוות ושעות פעילות" icon="users" active={ownerSection === 'staff'} onClick={() => go('/dashboard?section=staff')} />
                                        <DrawerNavButton label="הגדרות" icon="settings" active={ownerSection === 'settings'} onClick={() => go('/profile')} />
                                    </DrawerGroup>
                                    <DrawerGroup title="דוחות וחשבוניות">
                                        <DrawerNavButton label="אנליטיקה ודוחות" icon="chart" active={path === '/financial-analytics'} onClick={() => go('/financial-analytics')} />
                                        <DrawerNavButton label="חשבוניות וקבלות" icon="invoice" active={path === '/business-invoices'} onClick={() => go('/business-invoices')} />
                                        <DrawerNavButton label="ביקורות לקוחות" icon="star" active={path === '/business-reviews'} onClick={() => go('/business-reviews')} />
                                    </DrawerGroup>
                                    <DrawerGroup title="מנוי, כספים וכלים">
                                        <DrawerNavButton
                                            label="מנוי, מכסות ותמיכה"
                                            icon="subscription"
                                            active={path === '/business-subscription' || path === '/business-support' || path === '/business-checkout'}
                                            onClick={() => go('/business-subscription')}
                                        />
                                        <DrawerNavButton label="עוזר חכם (AI)" icon="assistant" active={assistantActive} onClick={() => { onClose(); openSmartQueueAssistant(); }} />
                                    </DrawerGroup>
                                </>
                            )}
                            {user?.role === 'SUPER_ADMIN' && (
                                <>
                                    <DrawerGroup title="עסקים ומשתמשים">
                                        <DrawerNavButton label="ניהול עסקים ומנויים" icon="businesses" active={adminTab === 'businesses'} onClick={() => go('/admin')} />
                                        <DrawerNavButton label="חשבונות משתמשים ולקוחות" icon="users" active={adminTab === 'users'} onClick={() => go('/admin?tab=users')} />
                                    </DrawerGroup>
                                    <DrawerGroup title="כספים וגבייה">
                                        <DrawerNavButton label="דו״ח הכנסות ורווחיות" icon="chart" active={adminTab === 'financial'} onClick={() => go('/admin?tab=financial')} />
                                        <DrawerNavButton label="גבייה ותשלומים" icon="billing" active={path === '/admin/billing'} onClick={() => go('/admin/billing')} />
                                    </DrawerGroup>
                                    <DrawerGroup title="בקרה ואנליטיקה">
                                        <DrawerNavButton label="סטטיסטיקת תנועת מבקרים" icon="traffic" active={adminTab === 'traffic'} onClick={() => go('/admin?tab=traffic')} />
                                        <DrawerNavButton label="היסטוריית פעילות מערכת" icon="history" active={adminTab === 'history'} onClick={() => go('/admin?tab=history')} />
                                    </DrawerGroup>
                                    <DrawerGroup title="תמיכה ותשתיות">
                                        <DrawerNavButton label="מרכז פניות ותמיכה" icon="support" active={adminTab === 'support'} badge={supportUnread} onClick={() => go('/admin?tab=support')} />
                                        <DrawerNavButton label="פורטל תשתיות וספקים" icon="links" active={adminTab === 'links'} onClick={() => go('/admin?tab=links')} />
                                        <DrawerNavButton label="עוזר חכם (AI)" icon="assistant" active={assistantActive} onClick={() => { onClose(); openSmartQueueAssistant(); }} />
                                    </DrawerGroup>
                                </>
                            )}
                            {String(user?.role || '') === 'ADMIN' && (
                                <DrawerNavButton label="עוזר חכם (AI)" icon="assistant" active={assistantActive} onClick={() => { onClose(); openSmartQueueAssistant(); }} />
                            )}
                            {user && user.role !== 'CLIENT' && biometricCap.supported && (
                                <button
                                    type="button"
                                    onClick={async () => {
                                        try {
                                            const { registerBiometricPasskey } = await import('../../utils/passkeyHelper');
                                            const msg = await registerBiometricPasskey();
                                            showToast(msg);
                                            onClose();
                                        } catch (err: any) {
                                            showToast(err?.message || 'לא ניתן היה להגדיר זיהוי ביומטרי במכשיר זה.');
                                        }
                                    }}
                                    className="w-full text-right px-3 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-200/70 rounded-xl transition-all duration-200 flex items-center gap-3 cursor-pointer"
                                >
                                    <svg className="w-4 h-4 text-slate-500 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 11c0 3.517-1.009 6.799-2.753 9.571m-3.44-2.04l.054-.09A13.916 13.916 0 008 11a4 4 0 118 0c0 1.017-.07 2.019-.203 3m-2.118 6.844A21.88 21.88 0 0015.171 17m3.839 1.132c.645-2.266.99-4.659.99-7.132A8 8 0 008 4.07M3 15.364c.64-1.319 1-2.8 1-4.364 0-1.457.39-2.823 1.07-4" />
                                    </svg>
                                    <span>הפעל {biometricCap.label}</span>
                                </button>
                            )}
                            {!user && (
                                <>
                                    <DrawerNavButton label="היכרות עם המערכת" icon="about" active={path === '/about'} onClick={() => go('/about')} />
                                    <DrawerNavButton label="מדיניות פרטיות ותנאי שימוש" icon="privacy" active={path === '/privacy'} onClick={() => go('/privacy')} />
                                </>
                            )}
                        </div>
                    )}
                    {deleteStep === 'BUSINESS_CONFIRM' && (
                        <div className="p-2 text-center animate-fade-in">
                            <p className="text-sm font-bold text-gray-800 mb-3 leading-relaxed">
                                האם לבטל את רישום העסק והיומן לצמיתות?
                            </p>
                            <div className="flex gap-2">
                                <button
                                    onClick={handleCancelBusiness}
                                    disabled={loadingAction}
                                    className="flex-1 min-h-9 bg-red-600 hover:bg-red-700 disabled:bg-gray-300 text-white font-bold text-xs py-2 rounded-xl transition-all duration-200 cursor-pointer"
                                >
                                    כן, בטל
                                </button>
                                <button
                                    onClick={() => setDeleteStep('NONE')}
                                    className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs py-2 rounded-xl transition-all border border-gray-200"
                                >
                                    חזור
                                </button>
                            </div>
                        </div>
                    )}
                    {deleteStep === 'ACCOUNT_CONFIRM' && (
                        <div className="p-2 text-center animate-fade-in" dir="rtl">
                            {deleteError && (
                                <p className="text-xs font-bold text-red-600 bg-red-50 border border-red-100 rounded-xl p-2 mb-3 text-right">{deleteError}</p>
                            )}
                            <p className="text-sm font-bold text-gray-800 mb-4 leading-relaxed">
                                מחיקת החשבון תסיר את כל המידע והתורים שלך לצמיתות ולא ניתנת לשחזור.
                            </p>
                            <button
                                onClick={triggerSmsVerification}
                                disabled={isSendingSms}
                                className="w-full bg-red-50 text-red-600 border border-red-100 hover:bg-red-600 hover:text-white font-bold text-xs py-2.5 rounded-xl transition-all shadow-sm"
                            >
                                {isSendingSms ? 'שולח קוד באסמס...' : 'שלח קוד אימות ל-SMS'}
                            </button>
                            <button onClick={resetDeleteFlow} className="w-full mt-3 text-xs text-gray-400 hover:underline">
                                ביטול וחזרה
                            </button>
                        </div>
                    )}
                    {deleteStep === 'SMS_SENT' && (
                        <div className="p-2 text-center animate-fade-in" dir="rtl">
                            <p className="text-xs font-bold text-green-600 mb-1">קוד האימות נשלח בהצלחה</p>
                            <p className="text-[11px] text-gray-500 mb-3 leading-relaxed">
                                {deleteNotice || 'הזן את 4 הספרות שקיבלת ב-SMS.'}
                            </p>
                            {deleteError && (
                                <p className="text-xs font-bold text-red-600 bg-red-50 border border-red-100 rounded-xl p-2 mb-3 text-right">{deleteError}</p>
                            )}
                            <input
                                type="text"
                                inputMode="numeric"
                                maxLength={4}
                                placeholder="הזן 4 ספרות..."
                                value={smsCode}
                                onChange={(e) => {
                                    setDeleteError(null);
                                    setSmsCode(e.target.value.replace(/\D/g, '').slice(0, 4));
                                }}
                                className="w-full text-center px-4 py-2 border border-gray-200 rounded-xl text-sm font-bold bg-gray-50 focus:outline-none focus:ring-2 focus:ring-red-500 mb-4 tracking-widest"
                            />
                            <div className="flex gap-2">
                                <button
                                    onClick={handleConfirmDeleteAccount}
                                    disabled={smsCode.length !== 4 || loadingAction}
                                    className={`flex-1 font-bold text-xs py-2 rounded-xl text-white shadow-sm transition-all ${smsCode.length === 4 && !loadingAction
                                        ? 'bg-red-600 hover:bg-red-700'
                                        : 'bg-gray-300 cursor-not-allowed'
                                        }`}
                                >
                                    {loadingAction ? 'מוחק...' : 'מחק חשבון סופית'}
                                </button>
                                <button
                                    onClick={resetDeleteFlow}
                                    className="flex-1 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-xs py-2 rounded-xl transition-all border border-gray-200"
                                >
                                    ביטול
                                </button>
                            </div>
                        </div>
                    )}
                </div>
                {user && deleteStep === 'NONE' && (
                    <div className="mt-6 flex flex-col">
                        <div className="border-t border-gray-100 pt-4 flex flex-col gap-0.5">
                            <DrawerNavButton label="היכרות עם המערכת" icon="about" active={path === '/about'} onClick={() => go('/about')} />
                            <DrawerNavButton label="מדיניות פרטיות ותנאי שימוש" icon="privacy" active={path === '/privacy'} onClick={() => go('/privacy')} />
                            {user.role !== 'STAFF' && user.role !== 'BUSINESS_OWNER' && (
                                <DrawerNavButton label="הגדרות" icon="settings" active={path === '/profile'} onClick={() => go('/profile')} />
                            )}
                        </div>
                        <div className="mt-6 pt-6 border-t-2 border-gray-200">
                            <button
                                onClick={onLogout}
                                className="w-full text-right px-4 py-3 text-sm font-bold text-red-500 hover:bg-red-50 rounded-xl transition-all flex items-center gap-3 group cursor-pointer"
                            >
                                <svg className="w-4 h-4 text-red-500 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
                                </svg>
                                <span>התנתק מהמערכת</span>
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

export default NavbarDrawer;
