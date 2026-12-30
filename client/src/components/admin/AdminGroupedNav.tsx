import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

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
            { kind: 'tab', tab: 'USERS', label: 'חשבונות משתמשים ולקוחות', icon: 'users' },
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
        label: 'אנליטיקה וסטטיסטיקה',
        items: [
            { kind: 'tab', tab: 'TRAFFIC', label: 'סטטיסטיקת תנועת מבקרים', icon: 'traffic' },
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

const adminTabFromQuery = (tabQuery: string): AdminTab => {
    if (tabQuery === 'financial') return 'FINANCIAL';
    if (tabQuery === 'traffic') return 'TRAFFIC';
    if (tabQuery === 'support') return 'SUPPORT';
    if (tabQuery === 'history') return 'HISTORY';
    if (tabQuery === 'users') return 'USERS';
    if (tabQuery === 'links' || tabQuery === 'infrastructure') return 'LINKS';
    return 'BUSINESSES';
};

const adminTabToHref = (tab: AdminTab): string => {
    if (tab === 'FINANCIAL') return '/admin?tab=financial';
    if (tab === 'TRAFFIC') return '/admin?tab=traffic';
    if (tab === 'SUPPORT') return '/admin?tab=support';
    if (tab === 'HISTORY') return '/admin?tab=history';
    if (tab === 'USERS') return '/admin?tab=users';
    if (tab === 'LINKS') return '/admin?tab=links';
    return '/admin';
};

const Chevron: React.FC<{ open: boolean }> = ({ open }) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`w-3.5 h-3.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true">
        <path d="m6 9 6 6 6-6" />
    </svg>
);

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

const AdminGroupedNav: React.FC<{ supportUnread?: number }> = ({ supportUnread = 0 }) => {
    const navigate = useNavigate();
    const location = useLocation();
    const onBilling = location.pathname === '/admin/billing';
    const activeTab = onBilling ? null : adminTabFromQuery(new URLSearchParams(location.search).get('tab') || '');
    const [openGroup, setOpenGroup] = useState<AdminNavGroupId | null>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    const hoverOpenedAt = useRef(0);

    const itemIsActive = (item: AdminNavItem) => (
        item.kind === 'link' ? location.pathname === item.href : activeTab === item.tab
    );

    useEffect(() => {
        setOpenGroup(null);
    }, [location.pathname, location.search]);

    useEffect(() => {
        if (!openGroup) return;
        const closeIfOutside = (event: MouseEvent) => {
            if (!rootRef.current?.contains(event.target as Node)) setOpenGroup(null);
        };
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setOpenGroup(null);
        };
        document.addEventListener('mousedown', closeIfOutside);
        document.addEventListener('keydown', closeOnEscape);
        return () => {
            document.removeEventListener('mousedown', closeIfOutside);
            document.removeEventListener('keydown', closeOnEscape);
        };
    }, [openGroup]);

    const openTab = (tab: AdminTab) => {
        setOpenGroup(null);
        const href = adminTabToHref(tab);
        navigate(href, { replace: location.pathname === '/admin' });
    };

    const openHref = (href: string) => {
        setOpenGroup(null);
        if (location.pathname === href) return;
        navigate(href);
    };

    return (
        <div ref={rootRef} className="relative min-w-0" dir="rtl">
            <div className="flex flex-nowrap items-center gap-2" role="menubar" aria-label="ניווט מנהל מערכת">
                {ADMIN_NAV_GROUPS.map((group) => {
                    const activeItem = group.items.find(itemIsActive) || null;
                    const isCurrent = Boolean(activeItem);
                    const isOpen = group.id === openGroup;
                    return (
                        <div
                            key={group.id}
                            className="relative"
                            onMouseEnter={() => {
                                hoverOpenedAt.current = performance.now();
                                setOpenGroup(group.id);
                            }}
                            onMouseLeave={() => {
                                setOpenGroup((current) => (current === group.id ? null : current));
                            }}
                        >
                            <button
                                type="button"
                                aria-expanded={isOpen}
                                aria-haspopup="menu"
                                aria-current={isCurrent ? 'page' : undefined}
                                onClick={() => {
                                    const justOpenedByHover = performance.now() - hoverOpenedAt.current < 400;
                                    setOpenGroup((current) => {
                                        if (current === group.id && justOpenedByHover) return current;
                                        return current === group.id ? null : group.id;
                                    });
                                }}
                                className={`inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-2 rounded-lg text-sm transition-colors duration-150 cursor-pointer ${isCurrent
                                    ? 'bg-blue-600 text-white shadow-sm font-semibold'
                                    : isOpen
                                        ? 'bg-white/85 text-blue-700 shadow-xs font-medium'
                                        : 'text-slate-700 font-medium hover:bg-white/85 hover:text-blue-700 hover:shadow-xs'
                                    }`}
                            >
                                <span>{group.label}</span>
                                {group.id === 'support' && supportUnread > 0 && (
                                    <span className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-black flex items-center justify-center ${isCurrent ? 'bg-white text-blue-700' : 'bg-red-500 text-white'}`}>
                                        {supportUnread > 99 ? '99+' : supportUnread}
                                    </span>
                                )}
                                <Chevron open={isOpen} />
                            </button>
                            {isOpen && (
                                <div className="absolute top-full mt-1.5 right-0 z-[60] before:absolute before:-top-1.5 before:inset-x-0 before:h-1.5 before:content-['']">
                                    <div
                                        role="menu"
                                        aria-label={group.label}
                                        className="min-w-[220px] bg-white border border-slate-200 shadow-lg rounded-xl p-1.5 flex flex-col gap-0.5"
                                    >
                                        {group.items.map((item) => {
                                            const active = itemIsActive(item);
                                            const itemClass = `w-full text-right min-h-9 px-3 py-2 rounded-lg text-xs font-bold transition-colors duration-150 cursor-pointer inline-flex items-center gap-2 ${active ? 'bg-blue-600 text-white' : 'text-slate-700 hover:bg-slate-50'}`;
                                            if (item.kind === 'link') {
                                                return (
                                                    <button
                                                        key={item.href}
                                                        type="button"
                                                        role="menuitem"
                                                        aria-current={active ? 'page' : undefined}
                                                        onClick={() => openHref(item.href)}
                                                        className={itemClass}
                                                    >
                                                        <AdminNavGlyph name={item.icon} className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} />
                                                        <span className="leading-5">{item.label}</span>
                                                    </button>
                                                );
                                            }
                                            return (
                                                <button
                                                    key={item.tab}
                                                    type="button"
                                                    role="menuitem"
                                                    aria-current={active ? 'page' : undefined}
                                                    onClick={() => openTab(item.tab)}
                                                    className={itemClass}
                                                >
                                                    <AdminNavGlyph name={item.icon} className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} />
                                                    <span className="leading-5">{item.label}</span>
                                                    {item.tab === 'SUPPORT' && supportUnread > 0 && (
                                                        <span className={`ms-auto min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-black flex items-center justify-center ${active ? 'bg-white text-blue-700' : 'bg-red-500 text-white'}`}>
                                                            {supportUnread > 99 ? '99+' : supportUnread}
                                                        </span>
                                                    )}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

export default AdminGroupedNav;
