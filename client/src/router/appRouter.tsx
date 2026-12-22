import React, { Suspense, lazy, useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { http } from '../api/http';
import { useAuth } from '../context/AuthContext';

import Home from '../pages/Home';

import ProtectedRoute from '../components/auth/ProtectedRoute';
import { AI_OPEN_EVENT } from '../components/common/assistantEvents';
import { SmartQueueLogo } from '../components/common/SmartQueueLogo';

const SmartQueueAssistant = lazy(() =>
  import('../components/common/SmartQueueAssistant').then((module) => ({
    default: module.SmartQueueAssistant,
  }))
);

const Login = lazy(() => import('../pages/Login'));
const Register = lazy(() => import('../pages/Register'));
const BusinessProfile = lazy(() => import('../pages/BusinessProfile'));
const MyAppointments = lazy(() => import('../pages/MyAppointments'));
const Favorites = lazy(() => import('../pages/Favorites'));
const UserProfile = lazy(() => import('../pages/UserProfile'));
const HealthDeclarationPage = lazy(() => import('../pages/HealthDeclarationPage'));
const QuickConfirmAppointment = lazy(() => import('../pages/QuickConfirmAppointment'));
const SystemGuide = lazy(() => import('../pages/SystemGuide'));
const StatusPage = lazy(() => import('../pages/StatusPage'));
const DisplayLogin = lazy(() => import('../pages/DisplayLogin'));

const PrivacyPolicy = lazy(() => import('../pages/PrivacyPolicy'));
const WaitingRoomDisplay = lazy(() => import('../pages/WaitingRoomDisplay'));
const KioskCheckIn = lazy(() => import('../pages/KioskCheckIn'));

const Dashboard = lazy(() => import('../pages/Dashboard'));
const CreateBusiness = lazy(() => import('../pages/CreateBusiness'));
const BusinessHome = lazy(() => import('../pages/BusinessHome'));
const BusinessHistory = lazy(() => import('../pages/BusinessHistory'));
const FinancialDashboard = lazy(() => import('../pages/FinancialDashboard'));
const BusinessInvoices = lazy(() => import('../pages/BusinessInvoices'));
const BusinessSubscription = lazy(() => import('../pages/BusinessSubscription'));
const BusinessSupport = lazy(() => import('../pages/BusinessSupport'));
const BusinessCheckout = lazy(() => import('../pages/BusinessCheckout'));

const StaffDashboard = lazy(() => import('../pages/StaffDashboard'));
const StaffHistory = lazy(() => import('../pages/StaffHistory'));
const StaffProfile = lazy(() => import('../pages/StaffProfile'));

const AdminDashboard = lazy(() => import('../pages/AdminDashboard'));
const AdminBilling = lazy(() => import('../pages/AdminBilling'));

const RouteFallback: React.FC = () => (
  <div className="min-h-screen bg-gray-50 flex items-center justify-center" role="status" aria-live="polite">
    <div className="text-center">
      <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-blue-500 border-r-transparent mb-3" />
      <p className="text-sm font-bold text-slate-600">טוען...</p>
    </div>
  </div>
);


const MaintenanceBanner: React.FC = () => (
  <div className="min-h-screen bg-slate-900 text-white flex flex-col" dir="rtl">
    <header className="w-full border-b border-slate-800 bg-slate-900/95">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 h-16 flex items-center justify-between">
        <div className="bg-white/95 px-3 py-1 rounded-xl shadow-xs">
          <SmartQueueLogo size="sm" />
        </div>
      </div>
    </header>
    <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
      <div className="max-w-md bg-slate-800/90 border border-slate-700 p-8 rounded-3xl shadow-2xl space-y-4">
        <div className="text-5xl">🛠️</div>
        <h1 className="text-2xl font-black">המערכת נמצאת בתחזוקה יזומה</h1>
        <p className="text-sm text-slate-300 leading-relaxed">
          אנו מבצעים כעת שדרוג ותחזוקה לשיפור חוויית השירות. המערכת תשוב לפעילות מלאה בעוד זמן קצר. תודה על הסבלנות!
        </p>
        <a
          href="/login"
          className="inline-block mt-4 text-xs text-slate-400 hover:text-white underline"
        >
          כניסת מנהל מערכת
        </a>
      </div>
    </div>
  </div>
);

const LaunchFreezeBanner: React.FC = () => (
  <div className="min-h-screen bg-gradient-to-br from-blue-950 via-slate-900 to-indigo-950 text-white flex flex-col items-center justify-center p-6 text-center" dir="rtl">
    <div className="max-w-lg bg-white/10 backdrop-blur-md border border-white/15 p-8 rounded-3xl shadow-2xl space-y-5">
      <div className="text-5xl">🚀</div>
      <span className="inline-block px-3 py-1 bg-blue-500/20 text-blue-200 text-xs font-black rounded-full">
        תור חכם | SmartQueue
      </span>
      <h1 className="text-2xl sm:text-3xl font-black">המערכת עולה בקרוב באזורך!</h1>
      <p className="text-sm text-slate-200 leading-relaxed">
        אנו מצרפים כעת את העסקים ונותני השירות המובילים. בקרוב ייפתח האתר לקביעת תורים מהירה מכל מקום!
      </p>
      <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
        <a
          href="/register"
          className="w-full sm:w-auto px-6 py-3 bg-blue-600 hover:bg-blue-500 text-white text-xs font-black rounded-xl shadow transition"
        >
          🏢 בעל עסק? הירשם להצטרפות מוקדמת
        </a>
        <a
          href="/login"
          className="w-full sm:w-auto px-5 py-3 bg-white/10 hover:bg-white/20 text-white text-xs font-bold rounded-xl transition"
        >
          כניסה למנויים / מנהל
        </a>
      </div>
    </div>
  </div>
);

const assistantRole = (role?: string | null) => {
  const normalized = String(role || '').trim().toUpperCase();
  return normalized === 'CLIENT' || normalized === 'BUSINESS_OWNER' || normalized === 'SUPER_ADMIN' || normalized === 'ADMIN';
};

const AppRouter: React.FC<{ shellAssistant?: boolean }> = ({ shellAssistant = true }) => {
  const { user } = useAuth();
  const [maintenanceMode, setMaintenanceMode] = useState<boolean>(false);
  const [launchFreezeMode, setLaunchFreezeMode] = useState<boolean>(false);
  const [assistantRequested, setAssistantRequested] = useState(false);

  useEffect(() => {
    http
      .get('/admin/settings')
      .then((res) => {
        setMaintenanceMode(Boolean(res.data?.settings?.maintenanceMode));
        setLaunchFreezeMode(Boolean(res.data?.settings?.launchFreezeMode));
      })
      .catch(() => {});
  }, [user?.role]);

  useEffect(() => {
    if (assistantRole(user?.role)) setAssistantRequested(true);
  }, [user?.role]);

  useEffect(() => {
    const onOpen = () => setAssistantRequested(true);
    window.addEventListener(AI_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(AI_OPEN_EVENT, onOpen);
  }, []);

  const currentPath = window.location.pathname;

  const showMaintenance = maintenanceMode && user?.role !== 'SUPER_ADMIN' && currentPath !== '/login';

  // 2. הקפאת השקה — מאפשרת לבעלי עסקים להירשם ולהתחבר, אך מקפיאה כניסת לקוחות קצה
  const isAllowedDuringLaunch =
    user?.role === 'SUPER_ADMIN' ||
    user?.role === 'BUSINESS_OWNER' ||
    user?.role === 'STAFF' ||
    currentPath === '/staff-dashboard' ||
    currentPath === '/staff-history' ||
    currentPath === '/staff-profile' ||
    currentPath === '/login' ||
    currentPath === '/register' ||
    currentPath.startsWith('/waiting-room') ||
    currentPath.startsWith('/kiosk') ||
    currentPath === '/display-login';

  const showLaunchFreeze = !showMaintenance && launchFreezeMode && !isAllowedDuringLaunch;

  return (
    <>
    {showMaintenance ? (
      <MaintenanceBanner />
    ) : showLaunchFreeze ? (
      <LaunchFreezeBanner />
    ) : (
    <BrowserRouter>
      <Suspense fallback={<RouteFallback />}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/privacy" element={<PrivacyPolicy />} />
        <Route path="/privacy-policy" element={<PrivacyPolicy />} />
        <Route path="/about" element={<SystemGuide />} />
        <Route path="/status" element={<StatusPage />} />


        <Route path="/confirm-appointment/:token" element={<QuickConfirmAppointment />} />
        <Route path="/display-login" element={<DisplayLogin />} />
        <Route path="/waiting-room/:businessId" element={<WaitingRoomDisplay />} />
        <Route path="/kiosk/:businessId" element={<KioskCheckIn />} />

        <Route element={<ProtectedRoute allowedRoles={['CLIENT', 'BUSINESS_OWNER', 'SUPER_ADMIN']} />}>
          <Route path="/profile" element={<UserProfile />} />
        </Route>

        <Route element={<ProtectedRoute allowedRoles={['CLIENT']} enforceClientOnly />}>
          <Route path="/business/:id" element={<BusinessProfile />} />
          <Route path="/my-appointments" element={<MyAppointments />} />
          <Route path="/favorites" element={<Favorites />} />
          <Route path="/health-form/:businessId" element={<HealthDeclarationPage />} />
        </Route>

        <Route element={<ProtectedRoute allowedRoles={['BUSINESS_OWNER']} />}>
        <Route path="/business-invoices" element={<BusinessInvoices />} />

          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/business-subscription" element={<BusinessSubscription />} />
          <Route path="/business-support" element={<BusinessSupport />} />
          <Route path="/business-checkout" element={<BusinessCheckout />} />
          <Route path="/create-business" element={<CreateBusiness />} />
          <Route path="/business-home" element={<BusinessHome />} />
          <Route path="/business-history" element={<BusinessHistory />} />
          <Route path="/financial-analytics" element={<FinancialDashboard />} />
        </Route>
        <Route element={<ProtectedRoute allowedRoles={['STAFF']} />}>
          <Route path="/staff-dashboard" element={<StaffDashboard />} />
          <Route path="/staff-history" element={<StaffHistory />} />
          <Route path="/staff-profile" element={<StaffProfile />} />
        </Route>

        <Route element={<ProtectedRoute allowedRoles={['SUPER_ADMIN']} />}>
          <Route path="/admin" element={<AdminDashboard />} />
          <Route path="/admin/billing" element={<AdminBilling />} />
        </Route>

        <Route path="*" element={<Home />} />
      </Routes>
      </Suspense>
    </BrowserRouter>
    )}
    {shellAssistant && assistantRequested && !showMaintenance && !showLaunchFreeze && currentPath !== '/login' && currentPath !== '/register' ? (
      <Suspense fallback={null}>
        <SmartQueueAssistant />
      </Suspense>
    ) : null}
    </>
  );
};

export default AppRouter;
