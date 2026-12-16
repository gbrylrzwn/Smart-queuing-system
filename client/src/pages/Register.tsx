import React, { useEffect, useState } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import { UserRole } from '../types';
import Navbar from '../components/layout/Navbar';

const LAUNCH_FREEZE_TEXT = 'בתקופת ההשקה המוקדמת הרישום פתוח לבעלי עסקים בלבד.';

const Register: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectPath = searchParams.get('redirect');

  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    password: '',
    email: '',
    role: 'CLIENT' as UserRole,
  });
  const [launchFreeze, setLaunchFreeze] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    const loadFreeze = () => {
      axiosClient
        .get('/admin/settings')
        .then((res) => {
          if (!cancelled) setLaunchFreeze(Boolean(res.data?.settings?.launchFreezeMode));
        })
        .catch(() => {
          if (!cancelled) setLaunchFreeze((current) => current ?? false);
        });
    };
    loadFreeze();
    const timer = window.setInterval(loadFreeze, 8000);
    window.addEventListener('focus', loadFreeze);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', loadFreeze);
    };
  }, []);

  useEffect(() => {
    if (launchFreeze) {
      setFormData((current) => (current.role === 'BUSINESS_OWNER' ? current : { ...current, role: 'BUSINESS_OWNER' }));
    }
  }, [launchFreeze]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const loginUrl = redirectPath
    ? `/login?redirect=${encodeURIComponent(redirectPath)}`
    : '/login';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      await axiosClient.post('/auth/register', {
        ...formData,
        role: launchFreeze ? 'BUSINESS_OWNER' : formData.role,
      });
      navigate(loginUrl);
    } catch (err: any) {
      setError(err.response?.data?.error || 'אירעה שגיאה בתהליך ההרשמה. נסה שנית.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-indigo-50 flex flex-col font-sans" dir="rtl">
      <Navbar />

      <div className="flex-1 flex items-center justify-center p-4 sm:p-6 lg:p-8">
        <div className="max-w-md w-full bg-white/90 backdrop-blur-md p-8 rounded-2xl shadow-xl border border-white/50">
          <div className="text-center mb-6">
            <h2 className="text-3xl font-black text-gray-900 tracking-tight">יצירת חשבון חדש</h2>
            <p className="mt-2 text-sm text-gray-500 font-medium">
              כבר רשום במערכת?{' '}
              <Link to={loginUrl} className="font-bold text-blue-600 hover:text-blue-500 underline">
                התחבר לחשבון קיים
              </Link>
            </p>
          </div>

          {error && (
            <div className="bg-red-50 border-r-4 border-red-500 text-red-700 px-4 py-3 rounded-xl mb-5 text-sm font-medium">
              ⚠️ {error}
            </div>
          )}

          <form className="space-y-4" onSubmit={handleSubmit}>
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">שם מלא *</label>
              <input
                name="name"
                type="text"
                required
                value={formData.name}
                onChange={handleChange}
                className="w-full px-4 py-2.5 border border-gray-200 rounded-xl bg-gray-50 text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white text-sm font-medium"
                placeholder="ישראל ישראלי"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">מספר טלפון *</label>
              <input
                name="phone"
                type="tel"
                required
                value={formData.phone}
                onChange={handleChange}
                className="w-full px-4 py-2.5 border border-gray-200 rounded-xl bg-gray-50 text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white text-sm font-medium"
                placeholder="0501234567"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">סיסמה *</label>
              <input
                name="password"
                type="password"
                required
                value={formData.password}
                onChange={handleChange}
                className="w-full px-4 py-2.5 border border-gray-200 rounded-xl bg-gray-50 text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white text-sm font-medium"
                placeholder="••••••••"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">
                כתובת אימייל <span className="text-xs font-normal text-gray-400">(אופציונלי — לקבלת תזכורות ואישורי תורים במייל)</span>
              </label>
              <input
                name="email"
                type="email"
                value={formData.email}
                onChange={handleChange}
                className="w-full px-4 py-2.5 border border-gray-200 rounded-xl bg-gray-50 text-gray-900 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white text-sm font-medium"
                placeholder="name@example.com"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-1">סוג המשתמש במערכת</label>
              {launchFreeze === null ? (
                <p className="text-xs font-bold text-gray-400 px-1 py-3">בודק אם הרישום ללקוחות פתוח...</p>
              ) : launchFreeze ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
                  <p className="text-sm font-black text-amber-950">בעל עסק (BUSINESS_OWNER)</p>
                  <p className="mt-1 text-xs font-medium leading-relaxed text-amber-900">{LAUNCH_FREEZE_TEXT}</p>
                </div>
              ) : (
                <select
                  name="role"
                  value={formData.role}
                  onChange={handleChange}
                  className="w-full px-4 py-2.5 border border-gray-200 bg-gray-50 rounded-xl text-sm font-bold text-gray-700 cursor-pointer"
                >
                  <option value="CLIENT">👤 לקוח (רוצה להזמין תור)</option>
                  <option value="BUSINESS_OWNER">💼 בעל עסק (מנהל יומן תורים)</option>
                </select>
              )}
            </div>

            <div className="pt-3">
              <button
                type="submit"
                disabled={loading || launchFreeze === null}
                className="w-full py-3 px-4 text-sm font-bold rounded-xl text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 shadow-md transition-all cursor-pointer disabled:opacity-60"
              >
                {loading ? 'מבצע רישום...' : 'הרשמה ורישום למערכת'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

export default Register;
