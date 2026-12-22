import React, { useCallback, useEffect, useState } from 'react';
import axiosClient from '../../api/axiosClient';
import { showConfirm, showToast } from '../common/GlobalAlertModal';

type ManagedUser = {
  id: number;
  name: string;
  email: string | null;
  phone: string;
  role: string;
  isBlocked: boolean;
  blockedReason: string | null;
  blockedAt: string | null;
  createdAt: string;
  businessName: string | null;
};

const ROLE_FILTERS = [
  { id: 'ALL', label: 'הכל' },
  { id: 'CLIENT', label: 'לקוחות' },
  { id: 'BUSINESS_OWNER', label: 'בעלי עסקים' },
  { id: 'STAFF', label: 'צוות' },
] as const;

const roleLabel = (role: string) => {
  if (role === 'CLIENT') return 'לקוח';
  if (role === 'BUSINESS_OWNER') return 'בעל עסק';
  if (role === 'STAFF') return 'צוות';
  if (role === 'SUPER_ADMIN') return 'מנהל מערכת';
  if (role === 'ADMIN') return 'מנהל';
  return role;
};

const formatWhen = (value?: string | null) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

const UserAdminPanel: React.FC<{ currentUserId?: number | null }> = ({ currentUserId }) => {
  const [role, setRole] = useState<(typeof ROLE_FILTERS)[number]['id']>('ALL');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [blockDraft, setBlockDraft] = useState<{ id: number; reason: string } | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await axiosClient.get('/admin/users', {
        params: {
          ...(role !== 'ALL' ? { role } : {}),
          ...(debouncedQuery ? { q: debouncedQuery } : {}),
        },
      });
      setUsers(res.data?.users || []);
      setTotal(Number(res.data?.total || 0));
    } catch (err: any) {
      showToast(err.response?.data?.error || 'לא ניתן לטעון את רשימת המשתמשים.');
    } finally {
      setLoading(false);
    }
  }, [role, debouncedQuery]);

  useEffect(() => {
    loadUsers().catch(() => undefined);
  }, [loadUsers]);

  const toggleBlock = async (user: ManagedUser, isBlocked: boolean, reason = '') => {
    setBusyId(user.id);
    try {
      await axiosClient.patch(`/admin/users/${user.id}/block`, { isBlocked, blockedReason: reason });
      showToast(isBlocked ? 'המשתמש נחסם.' : 'החסימה בוטלה.');
      setBlockDraft(null);
      await loadUsers();
    } catch (err: any) {
      showToast(err.response?.data?.error || 'עדכון החסימה נכשל.');
    } finally {
      setBusyId(null);
    }
  };

  const removeUser = async (user: ManagedUser) => {
    const confirmed = await showConfirm({
      title: 'הסרת חשבון',
      message: `למחוק לצמיתות את ${user.name}? הפעולה מסירה את החשבון ואת הנתונים שתלויים בו.`,
      confirmText: 'הסר חשבון',
      isDanger: true,
    });
    if (!confirmed) return;
    setBusyId(user.id);
    try {
      await axiosClient.delete(`/admin/users/${user.id}`);
      showToast('החשבון הוסר.');
      await loadUsers();
    } catch (err: any) {
      showToast(err.response?.data?.error || 'הסרת החשבון נכשלה.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="bg-white border border-gray-100 rounded-3xl shadow-xs p-4 sm:p-6 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-3">
        <div>
          <h2 className="text-sm font-black text-gray-900">חשבונות משתמשים ולקוחות</h2>
          <p className="text-[11px] text-gray-500 mt-1">חיפוש, סינון, חסימה מיידית או הסרה מלאה של חשבון. חסימה מנתקת גם משתמש עם טוקן פעיל.</p>
        </div>
        <div className="text-[11px] font-bold text-gray-400">{loading ? 'טוען...' : `${users.length} מוצגים מתוך ${total}`}</div>
      </div>

      <div className="flex flex-col md:flex-row gap-2">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="חיפוש לפי שם, אימייל, טלפון או עסק"
          className="flex-1 px-4 py-2.5 border border-gray-200 rounded-xl bg-gray-50 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-500 focus:bg-white"
        />
        <div className="bg-gray-100 p-1 rounded-2xl flex flex-wrap gap-1">
          {ROLE_FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setRole(item.id)}
              className={`px-3 py-2 rounded-xl text-xs font-black cursor-pointer ${role === item.id ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-500'}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        {!loading && users.length === 0 && (
          <p className="text-sm font-bold text-gray-400 py-8 text-center">לא נמצאו משתמשים תואמים.</p>
        )}
        {users.map((user) => {
          const protectedAccount = user.role === 'SUPER_ADMIN' || user.id === currentUserId;
          const drafting = blockDraft?.id === user.id;
          return (
            <article key={user.id} className="border border-gray-100 rounded-2xl p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-black text-gray-900 break-words">{user.name}</p>
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-black">{roleLabel(user.role)}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${user.isBlocked ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>
                      {user.isBlocked ? 'חסום' : 'פעיל'}
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-500 mt-1 break-all">{user.email || 'ללא אימייל'} · {user.phone}</p>
                  <p className="text-[11px] text-gray-500">
                    {user.businessName ? `עסק: ${user.businessName}` : 'ללא עסק משויך'} · נרשם {formatWhen(user.createdAt)}
                  </p>
                  {user.isBlocked && user.blockedReason && (
                    <p className="text-[11px] font-bold text-red-700 mt-1">סיבה: {user.blockedReason}</p>
                  )}
                </div>
                {!protectedAccount && (
                  <div className="flex flex-wrap gap-2 shrink-0">
                    {user.isBlocked ? (
                      <button
                        type="button"
                        disabled={busyId === user.id}
                        onClick={() => toggleBlock(user, false)}
                        className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-[11px] font-black cursor-pointer disabled:opacity-50"
                      >
                        בטל חסימה
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyId === user.id}
                        onClick={() => setBlockDraft({ id: user.id, reason: '' })}
                        className="px-3 py-2 rounded-xl bg-amber-600 text-white text-[11px] font-black cursor-pointer disabled:opacity-50"
                      >
                        חסום משתמש
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyId === user.id}
                      onClick={() => removeUser(user)}
                      className="px-3 py-2 rounded-xl bg-red-600 text-white text-[11px] font-black cursor-pointer disabled:opacity-50"
                    >
                      הסר חשבון
                    </button>
                  </div>
                )}
              </div>
              {drafting && (
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    value={blockDraft.reason}
                    onChange={(event) => setBlockDraft({ id: user.id, reason: event.target.value })}
                    placeholder="סיבת החסימה"
                    className="flex-1 px-3 py-2 border border-amber-200 rounded-xl text-sm"
                  />
                  <button
                    type="button"
                    disabled={busyId === user.id || blockDraft.reason.trim().length < 2}
                    onClick={() => toggleBlock(user, true, blockDraft.reason.trim())}
                    className="px-3 py-2 rounded-xl bg-amber-700 text-white text-[11px] font-black cursor-pointer disabled:opacity-50"
                  >
                    אשר חסימה
                  </button>
                  <button
                    type="button"
                    onClick={() => setBlockDraft(null)}
                    className="px-3 py-2 rounded-xl bg-gray-100 text-gray-600 text-[11px] font-black cursor-pointer"
                  >
                    ביטול
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
};

export default UserAdminPanel;
