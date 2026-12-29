import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Settings } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useSystemMode } from '../../router/appRouter';
import { http } from '../../api/http';
import { SmartQueueLogo } from '../common/SmartQueueLogo';
import AdminGroupedNav from '../admin/AdminGroupedNav';
import OwnerNav from './OwnerNav';

const loadNavbarDrawer = () => import('./NavbarDrawer');
const NavbarDrawer = lazy(loadNavbarDrawer);
const NavbarNotifications = lazy(() => import('./NavbarNotifications'));
const AdminNotificationsBell = lazy(() => import('./AdminNotificationsBell'));

interface NavbarProps {
    minimal?: boolean;
}

const Navbar: React.FC<NavbarProps> = ({ minimal = false }) => {
    const { user, logout } = useAuth();
    const { isMaintenanceMode } = useSystemMode();
    const navigate = useNavigate();
    const { pathname } = useLocation();
    const isAuthPage = pathname === '/login' || pathname === '/register' || pathname === '/display-login';
    const isMinimalHeader = minimal || isAuthPage;
    const ownerShellPaths = [
        '/business-home',
        '/dashboard',
        '/business-history',
        '/business-subscription',
        '/business-support',
        '/business-checkout',
        '/business-invoices',
        '/financial-analytics',
        '/business-reviews',
        '/create-business',
        '/profile',
    ];
    const showOwnerNav = user?.role === 'BUSINESS_OWNER' && ownerShellPaths.includes(pathname);
    const navShortcutClass = (active: boolean) =>
        `items-center gap-1.5 min-h-9 px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-bold transition-all duration-200 ${active
            ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-200/70'
        }`;

    const showAdminNav = user?.role === 'SUPER_ADMIN' && pathname.startsWith('/admin');

    const [isDrawerOpen, setIsDrawerOpen] = useState<boolean>(false);
    const [drawerSession, setDrawerSession] = useState(0);
    const [supportUnread, setSupportUnread] = useState<number>(0);

    const openDrawer = () => {
        setDrawerSession((session) => session + 1);
        setIsDrawerOpen(true);
    };

    useEffect(() => {
        if (user?.role !== 'SUPER_ADMIN') {
            setSupportUnread(0);
            return;
        }
        let active = true;
        const loadUnread = async () => {
            try {
                const res = await http.get('/admin/support/unread-count');
                if (active) setSupportUnread(Number(res.data?.unreadCount || 0));
            } catch {
                if (active) setSupportUnread(0);
            }
        };
        loadUnread();
        const timer = window.setInterval(loadUnread, 20000);
        return () => {
            active = false;
            window.clearInterval(timer);
        };
    }, [user?.role, user?.id]);

    const handleLogout = () => {
        setIsDrawerOpen(false);
        logout();
        navigate('/login');
    };

    if (isMinimalHeader) {
        const hideHomeLink = pathname === '/display-login' || isMaintenanceMode;
        return (
            <nav className="relative z-40 w-full border-b bg-white/95 backdrop-blur-sm shadow-2xs border-gray-100" dir="rtl">
                <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
                    <div className="flex items-center justify-between h-16">
                        {hideHomeLink ? (
                            <div className="flex items-center">
                                <SmartQueueLogo size="sm" />
                            </div>
                        ) : (
                            <Link
                                to="/"
                                className="flex items-center hover:opacity-95 transition-opacity"
                            >
                                <SmartQueueLogo size="sm" />
                            </Link>
                        )}
                        {!hideHomeLink && (
                            <Link
                                to="/"
                                className="text-sm font-bold text-slate-600 hover:text-blue-600 transition-colors px-3 py-1.5 rounded-lg hover:bg-slate-50"
                            >
                                חזרה לדף הבית
                            </Link>
                        )}
                    </div>
                </div>
            </nav>
        );
    }

    return (
        <>
            <nav className={showAdminNav || showOwnerNav
                ? 'sticky top-0 z-50 w-full border-t-[3px] border-b border-t-blue-600 border-b-blue-100 bg-[#F4F7FB] shadow-sm'
                : 'relative z-40 w-full border-b bg-white shadow-sm border-gray-100'
            } dir="rtl">
                <div className={`mx-auto ${showAdminNav || showOwnerNav ? 'max-w-7xl px-4 sm:px-6' : 'max-w-7xl px-3 sm:px-6 lg:px-8'}`}>
                    <div className={`flex items-center gap-2 sm:gap-3 h-16 ${showAdminNav || showOwnerNav ? '' : 'justify-between'}`} style={showAdminNav || showOwnerNav ? undefined : { height: '4rem' }}>
                        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 shrink-0">
                            <button
                                type="button"
                                onPointerDown={() => { void loadNavbarDrawer(); }}
                                onClick={openDrawer}
                                className={`${user ? 'flex' : 'flex md:hidden'} items-center justify-center w-10 h-10 rounded-xl border border-gray-200 hover:bg-gray-50 active:scale-[0.95] transition-all bg-white shadow-sm cursor-pointer shrink-0`}
                                aria-label="פתח תפריט"
                            >
                                <svg className="w-5 h-5 text-slate-700" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
                                </svg>
                            </button>

                            <Link
                                to={user?.role === 'SUPER_ADMIN' ? '/admin' : user?.role === 'BUSINESS_OWNER' ? '/business-home' : user?.role === 'STAFF' ? '/staff-dashboard' : '/'}
                                className="flex items-center hover:opacity-95 transition-opacity truncate"
                            >
                                <SmartQueueLogo size="sm" />
                            </Link>
                        </div>

                        {showAdminNav && (
                            <div className="hidden lg:flex flex-1 items-center justify-center min-w-0">
                                <AdminGroupedNav supportUnread={supportUnread} />
                            </div>
                        )}

                        {showOwnerNav && (
                            <div className="hidden lg:flex flex-1 items-center justify-center min-w-0 overflow-visible">
                                <OwnerNav />
                            </div>
                        )}

                        {showAdminNav ? (
                            <div className="ms-auto lg:ms-0 flex items-center gap-2 shrink-0">
                                <Suspense fallback={null}>
                                    <AdminNotificationsBell />
                                </Suspense>
                                <span className="hidden lg:inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-bold text-slate-700">
                                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
                                    ניהול מערכת
                                    {supportUnread > 0 && (
                                        <span className="min-w-[18px] h-[18px] px-1 bg-red-500 text-white text-[10px] font-black rounded-full flex items-center justify-center">
                                            {supportUnread > 99 ? '99+' : supportUnread}
                                        </span>
                                    )}
                                </span>
                            </div>
                        ) : showOwnerNav ? (
                            <div className="ms-auto lg:ms-0 flex items-center gap-2 shrink-0">
                                <Suspense fallback={null}>
                                    <NavbarNotifications />
                                </Suspense>
                                <Link
                                    to="/profile"
                                    title="הגדרות"
                                    aria-label="הגדרות"
                                    aria-current={pathname === '/profile' ? 'page' : undefined}
                                    className={`inline-flex items-center justify-center w-10 h-10 rounded-lg transition-colors ${pathname === '/profile'
                                        ? 'bg-blue-600 text-white shadow-sm'
                                        : 'text-slate-700 font-medium hover:bg-white hover:text-blue-700 hover:shadow-xs'
                                        }`}
                                >
                                    <Settings className="w-5 h-5" strokeWidth={2} aria-hidden="true" />
                                </Link>
                            </div>
                        ) : (
                        <div className="flex items-center gap-3 sm:gap-5 text-sm font-medium shrink-0">
                            {!user ? (
                                <div className="hidden md:flex items-center gap-4">
                                    <Link to="/" className="text-gray-600 hover:text-blue-600 transition-colors">
                                        דף הבית
                                    </Link>
                                    <Link to="/login" className="text-gray-600 hover:text-blue-600 px-3 py-2 rounded-xl transition-colors">
                                        התחברות
                                    </Link>
                                    <Link
                                        to="/register"
                                        className="bg-blue-600 text-white hover:bg-blue-700 px-4 py-2 rounded-xl transition-all shadow-sm active:scale-[0.98]"
                                    >
                                        הרשמה
                                    </Link>
                                </div>
                            ) : (
                                <>
                                    {user.role === 'STAFF' ? (
                                        <div className="hidden sm:flex items-center gap-2">
                                            <Link
                                                to="/staff-dashboard"
                                                className={`inline-flex ${navShortcutClass(pathname === '/staff-dashboard')}`}
                                            >
                                                היומן שלי
                                            </Link>
                                        </div>
                                    ) : user.role !== 'SUPER_ADMIN' && (
                                        <Link
                                            to={user.role === 'BUSINESS_OWNER' ? '/business-home' : '/'}
                                            className="hidden sm:inline-block text-gray-600 hover:text-blue-600 transition-colors"
                                        >
                                            דף הבית
                                        </Link>
                                    )}

                                    {user.role === 'SUPER_ADMIN' && (
                                        <Link
                                            to="/admin"
                                            className={`relative inline-flex ${navShortcutClass(pathname.startsWith('/admin'))}`}
                                        >
                                            <span>ניהול מערכת</span>
                                            {supportUnread > 0 && (
                                                <span className="min-w-[18px] h-[18px] px-1 bg-red-500 text-white text-[10px] font-black rounded-full flex items-center justify-center">
                                                    {supportUnread > 99 ? '99+' : supportUnread}
                                                </span>
                                            )}
                                        </Link>
                                    )}

                                    {user.role === 'BUSINESS_OWNER' && (
                                        <>
                                            <Link
                                                to="/dashboard"
                                                className={`hidden sm:inline-flex ${navShortcutClass(pathname === '/dashboard')}`}
                                            >
                                                ניהול יומן
                                            </Link>
                                            <Link
                                                to="/business-history"
                                                className={`hidden lg:inline-flex ${navShortcutClass(pathname === '/business-history')}`}
                                            >
                                                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                                                    <path strokeLinecap="round" strokeLinejoin="round" d="M3 3v5h5" />
                                                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 7v5l4 2" />
                                                </svg>
                                                היסטוריית תורים
                                            </Link>
                                        </>
                                    )}
                                </>
                            )}
                            {user && user.role !== 'SUPER_ADMIN' && (
                                <Suspense fallback={null}>
                                    <NavbarNotifications />
                                </Suspense>
                            )}
                        </div>
                        )}
                    </div>
                </div>
            </nav>
            {drawerSession > 0 && (
                <Suspense fallback={null}>
                    <NavbarDrawer
                        key={drawerSession}
                        open={isDrawerOpen}
                        onClose={() => setIsDrawerOpen(false)}
                        user={user}
                        supportUnread={supportUnread}
                        onLogout={handleLogout}
                    />
                </Suspense>
            )}
        </>
    );
};

export default Navbar;
