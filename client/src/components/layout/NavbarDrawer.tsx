import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { http } from '../../api/http';
import { SmartQueueLogo } from '../common/SmartQueueLogo';
import { openSmartQueueAssistant } from '../common/assistantEvents';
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

const NavbarDrawer: React.FC<NavbarDrawerProps> = ({ open, onClose, user, supportUnread, onLogout }) => {
    const { logout } = useAuth();
    const navigate = useNavigate();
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
        <div className={`fixed inset-0 z-50 transition-all duration-300 ${open ? 'visible' : 'invisible'}`} style={{ position: 'fixed', top: 0, right: 0, bottom: 0, left: 0 }} dir="rtl">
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
                                        className="py-2.5 px-3 rounded-xl text-xs font-black text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 transition-all cursor-pointer"
                                    >
                                        התחברות
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            onClose();
                                            navigate('/register');
                                        }}
                                        className="py-2.5 px-3 rounded-xl text-xs font-black text-white bg-blue-600 hover:bg-blue-700 shadow-sm transition-all cursor-pointer"
                                    >
                                        הרשמה
                                    </button>
                                </div>
                            )}
                            {user?.role === 'STAFF' && (
                                <>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            onClose();
                                            navigate('/staff-dashboard');
                                        }}
                                        className="w-full text-right px-4 py-3 text-sm font-bold text-indigo-700 bg-indigo-50/70 hover:bg-indigo-100/70 rounded-xl transition-all flex items-center gap-3 group cursor-pointer"
                                    >
                                        <svg className="w-4 h-4 text-indigo-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                            <rect x="3" y="4" width="18" height="18" rx="2" />
                                            <path d="M16 2v4M8 2v4M3 10h18" />
                                        </svg>
                                        <span>היומן שלי</span>
                                    </button>
                                    <button
                                        type="button"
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
                                        className="w-full text-right px-4 py-3 text-sm font-bold text-blue-700 bg-blue-50/70 hover:bg-blue-100/70 rounded-xl transition-all flex items-center gap-3 cursor-pointer"
                                    >
                                        <span>סנכרון ליומן Google</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            onClose();
                                            navigate('/staff-history');
                                        }}
                                        className="w-full text-right px-4 py-3 text-sm font-bold text-slate-800 bg-slate-50 hover:bg-slate-100 rounded-xl transition-all flex items-center gap-3 cursor-pointer"
                                    >
                                        <span>היסטוריית התורים שלי</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            onClose();
                                            navigate('/staff-profile');
                                        }}
                                        className="w-full text-right px-4 py-3 text-sm font-bold text-slate-700 hover:bg-slate-50 rounded-xl transition-all flex items-center gap-3 cursor-pointer"
                                    >
                                        <span>הגדרות ופרטי חשבון</span>
                                    </button>
                                </>
                            )}
                            {user?.role !== 'SUPER_ADMIN' && user?.role !== 'STAFF' && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        onClose();
                                        navigate(user?.role === 'BUSINESS_OWNER' ? '/business-home' : '/');
                                    }}
                                    className="w-full text-right px-4 py-3 text-sm font-bold text-gray-700 hover:bg-gray-50 rounded-xl transition-all flex items-center gap-3 group cursor-pointer"
                                >
                                    <svg className="w-4 h-4 text-slate-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6" />
                                    </svg>
                                    <span>דף הבית</span>
                                </button>
                            )}
                            {user?.role === 'CLIENT' && (
                                <>
                                    <button
                                        onClick={() => {
                                            onClose();
                                            navigate('/my-appointments');
                                        }}
                                        className="w-full text-right px-4 py-3 text-sm font-bold text-gray-700 hover:bg-gray-50 rounded-xl transition-all flex items-center gap-3 group cursor-pointer"
                                    >
                                        <svg className="w-4 h-4 text-blue-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                            <rect x="3" y="4" width="18" height="18" rx="2" />
                                            <path d="M16 2v4M8 2v4M3 10h18" />
                                        </svg>
                                        <span>התורים שלי</span>
                                    </button>
                                    <button
                                        onClick={() => {
                                            onClose();
                                            navigate('/favorites');
                                        }}
                                        className="w-full text-right px-4 py-3 text-sm font-bold text-gray-700 hover:bg-gray-50 rounded-xl transition-all flex items-center gap-3 group cursor-pointer"
                                    >
                                        <svg className="w-4 h-4 text-rose-500 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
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
                                        className="w-full text-right px-4 py-3 text-sm font-bold text-blue-700 bg-blue-50/80 hover:bg-blue-100/80 rounded-xl transition-all flex items-center gap-3 cursor-pointer"
                                    >
                                        <svg className="w-4 h-4 text-blue-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
                                        </svg>
                                        <span>עוזר קביעת תורים</span>
                                    </button>
                                    <div className="flex flex-col gap-1">
                                        <button
                                            type="button"
                                            onClick={() => setIsShareOpen(!isShareOpen)}
                                            className="w-full text-right px-4 py-3 text-sm font-bold text-emerald-700 bg-emerald-50/70 hover:bg-emerald-100/70 rounded-xl transition-all flex items-center justify-between group cursor-pointer"
                                        >
                                            <div className="flex items-center gap-3">
                                                <svg className="w-4 h-4 text-emerald-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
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
                                                    className="flex flex-col items-center justify-center gap-1 py-2 px-1 bg-white hover:bg-emerald-50 text-emerald-700 rounded-lg border border-gray-200 text-xs font-bold transition-all cursor-pointer"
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
                                                    className="flex flex-col items-center justify-center gap-1 py-2 px-1 bg-white hover:bg-blue-50 text-blue-700 rounded-lg border border-gray-200 text-xs font-bold transition-all cursor-pointer"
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
                                                    className="flex flex-col items-center justify-center gap-1 py-2 px-1 bg-white hover:bg-purple-50 text-purple-700 rounded-lg border border-gray-200 text-xs font-bold transition-all cursor-pointer"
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
                                    <button
                                        onClick={() => {
                                            onClose();
                                            navigate('/dashboard');
                                        }}
                                        className="w-full text-right px-4 py-3 text-sm font-bold text-blue-700 bg-blue-50/70 hover:bg-blue-100/70 rounded-xl transition-all flex items-center gap-3 group cursor-pointer"
                                    >
                                        <svg className="w-4 h-4 text-blue-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                            <rect x="3" y="3" width="7" height="7" rx="1" />
                                            <rect x="14" y="3" width="7" height="7" rx="1" />
                                            <rect x="14" y="14" width="7" height="7" rx="1" />
                                            <rect x="3" y="14" width="7" height="7" rx="1" />
                                        </svg>
                                        <span>לוח בקרה וניהול יומן</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            onClose();
                                            navigate('/business-history');
                                        }}
                                        className="w-full text-right px-4 py-3 text-sm font-bold text-slate-800 bg-slate-50 hover:bg-slate-100 rounded-xl transition-all flex items-center gap-3 cursor-pointer"
                                    >
                                        <svg className="w-4 h-4 text-slate-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M3 3v5h5" />
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 7v5l4 2" />
                                        </svg>
                                        <span>היסטוריית תורים ולקוחות</span>
                                    </button>
                                    <button
                                        onClick={() => {
                                            onClose();
                                            navigate('/business-subscription');
                                        }}
                                        className="w-full text-right px-4 py-3 text-sm font-bold text-amber-800 bg-amber-50/70 hover:bg-amber-100/70 rounded-xl transition-all flex items-center gap-3 group cursor-pointer"
                                    >
                                        <svg className="w-4 h-4 text-amber-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5l3.2-8.2L10 12l2-7 2 7 3.8-3.7L21 16.5" />
                                            <path strokeLinecap="round" d="M4 19.5h16" />
                                        </svg>
                                        <span>מנוי, מכסות ותמיכה</span>
                                    </button>
                                    <button
                                        onClick={() => {
                                            onClose();
                                            navigate('/business-invoices');
                                        }}
                                        className="w-full text-right px-4 py-3 text-sm font-bold text-emerald-700 bg-emerald-50/70 hover:bg-emerald-100/70 rounded-xl transition-all flex items-center gap-3 group cursor-pointer"
                                    >
                                        <svg className="w-4 h-4 text-emerald-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                        </svg>
                                        <span>הפקת חשבוניות וקבלות</span>
                                    </button>
                                    <button
                                        type="button"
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
                                        className="w-full text-right px-4 py-3 text-sm font-bold text-blue-700 bg-blue-50/70 hover:bg-blue-100/70 rounded-xl transition-all flex items-center gap-3 group cursor-pointer"
                                    >
                                        <svg className="w-4 h-4 text-blue-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                            <rect x="3" y="4" width="18" height="18" rx="2" />
                                            <path d="M16 2v4M8 2v4M3 10h18" />
                                        </svg>
                                        <span>סנכרון ליומן Google</span>
                                    </button>
                                </>
                            )}
                            {user?.role === 'SUPER_ADMIN' && (
                                <>
                                    <button type="button" onClick={() => { onClose(); navigate('/admin?tab=businesses'); }} className="w-full text-right px-4 py-3 text-sm font-black text-indigo-700 bg-indigo-50/80 hover:bg-indigo-100/80 rounded-xl transition-all flex items-center gap-3 cursor-pointer">
                                        <span>ניהול עסקים ומנויים</span>
                                    </button>
                                    <button type="button" onClick={() => { onClose(); navigate('/admin?tab=support'); }} className="w-full text-right px-4 py-3 text-sm font-black text-amber-800 bg-amber-50/80 hover:bg-amber-100/80 rounded-xl transition-all flex items-center justify-between gap-3 cursor-pointer">
                                        <span>מרכז פניות ותמיכה</span>
                                        {supportUnread > 0 && (
                                            <span className="min-w-[20px] h-5 px-1.5 bg-red-500 text-white text-[10px] font-black rounded-full flex items-center justify-center shrink-0">
                                                {supportUnread > 99 ? '99+' : supportUnread}
                                            </span>
                                        )}
                                    </button>
                                    <button type="button" onClick={() => { onClose(); navigate('/admin?tab=financial'); }} className="w-full text-right px-4 py-3 text-sm font-black text-emerald-800 bg-emerald-50/80 hover:bg-emerald-100/80 rounded-xl transition-all flex items-center gap-3 cursor-pointer">
                                        <span>דו״ח הכנסות ורווחיות</span>
                                    </button>
                                    <button type="button" onClick={() => { onClose(); navigate('/admin?tab=history'); }} className="w-full text-right px-4 py-3 text-sm font-black text-slate-800 bg-slate-50 hover:bg-slate-100 rounded-xl transition-all flex items-center gap-3 cursor-pointer">
                                        <span>היסטוריית פעילות מערכת</span>
                                    </button>
                                    <button type="button" onClick={() => { onClose(); navigate('/admin/billing'); }} className="w-full text-right px-4 py-3 text-sm font-black text-teal-800 bg-teal-50/80 hover:bg-teal-100/80 rounded-xl transition-all flex items-center gap-3 cursor-pointer">
                                        <span>גבייה ותשלומים</span>
                                    </button>
                                    <button type="button" onClick={() => { onClose(); openSmartQueueAssistant(); }} className="w-full text-right px-4 py-3 text-sm font-black text-blue-700 bg-blue-50/80 hover:bg-blue-100/80 rounded-xl transition-all flex items-center gap-3 cursor-pointer">
                                        <span>עוזר חכם (AI)</span>
                                    </button>
                                </>
                            )}
                            {(String(user?.role || '') === 'BUSINESS_OWNER' || String(user?.role || '') === 'ADMIN') && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        onClose();
                                        openSmartQueueAssistant();
                                    }}
                                    className="w-full text-right px-4 py-3 text-sm font-bold text-blue-700 bg-blue-50/80 hover:bg-blue-100/80 rounded-xl transition-all flex items-center gap-3 group cursor-pointer"
                                >
                                    <svg className="w-4 h-4 text-blue-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" />
                                    </svg>
                                    <span>עוזר חכם (AI)</span>
                                </button>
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
                                    className="w-full text-right px-4 py-3 text-sm font-bold text-indigo-700 bg-indigo-50/70 hover:bg-indigo-100/70 rounded-xl transition-all flex items-center gap-3 group cursor-pointer"
                                >
                                    <svg className="w-4 h-4 text-indigo-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 11c0 3.517-1.009 6.799-2.753 9.571m-3.44-2.04l.054-.09A13.916 13.916 0 008 11a4 4 0 118 0c0 1.017-.07 2.019-.203 3m-2.118 6.844A21.88 21.88 0 0015.171 17m3.839 1.132c.645-2.266.99-4.659.99-7.132A8 8 0 008 4.07M3 15.364c.64-1.319 1-2.8 1-4.364 0-1.457.39-2.823 1.07-4" />
                                    </svg>
                                    <span>הפעל {biometricCap.label}</span>
                                </button>
                            )}
                            {!user && (
                                <>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            onClose();
                                            navigate('/about');
                                        }}
                                        className="w-full text-right px-4 py-3 text-sm font-bold text-gray-700 hover:bg-gray-50 rounded-xl transition-all flex items-center gap-3 group cursor-pointer"
                                    >
                                        <svg className="w-4 h-4 text-blue-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                            <circle cx="12" cy="12" r="10" />
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 16v-4M12 8h.01" />
                                        </svg>
                                        <span>היכרות עם המערכת</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            onClose();
                                            navigate('/privacy');
                                        }}
                                        className="w-full text-right px-4 py-3 text-sm font-bold text-gray-700 hover:bg-gray-50 rounded-xl transition-all flex items-center gap-3 group cursor-pointer"
                                    >
                                        <svg className="w-4 h-4 text-slate-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                                        </svg>
                                        <span>מדיניות פרטיות ותנאי שימוש</span>
                                    </button>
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
                                    className="flex-1 bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs py-2 rounded-xl transition-all"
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
                        <div className="border-t border-gray-100 pt-4 flex flex-col gap-1.5">
                            <button
                                type="button"
                                onClick={() => {
                                    onClose();
                                    navigate('/about');
                                }}
                                className="w-full text-right px-4 py-3 text-sm font-bold text-gray-700 hover:bg-gray-50 rounded-xl transition-all flex items-center gap-3 group cursor-pointer"
                            >
                                <svg className="w-4 h-4 text-blue-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                    <circle cx="12" cy="12" r="10" />
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 16v-4M12 8h.01" />
                                </svg>
                                <span>היכרות עם המערכת</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    onClose();
                                    navigate('/privacy');
                                }}
                                className="w-full text-right px-4 py-3 text-sm font-bold text-gray-700 hover:bg-gray-50 rounded-xl transition-all flex items-center gap-3 group cursor-pointer"
                            >
                                <svg className="w-4 h-4 text-slate-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                                </svg>
                                <span>מדיניות פרטיות ותנאי שימוש</span>
                            </button>
                            {user.role !== 'STAFF' && (
                                <button
                                    onClick={() => {
                                        onClose();
                                        navigate('/profile');
                                    }}
                                    className="w-full text-right px-4 py-3 text-sm font-bold text-gray-700 hover:bg-gray-50 rounded-xl transition-all flex items-center gap-3 group cursor-pointer"
                                >
                                    <svg className="w-4 h-4 text-slate-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                        <circle cx="12" cy="12" r="3" />
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-2 2 2 2 0 01-2-2v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83 0 2 2 0 010-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 01-2-2 2 2 0 012-2h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 010-2.83 2 2 0 012.83 0l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 012-2 2 2 0 012 2v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 0 2 2 0 010 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 012 2 2 2 0 01-2 2h-.09a1.65 1.65 0 00-1.51 1z" />
                                    </svg>
                                    <span>הגדרות</span>
                                </button>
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
