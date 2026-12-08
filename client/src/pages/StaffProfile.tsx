import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/layout/Navbar';
import { showConfirm, showToast } from '../components/common/GlobalAlertModal';
import { registerBiometricPasskey, getBiometricCapability, BiometricCapability } from '../utils/passkeyHelper';
import { emailError, mobilePhoneError } from '../utils/validation';

const StaffProfile: React.FC = () => {
  const { user, updateUser, logout } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [email, setEmail] = useState(user?.email || '');
  const [saved, setSaved] = useState({ name: user?.name || '', phone: user?.phone || '', email: user?.email || '' });
  const [profileSaving, setProfileSaving] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [biometricCap, setBiometricCap] = useState<BiometricCapability>({ supported: false, label: '' });
  const [biometricBusy, setBiometricBusy] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    if (!user) return;
    const next = { name: user.name || '', phone: user.phone || '', email: user.email || '' };
    setName(next.name);
    setPhone(next.phone);
    setEmail(next.email);
    setSaved(next);
  }, [user?.id, user?.name, user?.phone, user?.email]);

  useEffect(() => {
    getBiometricCapability().then(setBiometricCap).catch(() => undefined);
  }, []);

  const profileDirty = name.trim() !== saved.name.trim() || phone.trim() !== saved.phone.trim() || email.trim() !== saved.email.trim();

  const saveProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!profileDirty) return;
    const phoneProblem = mobilePhoneError(phone);
    if (phoneProblem) {
      showToast(phoneProblem);
      return;
    }
    if (email.trim()) {
      const mailProblem = emailError(email, true);
      if (mailProblem) {
        showToast(mailProblem);
        return;
      }
    }
    try {
      setProfileSaving(true);
      const response = await axiosClient.put('/auth/update-profile', {
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
      });
      if (response.data?.user && user) {
        updateUser({ ...user, ...response.data.user }, response.data.token);
        setSaved({
          name: response.data.user.name || '',
          phone: response.data.user.phone || '',
          email: response.data.user.email || '',
        });
      }
      showToast(response.data?.message || 'הפרטים עודכנו בהצלחה.');
    } catch (err: any) {
      showToast(err.response?.data?.error || 'עדכון הפרטים נכשל.');
    } finally {
      setProfileSaving(false);
    }
  };

  const savePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (newPassword.length < 6) {
      showToast('הסיסמה החדשה חייבת להכיל לפחות 6 תווים.');
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast('הסיסמה החדשה ואימות הסיסמה אינם תואמים.');
      return;
    }
    try {
      setPasswordSaving(true);
      const res = await axiosClient.put('/auth/update-password', { currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showToast(res.data?.message || 'הסיסמה עודכנה בהצלחה.');
    } catch (err: any) {
      showToast(err.response?.data?.error || 'עדכון הסיסמה נכשל.');
    } finally {
      setPasswordSaving(false);
    }
  };

  const deleteStaffAccount = async () => {
    const ok = await showConfirm({
      title: 'מחיקת חשבון איש צוות',
      message: 'האם למחוק את חשבון איש הצוות? הגישה האישית תוסר לצמיתות. היומן, התורים והרישומים החשבונאיים של העסק נשמרים.',
      confirmText: 'כן, מחק את החשבון',
      cancelText: 'ביטול',
      isDanger: true,
    });
    if (!ok) return;
    try {
      setDeletingAccount(true);
      const res = await axiosClient.delete('/staff/my-account');
      showToast(res.data?.message || 'חשבון איש הצוות נמחק.');
      logout();
      navigate('/login', { replace: true });
    } catch (err: any) {
      showToast(err.response?.data?.error || 'מחיקת חשבון איש הצוות נכשלה.');
      setDeletingAccount(false);
    }
  };

  const enableBiometric = async () => {
    try {
      setBiometricBusy(true);
      const msg = await registerBiometricPasskey();
      showToast(msg);
    } catch (err: any) {
      showToast(err?.message || 'לא ניתן היה להגדיר זיהוי ביומטרי במכשיר זה.');
    } finally {
      setBiometricBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans" dir="rtl">
      <Navbar />
      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        <section className="bg-white p-6 rounded-3xl border border-slate-100 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="inline-block px-3 py-1 bg-indigo-50 text-indigo-700 text-[11px] font-black rounded-full">אזור איש צוות</span>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 mt-2">הגדרות ופרטי חשבון</h1>
              <p className="text-xs text-slate-500 mt-1">עדכון פרטים אישיים, סיסמה וזיהוי ביומטרי במכשיר הזה.</p>
            </div>
            <Link to="/staff-dashboard" className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-black rounded-xl">
              חזרה ליומן
            </Link>
          </div>
        </section>

        <section className="bg-white p-6 rounded-3xl border border-slate-100 shadow-xs">
          <h2 className="text-base font-black text-slate-900">פרטים אישיים</h2>
          <form onSubmit={saveProfile} className="mt-4 space-y-3">
            <label className="block text-[11px] font-black text-slate-600">שם מלא
              <input value={name} onChange={(event) => setName(event.target.value)} className="mt-1 w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm font-bold" required />
            </label>
            <label className="block text-[11px] font-black text-slate-600">טלפון
              <input value={phone} onChange={(event) => setPhone(event.target.value)} className="mt-1 w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm font-bold" dir="ltr" required />
            </label>
            <label className="block text-[11px] font-black text-slate-600">אימייל
              <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} className="mt-1 w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm font-bold" dir="ltr" />
            </label>
            <button type="submit" disabled={profileSaving || !profileDirty} className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white text-xs font-black rounded-xl cursor-pointer">
              {profileSaving ? 'שומר...' : 'שמירת פרטים'}
            </button>
          </form>
        </section>

        <section className="bg-white p-6 rounded-3xl border border-slate-100 shadow-xs">
          <h2 className="text-base font-black text-slate-900">עדכון סיסמה</h2>
          <p className="text-[11px] text-slate-500 mt-1">הסיסמה החדשה חייבת להכיל לפחות 6 תווים.</p>
          <form onSubmit={savePassword} className="mt-4 space-y-3">
            <input type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} placeholder="סיסמה נוכחית" autoComplete="current-password" className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm font-bold" required />
            <input type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder="סיסמה חדשה" autoComplete="new-password" className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm font-bold" required />
            <input type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="אימות סיסמה חדשה" autoComplete="new-password" className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm font-bold" required />
            <button type="submit" disabled={passwordSaving} className="w-full py-2.5 bg-slate-900 text-white text-xs font-black rounded-xl cursor-pointer">
              {passwordSaving ? 'מעדכן...' : 'עדכון סיסמה'}
            </button>
          </form>
        </section>

        <section className="bg-white p-6 rounded-3xl border border-slate-100 shadow-xs">
          <h2 className="text-base font-black text-slate-900">זיהוי ביומטרי / מפתח כניסה</h2>
          <p className="text-[11px] text-slate-500 mt-1">ההרשמה נשמרת במכשיר הזה. אפשר לרשום מחדש אם החלפתם מכשיר.</p>
          {biometricCap.supported ? (
            <button type="button" disabled={biometricBusy} onClick={enableBiometric} className="mt-4 w-full py-2.5 bg-indigo-50 text-indigo-800 border border-indigo-100 text-xs font-black rounded-xl cursor-pointer">
              {biometricBusy ? 'מגדיר...' : `הפעל ${biometricCap.label}`}
            </button>
          ) : (
            <p className="text-[11px] font-bold text-slate-400 mt-3">הגדרת זיהוי ביומטרי זמינה ממכשיר שתומך בטביעת אצבע או בזיהוי פנים.</p>
          )}
        </section>

        <section className="bg-white p-6 rounded-3xl border border-red-100 shadow-xs">
          <h2 className="text-base font-black text-red-700">מחיקת חשבון איש צוות</h2>
          <p className="text-[11px] text-slate-500 mt-1 leading-relaxed">
            לעזיבת מקום העבודה: המחיקה מסירה את חשבון הכניסה האישי. כרטיס הצוות, היומן והרישומים של העסק נשארים אצל בעל העסק.
          </p>
          <button
            type="button"
            disabled={deletingAccount}
            onClick={deleteStaffAccount}
            className="mt-4 w-full py-2.5 bg-white hover:bg-red-600 text-red-600 hover:text-white border border-red-200 text-xs font-black rounded-xl cursor-pointer"
          >
            {deletingAccount ? 'מוחק...' : 'מחיקת חשבון איש צוות'}
          </button>
        </section>
      </main>
    </div>
  );
};

export default StaffProfile;
