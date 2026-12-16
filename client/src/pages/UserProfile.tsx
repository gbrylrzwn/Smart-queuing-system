import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/layout/Navbar';
import { showToast } from '../components/common/GlobalAlertModal';
import QueueScreenLaunch from '../components/business/QueueScreenLaunch';
import AdminDevicesCard from '../components/admin/AdminDevicesCard';
import { registerBiometricPasskey, getBiometricCapability, BiometricCapability } from '../utils/passkeyHelper';
import { emailError, mobilePhoneError } from '../utils/validation';

type OwnerTab = 'personal' | 'business';

const UserProfile: React.FC = () => {
  const { user, updateUser, logout } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const isOwner = user?.role === 'BUSINESS_OWNER';
  const isClient = user?.role === 'CLIENT';

  const [name, setName] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [secondaryPhone, setSecondaryPhone] = useState<string>('');
  const [secondaryEmail, setSecondaryEmail] = useState<string>('');
  const [savedProfile, setSavedProfile] = useState({ name: '', phone: '', secondaryPhone: '', secondaryEmail: '' });
  const [email, setEmail] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false);

  // סטייטים לניהול מחיקת חשבון (הועברו מה-Navbar להגדרות)
  const [deleteStep, setDeleteStep] = useState<'NONE' | 'ACCOUNT_CONFIRM' | 'SMS_SENT'>('NONE');
  const [smsCode, setSmsCode] = useState<string>('');
  const [isSendingSms, setIsSendingSms] = useState<boolean>(false);
  const [deletingAccount, setDeletingAccount] = useState<boolean>(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteNotice, setDeleteNotice] = useState<string | null>(null);
  const [confirmCancelBusiness, setConfirmCancelBusiness] = useState<boolean>(false);
  const [cancelingBusiness, setCancelingBusiness] = useState<boolean>(false);
  const [myBusiness, setMyBusiness] = useState<any>(null);
  const [businessLoading, setBusinessLoading] = useState<boolean>(false);
  const [ownerTab, setOwnerTab] = useState<OwnerTab>('personal');

  const [currentPassword, setCurrentPassword] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [passwordSaving, setPasswordSaving] = useState<boolean>(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [biometricCap, setBiometricCap] = useState<BiometricCapability>({ supported: false, label: '' });
  const [biometricBusy, setBiometricBusy] = useState<boolean>(false);
  const [transferName, setTransferName] = useState<string>('');
  const [transferPhone, setTransferPhone] = useState<string>('');
  const [transferEmail, setTransferEmail] = useState<string>('');
  const [transferPassword, setTransferPassword] = useState<string>('');
  const [transferCurrentPassword, setTransferCurrentPassword] = useState<string>('');
  const [transferConfirm, setTransferConfirm] = useState<boolean>(false);
  const [transferBusy, setTransferBusy] = useState<boolean>(false);
  const [transferError, setTransferError] = useState<string | null>(null);
  const [transferOpen, setTransferOpen] = useState<boolean>(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const isRootAdmin = user?.role === 'SUPER_ADMIN';

  const handleCancelBusiness = async () => {
    try {
      setCancelingBusiness(true);
      await axiosClient.delete('/business/delete-my-business');
      window.location.href = '/dashboard';
    } catch (err: any) {
      showToast(err.response?.data?.error || 'נכשלנו בביטול רישום העסק. אנא נסה שנית.');
    } finally {
      setCancelingBusiness(false);
    }
  };


  useEffect(() => {
    if (user) {
      const next = {
        name: user.name || '',
        phone: user.phone || '',
        secondaryPhone: user.secondaryPhone || '',
        secondaryEmail: user.secondaryEmail || '',
      };
      setName(next.name);
      setPhone(next.phone);
      setSecondaryPhone(next.secondaryPhone);
      setSecondaryEmail(next.secondaryEmail);
      setEmail(user.email || '');
      setSavedProfile(next);
    }
  }, [user]);

  useEffect(() => {
    if (user?.role !== 'SUPER_ADMIN') return;
    let active = true;
    axiosClient
      .get('/auth/me')
      .then((res) => {
        if (!active) return;
        const nextPhone = res.data?.user?.secondaryPhone || '';
        const nextEmail = res.data?.user?.secondaryEmail || '';
        setSecondaryPhone((current) => (current === (user.secondaryPhone || '') ? nextPhone : current));
        setSecondaryEmail((current) => (current === (user.secondaryEmail || '') ? nextEmail : current));
        setSavedProfile((current) => ({ ...current, secondaryPhone: nextPhone, secondaryEmail: nextEmail }));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [user?.id, user?.role, user?.secondaryPhone, user?.secondaryEmail]);

  useEffect(() => {
    if (user?.role !== 'BUSINESS_OWNER') return;
    if (searchParams.get('tab') === 'connections') {
      setOwnerTab('business');
    }
  }, [user?.role, searchParams]);

  useEffect(() => {
    if (user?.role !== 'BUSINESS_OWNER') return;
    let active = true;
    setBusinessLoading(true);
    axiosClient
      .get('/business/my-business')
      .then((res) => {
        if (active) setMyBusiness(res.data?.business || null);
      })
      .catch(() => {
        if (active) setMyBusiness(null);
      })
      .finally(() => {
        if (active) setBusinessLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.role]);

  useEffect(() => {
    if (!isOwner && user?.role !== 'CLIENT') return;
    getBiometricCapability().then(setBiometricCap);
  }, [isOwner, user?.role]);

  const saveBusinessPhoto = async (imageUrl: string) => {
    if (!myBusiness) return;
    const res = await axiosClient.put('/business/update-my-business', {
      ...myBusiness,
      imageUrl,
    });
    setMyBusiness((prev: any) => (prev ? { ...prev, imageUrl: res.data?.business?.imageUrl || imageUrl } : prev));
  };

  const profileDirty =
    name.trim() !== savedProfile.name.trim() ||
    phone.trim() !== savedProfile.phone.trim() ||
    (isRootAdmin && (
      secondaryPhone.trim() !== savedProfile.secondaryPhone.trim() ||
      secondaryEmail.trim() !== savedProfile.secondaryEmail.trim()
    ));

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileDirty) return;
    setErrorMessage(null);
    const nextErrors: Record<string, string> = {};
    const phoneProblem = mobilePhoneError(phone);
    if (phoneProblem) nextErrors.phone = phoneProblem;
    if (isRootAdmin && secondaryPhone.trim()) {
      const secondaryPhoneProblem = mobilePhoneError(secondaryPhone);
      if (secondaryPhoneProblem) nextErrors.secondaryPhone = secondaryPhoneProblem;
    }
    if (isRootAdmin && secondaryEmail.trim()) {
      const secondaryEmailProblem = emailError(secondaryEmail, true);
      if (secondaryEmailProblem) nextErrors.secondaryEmail = secondaryEmailProblem;
    }
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setErrorMessage(Object.values(nextErrors)[0]);
      return;
    }
    setLoading(true);

    try {
      const payload: { name: string; phone: string; secondaryPhone?: string; secondaryEmail?: string } = { name, phone };
      if (isRootAdmin) {
        payload.secondaryPhone = secondaryPhone.trim();
        payload.secondaryEmail = secondaryEmail.trim();
      }
      const response = await axiosClient.put('/auth/update-profile', payload);
      if (response.data.user && user) {
        const updated = { ...user, ...response.data.user };
        updateUser(updated, response.data.token);
        setSavedProfile({
          name: updated.name || '',
          phone: updated.phone || '',
          secondaryPhone: updated.secondaryPhone || '',
          secondaryEmail: updated.secondaryEmail || '',
        });
      }
      setShowSuccessModal(true);
    } catch (err: any) {
      setErrorMessage(err.response?.data?.error || 'נכשלנו בעדכון הפרטים. אנא נסה שנית.');
    } finally {
      setLoading(false);
    }
  };

  const transferReady =
    transferName.trim().length >= 2 &&
    transferPhone.trim().length >= 9 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(transferEmail.trim()) &&
    transferPassword.length >= 6 &&
    transferCurrentPassword.length > 0 &&
    transferConfirm;

  const handleTransferOwnership = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transferReady) return;
    const nextErrors: Record<string, string> = {};
    const transferPhoneProblem = mobilePhoneError(transferPhone);
    const transferEmailProblem = emailError(transferEmail, true);
    if (transferPhoneProblem) nextErrors.transferPhone = transferPhoneProblem;
    if (transferEmailProblem) nextErrors.transferEmail = transferEmailProblem;
    setFieldErrors((current) => ({ ...current, ...nextErrors }));
    if (transferPhoneProblem || transferEmailProblem) {
      setTransferError(transferPhoneProblem || transferEmailProblem);
      return;
    }
    setTransferError(null);
    try {
      setTransferBusy(true);
      const response = await axiosClient.post('/auth/transfer-ownership', {
        newOwnerName: transferName.trim(),
        newOwnerPhone: transferPhone.trim(),
        newOwnerEmail: transferEmail.trim(),
        newOwnerPassword: transferPassword,
        currentPassword: transferCurrentPassword,
        confirmTransfer: true,
      });
      sessionStorage.setItem('authFlash', response.data?.message || 'הבעלות על המערכת הועברה. יש להתחבר עם חשבון הבעלים החדש.');
      logout();
      window.location.replace('/login');
    } catch (err: any) {
      setTransferError(err.response?.data?.error || 'העברת הבעלות נכשלה. הנתונים לא שונו.');
    } finally {
      setTransferBusy(false);
    }
  };

  const handleUpdatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    if (newPassword.length < 6) {
      setPasswordError('הסיסמה החדשה חייבת להכיל לפחות 6 תווים.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('הסיסמה החדשה ואימות הסיסמה אינם תואמים.');
      return;
    }
    try {
      setPasswordSaving(true);
      const response = await axiosClient.put('/auth/update-password', { currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showToast(response.data?.message || 'הסיסמה עודכנה בהצלחה.');
    } catch (err: any) {
      setPasswordError(err.response?.data?.error || 'עדכון הסיסמה נכשל. אנא נסה שנית.');
    } finally {
      setPasswordSaving(false);
    }
  };

  const connectGoogleCalendar = async () => {
    try {
      const res = await axiosClient.get('/google-calendar/auth-url');
      if (res.data?.url) {
        window.location.href = res.data.url;
      }
    } catch {
      showToast('שגיאה בפתיחת חלון ההתחברות ליומן Google. אנא ודא שהשרת פועל.');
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

  const resetDeleteFlow = () => {
    setDeleteStep('NONE');
    setSmsCode('');
    setDeleteError(null);
    setDeleteNotice(null);
  };

  const triggerSmsVerification = async () => {
    setIsSendingSms(true);
    setDeleteError(null);
    try {
      const response = await axiosClient.post('/auth/request-account-deletion-otp');
      setDeleteNotice(response.data?.message || 'קוד אימות נשלח אליך ב-SMS.');
      setSmsCode('');
      setDeleteStep('SMS_SENT');
    } catch (err: any) {
      const message = err.response?.data?.error;
      setDeleteError(typeof message === 'string' ? message : 'שליחת קוד האימות ב-SMS נכשלה. נסה שנית.');
    } finally {
      setIsSendingSms(false);
    }
  };

  const handleConfirmDeleteAccount = async () => {
    if (!/^\d{4}$/.test(smsCode)) {
      setDeleteError('יש להזין קוד אימות בן 4 ספרות.');
      return;
    }

    try {
      setDeletingAccount(true);
      setDeleteError(null);
      await axiosClient.delete('/auth/delete-my-account', { data: { code: smsCode } });
      logout();
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      window.location.replace('/login');
    } catch (err: any) {
      const message = err.response?.data?.error;
      setDeleteError(typeof message === 'string' ? message : 'מחיקת החשבון נכשלה. נסה שנית.');
    } finally {
      setDeletingAccount(false);
    }
  };

  const waitingOn = Boolean(myBusiness?.hasWaitingRoomAddon);
  const kioskOn = Boolean(myBusiness?.hasKioskAddon);
  const googleConnected = Boolean(myBusiness?.googleRefreshToken);
  const showPersonal = !isOwner || ownerTab === 'personal';
  const showBusiness = isOwner && ownerTab === 'business';

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col font-sans relative" dir="rtl">
      <Navbar />

      <main className={`flex-1 w-full mx-auto px-4 py-12 flex flex-col items-center z-10 space-y-6 ${isOwner ? 'max-w-2xl' : isRootAdmin ? 'max-w-3xl' : 'max-w-xl'}`}>
      <div className="w-full bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden text-right p-8 relative" dir="rtl">
  <button
    type="button"
    onClick={() => navigate('/')}
    className="absolute top-5 left-5 w-9 h-9 rounded-full bg-gray-50 hover:bg-gray-100 text-gray-500 hover:text-gray-800 flex items-center justify-center text-sm font-black border border-gray-100 transition-all cursor-pointer"
    title="סגור וחזור לדף הבית"
  >
    ✕
  </button>

          <div className="flex flex-col items-center border-b border-gray-50 pb-6 mb-8">
            <div className="w-20 h-20 bg-gradient-to-tr from-blue-500 to-indigo-600 rounded-3xl flex items-center justify-center text-white text-2xl font-black shadow-lg shadow-blue-500/20 mb-3">
              {name.charAt(0).toUpperCase()}
            </div>
            <h2 className="text-xl font-black text-gray-800 text-center">הגדרות ופרטי חשבון</h2>
            <p className="text-xs text-gray-400 font-bold mt-1 text-center">עריכת פרטים אישיים וניהול החשבון</p>
          </div>

          {isOwner && (
            <div className="grid grid-cols-2 gap-1 p-1 mb-8 bg-gray-100 rounded-2xl" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={ownerTab === 'personal'}
                onClick={() => setOwnerTab('personal')}
                className={`px-3 py-2.5 rounded-xl text-[11px] sm:text-xs font-black leading-tight text-center cursor-pointer transition-all ${
                  ownerTab === 'personal' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800'
                }`}
              >
                פרטים אישיים ואבטחה
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={ownerTab === 'business'}
                onClick={() => setOwnerTab('business')}
                className={`px-3 py-2.5 rounded-xl text-[11px] sm:text-xs font-black leading-tight text-center cursor-pointer transition-all ${
                  ownerTab === 'business' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-800'
                }`}
              >
                פרופיל העסק וחיבורים
              </button>
            </div>
          )}

          {showPersonal && (
            <>
          {errorMessage && (
            <div className="mb-6 p-4 rounded-2xl text-xs font-bold text-right border bg-red-50 text-red-600 border-red-100" dir="rtl">
              {errorMessage}
            </div>
          )}

          <form onSubmit={handleUpdateProfile} className="space-y-5 text-right" dir="rtl">
            <div className="text-right">
              <label className="block text-xs font-bold text-gray-500 mb-1.5 text-right">שם מלא</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-4 py-3 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm font-semibold text-gray-800 text-right bg-gray-50/50"
                required
              />
            </div>

            <div className="text-right">
              <label className="block text-xs font-bold text-gray-500 mb-1.5 text-right">מספר טלפון נייד</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-4 py-3 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm font-semibold text-gray-800 text-right bg-gray-50/50"
                required
              />
              {fieldErrors.phone && <p className="mt-1 text-[11px] font-bold text-red-600">{fieldErrors.phone}</p>}
            </div>

            {user?.role === 'SUPER_ADMIN' && (
              <div className="text-right">
                <label className="block text-xs font-bold text-gray-500 mb-1.5 text-right">טלפון שני / מספר תמיכה</label>
                <input
                  type="tel"
                  dir="ltr"
                  value={secondaryPhone}
                  onChange={(e) => setSecondaryPhone(e.target.value)}
                  placeholder="050-0000000"
                  className="w-full px-4 py-3 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm font-semibold text-gray-800 text-left bg-gray-50/50"
                />
                <p className="text-[11px] text-gray-400 font-bold mt-1.5 leading-relaxed">
                  פניות וואטסאפ ומסרון מבעלי עסקים יופנו למספר הזה. אם השדה ריק, ישמש הטלפון הראשי.
                </p>
                {fieldErrors.secondaryPhone && <p className="mt-1 text-[11px] font-bold text-red-600">{fieldErrors.secondaryPhone}</p>}
              </div>
            )}

            {isRootAdmin && (
              <div className="text-right">
                <label className="block text-xs font-bold text-gray-500 mb-1.5 text-right">כתובת אימייל נוספת לתמיכה</label>
                <input
                  type="email"
                  dir="ltr"
                  value={secondaryEmail}
                  onChange={(e) => setSecondaryEmail(e.target.value)}
                  placeholder="support@example.com"
                  className="w-full px-4 py-3 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm font-semibold text-gray-800 text-left bg-gray-50/50"
                />
                <p className="text-[11px] text-gray-400 font-bold mt-1.5 leading-relaxed">
                  פניות אימייל מבעלי עסקים יופנו רק לכתובת הזו. אם השדה ריק, כתובת ההתחברות הראשית לא נחשפת לבעלי עסקים.
                </p>
                {fieldErrors.secondaryEmail && <p className="mt-1 text-[11px] font-bold text-red-600">{fieldErrors.secondaryEmail}</p>}
              </div>
            )}

            <div className="text-right opacity-60">
              <label className="block text-xs font-bold text-gray-500 mb-1.5 text-right">כתובת אימייל (לא ניתן לשינוי)</label>
              <input
                type="email"
                value={email}
                className="w-full px-4 py-3 border border-gray-200 rounded-xl text-sm font-semibold text-gray-500 text-right bg-gray-100 cursor-not-allowed"
                disabled
              />
            </div>

            <div className="flex gap-3 pt-4">
              <button
                type="submit"
                disabled={loading || !profileDirty}
                className="flex-1 py-3 px-6 text-sm font-bold rounded-xl text-white bg-blue-600 hover:bg-blue-700 shadow-sm active:scale-[0.98] transition-all text-center cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loading ? 'שומר שינויים...' : 'אישור ועדכון'}
              </button>
              
              <button
                type="button"
                onClick={() => window.history.back()}
                className="flex-1 py-3 px-6 text-sm font-bold rounded-xl text-gray-700 bg-gray-100 hover:bg-gray-200 border border-gray-200 active:scale-[0.98] transition-all text-center cursor-pointer"
              >
                ביטול
              </button>
            </div>
          </form>

          {isOwner && (
            <form onSubmit={handleUpdatePassword} className="mt-8 pt-6 border-t border-gray-100 space-y-4 text-right" dir="rtl">
              <div>
                <h3 className="text-sm font-black text-gray-800">עדכון סיסמה</h3>
                <p className="text-[11px] text-gray-400 font-bold mt-1">הסיסמה החדשה חייבת להכיל לפחות 6 תווים.</p>
              </div>
              {passwordError && (
                <div className="p-3 rounded-2xl text-xs font-bold text-right border bg-red-50 text-red-600 border-red-100">
                  {passwordError}
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-1.5">סיסמה נוכחית</label>
                <input
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full px-4 py-3 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm font-semibold text-gray-800 text-right bg-gray-50/50"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-1.5">סיסמה חדשה</label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-4 py-3 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm font-semibold text-gray-800 text-right bg-gray-50/50"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-1.5">אימות סיסמה חדשה</label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-4 py-3 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 text-sm font-semibold text-gray-800 text-right bg-gray-50/50"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={passwordSaving}
                className="w-full py-3 px-6 text-sm font-bold rounded-xl text-white bg-slate-900 hover:bg-slate-800 shadow-sm active:scale-[0.98] transition-all text-center cursor-pointer disabled:opacity-60"
              >
                {passwordSaving ? 'מעדכן סיסמה...' : 'עדכון סיסמה'}
              </button>
            </form>
          )}

          {(isOwner || isClient) && (
            <div className="mt-8 pt-6 border-t border-gray-100 text-right" dir="rtl">
              <h3 className="text-sm font-black text-gray-800">זיהוי ביומטרי / מפתח כניסה</h3>
              {biometricCap.supported ? (
                <div className="mt-3 flex items-center justify-between gap-3 bg-indigo-50/70 p-4 rounded-2xl border border-indigo-100">
                  <div>
                    <p className="text-xs font-black text-indigo-800">הפעל {biometricCap.label}</p>
                    <p className="text-[11px] text-indigo-500/90 mt-0.5">הכניסה תישמר במכשיר הזה בלבד.</p>
                  </div>
                  <button
                    type="button"
                    onClick={enableBiometric}
                    disabled={biometricBusy}
                    className="px-4 py-2 bg-white hover:bg-indigo-600 text-indigo-700 hover:text-white border border-indigo-200 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap disabled:opacity-60"
                  >
                    {biometricBusy ? 'מגדיר...' : 'הפעלה'}
                  </button>
                </div>
              ) : (
                <p className="text-[11px] font-bold text-gray-400 mt-2">
                  הגדרת זיהוי ביומטרי זמינה ממכשיר נייד שתומך בטביעת אצבע או בזיהוי פנים.
                </p>
              )}
            </div>
          )}

          {isOwner && (
            <div className="mt-16 pt-8 border-t-2 border-gray-200">
              {!confirmCancelBusiness ? (
                <div className="flex items-center justify-between bg-amber-50/60 p-4 rounded-2xl border border-amber-100">
                  <div>
                    <h4 className="text-xs font-black text-amber-800">ביטול רישום העסק במערכת</h4>
                    <p className="text-[11px] text-amber-600/90 mt-0.5">פעולה זו תמחק את פרופיל העסק, השירותים והיומן לצמיתות.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirmCancelBusiness(true)}
                    className="px-4 py-2 bg-white hover:bg-amber-500 text-amber-700 hover:text-white border border-amber-200 rounded-xl text-xs font-bold transition-all shadow-2xs cursor-pointer whitespace-nowrap"
                  >
                    בטל רישום עסק
                  </button>
                </div>
              ) : (
                <div className="p-4 bg-amber-50 rounded-2xl border border-amber-200 text-center">
                  <p className="text-xs font-bold text-gray-800 mb-3">
                    האם אתה בטוח שברצונך לבטל את רישום העסק ולמחוק את היומן לצמיתות?
                  </p>
                  <div className="flex gap-2 justify-center">
                    <button
                      type="button"
                      onClick={handleCancelBusiness}
                      disabled={cancelingBusiness}
                      className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs rounded-xl transition-all shadow-sm cursor-pointer"
                    >
                      {cancelingBusiness ? 'מבטל רישום...' : 'כן, בטל רישום עסק'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmCancelBusiness(false)}
                      className="px-4 py-2 bg-white text-gray-600 border border-gray-200 font-bold text-xs rounded-xl hover:bg-gray-50 cursor-pointer"
                    >
                      חזור
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {isRootAdmin && (
            <div className="mt-10 pt-6 border-t border-indigo-100 text-right" dir="rtl">
              <button
                type="button"
                aria-expanded={transferOpen}
                onClick={() => setTransferOpen((open) => !open)}
                className="w-full flex items-center justify-between gap-3 px-4 py-3 bg-indigo-50 hover:bg-indigo-100 border border-indigo-100 rounded-2xl text-xs font-black text-indigo-800 cursor-pointer"
              >
                <span>העברת בעלות על המערכת</span>
                <span className="text-[10px] font-black text-indigo-500">{transferOpen ? 'סגירה' : 'פתיחה'}</span>
              </button>
            {transferOpen && (
            <form onSubmit={handleTransferOwnership} autoComplete="off" className="mt-4 space-y-4 text-right" dir="rtl">
              <p className="text-[11px] text-gray-500 font-bold leading-relaxed">
                למכירה או להעברת הפלטפורמה לבעלים חדש. העסקים, המנויים ונתוני המערכת נשארים במקום. מספר התמיכה וכתובת האימייל הנוספת עוברים לבעלים החדש, והחשבון הנוכחי מאבד את הרשאת מנהל המערכת ומתנתק.
              </p>
              {transferError && (
                <div className="p-3 rounded-2xl text-xs font-bold text-right border bg-red-50 text-red-600 border-red-100">
                  {transferError}
                </div>
              )}
              <input type="text" name="sq-transfer-decoy-user" autoComplete="off" tabIndex={-1} aria-hidden="true" className="hidden" readOnly value="" />
              <input type="password" name="sq-transfer-decoy-secret" autoComplete="new-password" tabIndex={-1} aria-hidden="true" className="hidden" readOnly value="" />
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-1.5">שם מלא של הבעלים החדש</label>
                <input
                  type="text"
                  name="sq-transfer-owner-name"
                  autoComplete="off"
                  value={transferName}
                  onChange={(e) => setTransferName(e.target.value)}
                  className="w-full px-4 py-3 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm font-semibold text-gray-800 text-right bg-gray-50/50"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-1.5">טלפון נייד של הבעלים החדש</label>
                <input
                  type="tel"
                  name="sq-transfer-owner-phone"
                  autoComplete="off"
                  dir="ltr"
                  value={transferPhone}
                  onChange={(e) => setTransferPhone(e.target.value)}
                  className="w-full px-4 py-3 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm font-semibold text-gray-800 text-left bg-gray-50/50"
                  required
                />
                {fieldErrors.transferPhone && <p className="mt-1 text-[11px] font-bold text-red-600">{fieldErrors.transferPhone}</p>}
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-1.5">אימייל של הבעלים החדש</label>
                <input
                  type="email"
                  name="sq-transfer-owner-mail"
                  autoComplete="new-password"
                  dir="ltr"
                  value={transferEmail}
                  onChange={(e) => setTransferEmail(e.target.value)}
                  className="w-full px-4 py-3 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm font-semibold text-gray-800 text-left bg-gray-50/50"
                  required
                />
                {fieldErrors.transferEmail && <p className="mt-1 text-[11px] font-bold text-red-600">{fieldErrors.transferEmail}</p>}
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-1.5">סיסמה חדשה לבעלים</label>
                <input
                  type="password"
                  name="sq-transfer-owner-secret"
                  autoComplete="new-password"
                  value={transferPassword}
                  onChange={(e) => setTransferPassword(e.target.value)}
                  className="w-full px-4 py-3 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm font-semibold text-gray-800 text-right bg-gray-50/50"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-500 mb-1.5">הסיסמה הנוכחית שלכם</label>
                <input
                  type="password"
                  name="sq-transfer-current-secret"
                  autoComplete="new-password"
                  value={transferCurrentPassword}
                  onChange={(e) => setTransferCurrentPassword(e.target.value)}
                  className="w-full px-4 py-3 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-sm font-semibold text-gray-800 text-right bg-gray-50/50"
                  required
                />
              </div>
              <label className="flex items-start gap-2 text-[11px] font-bold text-gray-700 leading-relaxed">
                <input
                  type="checkbox"
                  checked={transferConfirm}
                  onChange={(e) => setTransferConfirm(e.target.checked)}
                  className="mt-0.5"
                />
                <span>אני מאשר/ת שהבעלות על המערכת תועבר לבעלים החדש, ושהחשבון הנוכחי יאבד את הרשאת מנהל המערכת.</span>
              </label>
              <button
                type="submit"
                disabled={!transferReady || transferBusy}
                className="w-full py-3 px-6 text-sm font-bold rounded-xl text-white bg-indigo-700 hover:bg-indigo-800 shadow-sm active:scale-[0.98] transition-all text-center cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {transferBusy ? 'מעביר בעלות...' : 'העברת בעלות על המערכת'}
              </button>
            </form>
            )}
            </div>
          )}

          {/* אזור מחיקת חשבון (הועבר מהתפריט הצדדי להגדרות). חשבון מנהל המערכת לא נמחק — הבעלות מועברת. */}
          {!isRootAdmin && (
          <div className={isOwner ? 'mt-5' : 'mt-10 pt-6 border-t border-gray-100'}>
            {deleteError && (
              <div className="mb-3 p-3 rounded-2xl text-xs font-bold text-right border bg-red-50 text-red-600 border-red-100" dir="rtl">
                {deleteError}
              </div>
            )}
            {deleteStep === 'NONE' && (
              <div className="flex items-center justify-between bg-red-50/50 p-4 rounded-2xl border border-red-100">
                <div>
                  <h4 className="text-xs font-black text-red-700">ביטול הרשמה ומחיקת חשבון</h4>
                  <p className="text-[11px] text-red-500/80 mt-0.5">פעולה זו תסיר את החשבון והיסטוריית התורים לצמיתות.</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteStep('ACCOUNT_CONFIRM');
                  }}
                  className="px-4 py-2 bg-white hover:bg-red-600 text-red-600 hover:text-white border border-red-200 rounded-xl text-xs font-bold transition-all shadow-2xs cursor-pointer whitespace-nowrap"
                >
                  מחק חשבון
                </button>
              </div>
            )}

            {deleteStep === 'ACCOUNT_CONFIRM' && (
              <div className="p-4 bg-red-50 rounded-2xl border border-red-100 text-center">
                <p className="text-xs font-bold text-gray-800 mb-3 leading-relaxed">
                  האם אתה בטוח? מחיקת החשבון אינה ניתנת לשחזור.
                </p>
                <div className="flex gap-2 justify-center">
                  <button
                    type="button"
                    onClick={triggerSmsVerification}
                    disabled={isSendingSms}
                    className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white font-bold text-xs rounded-xl transition-all shadow-sm cursor-pointer"
                  >
                    {isSendingSms ? 'שולח קוד...' : '💬 שלח קוד אימות ל-SMS'}
                  </button>
                  <button
                    type="button"
                    onClick={resetDeleteFlow}
                    className="px-4 py-2 bg-white text-gray-600 border border-gray-200 font-bold text-xs rounded-xl hover:bg-gray-50 cursor-pointer"
                  >
                    ביטול
                  </button>
                </div>
              </div>
            )}

            {deleteStep === 'SMS_SENT' && (
              <div className="p-4 bg-gray-50 rounded-2xl border border-gray-200 text-center" dir="rtl">
                <p className="text-xs font-bold text-emerald-600 mb-1">קוד האימות נשלח בהצלחה</p>
                <p className="text-[11px] text-gray-500 mb-3 leading-relaxed">{deleteNotice || 'הזן את 4 הספרות שקיבלת ב-SMS.'}</p>
                
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="הזן 4 ספרות..."
                  value={smsCode}
                  onChange={(e) => {
                    setDeleteError(null);
                    setSmsCode(e.target.value.replace(/\D/g, '').slice(0, 4));
                  }}
                  className="w-40 text-center px-4 py-2 border border-gray-200 rounded-xl text-sm font-bold bg-white focus:outline-none focus:ring-2 focus:ring-red-500 mb-3 tracking-widest mx-auto block"
                />
                
                <div className="flex gap-2 justify-center">
                  <button
                    type="button"
                    onClick={handleConfirmDeleteAccount}
                    disabled={smsCode.length !== 4 || deletingAccount}
                    className={`px-4 py-2 font-bold text-xs rounded-xl text-white shadow-sm transition-all ${
                      smsCode.length === 4 && !deletingAccount ? 'bg-red-600 hover:bg-red-700 cursor-pointer' : 'bg-gray-300 cursor-not-allowed'
                    }`}
                  >
                    {deletingAccount ? 'מוחק...' : 'אשר מחיקה סופית'}
                  </button>
                  <button
                    type="button"
                    onClick={resetDeleteFlow}
                    className="px-4 py-2 bg-white text-gray-600 border border-gray-200 font-bold text-xs rounded-xl hover:bg-gray-50 cursor-pointer"
                  >
                    ביטול
                  </button>
                </div>
              </div>
            )}
          </div>
          )}
            </>
          )}

          {showBusiness && (
            <div className="space-y-8 text-right" dir="rtl">
              <div>
                <p className="text-xs font-bold text-gray-500 mb-3">תמונת הפרופיל של העסק</p>
                {businessLoading ? (
                  <p className="text-xs font-bold text-gray-400">טוען את פרופיל העסק...</p>
                ) : myBusiness ? (
                  <div className="flex items-center gap-4">
                    <div className="w-16 h-16 rounded-full overflow-hidden border-2 border-white shadow-md bg-slate-100 shrink-0">
                      {myBusiness.imageUrl ? (
                        <img src={myBusiness.imageUrl} alt="תמונת העסק" className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-slate-400 text-xl">📷</div>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="cursor-pointer px-3 py-1.5 rounded-full bg-slate-900 text-white text-[11px] font-black hover:bg-slate-800">
                        {myBusiness.imageUrl ? 'החלפת תמונה' : 'העלאת תמונה'}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            const reader = new FileReader();
                            reader.onloadend = async () => {
                              try {
                                await saveBusinessPhoto(String(reader.result || ''));
                                showToast('תמונת העסק עודכנה בהצלחה!');
                              } catch {
                                showToast('נכשלנו בשמירת התמונה בשרת.');
                              }
                            };
                            reader.readAsDataURL(file);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      {myBusiness.imageUrl && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await saveBusinessPhoto('');
                              showToast('תמונת העסק נמחקה בהצלחה!');
                            } catch {
                              showToast('נכשלנו במחיקת התמונה מהשרת.');
                            }
                          }}
                          className="px-3 py-1.5 rounded-full bg-white text-red-600 border border-red-200 text-[11px] font-black cursor-pointer"
                        >
                          הסרה
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs font-bold text-gray-500">לא נמצא עסק משויך לחשבון.</p>
                )}
              </div>

              <div className="pt-6 border-t border-gray-100">
                <h3 className="text-sm font-black text-gray-800">אופן חישוב ההכנסות</h3>
                <p className="text-[11px] font-bold text-gray-400 mt-1 leading-relaxed">
                  קובע מה נספר כהכנסה בפועל בלוח הבקרה ובאנליטיקה.
                </p>
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      if (!myBusiness || myBusiness.revenueCalculationMode === 'TIME_PASSED') return;
                      try {
                        const res = await axiosClient.put('/business/update-my-business', { ...myBusiness, revenueCalculationMode: 'TIME_PASSED' });
                        setMyBusiness((current: any) => (current ? { ...current, ...(res.data?.business || {}), revenueCalculationMode: 'TIME_PASSED' } : current));
                        showToast('ההכנסה תחושב לפי תורים שעבר זמנם.');
                      } catch (err: any) {
                        showToast(err.response?.data?.error || 'לא הצלחנו לשמור את אופן החישוב.');
                      }
                    }}
                    className={`p-3 rounded-2xl border text-right cursor-pointer ${(myBusiness?.revenueCalculationMode || 'TIME_PASSED') === 'TIME_PASSED' ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-gray-50 border-gray-100 text-gray-800'}`}
                  >
                    <span className="block text-xs font-black">לפי זמן שעבר</span>
                    <span className={`block text-[10px] mt-1 leading-relaxed ${(myBusiness?.revenueCalculationMode || 'TIME_PASSED') === 'TIME_PASSED' ? 'text-indigo-100' : 'text-gray-500'}`}>תורים שהסתיימו נספרים, למעט ביטול, אי-הגעה ו״לא שילם״.</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!myBusiness || myBusiness.revenueCalculationMode === 'INVOICES_ONLY') return;
                      try {
                        const res = await axiosClient.put('/business/update-my-business', { ...myBusiness, revenueCalculationMode: 'INVOICES_ONLY' });
                        setMyBusiness((current: any) => (current ? { ...current, ...(res.data?.business || {}), revenueCalculationMode: 'INVOICES_ONLY' } : current));
                        showToast('ההכנסה תחושב רק לפי חשבוניות וקבלות.');
                      } catch (err: any) {
                        showToast(err.response?.data?.error || 'לא הצלחנו לשמור את אופן החישוב.');
                      }
                    }}
                    className={`p-3 rounded-2xl border text-right cursor-pointer ${myBusiness?.revenueCalculationMode === 'INVOICES_ONLY' ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-gray-50 border-gray-100 text-gray-800'}`}
                  >
                    <span className="block text-xs font-black">לפי חשבוניות בלבד</span>
                    <span className={`block text-[10px] mt-1 leading-relaxed ${myBusiness?.revenueCalculationMode === 'INVOICES_ONLY' ? 'text-indigo-100' : 'text-gray-500'}`}>רק תור עם חשבונית או קבלה שהופקה נספר, ומתעדכן מיד עם ההפקה.</span>
                  </button>
                </div>
              </div>

              <div className="pt-6 border-t border-gray-100">
                <h3 className="text-sm font-black text-gray-800">סנכרון ליומן Google</h3>
                <p className="text-[11px] font-bold text-gray-400 mt-1">
                  {googleConnected ? 'העסק מחובר ליומן Google.' : 'העסק עדיין לא מחובר ליומן Google.'}
                </p>
                <button
                  type="button"
                  onClick={connectGoogleCalendar}
                  className="mt-3 px-4 py-2.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-black cursor-pointer"
                >
                  סנכרון ליומן Google
                </button>
              </div>

              <div className="pt-6 border-t border-gray-100">
                {businessLoading ? (
                  <p className="text-xs font-bold text-gray-400">טוען חיבורי מסך...</p>
                ) : myBusiness?.id && (waitingOn || kioskOn) ? (
                  <QueueScreenLaunch
                    businessId={Number(myBusiness.id)}
                    waitingRoom={waitingOn}
                    kiosk={kioskOn}
                    pin={String(myBusiness.kioskDisplayPin || '')}
                    displayAccessEnabled={Boolean(myBusiness.displayAccessEnabled)}
                    onPinSaved={(kioskDisplayPin) => setMyBusiness((current: any) => (current ? { ...current, kioskDisplayPin } : current))}
                    onAccessSaved={(displayAccessEnabled, kioskDisplayPin) => setMyBusiness((current: any) => (
                      current
                        ? { ...current, displayAccessEnabled, ...(kioskDisplayPin ? { kioskDisplayPin } : {}) }
                        : current
                    ))}
                  />
                ) : (
                  <p className="text-xs font-bold text-gray-500 leading-relaxed">
                    חיבור המסך החיצוני יופיע כאן אחרי הפעלת תוסף מסך המתנה או עמדת כניסה במסך המנוי.
                  </p>
                )}
              </div>
            </div>
          )}

        </div>

        {user?.role === 'SUPER_ADMIN' && (
          <div className="w-full">
            <AdminDevicesCard />
          </div>
        )}
      </main>

      {showSuccessModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm" dir="rtl">
          <div className="bg-white rounded-3xl p-8 max-w-sm w-full shadow-2xl border border-gray-50 flex flex-col items-center text-center">
            <div className="w-14 h-14 bg-emerald-50 rounded-full flex items-center justify-center text-emerald-600 border border-emerald-100 text-2xl shadow-sm mb-4">
              ✓
            </div>
            <h3 className="text-lg font-black text-gray-900 mb-1 text-center">שינוי פרטים אישיים</h3>
            <p className="text-sm text-gray-500 leading-relaxed mb-6 text-center">הפרטים עודכנו בהצלחה במערכת.</p>
            <button
              type="button"
              onClick={() => setShowSuccessModal(false)}
              className="w-full py-2.5 bg-emerald-500 hover:bg-emerald-600 active:scale-[0.98] text-white text-sm font-bold rounded-xl transition-all shadow-md text-center cursor-pointer"
            >
              אישור
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default UserProfile;
