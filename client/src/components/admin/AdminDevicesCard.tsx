import React, { useEffect, useState } from 'react';
import axiosClient from '../../api/axiosClient';
import { showConfirm, showToast } from '../common/GlobalAlertModal';

type ApprovedPhone = {
  id: string;
  phone: string;
  phoneIntl?: string;
  masked: string;
  label: string;
  createdAt: string;
};

type ApprovedDevice = {
  id: string;
  label: string;
  createdAt: string;
  lastSeenAt: string;
  isCurrent: boolean;
  phoneLabel: string | null;
};

const formatWhen = (value?: string | null) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('he-IL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

const AdminDevicesCard: React.FC = () => {
  const [phones, setPhones] = useState<ApprovedPhone[]>([]);
  const [devices, setDevices] = useState<ApprovedDevice[]>([]);
  const [phone, setPhone] = useState('');
  const [label, setLabel] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    const res = await axiosClient.get('/admin/security/devices');
    setPhones(res.data?.phones || []);
    setDevices(res.data?.devices || []);
  };

  useEffect(() => {
    load()
      .catch((err: any) => showToast(err.response?.data?.error || 'לא ניתן לטעון את המכשירים המורשים.'))
      .finally(() => setLoading(false));
  }, []);

  const addPhone = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      const res = await axiosClient.post('/admin/security/devices', { phone, label });
      setPhones(res.data?.phones || []);
      setDevices(res.data?.devices || []);
      setPhone('');
      setLabel('');
      showToast('המספר נשמר. התחברות עם המספר הזה מקבלת גישה מלאה למנהל המערכת.');
    } catch (err: any) {
      showToast(err.response?.data?.error || 'הוספת המספר נכשלה.');
    } finally {
      setSaving(false);
    }
  };

  const currentDeviceLocked = devices.some((item) => item.isCurrent)
    && devices.filter((item) => !item.isCurrent).length === 0
    && phones.length === 0;

  const revoke = async (kind: 'phone' | 'device', id: string, name: string) => {
    const target = kind === 'device' ? devices.find((item) => item.id === id) : null;
    if (target?.isCurrent && currentDeviceLocked) {
      showToast('לא ניתן לבטל את המכשיר הפעיל כל עוד אין ברשימה מכשיר או מספר טלפון מורשה נוסף.');
      return;
    }
    const confirmed = await showConfirm({
      title: kind === 'phone' ? 'ביטול מספר מורשה' : 'ביטול מכשיר מורשה',
      message: kind === 'phone'
        ? `לבטל את ${name}? מכשירים שאושרו דרך המספר הזה ינותקו.`
        : `לבטל את ההרשאה של ${name}?`,
      confirmText: 'בטל הרשאה',
      isDanger: true,
    });
    if (!confirmed) return;
    try {
      const res = await axiosClient.delete(`/admin/security/devices/${id}`, { params: { kind } });
      setPhones(res.data?.phones || []);
      setDevices(res.data?.devices || []);
      showToast('ההרשאה בוטלה.');
    } catch (err: any) {
      showToast(err.response?.data?.error || 'ביטול ההרשאה נכשל.');
    }
  };

  return (
    <section className="bg-white border border-indigo-100 rounded-2xl shadow-xs p-4 sm:px-6 space-y-4">
      <div>
        <p className="text-xs font-black text-gray-900">ניהול מכשירים מורשים למנהל המערכת</p>
        <p className="text-[11px] text-gray-600 mt-1 leading-relaxed">
          מספר שנשמר כאן, בפורמט 05 או +972, מאומת מול הרשימה בכל התחברות ומעניק גישה מלאה למנהל המערכת.
        </p>
      </div>

      <form onSubmit={addPhone} className="grid grid-cols-1 md:grid-cols-[1fr_1fr_auto] gap-2">
        <input
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          required
          placeholder="05X או +9725X"
          className="px-3 py-2.5 border border-gray-200 rounded-xl bg-gray-50 text-sm font-medium"
        />
        <input
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          required
          minLength={2}
          maxLength={40}
          placeholder='תווית, למשל "סמארטפון אישי"'
          className="px-3 py-2.5 border border-gray-200 rounded-xl bg-gray-50 text-sm font-medium"
        />
        <button
          type="submit"
          disabled={saving}
          className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black cursor-pointer disabled:opacity-50"
        >
          {saving ? 'שומר...' : 'הוסף מספר'}
        </button>
      </form>

      {loading ? (
        <p className="text-xs font-bold text-gray-400">טוען מכשירים...</p>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-2">
            <p className="text-[11px] font-black text-gray-500">מספרים מורשים</p>
            {phones.length === 0 && <p className="text-xs text-gray-400">עדיין אין מספר מורשה למכשיר חדש.</p>}
            {phones.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-2 border border-gray-100 rounded-xl px-3 py-2">
                <div>
                  <p className="text-xs font-black text-gray-900">{item.label}</p>
                  <p className="text-[11px] text-gray-500" dir="ltr">{item.phone}</p>
                  {item.phoneIntl ? <p className="text-[11px] text-gray-400" dir="ltr">{item.phoneIntl}</p> : null}
                </div>
                <button type="button" onClick={() => revoke('phone', item.id, item.label)} className="text-[11px] font-black text-red-600 cursor-pointer">
                  בטל הרשאה
                </button>
              </div>
            ))}
          </div>
          <div className="space-y-2">
            <p className="text-[11px] font-black text-gray-500">מכשירים מאושרים</p>
            {devices.length === 0 && <p className="text-xs text-gray-400">המחשב הראשי יירשם אוטומטית בכניסה הראשונה.</p>}
            {devices.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-2 border border-gray-100 rounded-xl px-3 py-2">
                <div>
                  <p className="text-xs font-black text-gray-900">
                    {item.label} {item.isCurrent ? '· המכשיר הזה' : ''}
                  </p>
                  <p className="text-[11px] text-gray-500">
                    {item.phoneLabel ? `דרך ${item.phoneLabel} · ` : ''}נראה {formatWhen(item.lastSeenAt)}
                  </p>
                </div>
                {item.isCurrent && currentDeviceLocked ? (
                  <span className="text-[11px] font-bold text-gray-400 text-left leading-snug max-w-[9rem]" title="נדרש מכשיר או מספר טלפון מורשה נוסף">
                    לא ניתן לבטל את המכשיר הפעיל
                  </span>
                ) : (
                  <button type="button" onClick={() => revoke('device', item.id, item.label)} className="text-[11px] font-black text-red-600 cursor-pointer">
                    בטל הרשאה
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};

export default AdminDevicesCard;
