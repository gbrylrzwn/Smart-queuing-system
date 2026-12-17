import React from 'react';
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
        isActive: (pathname, section) => pathname === '/dashboard' && section !== 'services' && section !== 'staff' && section !== 'settings',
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
        href: '/dashboard?section=settings',
        label: 'הגדרות ומדיניות',
        isActive: (pathname, section) => pathname === '/dashboard' && section === 'settings',
    },
    {
        href: '/business-history',
        label: 'היסטוריית תורים',
        isActive: (pathname) => pathname === '/business-history',
    },
];

const OwnerNav: React.FC = () => {
    const { pathname, search } = useLocation();
    const section = new URLSearchParams(search).get('section') || '';

    return (
        <div className="flex flex-nowrap items-center gap-1" role="group" aria-label="ניווט בעל העסק">
            {OWNER_LINKS.map((item) => {
                const active = item.isActive(pathname, section);
                return (
                    <Link
                        key={item.href}
                        to={item.href}
                        aria-current={active ? 'page' : undefined}
                        className={`inline-flex items-center whitespace-nowrap px-3.5 py-2 rounded-lg text-sm transition-colors ${active
                            ? 'bg-blue-600 text-white shadow-sm font-semibold'
                            : 'text-slate-700 font-medium hover:bg-white/85 hover:text-blue-700 hover:shadow-xs'
                            }`}
                    >
                        {item.label}
                    </Link>
                );
            })}
        </div>
    );
};

export default OwnerNav;
