import React, { useEffect, useMemo, useState } from 'react';
import axiosClient from '../../api/axiosClient';
import { showConfirm, showToast } from '../common/GlobalAlertModal';

const CATEGORIES = [
  'תשתיות ענן ואחסון (Vercel / Render)',
  'מסד נתונים וגיבויים (Neon / PostgreSQL)',
  'תקשורת והודעות (SMS / WhatsApp API)',
  'דומיין, SSL ואימייל עסקי',
  'עמלות סליקה והנהלת חשבונות',
  'שיווק, פרסום ורכישת לקוחות',
  'כלי פיתוח, AI וניטור',
  'תמיכה, שירות לקוחות והוצאות כלליות',
] as const;

type ExpenseForm = {
  title: string;
  category: string;
  amount: string;
  isRecurring: boolean;
  isPercentageOfRevenue: boolean;
  notes: string;
};

type ExpenseItem = ExpenseForm & {
  id: number;
  month: string;
  computedAmount: number;
  createdAt?: string;
};

type CategoryTotal = { category: string; total: number; count: number };

type MonthView = {
  month: string;
  monthRevenue: number;
  expenses: ExpenseItem[];
  categoryTotals: CategoryTotal[];
  totalOperating: number;
};

const emptyForm = (): ExpenseForm => ({
  title: '',
  category: CATEGORIES[0],
  amount: '',
  isRecurring: true,
  isPercentageOfRevenue: false,
  notes: '',
});

const formatIls = (value: number, digits = 2) => {
  const numeric = Number(value) || 0;
  const amount = Math.abs(numeric).toLocaleString('he-IL', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  return `\u2066${numeric < 0 ? '-' : ''}₪${amount}\u2069`;
};

const expenseTags = (item: { isRecurring: boolean; isPercentageOfRevenue: boolean }) => {
  const tags: { label: string; className: string }[] = [];
  if (item.isPercentageOfRevenue) {
    tags.push({ label: 'אוטומטי % מהכנסות', className: 'bg-violet-100 text-violet-800' });
  }
  if (item.isRecurring) {
    tags.push({ label: 'הוראת קבע', className: 'bg-sky-100 text-sky-800' });
  }
  if (!item.isRecurring && !item.isPercentageOfRevenue) {
    tags.push({ label: 'חד-פעמי', className: 'bg-amber-100 text-amber-800' });
  }
  return tags;
};

const PRESETS: Array<ExpenseForm & { label: string; immediate: boolean }> = [
  {
    label: 'שרת אחסון (Render) - קבוע חודשי',
    title: 'שרת אחסון (Render)',
    category: CATEGORIES[0],
    amount: '',
    isRecurring: true,
    isPercentageOfRevenue: false,
    notes: '',
    immediate: false,
  },
  {
    label: 'מסד נתונים (Neon) - קבוע חודשי',
    title: 'מסד נתונים (Neon)',
    category: CATEGORIES[1],
    amount: '',
    isRecurring: true,
    isPercentageOfRevenue: false,
    notes: '',
    immediate: false,
  },
  {
    label: 'דומיין שנתי (בחלוקה חודשית) - קבוע חודשי',
    title: 'דומיין שנתי',
    category: CATEGORIES[3],
    amount: (80 / 12).toFixed(2),
    isRecurring: true,
    isPercentageOfRevenue: false,
    notes: 'תשלום שנתי 80 ש"ח בחלוקה ל-12 חודשים',
    immediate: true,
  },
  {
    label: 'עמלות סליקה אוטומטיות (2.5% מההכנסות)',
    title: 'עמלות סליקה אוטומטיות (2.5% מההכנסות)',
    category: CATEGORIES[4],
    amount: '2.5',
    isRecurring: true,
    isPercentageOfRevenue: true,
    notes: '',
    immediate: true,
  },
];

const OperatingExpensesPanel: React.FC<{ month: string; onChanged: () => Promise<void> | void }> = ({ month, onChanged }) => {
  const [open, setOpen] = useState(true);
  const [view, setView] = useState<MonthView | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<ExpenseForm>(emptyForm);

  const load = async () => {
    if (!month) return;
    setLoading(true);
    try {
      const response = await axiosClient.get('/admin/expenses', { params: { month } });
      setView(response.data);
    } catch (error: any) {
      showToast(error?.response?.data?.error || 'לא ניתן לטעון את הוצאות התפעול.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load().catch(() => undefined);
  }, [month]);

  const payloadFrom = (source: ExpenseForm, id: number | null) => ({
    title: source.title.trim(),
    category: source.category,
    amount: Number(source.amount),
    isRecurring: source.isRecurring,
    isPercentageOfRevenue: source.isPercentageOfRevenue,
    month: source.isRecurring
      ? (id ? view?.expenses.find((item) => item.id === id)?.month || month : month)
      : month,
    notes: source.notes.trim(),
  });

  const validate = (source: ExpenseForm) => {
    if (!source.title.trim()) return 'יש להזין תיאור להוצאה.';
    if (!CATEGORIES.includes(source.category as (typeof CATEGORIES)[number])) return 'יש לבחור קטגוריה.';
    const amount = Number(source.amount);
    if (!Number.isFinite(amount) || amount < 0) return 'יש להזין סכום תקין.';
    if (source.isPercentageOfRevenue && amount > 100) return 'אחוז מההכנסות יכול להיות בין 0 ל-100.';
    if (!source.amount.trim()) return 'יש להזין סכום.';
    return '';
  };

  const persist = async (source: ExpenseForm, id: number | null) => {
    const problem = validate(source);
    if (problem) {
      showToast(problem);
      return;
    }
    setSaving(true);
    try {
      if (id) {
        await axiosClient.put(`/admin/expenses/${id}`, payloadFrom(source, id));
        showToast('ההוצאה עודכנה בהצלחה.');
      } else {
        await axiosClient.post('/admin/expenses', payloadFrom(source, null));
        showToast('ההוצאה נוספה בהצלחה.');
      }
      setEditingId(null);
      setForm(emptyForm());
      await load();
      await onChanged();
    } catch (error: any) {
      showToast(error?.response?.data?.error || 'לא ניתן לשמור את ההוצאה.');
    } finally {
      setSaving(false);
    }
  };

  const applyPreset = async (preset: (typeof PRESETS)[number]) => {
    const next = {
      title: preset.title,
      category: preset.category,
      amount: preset.amount,
      isRecurring: preset.isRecurring,
      isPercentageOfRevenue: preset.isPercentageOfRevenue,
      notes: preset.notes,
    };
    const duplicate = (view?.expenses || []).some(
      (item) => item.title === preset.title && item.isRecurring === preset.isRecurring && item.isPercentageOfRevenue === preset.isPercentageOfRevenue,
    );
    if (duplicate) {
      showToast('ההוצאה הזו כבר קיימת ברשימה. אפשר לערוך אותה.');
      setOpen(true);
      return;
    }
    if (!preset.immediate) {
      setEditingId(null);
      setForm(next);
      setOpen(true);
      showToast('הטופס מולא. הזינו את הסכום החודשי ושמרו.');
      return;
    }
    setEditingId(null);
    setForm(next);
    await persist(next, null);
  };

  const startEdit = (item: ExpenseItem) => {
    setEditingId(item.id);
    setForm({
      title: item.title,
      category: item.category,
      amount: String(item.amount),
      isRecurring: item.isRecurring,
      isPercentageOfRevenue: item.isPercentageOfRevenue,
      notes: item.notes || '',
    });
    setOpen(true);
  };

  const remove = async (item: ExpenseItem) => {
    const ok = await showConfirm({
      title: 'מחיקת הוצאה',
      message: `למחוק את "${item.title}"?`,
      confirmText: 'כן, מחק',
      cancelText: 'ביטול',
      isDanger: true,
    });
    if (!ok) return;
    try {
      await axiosClient.delete(`/admin/expenses/${item.id}`);
      if (editingId === item.id) {
        setEditingId(null);
        setForm(emptyForm());
      }
      showToast('ההוצאה נמחקה בהצלחה.');
      await load();
      await onChanged();
    } catch (error: any) {
      showToast(error?.response?.data?.error || 'לא ניתן למחוק את ההוצאה.');
    }
  };

  const total = view?.totalOperating || 0;
  const expenses = view?.expenses || [];
  const grouped = useMemo(() => view?.categoryTotals || [], [view]);

  return (
    <section className="bg-white rounded-3xl border border-gray-100 shadow-xs min-w-0 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="w-full min-w-0 text-right p-4 sm:p-5 flex items-start justify-between gap-3 cursor-pointer"
      >
        <span className="min-w-0">
          <span className="block text-xs sm:text-sm font-black text-gray-900 break-words">ניהול הוצאות תפעול, תשתיות והוראות קבע</span>
          <span className="block text-[11px] font-bold text-gray-500 mt-1 break-words">
            סה״כ תפעול לחודש זה: <span dir="ltr" className="inline-block">{formatIls(total)}</span>
            {loading ? ' · טוען...' : ''}
          </span>
        </span>
        <span className="shrink-0 text-[11px] font-black text-indigo-700 bg-indigo-50 rounded-xl px-2.5 py-1">
          {open ? 'סגירה' : 'פתיחה'}
        </span>
      </button>

      {open && (
        <div className="px-4 sm:px-5 pb-4 sm:pb-5 space-y-4 min-w-0 border-t border-gray-100 pt-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
            {PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                disabled={saving}
                onClick={() => applyPreset(preset)}
                className="w-full min-w-0 text-right whitespace-normal leading-snug px-3 py-2.5 rounded-2xl border border-emerald-100 bg-emerald-50 text-emerald-900 text-[11px] font-black cursor-pointer hover:bg-emerald-100 disabled:opacity-60"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <form
            className="rounded-2xl border border-gray-100 bg-gray-50/70 p-3 sm:p-4 space-y-3 min-w-0"
            onSubmit={(event) => {
              event.preventDefault();
              persist(form, editingId).catch(() => undefined);
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <p className="text-xs font-black text-gray-900">{editingId ? 'עריכת הוצאה' : 'הוספת הוצאה'}</p>
              {editingId ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(null);
                    setForm(emptyForm());
                  }}
                  className="text-[11px] font-black text-gray-600 underline cursor-pointer"
                >
                  ביטול עריכה
                </button>
              ) : null}
            </div>
            <label className="block min-w-0 text-[11px] font-black text-gray-600">
              תיאור ההוצאה
              <input
                value={form.title}
                onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
                maxLength={160}
                className="mt-1 w-full min-w-0 px-3 py-2 border border-gray-200 rounded-xl text-xs font-bold text-gray-900 bg-white"
              />
            </label>
            <label className="block min-w-0 text-[11px] font-black text-gray-600">
              קטגוריה
              <select
                value={form.category}
                onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}
                className="mt-1 w-full min-w-0 max-w-full px-3 py-2 border border-gray-200 rounded-xl text-xs font-bold text-gray-900 bg-white"
              >
                {CATEGORIES.map((category) => (
                  <option key={category} value={category}>{category}</option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setForm((current) => ({ ...current, isPercentageOfRevenue: false }))}
                className={`min-w-0 rounded-xl px-3 py-2 text-[11px] font-black cursor-pointer border ${form.isPercentageOfRevenue ? 'bg-white text-gray-600 border-gray-200' : 'bg-gray-900 text-white border-gray-900'}`}
              >
                סכום קבוע בש״ח
              </button>
              <button
                type="button"
                onClick={() => setForm((current) => ({ ...current, isPercentageOfRevenue: true }))}
                className={`min-w-0 rounded-xl px-3 py-2 text-[11px] font-black cursor-pointer border ${form.isPercentageOfRevenue ? 'bg-violet-700 text-white border-violet-700' : 'bg-white text-gray-600 border-gray-200'}`}
              >
                אחוז מההכנסות
              </button>
            </div>
            <label className="block min-w-0 text-[11px] font-black text-gray-600">
              {form.isPercentageOfRevenue ? 'אחוז מההכנסות החודשיות' : 'סכום בש״ח'}
              <input
                value={form.amount}
                onChange={(event) => setForm((current) => ({ ...current, amount: event.target.value }))}
                inputMode="decimal"
                dir="ltr"
                className="mt-1 w-full min-w-0 px-3 py-2 border border-gray-200 rounded-xl text-xs font-bold text-gray-900 bg-white text-left"
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setForm((current) => ({ ...current, isRecurring: true }))}
                className={`min-w-0 whitespace-normal leading-snug rounded-xl px-3 py-2 text-[11px] font-black cursor-pointer border ${form.isRecurring ? 'bg-sky-700 text-white border-sky-700' : 'bg-white text-gray-600 border-gray-200'}`}
              >
                הוראת קבע חודשית (אוטומטי כל חודש)
              </button>
              <button
                type="button"
                onClick={() => setForm((current) => ({ ...current, isRecurring: false }))}
                className={`min-w-0 whitespace-normal leading-snug rounded-xl px-3 py-2 text-[11px] font-black cursor-pointer border ${form.isRecurring ? 'bg-white text-gray-600 border-gray-200' : 'bg-amber-600 text-white border-amber-600'}`}
              >
                הוצאה חד-פעמית לחודש זה
              </button>
            </div>
            <label className="block min-w-0 text-[11px] font-black text-gray-600">
              הערה
              <textarea
                value={form.notes}
                onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))}
                maxLength={500}
                rows={2}
                placeholder='למשל: תשלום שנתי 80 ש"ח בחלוקה ל-12 חודשים'
                className="mt-1 w-full min-w-0 px-3 py-2 border border-gray-200 rounded-xl text-xs font-bold text-gray-900 bg-white resize-y"
              />
            </label>
            <button
              type="submit"
              disabled={saving}
              className="w-full sm:w-auto px-4 py-2.5 bg-gray-900 hover:bg-gray-800 disabled:bg-gray-300 text-white text-xs font-black rounded-xl cursor-pointer"
            >
              {saving ? 'שומר...' : editingId ? 'שמירת עריכה' : 'שמירת הוצאה'}
            </button>
          </form>

          <div className="space-y-2 min-w-0">
            <p className="text-xs font-black text-gray-900">הוצאות פעילות לחודש {month}</p>
            {expenses.length === 0 ? (
              <p className="text-[11px] font-bold text-gray-400">{loading ? 'טוען הוצאות...' : 'אין עדיין הוצאות לחודש זה.'}</p>
            ) : expenses.map((item) => (
              <article key={item.id} className="rounded-2xl border border-gray-100 p-3 min-w-0">
                <div className="flex items-start justify-between gap-3 min-w-0">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-black text-gray-900 break-words">{item.title}</p>
                    <p className="text-[11px] font-bold text-gray-500 mt-0.5 break-words">{item.category}</p>
                    <div className="flex flex-wrap gap-1 mt-2">
                      {expenseTags(item).map((tag) => (
                        <span key={tag.label} className={`px-2 py-0.5 rounded-full text-[10px] font-black ${tag.className}`}>{tag.label}</span>
                      ))}
                    </div>
                  </div>
                  <div className="shrink-0 text-left">
                    <p className="text-sm font-black text-red-600">
                      <span dir="ltr" className="inline-block">{formatIls(-item.computedAmount)}</span>
                    </p>
                    {item.isPercentageOfRevenue ? (
                      <p className="text-[10px] font-bold text-gray-500 mt-0.5">
                        <span dir="ltr" className="inline-block">{item.amount}%</span>
                      </p>
                    ) : null}
                  </div>
                </div>
                {item.notes ? <p className="text-[11px] font-bold text-gray-500 mt-2 break-words">{item.notes}</p> : null}
                <div className="flex flex-wrap gap-2 mt-3">
                  <button type="button" onClick={() => startEdit(item)} className="px-3 py-1.5 bg-slate-100 text-slate-800 rounded-xl text-[11px] font-black cursor-pointer">
                    עריכה
                  </button>
                  <button type="button" onClick={() => remove(item)} className="px-3 py-1.5 bg-red-50 text-red-700 border border-red-100 rounded-xl text-[11px] font-black cursor-pointer">
                    מחיקה
                  </button>
                </div>
              </article>
            ))}
          </div>

          {grouped.length > 0 ? (
            <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3 min-w-0">
              <p className="text-xs font-black text-gray-900 mb-2">סיכום לפי קטגוריה</p>
              <div className="space-y-1.5">
                {grouped.map((row) => (
                  <div key={row.category} className="flex items-start justify-between gap-3 min-w-0 text-[11px] font-bold">
                    <span className="min-w-0 flex-1 break-words text-gray-600">{row.category}</span>
                    <span dir="ltr" className="shrink-0 text-gray-900">{formatIls(row.total)}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      )}
    </section>
  );
};

export default OperatingExpensesPanel;
