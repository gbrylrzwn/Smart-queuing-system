import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';

type OwnerLink = {
    href: string;
    label: string;
    isActive: (pathname: string, section: string) => boolean;
};

const OWNER_LINKS: OwnerLink[] = [
    {
        href: '/business-home',
        label: 'דף הבית',
        isActive: (pathname) => pathname === '/business-home',
    },
    {
        href: '/dashboard',
        label: 'ניהול יומן',
        isActive: (pathname, section) => pathname === '/dashboard' && section !== 'services' && section !== 'staff',
    },
    {
        href: '/dashboard?section=services',
        label: 'שירותים ומחירון',
        isActive: (pathname, section) => pathname === '/dashboard' && section === 'services',
    },
    {
        href: '/dashboard?section=staff',
        label: 'צוות ושעות פעילות',
        isActive: (pathname, section) => pathname === '/dashboard' && section === 'staff',
    },
    {
        href: '/profile',
        label: 'הגדרות',
        isActive: (pathname) => pathname === '/profile',
    },
    {
        href: '/business-history',
        label: 'היסטוריית תורים',
        isActive: (pathname) => pathname === '/business-history',
    },
];

const REPORT_LINKS = [
    { href: '/financial-analytics', label: 'אנליטיקה ודוחות' },
    { href: '/business-invoices', label: 'חשבוניות וקבלות' },
];

const linkClass = (active: boolean) =>
    `inline-flex items-center whitespace-nowrap px-3.5 py-2 rounded-lg text-sm transition-colors ${active
        ? 'bg-blue-600 text-white shadow-sm font-semibold'
        : 'text-slate-700 font-medium hover:bg-white hover:text-blue-700 hover:shadow-xs'
    }`;

const OwnerNav: React.FC = () => {
    const { pathname, search } = useLocation();
    const section = new URLSearchParams(search).get('section') || '';
    const reportsActive = REPORT_LINKS.some((item) => item.href === pathname);
    const [reportsOpen, setReportsOpen] = useState(false);
    const reportsRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        setReportsOpen(false);
    }, [pathname]);

    useEffect(() => {
        if (!reportsOpen) return;
        const onPointer = (event: MouseEvent) => {
            if (!reportsRef.current?.contains(event.target as Node)) setReportsOpen(false);
        };
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setReportsOpen(false);
        };
        document.addEventListener('mousedown', onPointer);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', onPointer);
            document.removeEventListener('keydown', onKey);
        };
    }, [reportsOpen]);

    return (
        <div className="flex flex-nowrap items-center gap-1" role="group" aria-label="ניווט בעל העסק">
            {OWNER_LINKS.map((item) => {
                const active = item.isActive(pathname, section);
                return (
                    <Link
                        key={item.href}
                        to={item.href}
                        aria-current={active ? 'page' : undefined}
                        className={linkClass(active)}
                    >
                        {item.label}
                    </Link>
                );
            })}
            <div className="relative" ref={reportsRef}>
                <button
                    type="button"
                    aria-expanded={reportsOpen}
                    aria-haspopup="menu"
                    onClick={() => setReportsOpen((open) => !open)}
                    className={`${linkClass(reportsActive)} gap-1 cursor-pointer`}
                >
                    דוחות וחשבוניות
                    <svg className={`w-3.5 h-3.5 transition-transform ${reportsOpen ? 'rotate-180' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
                    </svg>
                </button>
                {reportsOpen && (
                    <div role="menu" className="absolute top-full right-0 z-50 mt-1.5 w-52 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
                        {REPORT_LINKS.map((item) => {
                            const active = pathname === item.href;
                            return (
                                <Link
                                    key={item.href}
                                    to={item.href}
                                    role="menuitem"
                                    aria-current={active ? 'page' : undefined}
                                    onClick={() => setReportsOpen(false)}
                                    className={`block w-full text-right px-3 py-2 rounded-lg text-sm cursor-pointer ${active
                                        ? 'bg-blue-600 text-white font-semibold'
                                        : 'text-slate-700 font-medium hover:bg-slate-100 hover:text-blue-700'
                                        }`}
                                >
                                    {item.label}
                                </Link>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
};

export default OwnerNav;
