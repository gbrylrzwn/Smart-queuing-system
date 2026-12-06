import React, { useEffect, useState } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { UserRole } from '../../types';
import axiosClient from '../../api/axiosClient';
import Navbar from '../layout/Navbar';

interface ProtectedRouteProps {
  allowedRoles?: UserRole[];
  enforceClientOnly?: boolean;
}

const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ allowedRoles, enforceClientOnly }) => {
  const { user, loading, logout } = useAuth();
  const location = useLocation();
  const [isSuspended, setIsSuspended] = useState<boolean>(false);
  const [staffSuspended, setStaffSuspended] = useState<boolean>(false);
  const [suspendedBusinessName, setSuspendedBusinessName] = useState<string>('');
  const [checkingSubscription, setCheckingSubscription] = useState<boolean>(true);

  useEffect(() => {
    let cancelled = false;

    const checkStaffAccess = async (silent: boolean) => {
      try {
        if (!silent) setCheckingSubscription(true);
        await axiosClient.get('/staff/my-dashboard?access=1');
        if (!cancelled) setStaffSuspended(false);
      } catch (err: any) {
        if (!cancelled) setStaffSuspended(err?.response?.data?.code === 'BUSINESS_SUSPENDED');
      } finally {
        if (!silent && !cancelled) setCheckingSubscription(false);
      }
    };

    const checkBusinessSubscription = async () => {
      if (!user) {
        setIsSuspended(false);
        setStaffSuspended(false);
        setCheckingSubscription(false);
        return;
      }

      if (user.role === 'STAFF') {
        await checkStaffAccess(false);
        return;
      }

      setStaffSuspended(false);

      if (user.role !== 'BUSINESS_OWNER') {
        setIsSuspended(false);
        setCheckingSubscription(false);
        return;
      }

      try {
        setCheckingSubscription(true);
        const res = await axiosClient.get('/business/my-business');
        if (cancelled) return;
        const biz = res.data?.business;
        if (biz && biz.subscriptionStatus === 'SUSPENDED') {
          setIsSuspended(true);
          setSuspendedBusinessName(biz.name || '');
        } else {
          setIsSuspended(false);
        }
      } catch {
        if (!cancelled) setIsSuspended(false);
      } finally {
        if (!cancelled) setCheckingSubscription(false);
      }
    };

    checkBusinessSubscription();
    if (user?.role !== 'STAFF') {
      return () => {
        cancelled = true;
      };
    }

    const timerId = window.setInterval(() => {
      checkStaffAccess(true);
    }, 15000);

    return () => {
      cancelled = true;
      window.clearInterval(timerId);
    };
  }, [user]);

  if (loading || checkingSubscription) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
        <h2>טוען נתונים...</h2>
      </div>
    );
  }

  if (enforceClientOnly && user && user.role !== 'CLIENT') {
    if (user.role === 'STAFF') {
      return <Navigate to="/staff-dashboard" replace />;
    }
    logout();
    return <Navigate to={`/login?redirect=${encodeURIComponent(location.pathname)}`} replace />;
  }

  if (!user) {
    return <Navigate to={`/login?redirect=${encodeURIComponent(location.pathname)}`} replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to={user.role === 'STAFF' ? '/staff-dashboard' : '/'} replace />;
  }

  const billingPath = location.pathname.replace(/\/+$/, '');
  const onSubscriptionPage = billingPath === '/business-subscription' || billingPath === '/business-checkout';

  if (user.role === 'STAFF' && staffSuspended) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col font-sans" dir="rtl">
        <Navbar />
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-3xl p-8 shadow-sm border border-red-100 text-center space-y-4">
            <div className="w-16 h-16 bg-red-50 text-red-600 rounded-2xl flex items-center justify-center text-3xl mx-auto">
              🔒
            </div>
            <h1 className="text-xl font-black text-gray-900 leading-relaxed">
              הגישה לאזור הצוות הושעתה זמנית עקב השעיית חשבון העסק על ידי הנהלת המערכת
            </h1>
            <p className="text-xs text-gray-400">
              רק בעל העסק מטפל בחיוב ובמנוי.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (user.role === 'BUSINESS_OWNER' && isSuspended && !onSubscriptionPage) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col font-sans" dir="rtl">
        <Navbar />
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-3xl p-8 shadow-sm border border-red-100 text-center space-y-4">
            <div className="w-16 h-16 bg-red-50 text-red-600 rounded-2xl flex items-center justify-center text-3xl mx-auto">
              ⛔
            </div>
            <h1 className="text-2xl font-black text-gray-900">חשבון העסק מושעה זמנית</h1>
            <p className="text-sm text-gray-600 leading-relaxed">
              הגישה לאזור ניהול העסק עבור <span className="font-bold">{suspendedBusinessName || 'העסק שלך'}</span> הושהתה על ידי הנהלת המערכת.
            </p>
            <p className="text-xs text-gray-400">
              לפרטים ולהסדרת המנוי אנא פנה לתמיכה הטכנית של המערכת.
            </p>
            <Link
              to="/business-subscription"
              className="block w-full py-3.5 bg-blue-600 hover:bg-blue-700 text-white font-black text-sm rounded-2xl shadow-md transition-all"
            >
              מעבר למנוי, מכסות ותמיכה
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <Outlet />;
};

export default ProtectedRoute;
