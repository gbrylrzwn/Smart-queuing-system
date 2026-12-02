import React, { useState } from 'react';
import axiosClient from '../../api/axiosClient';
import { showToast } from '../common/GlobalAlertModal';

interface StaffAccessModalProps {
  staff: { id: number; name: string; userId?: number | null };
  businessName: string;
  onClose: () => void;
  onUpdated: () => void;
}

const StaffAccessModal: React.FC<StaffAccessModalProps> = ({
  staff,
  businessName,
  onClose,
  onUpdated,
}) => {
  const [phone, setPhone] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      await axiosClient.post(`/staff/provision/${staff.id}`, {
        phone,
        email: email.trim() || null,
        password,
      });
      showToast(`פרטי הגישה של ${staff.name} נשמרו בהצלחה!`);
      onUpdated();
      onClose();
    } catch (err: any) {
      showToast(err.response?.data?.error || 'שגיאה בהנפקת גישה לעובד.');
    } finally {
      setSaving(false);
    }
  };

  const handleRevoke = async () => {
    try {
      setSaving(true);
      await axiosClient.delete(`/staff/revoke/${staff.id}`);
      showToast(`גישת הכניסה של ${staff.name} בוטלה.`);
      onUpdated();
      onClose();
    } catch (err: any) {
      showToast(err.response?.data?.error || 'שגיאה בביטול הגישה.');
    } finally {
      setSaving(false);
    }
  };

  const sendWhatsAppInvite = () => {
    const clean = phone.replace(/\D/g, '');
    const intl = clean.startsWith('0') ? '972' + clean.slice(1) : clean;
    const loginUrl = `${window.location.origin}/login`;
    const msg = `היי ${staff.name}, נפתח עבורך יומן עובד אישי ב-${businessName}!\nכניסה למערכת: ${loginUrl}\nטלפון/מייל: ${email || phone}\nסיסמה: ${password}`;
    const waBase = 'https://' + 'wa.me/';
    window.open(waBase + intl + '?text=' + encodeURIComponent(msg), '_blank');
  };

  return (
    <div
      dir="rtl"
      style={{ zIndex: 9999 }}
      className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-100 space-y-4 text-right"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <span className="text-[11px] font-black text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-full">
              🔐 הרשאות עובד אישיות
            </span>
            <h3 className="text-lg font-black text-slate-900 mt-1.5">ניהול גישה: {staff.name}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 font-black text-xs cursor-pointer"
          >
            ✕
          </button>
        </div>

        <p className="text-xs text-slate-500 leading-relaxed">
          העובד יוכל להתחבר ליומן האישי שלו בלבד ולצפות רק בתורים המשויכים אליו — ללא גישה להכנסות העסק, חשבוניות או תורים של עובדים אחרים.
        </p>

        <form onSubmit={handleSave} className="space-y-3">
          <div>
            <label className="block text-[11px] font-black text-slate-700 mb-1">מספר טלפון לכניסה *</label>
            <input
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="0501234567"
              className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-xs font-bold"
            />
          </div>

          <div>
            <label className="block text-[11px] font-black text-slate-700 mb-1">אימייל לכניסה (אופציונלי)</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="staff@example.com"
              className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-xs font-bold"
            />
          </div>

          <div>
            <label className="block text-[11px] font-black text-slate-700 mb-1">סיסמה אישית (לפחות 6 תווים) *</label>
            <input
              type="text"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="הזן סיסמה לעובד"
              className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-xs font-bold"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black rounded-xl cursor-pointer"
            >
              {saving ? 'שומר...' : staff.userId ? '🔄 עדכן פרטי כניסה' : '✅ הנפק גישה לעובד'}
            </button>

            {phone.length >= 9 && password.length >= 6 && (
              <button
                type="button"
                onClick={sendWhatsAppInvite}
                className="px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl cursor-pointer"
              >
                📲 שלח בוואטסאפ
              </button>
            )}
          </div>
        </form>

        {staff.userId && (
          <div className="pt-3 border-t border-slate-100">
            <button
              type="button"
              disabled={saving}
              onClick={handleRevoke}
              className="w-full py-2 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-black rounded-xl cursor-pointer"
            >
              ⛔ בטל גישת עובד למערכת
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default StaffAccessModal;
