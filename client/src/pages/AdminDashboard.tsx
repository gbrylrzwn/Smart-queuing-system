import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/layout/Navbar';
import { showConfirm, showToast } from '../components/common/GlobalAlertModal';
import InfrastructureQuickLinks from '../components/admin/InfrastructureQuickLinks';
import OperatingExpensesPanel from '../components/admin/OperatingExpensesPanel';
import UserAdminPanel from '../components/admin/UserAdminPanel';
import TrafficPanel from '../components/admin/TrafficPanel';
import HebrewDatePicker from '../components/common/HebrewDatePicker';
import { formatHebrewFullDate } from '../utils/hebrewCalendar';

const toInternationalPhone = (raw?: string | null) => {
    const digits = String(raw || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.startsWith('00')) return digits.slice(2);
    if (digits.startsWith('0')) return `972${digits.slice(1)}`;
    return digits;
};

const supportStatusLabel = (status?: string | null) => {
    if (status === 'IN_PROGRESS') return 'בטיפול';
    if (status === 'RESOLVED') return 'טופלה';
    if (status === 'OPEN') return 'פתוחה';
    return 'ללא סטטוס';
};

const supportBubbleTime = (value?: string | null) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString('he-IL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

const paidLockLabel = (biz: any) => {
    if (!biz || biz.subscriptionStatus !== 'ACTIVE' || !biz.subscriptionPaidUntil) return '';
    const until = new Date(biz.subscriptionPaidUntil);
    if (Number.isNaN(until.getTime()) || until.getTime() <= Date.now()) return '';
    return until.toLocaleDateString('he-IL');
};

const formatIls = (value: number, digits = 0) => {
    const numeric = Number(value) || 0;
    const amount = Math.abs(numeric).toLocaleString('he-IL', {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
    });
    return `\u2066${numeric < 0 ? '-' : ''}₪${amount}\u2069`;
};

type AdminTab = 'BUSINESSES' | 'FINANCIAL' | 'TRAFFIC' | 'SUPPORT' | 'HISTORY' | 'USERS' | 'LINKS';
type AdminNavGroupId = 'business' | 'finance' | 'analytics' | 'support';
type AdminNavIcon = 'businesses' | 'users' | 'chart' | 'billing' | 'traffic' | 'history' | 'support' | 'links';

type AdminNavItem =
    | { kind: 'tab'; tab: AdminTab; label: string; icon: AdminNavIcon }
    | { kind: 'link'; href: string; label: string; icon: AdminNavIcon };

const ADMIN_NAV_GROUPS: { id: AdminNavGroupId; label: string; items: AdminNavItem[] }[] = [
    {
        id: 'business',
        label: 'עסקים ומנויים',
        items: [
            { kind: 'tab', tab: 'BUSINESSES', label: 'ניהול עסקים ומנויים', icon: 'businesses' },
            { kind: 'tab', tab: 'USERS', label: 'ניהול משתמשים ולקוחות', icon: 'users' },
        ],
    },
    {
        id: 'finance',
        label: 'כספים וגבייה',
        items: [
            { kind: 'tab', tab: 'FINANCIAL', label: 'דו״ח הכנסות ורווחיות', icon: 'chart' },
            { kind: 'link', href: '/admin/billing', label: 'גבייה ותשלומים', icon: 'billing' },
        ],
    },
    {
        id: 'analytics',
        label: 'אנליטיקה ומעקב',
        items: [
            { kind: 'tab', tab: 'TRAFFIC', label: 'תנועת מבקרים', icon: 'traffic' },
            { kind: 'tab', tab: 'HISTORY', label: 'היסטוריית פעילות מערכת', icon: 'history' },
        ],
    },
    {
        id: 'support',
        label: 'תמיכה ותשתיות',
        items: [
            { kind: 'tab', tab: 'SUPPORT', label: 'מרכז פניות ותמיכה', icon: 'support' },
            { kind: 'tab', tab: 'LINKS', label: 'פורטל תשתיות וספקים', icon: 'links' },
        ],
    },
];

const NAV_ACTIVE = 'bg-blue-600 text-white border-blue-600 shadow-sm';
const NAV_IDLE = 'bg-white text-slate-700 border-slate-200 hover:bg-slate-200/70';
const SECONDARY_ACTION = 'inline-flex items-center justify-center gap-1.5 min-h-9 px-3.5 py-2 rounded-xl text-xs font-black bg-white text-slate-700 border border-slate-200 hover:bg-slate-100 transition-all duration-200 cursor-pointer';

const adminNavGroupForTab = (tab: AdminTab): AdminNavGroupId => {
    if (tab === 'USERS' || tab === 'BUSINESSES') return 'business';
    if (tab === 'FINANCIAL') return 'finance';
    if (tab === 'TRAFFIC' || tab === 'HISTORY') return 'analytics';
    return 'support';
};

const AdminGlyph: React.FC<{ name: 'mail' | 'message' | 'chat' | 'send' | 'sparkles' | 'chevron'; className?: string }> = ({ name, className = 'w-4 h-4' }) => {
    const common = {
        viewBox: '0 0 24 24',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 2,
        strokeLinecap: 'round' as const,
        strokeLinejoin: 'round' as const,
        className,
        'aria-hidden': true,
    };
    if (name === 'mail') {
        return (
            <svg {...common}>
                <rect width="20" height="16" x="2" y="4" rx="2" />
                <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
            </svg>
        );
    }
    if (name === 'message') {
        return (
            <svg {...common}>
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
        );
    }
    if (name === 'chat') {
        return (
            <svg {...common}>
                <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
            </svg>
        );
    }
    if (name === 'send') {
        return (
            <svg {...common}>
                <path d="m22 2-7 20-4-9-9-4Z" />
                <path d="M22 2 11 13" />
            </svg>
        );
    }
    if (name === 'chevron') {
        return (
            <svg {...common}>
                <path d="m6 9 6 6 6-6" />
            </svg>
        );
    }
    return (
        <svg {...common}>
            <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
            <path d="M20 3v4" />
            <path d="M22 5h-4" />
            <path d="M4 17v2" />
            <path d="M5 18H3" />
        </svg>
    );
};

const AdminNavGlyph: React.FC<{ name: AdminNavIcon; className?: string }> = ({ name, className = 'w-4 h-4 shrink-0' }) => {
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
    if (name === 'businesses') {
        return <svg {...common}><path d="M3 21h18" /><path d="M5 21V7l7-4 7 4v14" /><path d="M9 21v-6h6v6" /><path d="M9 9h.01M15 9h.01M9 13h.01M15 13h.01" /></svg>;
    }
    if (name === 'users') {
        return <svg {...common}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>;
    }
    if (name === 'chart') {
        return <svg {...common}><path d="M3 3v18h18" /><path d="M7 14l4-4 3 3 5-6" /></svg>;
    }
    if (name === 'billing') {
        return <svg {...common}><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M2 10h20" /></svg>;
    }
    if (name === 'traffic') {
        return <svg {...common}><path d="M22 12h-4l-3 9L9 3l-3 9H2" /></svg>;
    }
    if (name === 'history') {
        return <svg {...common}><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l4 2" /></svg>;
    }
    if (name === 'support') {
        return <svg {...common}><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>;
    }
    return <svg {...common}><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" /><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" /></svg>;
};

const AdminGroupedNav: React.FC<{
    activeTab: AdminTab;
    openGroup: AdminNavGroupId | null;
    supportUnread: number;
    onToggleGroup: (id: AdminNavGroupId) => void;
    onSelectTab: (tab: AdminTab) => void;
    onNavigate: (href: string) => void;
}> = ({ activeTab, openGroup, supportUnread, onToggleGroup, onSelectTab, onNavigate }) => {
    const currentGroup = adminNavGroupForTab(activeTab);
    const rootRef = useRef<HTMLDivElement>(null);
    const menuRef = useRef<HTMLDivElement>(null);
    const [menuSide, setMenuSide] = useState<'right' | 'left'>('right');

    useEffect(() => {
        if (!openGroup) return;
        const closeIfOutside = (event: MouseEvent) => {
            if (!rootRef.current?.contains(event.target as Node)) onToggleGroup(openGroup);
        };
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') onToggleGroup(openGroup);
        };
        document.addEventListener('mousedown', closeIfOutside);
        document.addEventListener('keydown', closeOnEscape);
        return () => {
            document.removeEventListener('mousedown', closeIfOutside);
            document.removeEventListener('keydown', closeOnEscape);
        };
    }, [openGroup, onToggleGroup]);

    useLayoutEffect(() => {
        if (!openGroup) {
            setMenuSide('right');
            return;
        }
        const placeMenu = () => {
            const menu = menuRef.current;
            const anchor = menu?.parentElement;
            if (!menu || !anchor) return;
            const anchorRect = anchor.getBoundingClientRect();
            const width = menu.offsetWidth;
            const pad = 8;
            const overflowsLeft = anchorRect.right - width < pad;
            const fitsOnLeftEdge = anchorRect.left + width <= window.innerWidth - pad;
            const side = overflowsLeft && fitsOnLeftEdge ? 'left' : 'right';
            setMenuSide((current) => (current === side ? current : side));
        };
        placeMenu();
        window.addEventListener('resize', placeMenu);
        return () => window.removeEventListener('resize', placeMenu);
    }, [openGroup]);

    return (
        <div ref={rootRef} className="relative z-30 min-w-0">
            <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label="נושאי לוח הבקרה">
                {ADMIN_NAV_GROUPS.map((group) => {
                    const isCurrent = group.id === currentGroup;
                    const isOpen = group.id === openGroup;
                    const activeItem = group.items.find((item) => item.kind === 'tab' && item.tab === activeTab);
                    return (
                        <div key={group.id} className="relative">
                            <button
                                type="button"
                                aria-expanded={isOpen}
                                aria-haspopup="menu"
                                onClick={() => onToggleGroup(group.id)}
                                className={`inline-flex items-center gap-2 min-h-9 px-3.5 py-2 rounded-xl text-xs font-black transition-all duration-200 cursor-pointer border ${isCurrent
                                    ? NAV_ACTIVE
                                    : isOpen
                                        ? 'bg-slate-100 text-slate-800 border-slate-300'
                                        : NAV_IDLE
                                    }`}
                            >
                                <span className="inline-flex flex-col items-start leading-tight text-right">
                                    <span>{group.label}</span>
                                    {isCurrent && activeItem && activeItem.kind === 'tab' && (
                                        <span className="text-[10px] font-bold opacity-80">{activeItem.label}</span>
                                    )}
                                </span>
                                {group.id === 'support' && supportUnread > 0 && (
                                    <span className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-black flex items-center justify-center ${isCurrent ? 'bg-white text-blue-700' : 'bg-red-500 text-white'}`}>
                                        {supportUnread > 99 ? '99+' : supportUnread}
                                    </span>
                                )}
                                <AdminGlyph name="chevron" className={`w-3.5 h-3.5 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                            </button>
                            {isOpen && (
                                <div
                                    ref={menuRef}
                                    role="menu"
                                    aria-label={group.label}
                                    className={`absolute top-full mt-2 z-50 min-w-[220px] max-w-[calc(100vw-1rem)] bg-white border border-slate-200 shadow-lg rounded-xl p-1.5 flex flex-col gap-0.5 ${menuSide === 'left' ? 'left-0' : 'right-0'}`}
                                >
                                    {group.items.map((item) => {
                                        if (item.kind === 'link') {
                                            return (
                                                <button
                                                    key={item.href}
                                                    type="button"
                                                    role="menuitem"
                                                    onClick={() => onNavigate(item.href)}
                                                    className="w-full text-right min-h-9 px-3 py-2 rounded-lg text-xs font-black text-slate-700 hover:bg-slate-50 transition-colors duration-150 cursor-pointer inline-flex items-center gap-2"
                                                >
                                                    <AdminNavGlyph name={item.icon} className="w-4 h-4 shrink-0 text-slate-400" />
                                                    <span className="leading-5">{item.label}</span>
                                                </button>
                                            );
                                        }
                                        const active = activeTab === item.tab;
                                        return (
                                            <button
                                                key={item.tab}
                                                type="button"
                                                role="menuitem"
                                                aria-current={active ? 'page' : undefined}
                                                onClick={() => onSelectTab(item.tab)}
                                                className={`w-full text-right min-h-9 px-3 py-2 rounded-lg text-xs font-black transition-colors duration-150 cursor-pointer inline-flex items-center gap-2 ${active ? 'bg-blue-50 text-blue-600' : 'text-slate-700 hover:bg-slate-50'}`}
                                            >
                                                <AdminNavGlyph name={item.icon} className={`w-4 h-4 shrink-0 ${active ? 'text-blue-600' : 'text-slate-400'}`} />
                                                <span className="leading-5">{item.label}</span>
                                                {item.tab === 'SUPPORT' && supportUnread > 0 && (
                                                    <span className="ms-auto min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-black flex items-center justify-center bg-red-500 text-white">
                                                        {supportUnread > 99 ? '99+' : supportUnread}
                                                    </span>
                                                )}
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

const ADMIN_TAB_COPY: Record<AdminTab, { title: string; subtitle: string }> = {
    BUSINESSES: {
        title: 'ניהול עסקים, תמחור מנויים ומכסות SMS',
        subtitle: 'בקרה מלאה על כל העסקים בפלטפורמה, התאמת תעריף מנוי אישי ומניעת חריגות הודעות.',
    },
    SUPPORT: {
        title: 'מרכז פניות ותמיכה',
        subtitle: 'תיבת שיחות לפי עסק, מענה באפליקציה וקישור ישיר לוואטסאפ, מסרון ואימייל.',
    },
    FINANCIAL: {
        title: 'דו״ח הכנסות ורווחיות פלטפורמה',
        subtitle: 'מעקב הכנסות שנגבו בפועל, קיזוז עלויות הודעות יוצאות וחישוב רווח נקי לפי עסק וחודש.',
    },
    TRAFFIC: {
        title: 'תנועת מבקרים באתר',
        subtitle: 'מבקרים ייחודיים וצפיות, כולל גולשים שלא נרשמו, ואחוז המרה להרשמה.',
    },
    HISTORY: {
        title: 'היסטוריית פעילות מערכת',
        subtitle: 'הרשמות, תשלומי מנוי, אישורים, עדכוני ניסיון והעברות בעלות, עם חיפוש ומחיקה של רשומות ישנות.',
    },
    USERS: {
        title: 'ניהול משתמשים ולקוחות',
        subtitle: 'חיפוש משתמשים, חסימה מיידית והסרה מלאה של חשבון.',
    },
    LINKS: {
        title: 'פורטל תשתיות וספקים',
        subtitle: 'גישה ישירה לממשקי הניהול החיצוניים, ספקי התקשורת והסליקה ותשתיות הענן של המערכת.',
    },
};

const adminTabFromQuery = (tabQuery: string): AdminTab => {
    if (tabQuery === 'financial') return 'FINANCIAL';
    if (tabQuery === 'traffic') return 'TRAFFIC';
    if (tabQuery === 'support') return 'SUPPORT';
    if (tabQuery === 'history') return 'HISTORY';
    if (tabQuery === 'users') return 'USERS';
    if (tabQuery === 'links' || tabQuery === 'infrastructure') return 'LINKS';
    return 'BUSINESSES';
};

const adminTabToQuery = (tab: AdminTab): string => {
    if (tab === 'FINANCIAL') return 'financial';
    if (tab === 'TRAFFIC') return 'traffic';
    if (tab === 'SUPPORT') return 'support';
    if (tab === 'HISTORY') return 'history';
    if (tab === 'USERS') return 'users';
    if (tab === 'LINKS') return 'links';
    return 'businesses';
};

const legacyBusinessId = (message?: string | null) => {
    const match = String(message || '').match(/#(\d+)/);
    return match ? Number(match[1]) : null;
};

const pendingSmsAmount = (messages?: any[]) => {
    let pending: number | null = null;
    for (const message of messages || []) {
        const body = String(message?.body || '');
        const request = body.match(/בקשת תוספת מכסת SMS:\s*\+(\d+)/);
        if (request && !message.fromPlatform && !message.fromAdmin && !message.isAutoReply) {
            const amount = Number(request[1]);
            if (Number.isInteger(amount) && amount >= 1 && amount <= 10000) pending = amount;
        }
        const approved = body.match(/אושרה תוספת של\s+(\d+)\s+הודעות SMS/);
        if (approved && message.fromPlatform && !message.isAutoReply && pending === Number(approved[1])) {
            pending = null;
        }
    }
    return pending;
};

const activityTypeLabel = (type?: string) => {
    if (type === 'REGISTRATION') return 'הרשמה';
    if (type === 'PAYMENT') return 'תשלום';
    if (type === 'APPROVAL') return 'אישור';
    if (type === 'TRIAL') return 'תקופת ניסיון';
    if (type === 'TRANSFER') return 'העברת בעלות';
    return 'פעילות';
};

const jerusalemDateKey = (value?: string | null) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jerusalem',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).format(date);
};

const trialEndParts = (value?: string | null) => {
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    const key = jerusalemDateKey(value);
    const days = Math.ceil((date.getTime() - Date.now()) / 86400000);
    return {
        key,
        gregorian: date.toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'long', year: 'numeric' }),
        hebrew: key ? formatHebrewFullDate(key) : '',
        days,
        remainingLabel: days <= 0 ? 'התקופה הסתיימה' : days === 1 ? 'נותר יום אחד' : `נותרו ${days} ימים`,
    };
};

const AdminDashboard: React.FC = () => {
    const { user } = useAuth();
    const navigate = useNavigate();


    const [searchParams, setSearchParams] = useSearchParams();
    const tabQuery = (searchParams.get('tab') || '').toLowerCase();
    const activeTab = adminTabFromQuery(tabQuery);
    const [openNavGroup, setOpenNavGroup] = useState<AdminNavGroupId | null>(null);
    const setActiveTab = (tab: AdminTab) => {
        const next = adminTabToQuery(tab);
        setOpenNavGroup(null);
        setSearchParams(next === 'businesses' ? {} : { tab: next }, { replace: true });
    };
    const [stats, setStats] = useState<any>(null);
    const [businesses, setBusinesses] = useState<any[]>([]);
    const [financialData, setFinancialData] = useState<any>(null);
    const [feeEdits, setFeeEdits] = useState<{ [businessId: number]: string }>({});
    const [quotaEdits, setQuotaEdits] = useState<{ [businessId: number]: string }>({});
    const [maintenanceMode, setMaintenanceMode] = useState<boolean>(false);
    const [launchFreezeMode, setLaunchFreezeMode] = useState<boolean>(false);
    const [defaultBusinessStatus, setDefaultBusinessStatus] = useState<'TRIAL' | 'SUSPENDED'>('TRIAL');
    const [defaultTrialDays, setDefaultTrialDays] = useState<string>('14');
    const [policyTargetBizId, setPolicyTargetBizId] = useState<string>('NEW_ONLY');

    const [savingSettings, setSavingSettings] = useState<boolean>(false);
    const [searchTerm, setSearchTerm] = useState<string>('');
    const [selectedSubBiz, setSelectedSubBiz] = useState<any | null>(null);

    const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'TRIAL' | 'SUSPENDED'>('ALL');

    const [loading, setLoading] = useState<boolean>(true);
    const [supportMessages, setSupportMessages] = useState<any[]>([]);
    const [supportConversations, setSupportConversations] = useState<any[]>([]);
    const [supportUnread, setSupportUnread] = useState<number>(0);
    const [selectedBusinessId, setSelectedBusinessId] = useState<number | null>(null);
    const [activeConversation, setActiveConversation] = useState<any | null>(null);
    const [supportQuery, setSupportQuery] = useState<string>('');
    const [supportFilter, setSupportFilter] = useState<'ALL' | 'UNREAD' | 'IN_PROGRESS' | 'RESOLVED' | 'ARCHIVE'>('ALL');
    const [selectedLegacyId, setSelectedLegacyId] = useState<number | null>(null);
    const [activityRows, setActivityRows] = useState<any[]>([]);
    const [activityQuery, setActivityQuery] = useState('');
    const [activityFrom, setActivityFrom] = useState('');
    const [activityTo, setActivityTo] = useState('');
    const [activityLoading, setActivityLoading] = useState(false);
    const [clearingActivity, setClearingActivity] = useState(false);
    const [activityTrashOpen, setActivityTrashOpen] = useState(false);
    const [activityTrashRows, setActivityTrashRows] = useState<any[]>([]);
    const [activityTrashLoading, setActivityTrashLoading] = useState(false);
    const [smsProviderAlert, setSmsProviderAlert] = useState(false);
    const [resettingSmsAlert, setResettingSmsAlert] = useState(false);
    const [approvingSms, setApprovingSms] = useState(false);
    const [detailPendingSms, setDetailPendingSms] = useState<number | null>(null);
    const [replyDraft, setReplyDraft] = useState<string>('');
    const [replySending, setReplySending] = useState<boolean>(false);
    const [aiDrafting, setAiDrafting] = useState<boolean>(false);
    const [updatingId, setUpdatingId] = useState<number | null>(null);
    const [bizPackages, setBizPackages] = useState<any[]>([]);
    const [detailDraft, setDetailDraft] = useState({ name: '', category: 'HAIR_SALON', address: '', contactPhone: '' });
    const [trialCalendarMode, setTrialCalendarMode] = useState<'gregorian' | 'hebrew'>('gregorian');

    const fetchAllAdminData = async () => {
        try {
            setLoading(true);
            const [overviewRes, financeRes] = await Promise.all([
                axiosClient.get('/admin/overview'),
                axiosClient.get('/admin/financial-report'),
            ]);

            const bizList = overviewRes.data.businesses || [];
            setStats(overviewRes.data.stats);
            setBusinesses(bizList);
            setSupportMessages(overviewRes.data.supportMessages || []);
            setSupportUnread(Number(overviewRes.data.stats?.supportUnread || 0));
            setFinancialData(financeRes.data);
            loadSupportConversations().catch(() => undefined);

            const initialFees: { [id: number]: string } = {};
            bizList.forEach((b: any) => {
                initialFees[b.id] = String(b.monthlyFee ?? 99);
            });
            setFeeEdits(initialFees);
            const initialQuotas: { [id: number]: string } = {};
            bizList.forEach((b: any) => {
                initialQuotas[b.id] = String(b.smsQuota ?? 150);
            });
            setQuotaEdits(initialQuotas);

            const settingsRes = await axiosClient.get('/admin/settings');
            if (settingsRes.data?.settings) {
                setMaintenanceMode(Boolean(settingsRes.data.settings.maintenanceMode));
                setLaunchFreezeMode(Boolean(settingsRes.data.settings.launchFreezeMode));
                if (settingsRes.data.settings.defaultBusinessStatus) {
                    setDefaultBusinessStatus(settingsRes.data.settings.defaultBusinessStatus);
                }
                if (settingsRes.data.settings.defaultTrialDays !== undefined) {
                    setDefaultTrialDays(String(settingsRes.data.settings.defaultTrialDays));
                }

            }





        } catch (err: any) {
            showToast(err.response?.data?.error || 'אין לך הרשאה לצפות במסך זה.');
            navigate('/');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (!user) return;
        if (user.role !== 'SUPER_ADMIN') {
            navigate('/', { replace: true });
            return;
        }
        fetchAllAdminData();
        axiosClient.get('/admin/sms-provider-alert').then((res) => setSmsProviderAlert(Boolean(res.data?.exhausted))).catch(() => undefined);
    }, [user?.id, user?.role]);

    const navTabRef = useRef(activeTab);
    useEffect(() => {
        if (navTabRef.current === activeTab) return;
        navTabRef.current = activeTab;
        setOpenNavGroup(null);
    }, [activeTab]);

    useEffect(() => {
        if (user?.role !== 'SUPER_ADMIN' || activeTab !== 'HISTORY') return;
        loadActivity();
    }, [user?.role, activeTab]);

    useEffect(() => {
        if (user?.role !== 'SUPER_ADMIN' || activeTab !== 'SUPPORT') return;
        const timer = window.setInterval(() => {
            loadSupportConversations().catch(() => undefined);
            if (selectedBusinessId) {
                axiosClient.get(`/admin/support/businesses/${selectedBusinessId}`).then((res) => {
                    setActiveConversation(res.data?.conversation || null);
                    setSupportUnread(Number(res.data?.unreadCount || 0));
                }).catch(() => undefined);
            }
        }, 8000);
        return () => window.clearInterval(timer);
    }, [user?.role, activeTab, selectedBusinessId]);

    const applyBusinessUpdate = (updated: any) => {
        setBusinesses((prev) => {
            const next = prev.map((biz) => (
                biz.id === updated.id
                    ? { ...biz, ...updated, owner: updated.owner || biz.owner, _count: updated._count || biz._count }
                    : biz
            ));
            setStats((current: any) => current ? {
                ...current,
                totalBusinesses: next.length,
                activeBusinesses: next.filter((biz) => biz.subscriptionStatus === 'ACTIVE').length,
                trialBusinesses: next.filter((biz) => biz.subscriptionStatus === 'TRIAL').length,
                suspendedBusinesses: next.filter((biz) => biz.subscriptionStatus === 'SUSPENDED').length,
            } : current);
            return next;
        });
        setFeeEdits((prev) => ({ ...prev, [updated.id]: String(updated.monthlyFee ?? prev[updated.id] ?? 99) }));
        setQuotaEdits((prev) => ({ ...prev, [updated.id]: String(updated.smsQuota ?? prev[updated.id] ?? 150) }));
        setSelectedSubBiz((prev: any) => (
            prev && prev.id === updated.id
                ? { ...prev, ...updated, owner: updated.owner || prev.owner, _count: updated._count || prev._count }
                : prev
        ));
    };

    const handleUpdateSubscription = async (businessId: number, payload: any) => {
        try {
            setUpdatingId(businessId);
            const token = localStorage.getItem('token');
            const res = await axiosClient.put(
                `/admin/businesses/${businessId}/subscription`,
                payload,
                token ? { headers: { Authorization: `Bearer ${token}` } } : undefined
            );
            if (res.data?.business) applyBusinessUpdate(res.data.business);
            showToast(res.data?.message || 'הגדרות המנוי והתעריף עודכנו בהצלחה.');
        } catch (err: any) {
            showToast(err.response?.data?.error || 'נכשלנו בעדכון הגדרות המנוי.');
        } finally {
            setUpdatingId(null);
        }
    };

    const requestSuspend = (biz: any) => {
        const lock = paidLockLabel(biz);
        if (lock) {
            showToast(`מנוי משולם ומוגן עד ${lock}. לא ניתן להשעות, לבטל או לשנות את המנוי עד תום המחזור ששולם.`);
            return;
        }
        handleUpdateSubscription(biz.id, { subscriptionStatus: 'SUSPENDED' });
    };

    const saveTrialEnd = async (biz: any, isoDate: string) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return;
        await handleUpdateSubscription(biz.id, {
            trialEndsAt: new Date(`${isoDate}T12:00:00.000Z`).toISOString(),
        });
    };

    const openBusinessDetails = (biz: any) => {
        setSelectedSubBiz(biz);
        setDetailPendingSms(null);
        setDetailDraft({
            name: biz.name || '',
            category: biz.category || 'HAIR_SALON',
            address: biz.address || '',
            contactPhone: biz.contactPhone || '',
        });
        axiosClient.get(`/admin/businesses/${biz.id}/packages`)
            .then((res) => setBizPackages(res.data.packages || []))
            .catch(() => setBizPackages([]));
        axiosClient.get(`/admin/support/businesses/${biz.id}`)
            .then((res) => setDetailPendingSms(pendingSmsAmount(res.data?.conversation?.messages)))
            .catch(() => setDetailPendingSms(null));
    };

    const saveBusinessDetails = async () => {
        if (!selectedSubBiz) return;
        try {
            setUpdatingId(selectedSubBiz.id);
            const res = await axiosClient.put(`/admin/businesses/${selectedSubBiz.id}`, detailDraft);
            if (res.data?.business) applyBusinessUpdate(res.data.business);
            showToast(res.data?.message || 'פרטי העסק נשמרו.');
        } catch (err: any) {
            showToast(err.response?.data?.error || 'שמירת פרטי העסק נכשלה.');
        } finally {
            setUpdatingId(null);
        }
    };

    const togglePackage = async (pkg: any) => {
        try {
            const res = await axiosClient.put(`/admin/packages/${pkg.id}`, { isActive: !pkg.isActive });
            setBizPackages((prev) => prev.map((item) => item.id === pkg.id ? { ...item, isActive: res.data?.package?.isActive ?? !pkg.isActive } : item));
            showToast(res.data?.message || 'סטטוס הכרטיסייה עודכן.');
        } catch (err: any) {
            showToast(err.response?.data?.error || 'עדכון הכרטיסייה נכשל.');
        }
    };

    const loadSupportConversations = async () => {
        const res = await axiosClient.get('/admin/support/conversations');
        setSupportConversations(Array.isArray(res.data?.conversations) ? res.data.conversations : []);
        setSupportUnread(Number(res.data?.unreadCount || 0));
    };

    const openSupportConversation = async (businessId: number) => {
        setSelectedLegacyId(null);
        setSelectedBusinessId(businessId);
        const res = await axiosClient.get(`/admin/support/businesses/${businessId}`);
        setActiveConversation(res.data?.conversation || null);
        setSupportUnread(Number(res.data?.unreadCount || 0));
        await loadSupportConversations();
    };

    const sendSupportReply = async () => {
        if (!selectedBusinessId || replyDraft.trim().length < 1) {
            showToast('כתבו תשובה לבעל העסק.');
            return;
        }
        try {
            setReplySending(true);
            const res = await axiosClient.post(`/admin/support/businesses/${selectedBusinessId}/reply`, { message: replyDraft.trim() });
            setReplyDraft('');
            if (res.data?.conversation) setActiveConversation(res.data.conversation);
            if (res.data?.unreadCount !== undefined) setSupportUnread(Number(res.data.unreadCount));
            await loadSupportConversations();
            showToast('התשובה נשלחה לבעל העסק.');
        } catch (err: any) {
            showToast(err.response?.data?.error || 'שליחת התשובה נכשלה.');
        } finally {
            setReplySending(false);
        }
    };

    const suggestSupportReply = async () => {
        if (!selectedBusinessId) return;
        try {
            setAiDrafting(true);
            const res = await axiosClient.post(`/admin/support/businesses/${selectedBusinessId}/suggest-reply`);
            if (res.data?.draft) setReplyDraft(String(res.data.draft));
        } catch (err: any) {
            showToast(err.response?.data?.error || 'לא הצלחנו להציע ניסוח.');
        } finally {
            setAiDrafting(false);
        }
    };

    const deleteSupportThread = async (businessId: number) => {
        if (!window.confirm('למחוק את שרשור הפנייה הזה? השיחה תוסר ממרכז התמיכה.')) return;
        try {
            const res = await axiosClient.delete(`/admin/support/businesses/${businessId}`);
            if (selectedBusinessId === businessId) {
                setSelectedBusinessId(null);
                setActiveConversation(null);
            }
            if (res.data?.unreadCount !== undefined) setSupportUnread(Number(res.data.unreadCount));
            await loadSupportConversations();
            showToast('השיחה נמחקה.');
        } catch (err: any) {
            showToast(err.response?.data?.error || 'מחיקת השיחה נכשלה.');
        }
    };

    const deleteLegacyAlert = async (id: number) => {
        if (!window.confirm('למחוק את הפנייה הישנה מהארכיון?')) return;
        try {
            await axiosClient.delete(`/admin/support/alerts/${id}`);
            setSupportMessages((prev) => prev.filter((item) => item.id !== id));
            if (selectedLegacyId === id) setSelectedLegacyId(null);
            showToast('הפנייה נמחקה מהארכיון.');
        } catch (err: any) {
            showToast(err.response?.data?.error || 'מחיקת הפנייה נכשלה.');
        }
    };

    const loadActivityTrash = async () => {
        const res = await axiosClient.get('/admin/activity', { params: { trash: '1' } });
        const events = Array.isArray(res.data?.events) ? res.data.events : [];
        setActivityTrashRows(events);
        return events;
    };

    const loadActivity = async (filters?: { q?: string; from?: string; to?: string }) => {
        const next = {
            q: filters?.q ?? activityQuery,
            from: filters?.from ?? activityFrom,
            to: filters?.to ?? activityTo,
        };
        setActivityLoading(true);
        try {
            const [res] = await Promise.all([
                axiosClient.get('/admin/activity', { params: next }),
                loadActivityTrash().catch(() => undefined),
            ]);
            setActivityRows(Array.isArray(res.data?.events) ? res.data.events : []);
        } catch (err: any) {
            showToast(err.response?.data?.error || 'טעינת היסטוריית הפעילות נכשלה.');
        } finally {
            setActivityLoading(false);
        }
    };

    const openActivityTrash = async () => {
        setActivityTrashOpen(true);
        setActivityTrashLoading(true);
        try {
            await loadActivityTrash();
        } catch (err: any) {
            showToast(err.response?.data?.error || 'טעינת סל המחזור נכשלה.');
        } finally {
            setActivityTrashLoading(false);
        }
    };

    const confirmHistoryDelete = (message: string) => showConfirm({
        title: 'מחיקה לצמיתות',
        message,
        confirmText: 'כן, מחק לצמיתות',
        cancelText: 'ביטול',
        isDanger: true,
    });

    const deleteActivity = async (id: number) => {
        const ok = await showConfirm({
            title: 'העברה לסל מחזור',
            message: 'להעביר את רשומת הפעילות הזו לסל מחזור? אפשר לשחזר אותה אחר כך.',
            confirmText: 'כן, העבר לסל',
            cancelText: 'ביטול',
            isDanger: true,
        });
        if (!ok) return;
        try {
            await axiosClient.delete(`/admin/activity/${id}`);
            setActivityRows((prev) => prev.filter((row) => row.id !== id));
            loadActivityTrash().catch(() => undefined);
            showToast('הרשומה הועברה לסל המחזור.');
        } catch (err: any) {
            showToast(err.response?.data?.error || 'העברת הרשומה לסל נכשלה.');
        }
    };

    const restoreActivity = async (id: number) => {
        try {
            await axiosClient.post(`/admin/activity/${id}/restore`);
            showToast('הרשומה שוחזרה להיסטוריה.');
            await loadActivity();
        } catch (err: any) {
            showToast(err.response?.data?.error || 'שחזור הרשומה נכשל.');
        }
    };

    const clearAllActivity = async () => {
        const ok = await showConfirm({
            title: 'העברה לסל מחזור',
            message: 'להעביר את כל היסטוריית הפעילות לסל מחזור? אפשר לשחזר רשומות מהסל.',
            confirmText: 'כן, העבר לסל',
            cancelText: 'ביטול',
            isDanger: true,
        });
        if (!ok) return;
        try {
            setClearingActivity(true);
            const res = await axiosClient.delete('/admin/activity');
            setActivityRows([]);
            loadActivityTrash().catch(() => undefined);
            showToast(res.data?.message || 'היסטוריית הפעילות הועברה לסל המחזור.');
        } catch (err: any) {
            showToast(err.response?.data?.error || 'העברת ההיסטוריה לסל נכשלה.');
        } finally {
            setClearingActivity(false);
        }
    };

    const emptyActivityTrash = async () => {
        const ok = await confirmHistoryDelete('לרוקן את סל המחזור לצמיתות? הרשומות שבסל לא יופיעו שוב.');
        if (!ok) return;
        try {
            setClearingActivity(true);
            const res = await axiosClient.delete('/admin/activity/trash');
            setActivityTrashRows([]);
            showToast(res.data?.message || 'סל המחזור רוקן.');
        } catch (err: any) {
            showToast(err.response?.data?.error || 'ריקון הסל נכשל.');
        } finally {
            setClearingActivity(false);
        }
    };

    const resetSmsProviderAlert = async () => {
        try {
            setResettingSmsAlert(true);
            await axiosClient.post('/admin/sms-provider-alert/reset');
            setSmsProviderAlert(false);
            showToast('התראת ספק ה-SMS אופסה.');
        } catch (err: any) {
            showToast(err.response?.data?.error || 'איפוס ההתראה נכשל.');
        } finally {
            setResettingSmsAlert(false);
        }
    };

    const approveSmsQuota = async (amount: number, businessId?: number | null) => {
        const targetId = businessId ?? selectedBusinessId;
        if (!targetId || approvingSms) return;
        try {
            setApprovingSms(true);
            const res = await axiosClient.post(`/admin/support/businesses/${targetId}/approve-sms-quota`, { amount });
            const nextConversation = res.data?.conversation || null;
            if (nextConversation && targetId === selectedBusinessId) setActiveConversation(nextConversation);
            setDetailPendingSms((prev) => (selectedSubBiz?.id === targetId ? pendingSmsAmount(nextConversation?.messages) : prev));
            if (res.data?.business?.id) {
                const updated = res.data.business;
                setBusinesses((prev) => prev.map((biz) => biz.id === updated.id ? { ...biz, smsQuota: updated.smsQuota, paidMonthlySmsQuota: updated.paidMonthlySmsQuota, smsUsedThisMonth: updated.smsUsedThisMonth ?? biz.smsUsedThisMonth } : biz));
                setQuotaEdits((prev) => ({ ...prev, [updated.id]: String(updated.smsQuota ?? prev[updated.id] ?? 150) }));
                setSelectedSubBiz((prev: any) => prev && prev.id === updated.id ? { ...prev, smsQuota: updated.smsQuota, paidMonthlySmsQuota: updated.paidMonthlySmsQuota } : prev);
            }
            await loadSupportConversations();
            showToast(res.data?.message || 'מכסת ה-SMS עודכנה.');
        } catch (err: any) {
            showToast(err.response?.data?.error || 'אישור מכסת ה-SMS נכשל.');
        } finally {
            setApprovingSms(false);
        }
    };

    const updateConversationStatus = async (businessId: number, status: string) => {
        try {
            const res = await axiosClient.put(`/admin/support/businesses/${businessId}/status`, { status });
            if (res.data?.conversation) setActiveConversation(res.data.conversation);
            await loadSupportConversations();
            showToast('סטטוס הפנייה עודכן.');
        } catch (err: any) {
            showToast(err.response?.data?.error || 'עדכון הסטטוס נכשל.');
        }
    };

    const extendTrialDays = async (biz: any, days: number) => {
        const endRaw = biz.trialEndsAt ? new Date(biz.trialEndsAt) : null;
        const base = endRaw && !Number.isNaN(endRaw.getTime()) && endRaw.getTime() > Date.now() ? endRaw.getTime() : Date.now();
        await handleUpdateSubscription(biz.id, {
            subscriptionStatus: 'TRIAL',
            trialEndsAt: new Date(base + days * 24 * 60 * 60 * 1000).toISOString(),
        });
    };

    const handleToggleLaunchFreeze = async () => {
        try {
            setSavingSettings(true);
            const nextState = !launchFreezeMode;
            await axiosClient.put('/admin/settings', { launchFreezeMode: nextState });
            setLaunchFreezeMode(nextState);
            showToast(
                nextState
                    ? 'מצב הקפאת השקה הופעל: לקוחות רואים מסך "עולה בקרוב", בעוד שבעלי עסקים יכולים להירשם.'
                    : 'המערכת נפתחה כעת לקהל הלקוחות הרחב!'
            );
        } catch (err: any) {
            showToast(err.response?.data?.error || 'נכשלנו בעדכון מצב ההשקה.');
        } finally {
            setSavingSettings(false);
        }
    };

    const handleSaveCustomFee = async (businessId: number) => {
        const parsedFee = Number(feeEdits[businessId]);
        if (isNaN(parsedFee) || parsedFee < 0) {
            showToast('יש להזין תעריף חודשי תקין (0 ומעלה).');
            return;
        }
        await handleUpdateSubscription(businessId, { monthlyFee: parsedFee });
    };

    const handleSaveOnboardingPolicy = async () => {
        try {
            setSavingSettings(true);
            const days = Math.max(1, Number(defaultTrialDays) || 14);

            if (policyTargetBizId === 'NEW_ONLY') {
                const res = await axiosClient.put('/admin/settings', {
                    defaultBusinessStatus,
                    defaultTrialDays: days,
                });
                const savedStatus = String(res.data?.settings?.defaultBusinessStatus || '').trim().toUpperCase();
                if (savedStatus !== 'TRIAL' && savedStatus !== 'SUSPENDED') {
                    showToast('שמירת מדיניות ברירת המחדל נכשלה.');
                    return;
                }
                setDefaultBusinessStatus(savedStatus);
                if (res.data?.settings?.defaultTrialDays !== undefined) {
                    setDefaultTrialDays(String(res.data.settings.defaultTrialDays));
                }
                showToast(
                    savedStatus === 'SUSPENDED'
                        ? 'ברירת המחדל נשמרה: עסקים חדשים ייווצרו במצב חסימה עד אישור ותשלום.'
                        : 'מדיניות ברירת המחדל לעסקים חדשים שנרשמים נשמרה בהצלחה!'
                );
            } else {
                const targetId = Number(policyTargetBizId);
                const targetBiz = businesses.find((biz) => biz.id === targetId);
                const lock = paidLockLabel(targetBiz);
                if (lock) {
                    showToast(`מנוי משולם ומוגן עד ${lock}. לא ניתן להשעות, לבטל או לשנות את המנוי עד תום המחזור ששולם.`);
                    return;
                }
                const trialEndsAt =
                    defaultBusinessStatus === 'TRIAL'
                        ? new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString()
                        : null;

                await handleUpdateSubscription(targetId, {
                    subscriptionStatus: defaultBusinessStatus,
                    trialEndsAt,
                });
            }
        } catch (err: any) {
            showToast(err.response?.data?.error || 'נכשלנו בעדכון המדיניות.');
        } finally {
            setSavingSettings(false);
        }
    }

    const handleToggleMaintenance = async () => {
        try {
            setSavingSettings(true);
            const nextState = !maintenanceMode;
            await axiosClient.put('/admin/settings', { maintenanceMode: nextState });
            setMaintenanceMode(nextState);
            showToast(nextState ? 'המערכת הועברה למצב תחזוקה והוקפאה למשתמשים.' : 'מצב התחזוקה כובה והמערכת חזרה לפעילות מלאה!');
        } catch (err: any) {
            showToast(err.response?.data?.error || 'נכשלנו בעדכון מצב התחזוקה.');
        } finally {
            setSavingSettings(false);
        }
    };

    const filteredBusinesses = businesses.filter((biz: any) => {
        const matchesStatus = statusFilter === 'ALL' || biz.subscriptionStatus === statusFilter;
        const query = searchTerm.trim().toLowerCase();
        const matchesSearch =
            !query ||
            (biz.name || '').toLowerCase().includes(query) ||
            (biz.owner?.name || '').toLowerCase().includes(query) ||
            (biz.owner?.email || '').toLowerCase().includes(query) ||
            (biz.owner?.phone || '').includes(query);
        return matchesStatus && matchesSearch;
    });

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-gray-50" dir="rtl">
                <p className="text-sm font-black text-gray-600">טוען נתוני מערכת ודו״חות רווחיות...</p>
            </div>
        );
    }

    const monthSmsCost = Number(financialData?.summary?.totalMonthlySmsCost || 0);
    const monthOperatingCost = Number(financialData?.summary?.totalMonthlyOperatingCost || 0);
    const monthCombinedCost = Number(
        financialData?.summary?.totalMonthlyCombinedCost ?? monthSmsCost + monthOperatingCost
    );
    const monthRevenue = Number(financialData?.summary?.totalMonthlyRevenue || 0);
    const monthNetAfterExpenses = Number(
        financialData?.summary?.totalMonthlyNetAfterExpenses ?? monthRevenue - monthCombinedCost
    );
    const monthProfitMargin = financialData?.summary?.profitMarginPercent != null
        ? Number(financialData.summary.profitMarginPercent)
        : (monthRevenue > 0 ? (monthNetAfterExpenses / monthRevenue) * 100 : 0);
    const currentExpenseMonth = (financialData?.monthlyHistory || []).find((row: any) => row.isOpen)?.monthKey
        || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7);
    const refreshFinancialReport = async () => {
        const financeRes = await axiosClient.get('/admin/financial-report');
        setFinancialData(financeRes.data);
    };

    return (
        <div className="min-h-screen bg-gray-50 overflow-x-hidden" dir="rtl">
            <Navbar />
            <div className="py-6 sm:py-8 px-3 sm:px-6 lg:px-8">
                <div className="max-w-7xl w-full mx-auto min-w-0 space-y-5 sm:space-y-6">
                    {smsProviderAlert && (
                        <div className="rounded-3xl border border-red-200 bg-red-50 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-3">
                            <p className="text-sm font-black text-red-800 leading-relaxed flex-1">התראת מערכת: נגמרה מכסת המסרונים שרכשת אצל ספק ה-SMS החיצוני — יש לטעון יתרה בחשבון הספק להמשך שליחת הודעות</p>
                            <button type="button" disabled={resettingSmsAlert} onClick={resetSmsProviderAlert} className="px-4 py-2 bg-red-700 hover:bg-red-800 disabled:bg-red-300 text-white text-[11px] font-black rounded-xl cursor-pointer shrink-0">
                                {resettingSmsAlert ? 'מאפס...' : 'אפס התראה לאחר טעינת יתרה'}
                            </button>
                        </div>
                    )}
                    <div className="relative z-30 flex flex-col gap-4 bg-white p-4 sm:p-6 rounded-3xl shadow-xs border border-gray-100 min-w-0">
                        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 min-w-0">
                            <div className="min-w-0">
                                <span className="px-3 py-1 bg-indigo-50 text-indigo-700 text-xs font-black rounded-full">
                                    👑 מרכז שליטה ראשי (Super Admin)
                                </span>
                                <h1 className="text-xl sm:text-2xl font-black text-gray-900 mt-2 break-words">
                                    {ADMIN_TAB_COPY[activeTab].title}
                                </h1>
                                <p className="text-xs text-gray-500 mt-1 break-words">
                                    {ADMIN_TAB_COPY[activeTab].subtitle}
                                </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 shrink-0 self-start">
                                <button
                                    type="button"
                                    onClick={() => setActiveTab('LINKS')}
                                    className={SECONDARY_ACTION}
                                >
                                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
                                    </svg>
                                    פורטל תשתיות וספקים
                                </button>
                                <button
                                    type="button"
                                    onClick={fetchAllAdminData}
                                    className={SECONDARY_ACTION}
                                >
                                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 1 1-2.64-6.36" />
                                        <path strokeLinecap="round" strokeLinejoin="round" d="M21 3v6h-6" />
                                    </svg>
                                    רענון נתונים
                                </button>
                            </div>
                        </div>
                        <AdminGroupedNav
                            activeTab={activeTab}
                            openGroup={openNavGroup}
                            supportUnread={supportUnread}
                            onToggleGroup={(id) => setOpenNavGroup((current) => current === id ? null : id)}
                            onSelectTab={setActiveTab}
                            onNavigate={(href) => {
                                setOpenNavGroup(null);
                                navigate(href);
                            }}
                        />
                    </div>
                    {activeTab === 'LINKS' && <InfrastructureQuickLinks />}
                    {activeTab === 'BUSINESSES' && (
                    <>
                    <div className={`p-4 sm:px-6 rounded-2xl border shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0 ${maintenanceMode ? 'bg-red-50 border-red-200' : 'bg-white border-gray-100'}`}>
                        <div>
                            <p className="text-xs font-black text-gray-900">
                                {maintenanceMode ? '🚨 מצב תחזוקה פעיל — המערכת מוקפאת כעת למשתמשים' : '🛡️ מתג הקפאה ראשי (מצב תחזוקה)'}
                            </p>
                            <p className="text-[11px] text-gray-600">
                                הפעלת המתג תציג מסך תחזוקה לכל הלקוחות ובעלי העסקים ותאפשר גישה רק למנהל המערכת הראשי.
                            </p>
                        </div>
                        <button
                            type="button"
                            disabled={savingSettings}
                            onClick={handleToggleMaintenance}
                            className={`px-5 py-2.5 text-xs font-black rounded-xl transition-all cursor-pointer text-white ${maintenanceMode ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-red-600 hover:bg-red-700'
                                }`}
                        >
                            {savingSettings ? 'מעדכן...' : maintenanceMode ? 'החזר מערכת לפעילות' : 'הפעל מצב תחזוקה'}
                        </button>
                    </div>
                    <div className={`p-4 sm:px-6 rounded-2xl border shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${launchFreezeMode ? 'bg-amber-50 border-amber-200' : 'bg-white border-gray-100'}`}>
                        <div>
                            <p className="text-xs font-black text-gray-900">
                                {launchFreezeMode ? '🚀 הקפאת השקה פעילה — רישום עסקים פתוח, לקוחות בהמתנה' : '🌍 מצב השקה ללקוחות קצה'}
                            </p>
                            <p className="text-[11px] text-gray-600">
                                הפעלת המתג תציג ללקוחות מסך "עולה בקרוב באזורך" ותאפשר רק לבעלי עסקים להירשם עד שתצבור כמות עסקים מספקת.
                            </p>
                        </div>
                        <button
                            type="button"
                            disabled={savingSettings}
                            onClick={handleToggleLaunchFreeze}
                            className={`px-5 py-2.5 text-xs font-black rounded-xl transition-all cursor-pointer text-white shrink-0 ${launchFreezeMode ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-amber-600 hover:bg-amber-700'
                                }`}
                        >
                            {savingSettings ? 'מעדכן...' : launchFreezeMode ? 'פתח לקהל הלקוחות' : 'הפעל הקפאת השקה'}
                        </button>
                    </div>
                    </>
                    )}

                    {activeTab === 'USERS' && <UserAdminPanel currentUserId={user?.id} />}

                    {activeTab === 'SUPPORT' && (() => {
                        const query = supportQuery.trim().toLowerCase();
                        const visibleConversations = supportConversations.filter((item) => {
                            if (supportFilter === 'ARCHIVE') return false;
                            if (supportFilter === 'UNREAD' && !(item.unreadCount > 0)) return false;
                            if (supportFilter === 'IN_PROGRESS' && item.status !== 'IN_PROGRESS') return false;
                            if (supportFilter === 'RESOLVED' && item.status !== 'RESOLVED') return false;
                            if (!query) return true;
                            const owner = item.business?.owner || {};
                            return [item.business?.name, owner.name, owner.phone, owner.email, item.lastMessage]
                                .some((value) => String(value || '').toLowerCase().includes(query));
                        });
                        const legacyAlerts = supportMessages
                            .map((item) => {
                                const businessId = legacyBusinessId(item.message);
                                return {
                                    ...item,
                                    businessId,
                                    merged: Boolean(businessId && supportConversations.some((conversation) => conversation.businessId === businessId)),
                                };
                            })
                            .filter((item) => {
                                const visible = supportFilter === 'ARCHIVE' || (supportFilter === 'ALL' && !item.merged);
                                if (!visible) return false;
                                if (!query) return true;
                                return [item.title, item.message].some((value) => String(value || '').toLowerCase().includes(query));
                            });
                        const selectedLegacy = supportMessages.find((item) => item.id === selectedLegacyId) || null;
                        const selectedBusiness = activeConversation?.business || null;
                        const ownerPhone = toInternationalPhone(selectedBusiness?.owner?.phone);
                        const ownerEmail = selectedBusiness?.owner?.email || '';
                        const outbound = replyDraft.trim() || `שלום ${selectedBusiness?.owner?.name || ''}, בנוגע לפנייה של "${selectedBusiness?.name || ''}".`;
                        const pendingQuota = pendingSmsAmount(activeConversation?.messages);
                        const filters: { id: 'ALL' | 'UNREAD' | 'IN_PROGRESS' | 'RESOLVED' | 'ARCHIVE'; label: string }[] = [
                            { id: 'ALL', label: 'הכל' },
                            { id: 'UNREAD', label: 'לא נקראו' },
                            { id: 'IN_PROGRESS', label: 'בטיפול' },
                            { id: 'RESOLVED', label: 'טופלו' },
                            { id: 'ARCHIVE', label: 'ארכיון' },
                        ];
                        return (
                            <div className="space-y-4 min-w-0">
                                <div className="flex h-[72vh] min-h-[520px] bg-slate-100 rounded-3xl overflow-hidden border border-gray-200" dir="rtl">
                                    <aside className={`${selectedBusinessId || selectedLegacyId ? 'hidden lg:flex' : 'flex'} w-full lg:w-80 shrink-0 flex-col bg-white border-l border-gray-200 min-h-0`}>
                                        <div className="p-3 border-b border-gray-100 space-y-2 sticky top-0 bg-white z-10">
                                            <div className="flex items-center justify-between gap-2">
                                                <p className="text-sm font-black text-gray-900">שיחות</p>
                                                <p className="text-[11px] text-gray-400">{visibleConversations.length} עסקים • {supportUnread} שלא נקראו</p>
                                            </div>
                                            <input
                                                type="search"
                                                value={supportQuery}
                                                onChange={(e) => setSupportQuery(e.target.value)}
                                                placeholder="חיפוש לפי עסק, בעלים, טלפון או אימייל"
                                                className="w-full px-3 py-2 border border-gray-200 rounded-xl text-xs font-bold text-gray-800 focus:outline-none focus:border-indigo-500"
                                            />
                                            <div className="flex flex-wrap gap-1">
                                                {filters.map((filter) => (
                                                    <button
                                                        key={filter.id}
                                                        type="button"
                                                        onClick={() => setSupportFilter(filter.id)}
                                                        className={`min-h-8 px-2.5 py-1 rounded-xl text-[10px] font-black border transition-all duration-200 cursor-pointer ${supportFilter === filter.id ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-200/70'}`}
                                                    >
                                                        {filter.label}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                        <div className="flex-1 overflow-y-auto min-h-0">
                                        {visibleConversations.length === 0 && legacyAlerts.length === 0 ? (
                                            <p className="p-4 text-xs text-gray-400">אין שיחות תואמות.</p>
                                        ) : visibleConversations.map((conversation) => (
                                            <button
                                                key={conversation.businessId}
                                                type="button"
                                                onClick={() => openSupportConversation(conversation.businessId)}
                                                className={`w-full text-right px-4 py-3 border-b border-gray-50 cursor-pointer transition-colors duration-200 ${selectedBusinessId === conversation.businessId ? 'bg-blue-50' : 'hover:bg-slate-100'}`}
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <p className="text-xs font-black text-gray-900 truncate">{conversation.business?.name}</p>
                                                    {conversation.unreadCount > 0 && (
                                                        <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-black flex items-center justify-center shrink-0">{conversation.unreadCount}</span>
                                                    )}
                                                </div>
                                                <p className="text-[10px] font-bold text-amber-700 mt-1">{supportStatusLabel(conversation.status)} • {supportBubbleTime(conversation.lastMessageAt)}</p>
                                                <p className="text-[11px] text-gray-500 mt-1 line-clamp-2 break-words">{conversation.lastMessage || 'אין הודעות'}</p>
                                            </button>
                                        ))}
                                        {legacyAlerts.map((item) => (
                                            <div key={`legacy-${item.id}`} className={`w-full text-right px-4 py-3 border-b border-gray-50 ${selectedLegacyId === item.id ? 'bg-amber-50' : ''}`}>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        setSelectedLegacyId(item.id);
                                                        setSelectedBusinessId(null);
                                                        setActiveConversation(null);
                                                    }}
                                                    className="w-full text-right cursor-pointer"
                                                >
                                                    <div className="flex items-center justify-between gap-2">
                                                        <p className="text-xs font-black text-gray-900 truncate">{item.title}</p>
                                                        <span className="text-[10px] font-black text-amber-700 shrink-0">ארכיון</span>
                                                    </div>
                                                    <p className="text-[11px] text-gray-500 mt-1 line-clamp-2 break-words">{item.message}</p>
                                                </button>
                                                <button type="button" onClick={() => deleteLegacyAlert(item.id)} className="mt-1 text-[10px] font-black text-red-600 cursor-pointer">מחיקת פנייה</button>
                                            </div>
                                        ))}
                                        </div>
                                    </aside>

                                    <section className={`${selectedBusinessId || selectedLegacyId ? 'flex' : 'hidden lg:flex'} flex-1 min-w-0 flex-col bg-slate-50`}>
                                        {selectedLegacy && !activeConversation ? (
                                            <div className="flex flex-col h-full">
                                                <div className="px-4 py-3 bg-amber-700 text-white flex items-start justify-between gap-3">
                                                    <div>
                                                        <button type="button" onClick={() => setSelectedLegacyId(null)} className="lg:hidden text-[11px] font-black text-amber-50 mb-1 cursor-pointer">חזרה לשיחות</button>
                                                        <p className="text-base font-black">{selectedLegacy.title}</p>
                                                        <p className="text-[11px] text-amber-50">פנייה ישנה מההתראות. אם העסק כבר בשיחות, התוכן מופיע גם שם.</p>
                                                    </div>
                                                    <button type="button" onClick={() => deleteLegacyAlert(selectedLegacy.id)} className="px-3 py-2 rounded-xl bg-white text-red-700 text-[11px] font-black cursor-pointer shrink-0">מחיקה</button>
                                                </div>
                                                <div className="flex-1 overflow-y-auto p-4">
                                                    <div className="max-w-[80%] ml-auto bg-white rounded-2xl px-3 py-2 text-xs shadow-sm">
                                                        <p className="text-gray-800 whitespace-pre-line break-words leading-relaxed">{selectedLegacy.message}</p>
                                                        <p className="text-[10px] text-gray-400 mt-1" dir="ltr">{supportBubbleTime(selectedLegacy.createdAt)}</p>
                                                    </div>
                                                </div>
                                            </div>
                                        ) : !activeConversation ? (
                                            <p className="m-auto text-sm font-bold text-gray-500">בחרו שיחה כדי להשיב.</p>
                                        ) : (
                                            <>
                                                <div className="px-4 py-3 bg-white border-b border-gray-200 flex flex-wrap items-start justify-between gap-3 min-w-0">
                                                    <div className="min-w-0">
                                                        <button
                                                            type="button"
                                                            onClick={() => { setSelectedBusinessId(null); setActiveConversation(null); }}
                                                            className="lg:hidden text-[11px] font-black text-indigo-700 mb-1 cursor-pointer"
                                                        >
                                                            חזרה לשיחות
                                                        </button>
                                                        <p className="text-[10px] font-black text-slate-500">פרטי העסק</p>
                                                        <p className="text-base font-black text-gray-900 break-words">{selectedBusiness?.name}</p>
                                                        <p className="text-[11px] text-gray-500 break-words">
                                                            {selectedBusiness?.owner?.name} • {selectedBusiness?.owner?.phone || 'ללא טלפון'} • {ownerEmail || 'ללא אימייל'}
                                                        </p>
                                                    </div>
                                                    <div className="flex items-center gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => selectedBusinessId && deleteSupportThread(selectedBusinessId)}
                                                        className="px-3 py-2 rounded-xl bg-red-50 text-red-700 border border-red-100 text-[11px] font-black cursor-pointer"
                                                    >
                                                        מחיקת שיחה
                                                    </button>
                                                    <select
                                                        value={activeConversation.status || 'OPEN'}
                                                        onChange={(e) => selectedBusinessId && updateConversationStatus(selectedBusinessId, e.target.value)}
                                                        className="px-3 py-2 border border-gray-200 rounded-xl text-xs font-black bg-white text-gray-900 max-w-full"
                                                    >
                                                        <option value="OPEN">פתוחה</option>
                                                        <option value="IN_PROGRESS">בטיפול</option>
                                                        <option value="RESOLVED">טופלה</option>
                                                    </select>
                                                    </div>
                                                </div>

                                                {pendingQuota ? (
                                                    <div className="px-4 py-3 bg-blue-50 border-b border-blue-100 flex flex-col sm:flex-row sm:items-center gap-3">
                                                        <div className="min-w-0 flex-1">
                                                            <p className="text-[11px] font-black text-blue-900">ניהול מנוי — בקשת מכסת SMS</p>
                                                            <p className="text-[11px] text-blue-800 mt-0.5">בעל העסק ביקש להוסיף {pendingQuota} הודעות למכסת המנוי.</p>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            disabled={approvingSms}
                                                            onClick={() => approveSmsQuota(pendingQuota)}
                                                            className="px-4 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:bg-gray-300 text-white text-xs font-black rounded-xl cursor-pointer shrink-0"
                                                        >
                                                            {approvingSms ? 'מוסיף מכסה...' : 'אשר והוסף מכסת SMS לעסק'}
                                                        </button>
                                                    </div>
                                                ) : null}

                                                <div className="flex flex-col gap-2 px-4 py-3 bg-slate-50 border-b border-gray-200">
                                                    <p className="text-[10px] font-black text-slate-500">ערוצי תקשורת</p>
                                                    <div className="flex flex-wrap gap-2">
                                                        {ownerPhone ? (
                                                            <a
                                                                href={`https://wa.me/${ownerPhone}?text=${encodeURIComponent(outbound)}`}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-sm"
                                                            >
                                                                <AdminGlyph name="chat" className="w-4 h-4" />
                                                                וואטסאפ
                                                            </a>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                onClick={() => showToast('לבעל העסק אין מספר טלפון.')}
                                                                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-200 text-slate-500 text-xs font-black cursor-pointer"
                                                            >
                                                                <AdminGlyph name="chat" className="w-4 h-4" />
                                                                וואטסאפ
                                                            </button>
                                                        )}
                                                        <button
                                                            type="button"
                                                            onClick={async () => {
                                                                if (!ownerPhone) {
                                                                    showToast('לבעל העסק אין מספר טלפון.');
                                                                    return;
                                                                }
                                                                const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
                                                                if (!mobile) {
                                                                    try {
                                                                        await navigator.clipboard.writeText(`${ownerPhone}\n${outbound}`);
                                                                        showToast('המספר וההודעה הועתקו ללוח. אפשר להדביק אותם במסרון.');
                                                                    } catch {
                                                                        showToast(`מספר הטלפון: ${ownerPhone}`);
                                                                    }
                                                                    return;
                                                                }
                                                                try { await navigator.clipboard.writeText(outbound); } catch { /* המסרון ייפתח גם בלי העתקה */ }
                                                                window.location.href = `sms:+${ownerPhone}?body=${encodeURIComponent(outbound)}`;
                                                            }}
                                                            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-black shadow-sm cursor-pointer ${ownerPhone ? 'bg-white text-slate-900 border border-slate-300 hover:bg-slate-100' : 'bg-slate-200 text-slate-500 border border-transparent'}`}
                                                        >
                                                            <AdminGlyph name="message" className="w-4 h-4" />
                                                            מסרון (SMS)
                                                        </button>
                                                        {ownerEmail ? (
                                                            <a
                                                                href={`mailto:${ownerEmail}?subject=${encodeURIComponent(`תשובה לפנייה - ${selectedBusiness?.name || ''}`)}&body=${encodeURIComponent(outbound)}`}
                                                                className="inline-flex items-center gap-2 min-h-9 px-4 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-black transition-all duration-200"
                                                            >
                                                                <AdminGlyph name="mail" className="w-4 h-4" />
                                                                אימייל
                                                            </a>
                                                        ) : (
                                                            <button
                                                                type="button"
                                                                onClick={() => showToast('לבעל העסק אין כתובת אימייל.')}
                                                                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-200 text-slate-500 text-xs font-black cursor-pointer"
                                                            >
                                                                <AdminGlyph name="mail" className="w-4 h-4" />
                                                                אימייל
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>

                                                <div className="flex-1 overflow-y-auto min-h-0 px-3 py-4 space-y-2 bg-slate-50">
                                                    {(activeConversation.messages || []).map((item: any, index: number) => {
                                                        const day = new Date(item.createdAt).toLocaleDateString('he-IL');
                                                        const previous = activeConversation.messages[index - 1];
                                                        const previousDay = previous ? new Date(previous.createdAt).toLocaleDateString('he-IL') : '';
                                                        const fromOwner = !item.fromAdmin && !item.isAutoReply;
                                                        const roleLabel = item.isAutoReply ? 'מענה אוטומטי' : fromOwner ? 'בעל העסק' : 'הודעת מערכת / מנהל';
                                                        return (
                                                            <React.Fragment key={item.id}>
                                                                {day !== previousDay && (
                                                                    <p className="text-center text-[10px] font-black text-gray-400 py-1">{day}</p>
                                                                )}
                                                                <div className={`max-w-[80%] rounded-2xl px-3 py-2 text-xs border ${fromOwner ? 'ml-auto bg-white border-slate-200' : item.isAutoReply ? 'mr-auto bg-violet-50 border-violet-200' : 'mr-auto bg-indigo-50 border-indigo-200'}`}>
                                                                    <p className={`inline-flex px-1.5 py-0.5 rounded-md text-[10px] font-black ${fromOwner ? 'bg-slate-100 text-slate-700' : item.isAutoReply ? 'bg-violet-100 text-violet-800' : 'bg-indigo-100 text-indigo-800'}`}>{roleLabel}</p>
                                                                    {fromOwner && item.senderName ? <p className="text-[10px] font-bold text-slate-500 mt-1">{item.senderName}</p> : null}
                                                                    <p className="text-gray-800 mt-1 whitespace-pre-line break-words leading-relaxed">{item.body}</p>
                                                                    <p className="text-[10px] text-gray-400 mt-1" dir="ltr">{supportBubbleTime(item.createdAt)}</p>
                                                                </div>
                                                            </React.Fragment>
                                                        );
                                                    })}
                                                </div>

                                                <div className="p-3 bg-white border-t border-gray-200 space-y-2">
                                                    <textarea
                                                        value={replyDraft}
                                                        onChange={(e) => setReplyDraft(e.target.value)}
                                                        rows={3}
                                                        maxLength={1000}
                                                        placeholder="כתבו הודעת מערכת לבעל העסק"
                                                        className="w-full px-3 py-2 border border-gray-200 rounded-2xl text-sm font-semibold text-gray-800 focus:outline-none focus:border-indigo-500"
                                                    />
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <button
                                                            type="button"
                                                            disabled={replySending}
                                                            onClick={sendSupportReply}
                                                            className="inline-flex items-center gap-2 min-h-9 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 text-white text-xs font-black rounded-xl transition-all duration-200 cursor-pointer"
                                                        >
                                                            <AdminGlyph name="send" className="w-4 h-4" />
                                                            {replySending ? 'שולח...' : 'שלח הודעת מערכת לעסק'}
                                                        </button>
                                                        <button
                                                            type="button"
                                                            disabled={aiDrafting}
                                                            onClick={suggestSupportReply}
                                                            className="ms-auto inline-flex items-center gap-2 min-h-9 px-4 py-2 bg-white hover:bg-violet-50 disabled:bg-gray-100 text-violet-700 border border-violet-200 text-xs font-black rounded-xl transition-all duration-200 cursor-pointer"
                                                        >
                                                            <AdminGlyph name="sparkles" className="w-4 h-4" />
                                                            {aiDrafting ? 'מנסח...' : 'ניסוח תשובה עם AI'}
                                                        </button>
                                                    </div>
                                                </div>
                                            </>
                                        )}
                                    </section>
                                </div>
                            </div>
                        );
                    })()}

                    {activeTab === 'BUSINESSES' && (
                        <>
                            <div className="bg-white p-4 sm:px-6 rounded-2xl border border-gray-100 shadow-xs flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                                <div>
                                    <p className="text-xs font-black text-gray-900">🔐 ניהול מדיניות גישה ותקופת ניסיון</p>
                                    <p className="text-[11px] text-gray-500">
                                        בחר אם להחיל כברירת מחדל על עסקים חדשים שנרשמים או לשייך ישירות לעסק קיים ספציפי.
                                    </p>
                                </div>
                                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 w-full min-w-0">
                                    <select
                                        value={policyTargetBizId}
                                        onChange={(e) => setPolicyTargetBizId(e.target.value)}
                                        className="w-full max-w-full sm:w-auto sm:max-w-xs px-3 py-2 border border-indigo-200 rounded-xl text-xs font-black text-indigo-900 bg-indigo-50/50 focus:outline-none focus:border-indigo-500"
                                    >
                                        <option value="NEW_ONLY">🌐 ברירת מחדל לעסקים חדשים שנרשמים</option>
                                        {businesses.map((b: any) => (
                                            <option key={b.id} value={String(b.id)}>
                                                🏢 עסק ספציפי: {b.name} (#{b.id})
                                            </option>
                                        ))}
                                    </select>

                                    <select
                                        value={defaultBusinessStatus}
                                        onChange={(e) => setDefaultBusinessStatus(e.target.value as 'TRIAL' | 'SUSPENDED')}
                                        className="w-full max-w-full sm:w-auto sm:max-w-xs px-3 py-2 border border-gray-200 rounded-xl text-xs font-black text-gray-900 bg-gray-50 focus:outline-none focus:border-indigo-500"
                                    >
                                        <option value="TRIAL">🎁 תקופת ניסיון (TRIAL)</option>
                                        <option value="SUSPENDED">🔒 חסימה עד אישור ותשלום (SUSPENDED)</option>
                                    </select>

                                    {defaultBusinessStatus === 'TRIAL' && (
                                        <div className="flex items-center gap-1.5">
                                            <input
                                                type="number"
                                                min={1}
                                                max={365}
                                                value={defaultTrialDays}
                                                onChange={(e) => setDefaultTrialDays(e.target.value)}
                                                className="w-16 px-2.5 py-2 border border-gray-200 rounded-xl text-xs font-black text-gray-900 text-center focus:outline-none focus:border-indigo-500"
                                            />
                                            <span className="text-xs font-bold text-gray-600">ימי ניסיון</span>
                                        </div>
                                    )}

                                    <button
                                        type="button"
                                        disabled={savingSettings}
                                        onClick={handleSaveOnboardingPolicy}
                                        className="min-h-9 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-black rounded-xl transition-all duration-200 cursor-pointer"
                                    >
                                        {savingSettings
                                            ? 'מעדכן...'
                                            : policyTargetBizId === 'NEW_ONLY'
                                                ? 'שמור ברירת מחדל'
                                                : 'החל על העסק הנבחר'}
                                    </button>
                                </div>
                            </div>
                            {stats && (
                                <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3 min-w-0">
                                    <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-xs text-right">
                                        <p className="text-[11px] font-bold text-gray-400">סה״כ עסקים</p>
                                        <p className="text-2xl font-black text-gray-900 mt-1">{stats.totalBusinesses}</p>
                                    </div>
                                    <div className="bg-emerald-50/70 p-4 rounded-2xl border border-emerald-100 text-right">
                                        <p className="text-[11px] font-bold text-emerald-700">מנויים פעילים</p>
                                        <p className="text-2xl font-black text-emerald-900 mt-1">{stats.activeBusinesses}</p>
                                    </div>
                                    <div className="bg-amber-50/70 p-4 rounded-2xl border border-amber-100 text-right">
                                        <p className="text-[11px] font-bold text-amber-700">בתקופת ניסיון</p>
                                        <p className="text-2xl font-black text-amber-900 mt-1">{stats.trialBusinesses}</p>
                                    </div>
                                    <div className="bg-red-50/70 p-4 rounded-2xl border border-red-100 text-right">
                                        <p className="text-[11px] font-bold text-red-700">עסקים מושעים</p>
                                        <p className="text-2xl font-black text-red-900 mt-1">{stats.suspendedBusinesses}</p>
                                    </div>
                                    <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-xs text-right">
                                        <p className="text-[11px] font-bold text-gray-400">לקוחות רשומים</p>
                                        <p className="text-2xl font-black text-blue-600 mt-1">{stats.totalClients}</p>
                                    </div>
                                    <div className="bg-white p-4 rounded-2xl border border-gray-100 shadow-xs text-right min-w-0">
                                        <p className="text-[11px] font-bold text-gray-400">סה״כ תורים</p>
                                        <p className="text-2xl font-black text-indigo-600 mt-1">{stats.totalAppointments}</p>
                                    </div>
                                    <div className="bg-violet-50/70 p-4 rounded-2xl border border-violet-100 text-right min-w-0">
                                        <p className="text-[11px] font-bold text-violet-700">סה״כ אנשי צוות</p>
                                        <p className="text-2xl font-black text-violet-900 mt-1">{stats.totalStaff ?? 0}</p>
                                    </div>
                                </div>
                            )}

                            <div className="bg-white rounded-3xl shadow-xs border border-gray-100 overflow-hidden min-w-0 max-w-full">
                                <div className="p-4 sm:p-5 border-b border-gray-100 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 min-w-0">
                                    <h2 className="text-base font-black text-gray-900 break-words">
                                        רשימת עסקים ותמחור מנויים ({filteredBusinesses.length} מתוך {businesses.length})
                                    </h2>

                                    <div className="flex flex-wrap items-center gap-2">
                                        <input
                                            type="text"
                                            value={searchTerm}
                                            onChange={(e) => setSearchTerm(e.target.value)}
                                            placeholder="🔍 חיפוש עסק, בעל עסק או טלפון..."
                                            className="px-3.5 py-2 border border-gray-200 rounded-xl text-xs font-bold text-gray-800 w-full sm:w-60 max-w-full focus:outline-none focus:border-indigo-500"
                                        />

                                        <div className="bg-slate-100 p-1 rounded-xl flex items-center text-[11px] font-black">
                                            <button type="button" onClick={() => setTrialCalendarMode('gregorian')} className={`min-h-8 px-2.5 py-1 rounded-lg transition-all duration-200 cursor-pointer ${trialCalendarMode === 'gregorian' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-700 hover:bg-slate-200/70'}`}>לוח לועזי</button>
                                            <button type="button" onClick={() => setTrialCalendarMode('hebrew')} className={`min-h-8 px-2.5 py-1 rounded-lg transition-all duration-200 cursor-pointer ${trialCalendarMode === 'hebrew' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-700 hover:bg-slate-200/70'}`}>לוח עברי</button>
                                        </div>
                                        <div className="bg-slate-100 p-1 rounded-xl flex flex-wrap items-center gap-1 text-[11px] font-black max-w-full">
                                            {[
                                                { key: 'ALL', label: 'הכל' },
                                                { key: 'ACTIVE', label: 'פעילים' },
                                                { key: 'TRIAL', label: 'ניסיון' },
                                                { key: 'SUSPENDED', label: 'מושעים' },
                                            ].map((tab) => (
                                                <button
                                                    key={tab.key}
                                                    type="button"
                                                    onClick={() => setStatusFilter(tab.key as any)}
                                                    className={`min-h-8 px-2.5 py-1 rounded-lg transition-all duration-200 cursor-pointer ${statusFilter === tab.key
                                                        ? 'bg-blue-600 text-white shadow-sm'
                                                        : 'text-slate-700 hover:bg-slate-200/70'
                                                        }`}
                                                >
                                                    {tab.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                </div>


                                <div className="w-full max-w-full md:overflow-x-auto">
                                    <table className="w-full md:min-w-[920px] text-right text-xs max-md:block">
                                        <thead className="bg-gray-50 text-gray-500 font-black border-b max-md:hidden">
                                            <tr>
                                                <th className="py-3.5 px-4">שם העסק</th>
                                                <th className="py-3.5 px-4">בעל העסק וטלפון</th>
                                                <th className="py-3.5 px-4">סטטוס מנוי</th>
                                                <th className="py-3.5 px-4">תעריף מנוי חודשי (₪)</th>
                                                <th className="py-3.5 px-4">פעולות ניהול</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-gray-100 max-md:block">
                                            {filteredBusinesses.map((biz: any) => {

                                                const isSuspended = biz.subscriptionStatus === 'SUSPENDED';
                                                const isActive = biz.subscriptionStatus === 'ACTIVE';

                                                return (
                                                    <tr key={biz.id} className="hover:bg-gray-50/70 transition-colors max-md:block max-md:border-b max-md:border-gray-100 max-md:py-3">
                                                        <td className="py-4 px-4 align-top max-md:block max-md:w-full max-md:px-1">
                                                            <p className="font-black text-gray-900 text-sm">{biz.name}</p>
                                                            <p className="text-[11px] text-gray-400">
                                                                {biz.category} • {biz.address || biz.city}
                                                            </p>
                                                            <div className="flex flex-wrap items-center gap-1 mt-1.5">
                                                                {biz.hasWaitingRoomAddon && (
                                                                    <span className="px-1.5 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-100 text-[10px] font-black">אולם המתנה</span>
                                                                )}
                                                                {biz.hasKioskAddon && (
                                                                    <span className="px-1.5 py-0.5 rounded-md bg-violet-50 text-violet-700 border border-violet-100 text-[10px] font-black">קיוסק</span>
                                                                )}
                                                                <span className="px-1.5 py-0.5 rounded-md bg-slate-50 text-slate-600 border border-slate-100 text-[10px] font-black">
                                                                    SMS נותרו {Math.max(0, Number(biz.smsQuota || 0) - Number(biz.smsUsedThisMonth || 0))}
                                                                </span>
                                                            </div>
                                                        </td>
                                                        <td className="py-4 px-4 max-md:block max-md:w-full max-md:px-1">
                                                            <p className="font-bold text-gray-800">{biz.owner?.name}</p>
                                                            <p className="text-[11px] text-gray-500">
                                                                {biz.owner?.phone} | {biz.owner?.email}
                                                            </p>
                                                        </td>
                                                        <td className="py-4 px-4 max-md:block max-md:w-full max-md:px-1">
                                                            <span
                                                                className={`px-2.5 py-1 rounded-full text-[11px] font-black ${isActive
                                                                    ? 'bg-emerald-100 text-emerald-800'
                                                                    : isSuspended
                                                                        ? 'bg-red-100 text-red-800'
                                                                        : 'bg-amber-100 text-amber-800'
                                                                    }`}
                                                            >
                                                                {isActive ? (paidLockLabel(biz) ? '✅ פעיל [משולם]' : '✅ פעיל') : isSuspended ? '⛔ מושעה' : '⏳ ניסיון (Trial)'}
                                                            </span>
                                                            {paidLockLabel(biz) && (
                                                                <span className="mt-1 inline-flex px-2 py-1 rounded-full bg-emerald-50 text-emerald-800 text-[10px] font-black">
                                                                    מנוי משולם ומוגן עד {paidLockLabel(biz)}
                                                                </span>
                                                            )}
                                                            {!isActive && !isSuspended && (() => {
                                                                const trial = trialEndParts(biz.trialEndsAt);
                                                                const pickerValue = trial?.key || jerusalemDateKey(new Date().toISOString());
                                                                return (
                                                                    <div className="mt-2 space-y-1 max-w-[220px]">
                                                                        <p className="text-[10px] font-black text-amber-900">
                                                                            {trial ? `לועזי: ${trial.gregorian}` : 'לא הוגדר תאריך סיום'}
                                                                        </p>
                                                                        {trial?.hebrew && (
                                                                            <p className="text-[10px] font-bold text-amber-800">עברי: {trial.hebrew}</p>
                                                                        )}
                                                                        <p className="text-[10px] font-black text-amber-700">{trial?.remainingLabel || 'לא הוגדר תאריך סיום'}</p>
                                                                        {trialCalendarMode === 'hebrew' ? (
                                                                            <HebrewDatePicker value={pickerValue} onChange={(iso) => saveTrialEnd(biz, iso)} />
                                                                        ) : (
                                                                            <input
                                                                                type="date"
                                                                                value={pickerValue}
                                                                                onChange={(e) => { if (e.target.value) saveTrialEnd(biz, e.target.value); }}
                                                                                className="w-full px-2 py-1.5 border border-amber-200 rounded-xl text-[11px] font-black text-gray-900 bg-amber-50"
                                                                            />
                                                                        )}
                                                                    </div>
                                                                );
                                                            })()}
                                                        </td>

                                                        <td className="py-4 px-4 max-md:block max-md:w-full max-md:px-1">
                                                            <div className="flex items-center gap-1.5">
                                                                <input
                                                                    type="number"
                                                                    min={0}
                                                                    step={1}
                                                                    value={feeEdits[biz.id] ?? biz.monthlyFee ?? 99}
                                                                    onChange={(e) =>
                                                                        setFeeEdits((prev) => ({ ...prev, [biz.id]: e.target.value }))
                                                                    }
                                                                    className="w-20 px-2.5 py-1.5 border border-gray-200 rounded-xl text-xs font-black text-gray-900 focus:outline-none focus:border-indigo-500"
                                                                />
                                                                <button
                                                                    type="button"
                                                                    disabled={updatingId === biz.id}
                                                                    onClick={() => handleSaveCustomFee(biz.id)}
                                                                    className="min-h-8 px-2.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white border border-blue-600 rounded-xl font-black text-[11px] transition-all duration-200 cursor-pointer"
                                                                >
                                                                    שמור
                                                                </button>
                                                            </div>
                                                        </td>

                                                        <td className="py-4 px-4 align-top max-md:block max-md:w-full max-md:px-1">
                                                            <div className="flex flex-wrap items-center gap-1.5 max-w-full">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => openBusinessDetails(biz)}
                                                                    className="min-h-8 px-3 py-1.5 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl font-black text-[11px] transition-all duration-200 cursor-pointer"
                                                                >
                                                                    פרטי עסק
                                                                </button>
                                                                {toInternationalPhone(biz.owner?.phone) && (
                                                                    <a
                                                                        href={`https://wa.me/${toInternationalPhone(biz.owner?.phone)}`}
                                                                        target="_blank"
                                                                        rel="noopener noreferrer"
                                                                        className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-xl font-black text-[11px]"
                                                                    >
                                                                        וואטסאפ
                                                                    </a>
                                                                )}
                                                                <button
                                                                    type="button"
                                                                    disabled={updatingId === biz.id || Boolean(paidLockLabel(biz))}
                                                                    onClick={() => extendTrialDays(biz, 14)}
                                                                    className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 disabled:opacity-40 text-amber-800 border border-amber-200 rounded-xl font-black text-[11px] cursor-pointer"
                                                                >
                                                                    +14 ימי ניסיון
                                                                </button>
                                                                {!isActive && (
                                                                    <button
                                                                        type="button"
                                                                        disabled={updatingId === biz.id}
                                                                        onClick={() =>
                                                                            handleUpdateSubscription(biz.id, { subscriptionStatus: 'ACTIVE' })
                                                                        }
                                                                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-[11px] cursor-pointer"
                                                                    >
                                                                        הפעל מנוי
                                                                    </button>
                                                                )}
                                                                {paidLockLabel(biz) ? (
                                                                    <span className="px-3 py-1.5 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-xl font-black text-[11px]">
                                                                        מנוי משולם ומוגן עד {paidLockLabel(biz)}
                                                                    </span>
                                                                ) : !isSuspended ? (
                                                                    <button
                                                                        type="button"
                                                                        disabled={updatingId === biz.id}
                                                                        onClick={() => requestSuspend(biz)}
                                                                        className="px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-xl font-black text-[11px] cursor-pointer"
                                                                    >
                                                                        השעה עסק
                                                                    </button>
                                                                ) : (
                                                                    <button
                                                                        type="button"
                                                                        disabled={updatingId === biz.id}
                                                                        onClick={() =>
                                                                            handleUpdateSubscription(biz.id, { subscriptionStatus: 'TRIAL' })
                                                                        }
                                                                        className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl font-black text-[11px] cursor-pointer"
                                                                    >
                                                                        החזר לניסיון
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                            {selectedSubBiz && (() => {
                                const endRaw = selectedSubBiz.trialEndsAt || selectedSubBiz.subscriptionEndsAt || selectedSubBiz.nextBillingDate || null;
                                const endDate = endRaw ? new Date(endRaw) : null;
                                const diffMs = endDate && !isNaN(endDate.getTime()) ? endDate.getTime() - Date.now() : null;
                                const remDays = diffMs !== null ? Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24))) : null;
                                const remHours = diffMs !== null && diffMs > 0 ? Math.floor((diffMs % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60)) : 0;

                                return (
                                    <div
                                        className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
                                        dir="rtl"
                                        onClick={() => setSelectedSubBiz(null)}
                                    >
                                        <div
                                            className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-slate-100 space-y-5 text-right max-h-[90vh] overflow-y-auto"
                                            onClick={(e) => e.stopPropagation()}
                                        >
                                            <div className="flex items-start justify-between border-b border-slate-100 pb-4">
                                                <div>
                                                    <span className="text-[11px] font-black text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-full">
                                                        📋 פרטי מנוי ותקופת פעילות
                                                    </span>
                                                    <h3 className="text-lg font-black text-slate-900 mt-2">{selectedSubBiz.name}</h3>
                                                    <p className="text-xs text-slate-500">
                                                        בעל העסק: {selectedSubBiz.owner?.name} • {selectedSubBiz.owner?.phone}
                                                    </p>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => setSelectedSubBiz(null)}
                                                    className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 font-black text-xs flex items-center justify-center cursor-pointer"
                                                >
                                                    ✕
                                                </button>
                                            </div>

                                            {detailPendingSms ? (
                                                <div className="rounded-2xl border border-blue-200 bg-blue-50 p-3 flex flex-col sm:flex-row sm:items-center gap-3">
                                                    <div className="min-w-0 flex-1">
                                                        <p className="text-xs font-black text-blue-900">בקשת תוספת מכסת SMS</p>
                                                        <p className="text-[11px] text-blue-800 mt-0.5">בעל העסק ביקש להוסיף {detailPendingSms} הודעות למנוי.</p>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        disabled={approvingSms}
                                                        onClick={() => approveSmsQuota(detailPendingSms, selectedSubBiz.id)}
                                                        className="px-4 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:bg-gray-300 text-white text-xs font-black rounded-xl cursor-pointer shrink-0"
                                                    >
                                                        {approvingSms ? 'מוסיף מכסה...' : 'אשר והוסף מכסת SMS לעסק'}
                                                    </button>
                                                </div>
                                            ) : null}

                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                                <input value={detailDraft.name} onChange={(e) => setDetailDraft((prev) => ({ ...prev, name: e.target.value }))} className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold" placeholder="שם העסק" />
                                                <select value={detailDraft.category} onChange={(e) => setDetailDraft((prev) => ({ ...prev, category: e.target.value }))} className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold bg-white">
                                                    <option value="HAIR_SALON">מספרה / עיצוב שיער</option>
                                                    <option value="CLINIC">קליניקה</option>
                                                    <option value="BEAUTY_SALON">מכון יופי וקוסמטיקה</option>
                                                    <option value="SPA">ספא</option>
                                                    <option value="FITNESS_STUDIO">סטודיו לכושר / אימונים</option>
                                                </select>
                                                <input value={detailDraft.address} onChange={(e) => setDetailDraft((prev) => ({ ...prev, address: e.target.value }))} className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold" placeholder="כתובת" />
                                                <input value={detailDraft.contactPhone} onChange={(e) => setDetailDraft((prev) => ({ ...prev, contactPhone: e.target.value }))} className="px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold" placeholder="טלפון העסק" dir="ltr" />
                                            </div>
                                            <button type="button" disabled={updatingId === selectedSubBiz.id} onClick={saveBusinessDetails} className="w-full min-h-9 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 text-white text-xs font-black rounded-xl transition-all duration-200 cursor-pointer">
                                                {updatingId === selectedSubBiz.id ? 'שומר...' : 'שמירת פרטי העסק'}
                                            </button>

                                            <div className="flex flex-wrap items-center gap-2 text-xs">
                                                <span className="font-black text-slate-700">מכסת הודעות: {selectedSubBiz.smsUsedThisMonth ?? 0} /</span>
                                                <input
                                                    type="number"
                                                    min={0}
                                                    value={quotaEdits[selectedSubBiz.id] ?? selectedSubBiz.smsQuota ?? 150}
                                                    onChange={(e) => setQuotaEdits((prev) => ({ ...prev, [selectedSubBiz.id]: e.target.value }))}
                                                    className="w-20 px-2 py-1.5 border border-slate-200 rounded-lg font-black text-center"
                                                />
                                                <button type="button" disabled={updatingId === selectedSubBiz.id} onClick={() => {
                                                    const nextQuota = Number(quotaEdits[selectedSubBiz.id] ?? selectedSubBiz.smsQuota);
                                                    const floor = Number(selectedSubBiz.paidMonthlySmsQuota ?? 0);
                                                    const lock = paidLockLabel(selectedSubBiz);
                                                    if (lock && Number.isFinite(floor) && nextQuota < floor) {
                                                        showToast(`מנוי משולם ומוגן עד ${lock}. לא ניתן להקטין את מכסת ה-SMS מתחת ל-${floor}.`);
                                                        return;
                                                    }
                                                    handleUpdateSubscription(selectedSubBiz.id, { smsQuota: nextQuota });
                                                }} className="min-h-8 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 text-white rounded-xl font-black text-[11px] transition-all duration-200 cursor-pointer">עדכון מכסה</button>
                                                <button type="button" disabled={updatingId === selectedSubBiz.id} onClick={() => handleUpdateSubscription(selectedSubBiz.id, { resetSmsCounter: true })} className="min-h-8 px-3 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-xl font-black text-[11px] transition-all duration-200 cursor-pointer">איפוס מונה</button>
                                            </div>

                                            <div className="space-y-2">
                                                <p className="text-[11px] font-black text-slate-500">כרטיסיות העסק</p>
                                                {bizPackages.length === 0 ? (
                                                    <p className="text-[11px] text-slate-400">אין כרטיסיות לעסק הזה.</p>
                                                ) : bizPackages.map((pkg) => (
                                                    <div key={pkg.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 px-3 py-2">
                                                        <div>
                                                            <p className="text-xs font-black text-slate-900">{pkg.name}</p>
                                                            <p className="text-[10px] text-slate-500">{pkg.totalSessions} מפגשים • ₪{pkg.price} • {pkg.isActive ? 'פעילה' : 'כבויה'}</p>
                                                        </div>
                                                        <button type="button" onClick={() => togglePackage(pkg)} className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer ${pkg.isActive ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>
                                                            {pkg.isActive ? 'השבת' : 'הפעל'}
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>

                                            <div className="grid grid-cols-2 gap-3 text-xs">
                                                <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-100">
                                                    <p className="text-[11px] font-bold text-slate-400">סטטוס נוכחי</p>
                                                    <p className="font-black text-slate-900 mt-1">
                                                        {selectedSubBiz.subscriptionStatus === 'ACTIVE'
                                                            ? (paidLockLabel(selectedSubBiz) ? '✅ פעיל [משולם]' : '✅ פעיל')
                                                            : selectedSubBiz.subscriptionStatus === 'SUSPENDED'
                                                                ? '⛔ מושעה'
                                                                : '⏳ תקופת ניסיון'}
                                                    </p>
                                                    {paidLockLabel(selectedSubBiz) && (
                                                        <p className="mt-2 text-[11px] font-black text-emerald-700">מנוי משולם ומוגן עד {paidLockLabel(selectedSubBiz)}</p>
                                                    )}
                                                    {selectedSubBiz.violationReason && (
                                                        <p className="mt-2 text-[11px] font-bold text-red-700">הפרת תקנון: {selectedSubBiz.violationReason}</p>
                                                    )}
                                                </div>
                                                <div className="bg-indigo-50/70 p-3.5 rounded-2xl border border-indigo-100">
                                                    <p className="text-[11px] font-bold text-indigo-600">זמן שנותר לתקופה</p>
                                                    <p className="font-black text-indigo-950 mt-1">
                                                        {diffMs === null
                                                            ? 'לא הוגדר תאריך יעד'
                                                            : diffMs <= 0
                                                                ? '⚠️ התקופה הסתיימה'
                                                                : `${remDays} ימים ו-${remHours} שעות`}
                                                    </p>
                                                </div>
                                                <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-100">
                                                    <p className="text-[11px] font-bold text-slate-400">תאריך הצטרפות</p>
                                                    <p className="font-black text-slate-800 mt-1">
                                                        {selectedSubBiz.createdAt
                                                            ? new Date(selectedSubBiz.createdAt).toLocaleDateString('he-IL')
                                                            : 'לא זמין'}
                                                    </p>
                                                </div>
                                                <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-100">
                                                    <p className="text-[11px] font-bold text-slate-400">תאריך סיום תקופה</p>
                                                    <p className="font-black text-slate-800 mt-1">
                                                        {endDate && !isNaN(endDate.getTime())
                                                            ? endDate.toLocaleDateString('he-IL')
                                                            : 'ללא הגבלה'}
                                                    </p>
                                                </div>
                                                <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-100">
                                                    <p className="text-[11px] font-bold text-slate-400">תעריף חודשי</p>
                                                    <p className="font-black text-slate-800 mt-1">₪{selectedSubBiz.monthlyFee ?? 99} / חודש</p>
                                                </div>
                                                <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-100">
                                                    <p className="text-[11px] font-bold text-slate-400">ניצול מכסת SMS</p>
                                                    <p className="font-black text-slate-800 mt-1">
                                                        {selectedSubBiz.smsUsedThisMonth ?? 0} / {selectedSubBiz.smsQuota ?? 150}
                                                    </p>
                                                </div>
                                            </div>

                                            <div className="pt-2 border-t border-slate-100 space-y-2">
                                                <p className="text-[11px] font-black text-slate-500">פעולות ניהול מהירות למנוי:</p>
                                                <div className="flex flex-wrap gap-2">
                                                    {[7, 14, 30].map((extraDays) => (
                                                        <button
                                                            key={extraDays}
                                                            type="button"
                                                            disabled={updatingId === selectedSubBiz.id || Boolean(paidLockLabel(selectedSubBiz))}
                                                            onClick={async () => {
                                                                const baseTime =
                                                                    endDate && endDate.getTime() > Date.now()
                                                                        ? endDate.getTime()
                                                                        : Date.now();
                                                                const nextTrialEnd = new Date(
                                                                    baseTime + extraDays * 24 * 60 * 60 * 1000
                                                                ).toISOString();
                                                                await handleUpdateSubscription(selectedSubBiz.id, {
                                                                    subscriptionStatus: 'TRIAL',
                                                                    trialEndsAt: nextTrialEnd,
                                                                });
                                                            }}
                                                            className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-xl text-[11px] font-black cursor-pointer"
                                                        >
                                                            +{extraDays} ימי ניסיון
                                                        </button>
                                                    ))}
                                                    <button
                                                        type="button"
                                                        disabled={updatingId === selectedSubBiz.id}
                                                        onClick={async () => {
                                                            await handleUpdateSubscription(selectedSubBiz.id, {
                                                                subscriptionStatus: 'ACTIVE',
                                                            });
                                                        }}
                                                        className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[11px] font-black cursor-pointer"
                                                    >
                                                        ✅ הפעל מנוי קבוע
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })()}

                        </>
                    )}
                    {activeTab === 'FINANCIAL' && financialData && (
                        <div className="space-y-6">
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                                <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-xs">
                                    <p className="text-xs font-bold text-gray-400">הכנסה חודשית קבועה (MRR)</p>
                                    <p className="text-3xl font-black text-indigo-600 mt-2">
                                        <span dir="ltr" className="inline-block">{formatIls(financialData.summary.totalMonthlyRevenue)}</span>
                                    </p>
                                    <p className="text-[11px] text-gray-500 mt-1">
                                        {financialData.summary.usesCollectedRevenue
                                            ? 'תקבולי מנויים שנרשמו החודש'
                                            : `מתוך ${financialData.summary.activeSubscribersCount} מנויים פעילים משלמים`}
                                    </p>
                                </div>

                                <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-xs">
                                    <p className="text-xs font-bold text-gray-400">עלות הודעות והוצאות החודש</p>
                                    <p className="text-3xl font-black text-red-500 mt-2">
                                        <span dir="ltr" className="inline-block">{formatIls(-monthCombinedCost, 2)}</span>
                                    </p>
                                    <p className="text-[11px] text-gray-500 mt-1">
                                        לפי תעריף ₪{financialData.smsUnitCost} להודעת תזכורת
                                    </p>
                                    <p className="text-[11px] text-gray-500 mt-1 leading-relaxed break-words">
                                        מתוכן הודעות <span dir="ltr" className="inline-block">{formatIls(monthSmsCost, 2)}</span>
                                        {' '}• הוצאות תפעול <span dir="ltr" className="inline-block">{formatIls(monthOperatingCost, 2)}</span>
                                    </p>
                                </div>

                                <div className="bg-emerald-600 text-white p-6 rounded-3xl shadow-lg">
                                    <p className="text-xs font-bold text-emerald-100 leading-relaxed">יתרת רווח מצטברת החודש (עד כה)</p>
                                    <p className="text-3xl font-black mt-2">
                                        <span dir="ltr" className="inline-block">{formatIls(monthNetAfterExpenses)}</span>
                                    </p>
                                    <p className="text-[11px] font-black text-white mt-1 leading-relaxed">
                                        אחוז רווחיות נקי <span dir="ltr" className="inline-block">{monthProfitMargin.toLocaleString('he-IL', { maximumFractionDigits: 1 })}%</span>
                                    </p>
                                    <p className="text-[11px] text-emerald-100 mt-1 leading-relaxed">
                                        חודש נוכחי פתוח — מתעדכן בזמן אמת עם עלות המסרונים
                                    </p>
                                    <p className="text-[11px] font-black text-white mt-2 leading-relaxed">
                                        מבוסס על {Number(financialData.summary.activeSubscribersCount || 0)} עסקים פעילים • ממוצע{' '}
                                        <span dir="ltr" className="inline-block">{formatIls(Number(financialData.summary.activeSubscribersCount || 0) > 0 ? monthNetAfterExpenses / Number(financialData.summary.activeSubscribersCount) : 0, 2)}</span>
                                        {' '}לעסק
                                    </p>
                                </div>

                                <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-xs">
                                    <p className="text-xs font-bold text-gray-400">תחזית הכנסה שנתית (ARR)</p>
                                    <p className="text-3xl font-black text-gray-900 mt-2">
                                        <span dir="ltr" className="inline-block">{formatIls(financialData.summary.totalMonthlyNetProfit * 12)}</span>
                                    </p>
                                    <p className="text-[11px] text-gray-500 mt-1">
                                        רווח נקי שנתי צפוי בקצב הפעילות הנוכחי
                                    </p>
                                </div>
                            </div>
                            {(() => {
                                const activeCount = Number(financialData.summary.activeSubscribersCount || 0);
                                const average = activeCount > 0 ? Number(financialData.summary.totalMonthlyNetProfit || 0) / activeCount : 0;
                                return (
                                    <div className="bg-white rounded-3xl border border-gray-100 shadow-xs p-4 sm:p-5">
                                        <p className="text-xs font-black text-gray-900">תחזית צמיחה לפי ממוצע הרווח לעסק</p>
                                        <p className="text-[11px] font-bold text-gray-500 mt-1">
                                            מבוסס על {activeCount} עסקים פעילים • ממוצע <span dir="ltr" className="inline-block">{formatIls(average, 2)}</span> לעסק
                                        </p>
                                        <div className="grid grid-cols-3 gap-2 mt-3">
                                            {[10, 25, 50].map((count) => (
                                                <div key={count} className="rounded-2xl bg-emerald-50 border border-emerald-100 p-3 text-center">
                                                    <p className="text-[11px] font-black text-emerald-800">{count} עסקים פעילים</p>
                                                    <p className="text-sm font-black text-emerald-950 mt-1">
                                                        <span dir="ltr" className="inline-block">{formatIls(average * count)}</span>
                                                    </p>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                );
                            })()}
                            <OperatingExpensesPanel month={currentExpenseMonth} onChanged={refreshFinancialReport} />
                            <div className="bg-white p-6 rounded-3xl border border-gray-100 shadow-xs">
                                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
                                    <div>
                                        <h2 className="text-base font-black text-gray-900">
                                            📊 מגמת הכנסות ורווח נקי (6 חודשים אחרונים)
                                        </h2>
                                        <p className="text-xs text-gray-500 mt-0.5">
                                            הכנסות שנגבו בפועל מול עלות תזכורות שנשמרו במערכת
                                        </p>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-4">
                                        <div className="flex items-center gap-3 text-[11px] font-bold">
                                            <span className="flex items-center gap-1.5">
                                                <span className="w-3 h-3 rounded-sm bg-indigo-500 inline-block"></span>
                                                הכנסות ממנויים
                                            </span>
                                            <span className="flex items-center gap-1.5">
                                                <span className="w-3 h-3 rounded-sm bg-emerald-500 inline-block"></span>
                                                רווח נקי (נטו)
                                            </span>
                                        </div>

                                        <button
                                            type="button"
                                            onClick={() => {
                                                const headers = ['עסק', 'בעל עסק', 'סטטוס', 'הכנסה ממנוי', 'הודעות', 'עלות הודעות', 'רווח נקי'];
                                                const rows = financialData.businessBreakdown.map((b: any) => [
                                                    `"${b.name}"`,
                                                    `"${b.ownerName}"`,
                                                    `"${b.statusLabel || b.subscriptionStatus}"`,
                                                    b.revenue,
                                                    b.smsUsedThisMonth,
                                                    b.smsCost.toFixed(2),
                                                    b.netProfit.toFixed(2),
                                                ]);
                                                const monthHeaders = ['חודש', 'סטטוס חודש', 'הכנסות ממנויים', 'עלות הודעות', 'הוצאות תפעול', 'קיזוז הוצאות כולל', 'רווח נקי'];
                                                const monthRows = (financialData.monthlyHistory || []).map((m: any) => {
                                                    const sms = Number(m.smsCost || 0);
                                                    const operating = Number(m.operatingCost || 0);
                                                    const combined = Number(m.combinedCost ?? sms + operating);
                                                    const net = Number(m.netProfitAfterExpenses ?? (Number(m.revenue || 0) - combined));
                                                    return [
                                                        `"${m.monthLabel || ''} ${m.periodLabel || ''}"`.trim(),
                                                        `"${m.isOpen ? 'חודש פתוח' : 'חודש סגור'}"`,
                                                        Number(m.revenue || 0).toFixed(2),
                                                        sms.toFixed(2),
                                                        operating.toFixed(2),
                                                        combined.toFixed(2),
                                                        net.toFixed(2),
                                                    ];
                                                });
                                                const csvContent =
                                                    '\uFEFF' + [
                                                        headers.join(','),
                                                        ...rows.map((r: any[]) => r.join(',')),
                                                        '',
                                                        monthHeaders.join(','),
                                                        ...monthRows.map((r: any[]) => r.join(',')),
                                                    ].join('\n');
                                                const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
                                                const url = URL.createObjectURL(blob);
                                                const link = document.createElement('a');
                                                link.href = url;
                                                link.setAttribute('download', `SmartQueue_Report_${new Date().toISOString().slice(0, 10)}.csv`);
                                                document.body.appendChild(link);
                                                link.click();
                                                document.body.removeChild(link);
                                            }}
                                            className="px-3.5 py-2 bg-gray-900 hover:bg-gray-800 text-white text-xs font-black rounded-xl transition-all cursor-pointer"
                                        >
                                            📥 ייצא לאקסל (CSV)
                                        </button>
                                    </div>
                                </div>

                                {(() => {
                                    const history = financialData.monthlyHistory || [];
                                    const maxVal = Math.max(
                                        1,
                                        ...history.map((m: any) => Math.max(Number(m.revenue) || 0, Number(m.netProfit) || 0, Number(m.smsCost) || 0))
                                    );
                                    const plot = 148;
                                    return (
                                        <div className="overflow-x-auto pt-24">
                                        <div dir="ltr" className="grid grid-cols-6 gap-2 sm:gap-4 items-end px-1 border-b border-gray-100 min-w-[760px]">
                                            {history.map((m: any) => {
                                                const revenue = Number(m.revenue) || 0;
                                                const net = Number(m.netProfit) || 0;
                                                const sms = Number(m.smsCost) || 0;
                                                const revPx = revenue > 0 ? Math.max(8, Math.round((revenue / maxVal) * plot)) : 0;
                                                const netPx = net > 0 ? Math.max(8, Math.round((net / maxVal) * plot)) : 0;
                                                return (
                                                    <div key={m.monthKey} className="relative flex flex-col items-center group">
                                                        <div dir="rtl" className="pointer-events-none absolute bottom-full mb-2 z-20 hidden w-56 rounded-2xl bg-slate-900 p-3 text-[11px] font-bold text-white shadow-xl group-hover:block text-right">
                                                            <p className="font-black mb-1">{m.monthLabel}</p>
                                                            <p className={m.isOpen ? 'text-amber-200' : 'text-slate-300'}>{m.isOpen ? 'חודש פתוח • עד כה' : 'חודש סגור וסופי'}</p>
                                                            <p dir="ltr" className="text-right">{m.asOfLabel || m.periodLabel}</p>
                                                            <p dir="ltr" className="mb-1 text-right">{m.periodLabel}</p>
                                                            <p>הכנסות <span dir="ltr" className="inline-block">{formatIls(revenue, 2)}</span></p>
                                                            <p>עלות SMS <span dir="ltr" className="inline-block">{formatIls(sms, 2)}</span></p>
                                                            <p>רווח נקי <span dir="ltr" className="inline-block">{formatIls(net, 2)}</span></p>
                                                        </div>
                                                        <div className="flex h-[148px] w-full items-end justify-center gap-1.5">
                                                            <div style={{ height: `${revPx}px` }} className="w-4 rounded-t-lg bg-indigo-500 sm:w-6" />
                                                            <div style={{ height: `${netPx}px` }} className="w-4 rounded-t-lg bg-emerald-500 sm:w-6" />
                                                        </div>
                                                        <span dir="ltr" className="mt-2 block w-full text-center text-[10px] font-bold leading-tight text-gray-600">
                                                            {m.periodLabel || m.monthLabel}
                                                        </span>
                                                        <span dir="rtl" className={`mt-1 block text-center text-[10px] font-black ${m.isOpen ? 'text-amber-700' : 'text-slate-500'}`}>
                                                            {m.isOpen ? 'חודש פתוח • עד כה' : 'חודש סגור וסופי'}
                                                        </span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                        </div>
                                    );
                                })()}
                            </div>

                            <div className="bg-white rounded-3xl shadow-xs border border-gray-100 overflow-hidden">
                                <div className="p-5 border-b border-gray-100">
                                    <h2 className="text-base font-black text-gray-900">
                                        רווחיות חודשית לפי עסק (הכנסת מנוי מול עלות הודעות)
                                    </h2>
                                </div>
                                <div className="w-full max-w-full overflow-x-auto">
                                    <table className="w-full min-w-[760px] text-right text-xs">
                                        <thead className="bg-gray-50 text-gray-500 font-black border-b">
                                            <tr>
                                                <th className="py-3.5 px-4">שם העסק</th>
                                                <th className="py-3.5 px-4">בעל העסק</th>
                                                <th className="py-3.5 px-4">סטטוס חיוב</th>
                                                <th className="py-3.5 px-4">הכנסה ממנוי (₪)</th>
                                                <th className="py-3.5 px-4">הודעות שנשלחו</th>
                                                <th className="py-3.5 px-4">קיזוז עלות הודעות (₪)</th>
                                                <th className="py-3.5 px-4">רווח נקי מעסק (₪)</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-gray-100">
                                            {financialData.businessBreakdown.map((item: any) => (
                                                <tr key={item.id} className="hover:bg-gray-50/70 transition-colors">
                                                    <td className="py-3.5 px-4 font-black text-gray-900">{item.name}</td>
                                                    <td className="py-3.5 px-4 text-gray-600 font-bold">{item.ownerName}</td>
                                                    <td className="py-3.5 px-4">
                                                        <span
                                                            className={`px-2.5 py-1 rounded-full text-[10px] font-black ${item.paidCycleActive || item.subscriptionStatus === 'ACTIVE'
                                                                ? 'bg-emerald-100 text-emerald-800'
                                                                : item.subscriptionStatus === 'SUSPENDED'
                                                                    ? 'bg-red-100 text-red-800'
                                                                    : 'bg-amber-100 text-amber-800'
                                                                }`}
                                                        >
                                                            {item.statusLabel || (item.subscriptionStatus === 'ACTIVE'
                                                                ? 'פעיל'
                                                                : item.subscriptionStatus === 'SUSPENDED'
                                                                    ? 'מושעה'
                                                                    : 'תקופת ניסיון')}
                                                        </span>
                                                    </td>
                                                    <td className="py-3.5 px-4 font-black text-indigo-600">
                                                        <span dir="ltr" className="inline-block">{formatIls(item.revenue)}</span>
                                                    </td>
                                                    <td className="py-3.5 px-4 text-gray-700 font-bold">
                                                        {item.smsUsedThisMonth} הודעות
                                                    </td>
                                                    <td className="py-3.5 px-4 font-bold text-red-500">
                                                        <span dir="ltr" className="inline-block">{formatIls(-Number(item.smsCost || 0), 2)}</span>
                                                    </td>
                                                    <td
                                                        className={`py-3.5 px-4 font-black text-sm ${item.netProfit >= 0 ? 'text-emerald-600' : 'text-red-600'
                                                            }`}
                                                    >
                                                        <span dir="ltr" className="inline-block">{formatIls(Number(item.netProfit || 0), 2)}</span>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                            <div className="bg-white rounded-3xl shadow-xs border border-gray-100 overflow-hidden">
                                <div className="p-5 border-b border-gray-100">
                                    <h2 className="text-base font-black text-gray-900">
                                        סיכום הכנסות ורווח נקי לפי חודש (6 חודשים אחרונים)
                                    </h2>
                                </div>
                                <div className="w-full max-w-full overflow-x-auto">
                                    <table className="w-full min-w-[640px] text-right text-xs">
                                        <thead className="bg-gray-50 text-gray-500 font-black border-b">
                                            <tr>
                                                <th className="py-3.5 px-4">חודש</th>
                                                <th className="py-3.5 px-4">מנויים פעילים</th>
                                                <th className="py-3.5 px-4">הכנסות ממנויים (₪)</th>
                                                <th className="py-3.5 px-4">קיזוז הוצאות כולל (₪)</th>
                                                <th className="py-3.5 px-4">רווח נקי חודשי (₪)</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-gray-100">
                                            {financialData.monthlyHistory.map((m: any, index: number, list: any[]) => {
                                                const isOpen = typeof m.isOpen === 'boolean' ? m.isOpen : index === list.length - 1;
                                                const sms = Number(m.smsCost || 0);
                                                const operating = Number(m.operatingCost || 0);
                                                const combined = Number(m.combinedCost ?? sms + operating);
                                                const netAfterExpenses = Number(m.netProfitAfterExpenses ?? (Number(m.revenue || 0) - combined));
                                                return (
                                                <tr key={m.monthKey} className={isOpen ? 'bg-amber-50/70' : 'hover:bg-gray-50/70 transition-colors'}>
                                                    <td className="py-3.5 px-4 font-black text-gray-900">
                                                        <span className="block">{m.monthLabel}</span>
                                                        <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[10px] font-black ${isOpen ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'}`}>
                                                            {isOpen ? 'חודש פתוח • עד כה' : 'חודש סגור וסופי'}
                                                        </span>
                                                        <span dir="ltr" className="mt-0.5 block text-[10px] font-bold text-gray-500">{m.asOfLabel}</span>
                                                        <span dir="ltr" className="block text-[10px] font-bold text-gray-500">{m.periodLabel}</span>
                                                    </td>
                                                    <td className="py-3.5 px-4 font-bold text-gray-700">{m.activeCount} עסקים</td>
                                                    <td className="py-3.5 px-4 font-black text-indigo-600">
                                                        <span dir="ltr" className="inline-block">{formatIls(Number(m.revenue || 0), 2)}</span>
                                                    </td>
                                                    <td className="py-3.5 px-4 font-bold text-red-500">
                                                        <span dir="ltr" className="inline-block">{formatIls(-combined, 2)}</span>
                                                        <span className="mt-1 block text-[10px] font-bold text-gray-500 leading-relaxed">
                                                            הודעות <span dir="ltr" className="inline-block">{formatIls(sms, 2)}</span>
                                                            {' '}• תפעול <span dir="ltr" className="inline-block">{formatIls(operating, 2)}</span>
                                                        </span>
                                                    </td>
                                                    <td className="py-3.5 px-4 font-black text-emerald-600 text-sm">
                                                        <span dir="ltr" className="inline-block">{formatIls(netAfterExpenses, 2)}</span>
                                                    </td>
                                                </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>
                    )}
                    {activeTab === 'TRAFFIC' && <TrafficPanel />}
                    {activeTab === 'HISTORY' && (
                        <div className="bg-white rounded-3xl border border-gray-100 shadow-xs overflow-hidden">
                            <form
                                className="p-4 sm:p-5 border-b border-gray-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2"
                                onSubmit={(event) => {
                                    event.preventDefault();
                                    loadActivity();
                                }}
                            >
                                <input
                                    value={activityQuery}
                                    onChange={(event) => setActivityQuery(event.target.value)}
                                    placeholder="חיפוש לפי עסק, סוג אירוע או פרט"
                                    className="lg:col-span-2 px-3 py-2.5 border border-gray-200 rounded-xl text-xs font-bold"
                                />
                                <label className="text-[11px] font-black text-gray-600">מתאריך
                                    <input type="date" value={activityFrom} onChange={(event) => setActivityFrom(event.target.value)} className="mt-1 w-full px-3 py-2 border border-gray-200 rounded-xl text-xs font-bold" dir="ltr" />
                                </label>
                                <label className="text-[11px] font-black text-gray-600">עד תאריך
                                    <input type="date" value={activityTo} onChange={(event) => setActivityTo(event.target.value)} className="mt-1 w-full px-3 py-2 border border-gray-200 rounded-xl text-xs font-bold" dir="ltr" />
                                </label>
                                <button type="submit" className="self-end min-h-9 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-black rounded-xl transition-all duration-200 cursor-pointer">
                                    {activityLoading ? 'טוען...' : 'הצג היסטוריה'}
                                </button>
                            </form>
                            <div className="px-4 sm:px-5 py-3 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
                                <div>
                                    <p className="text-xs font-black text-gray-800">יומן פעילות המערכת</p>
                                    <p className="text-[11px] text-gray-500 mt-1">מחיקה מעבירה את הרשומה לסל מחזור.</p>
                                </div>
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={openActivityTrash}
                                        className="inline-flex items-center min-h-9 px-3.5 py-2 rounded-xl text-xs font-black cursor-pointer border bg-white text-slate-700 border-slate-200 hover:bg-slate-100 transition-all duration-200"
                                    >
                                        {`סל מחזור (${activityTrashRows.length})`}
                                    </button>
                                    {activityRows.length > 0 ? (
                                        <button type="button" onClick={clearAllActivity} disabled={clearingActivity} className="px-3 py-2 bg-red-600 hover:bg-red-700 disabled:bg-gray-300 text-white text-[11px] font-black rounded-xl cursor-pointer">
                                            {clearingActivity ? 'מעביר...' : 'מחיקת כל ההיסטוריה'}
                                        </button>
                                    ) : null}
                                </div>
                            </div>
                            <div className="overflow-x-auto">
                                <table className="w-full min-w-[760px] text-right text-xs">
                                    <thead className="bg-gray-50 text-gray-500 font-black">
                                        <tr>
                                            <th className="py-3 px-4">מועד</th>
                                            <th className="py-3 px-4">סוג</th>
                                            <th className="py-3 px-4">אירוע</th>
                                            <th className="py-3 px-4">פרטים</th>
                                            <th className="py-3 px-4">פעולה</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                        {activityRows.length === 0 ? (
                                            <tr><td colSpan={5} className="py-8 px-4 text-gray-400">{activityLoading ? 'טוען היסטוריה...' : 'אין רשומות תואמות.'}</td></tr>
                                        ) : activityRows.map((row) => (
                                            <tr key={row.id} className="hover:bg-gray-50/70">
                                                <td className="py-3 px-4 font-bold text-gray-700">
                                                    <span dir="ltr" className="inline-block">{row.occurredAt ? new Date(row.occurredAt).toLocaleString('he-IL') : ''}</span>
                                                </td>
                                                <td className="py-3 px-4">
                                                    <span className="px-2 py-1 rounded-full bg-slate-100 text-slate-700 text-[10px] font-black">{activityTypeLabel(row.eventType)}</span>
                                                </td>
                                                <td className="py-3 px-4 font-black text-gray-900">{row.title}</td>
                                                <td className="py-3 px-4 font-bold text-gray-600">{row.detail}</td>
                                                <td className="py-3 px-4">
                                                    <button type="button" onClick={() => deleteActivity(row.id)} className="px-3 py-1.5 bg-red-50 text-red-700 border border-red-100 rounded-xl text-[11px] font-black cursor-pointer">
                                                        מחיקה
                                                    </button>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}
                </div>
            </div>
            {activityTrashOpen && (
                <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4" onClick={() => setActivityTrashOpen(false)}>
                    <div className="bg-white w-full max-w-5xl max-h-[88vh] rounded-3xl border border-gray-100 shadow-xl overflow-hidden flex flex-col" onClick={(event) => event.stopPropagation()} dir="rtl">
                        <div className="p-4 sm:p-5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
                            <div>
                                <h2 className="text-sm font-black text-gray-900">{`סל מחזור (${activityTrashRows.length})`}</h2>
                                <p className="text-[11px] text-gray-500 mt-1">אפשר לשחזר כל רשומה, או לרוקן את הסל לצמיתות.</p>
                            </div>
                            <div className="flex items-center gap-2">
                                <button type="button" onClick={() => setActivityTrashOpen(false)} className="px-3 py-1.5 bg-slate-100 text-slate-800 rounded-xl text-[11px] font-black cursor-pointer">
                                    חזרה להיסטוריה
                                </button>
                                {activityTrashRows.length > 0 ? (
                                    <button type="button" onClick={emptyActivityTrash} disabled={clearingActivity} className="px-3 py-1.5 bg-red-600 hover:bg-red-700 disabled:bg-gray-300 text-white rounded-xl text-[11px] font-black cursor-pointer">
                                        {clearingActivity ? 'מרוקן...' : 'ריקון הסל לצמיתות'}
                                    </button>
                                ) : null}
                            </div>
                        </div>
                        <div className="overflow-auto">
                            <table className="w-full min-w-[760px] text-right text-xs">
                                <thead className="bg-gray-50 text-gray-500 font-black">
                                    <tr>
                                        <th className="py-3 px-4">מועד</th>
                                        <th className="py-3 px-4">סוג</th>
                                        <th className="py-3 px-4">אירוע</th>
                                        <th className="py-3 px-4">פרטים</th>
                                        <th className="py-3 px-4">פעולה</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100">
                                    {activityTrashLoading ? (
                                        <tr><td colSpan={5} className="py-8 px-4 text-gray-400">טוען את סל המחזור...</td></tr>
                                    ) : activityTrashRows.length === 0 ? (
                                        <tr><td colSpan={5} className="py-8 px-4 text-gray-400">סל המחזור ריק.</td></tr>
                                    ) : activityTrashRows.map((row) => (
                                        <tr key={row.id}>
                                            <td className="py-3 px-4 font-bold text-gray-700">
                                                <span dir="ltr" className="inline-block">{row.occurredAt ? new Date(row.occurredAt).toLocaleString('he-IL') : ''}</span>
                                            </td>
                                            <td className="py-3 px-4">
                                                <span className="px-2 py-1 rounded-full bg-slate-100 text-slate-700 text-[10px] font-black">{activityTypeLabel(row.eventType)}</span>
                                            </td>
                                            <td className="py-3 px-4 font-black text-gray-900">{row.title}</td>
                                            <td className="py-3 px-4 font-bold text-gray-600">{row.detail}</td>
                                            <td className="py-3 px-4">
                                                <button type="button" onClick={() => restoreActivity(row.id)} className="px-3 py-1.5 bg-emerald-50 text-emerald-800 border border-emerald-100 rounded-xl text-[11px] font-black cursor-pointer">
                                                    שחזור
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default AdminDashboard;
