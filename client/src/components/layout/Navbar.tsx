import React, { Suspense, lazy, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { http } from '../../api/http';
import { SmartQueueLogo } from '../common/SmartQueueLogo';

const loadNavbarDrawer = () => import('./NavbarDrawer');
const NavbarDrawer = lazy(loadNavbarDrawer);
const NavbarNotifications = lazy(() => import('./NavbarNotifications'));

const Navbar: React.FC = () => {
    const { user, logout } = useAuth();
    const navigate = useNavigate();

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

    return (
        <>
            <nav className="bg-white shadow-sm border-b border-gray-100 relative z-40" dir="rtl">
                <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
                    <div className="flex justify-between h-16 items-center gap-2" style={{ height: '4rem' }}>
                        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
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
                                                className="text-indigo-700 hover:bg-indigo-50 px-3 py-1.5 rounded-xl bg-indigo-50/70 transition-colors font-black text-xs sm:text-sm"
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
                                            className="relative inline-flex items-center gap-1.5 text-indigo-700 hover:bg-indigo-100/70 px-3 py-1.5 rounded-xl bg-indigo-50 transition-all font-black text-xs sm:text-sm"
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
                                                className="hidden sm:inline-block text-blue-700 hover:bg-blue-100/70 px-3 py-1.5 rounded-xl bg-blue-50/80 transition-all font-bold"
                                            >
                                                ניהול יומן
                                            </Link>
                                            <Link
                                                to="/business-history"
                                                className="hidden lg:inline-flex items-center gap-1.5 text-slate-700 hover:bg-slate-100 px-3 py-1.5 rounded-xl transition-all font-bold"
                                            >
                                                <svg className="w-4 h-4 text-slate-600 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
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
