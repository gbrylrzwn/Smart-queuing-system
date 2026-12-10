import prisma from '../Config/db';
import { jerusalemMonthKey, paymentMonthKey } from './subscriptionCycle';

export const EXPENSE_CATEGORIES = [
  'תשתיות ענן ואחסון (Vercel / Render)',
  'מסד נתונים וגיבויים (Neon / PostgreSQL)',
  'תקשורת והודעות (SMS / WhatsApp API)',
  'דומיין, SSL ואימייל עסקי',
  'עמלות סליקה והנהלת חשבונות',
  'שיווק, פרסום ורכישת לקוחות',
  'כלי פיתוח, AI וניטור',
  'תמיכה, שירות לקוחות והוצאות כלליות',
] as const;

export type ExpenseRecord = {
  id: number;
  title: string;
  category: string;
  amount: number;
  isRecurring: boolean;
  isPercentageOfRevenue: boolean;
  month: string;
  notes: string | null;
  createdAt: Date;
};

export type ExpenseInput = {
  title: string;
  category: string;
  amount: number;
  isRecurring: boolean;
  isPercentageOfRevenue: boolean;
  month: string;
  notes: string | null;
};

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

export const currentExpenseMonth = () => jerusalemMonthKey(new Date());

export const normalizeMonth = (value: unknown, fallback?: string) => {
  const raw = String(value ?? fallback ?? '').trim();
  return MONTH_PATTERN.test(raw) ? raw : null;
};

export const parseExpenseBody = (
  body: Record<string, unknown> | null | undefined,
  fallbackMonth: string,
): { data?: ExpenseInput; error?: string } => {
  const title = String(body?.title || '').trim();
  if (!title || title.length > 160) {
    return { error: 'יש להזין תיאור הוצאה (עד 160 תווים).' };
  }

  const category = String(body?.category || '').trim();
  if (!EXPENSE_CATEGORIES.includes(category as (typeof EXPENSE_CATEGORIES)[number])) {
    return { error: 'יש לבחור קטגוריה מהרשימה.' };
  }

  const amount = Number(body?.amount);
  const isPercentageOfRevenue = Boolean(body?.isPercentageOfRevenue);
  if (!Number.isFinite(amount) || amount < 0) {
    return { error: 'יש להזין סכום תקין.' };
  }
  if (isPercentageOfRevenue && amount > 100) {
    return { error: 'אחוז מההכנסות יכול להיות בין 0 ל-100.' };
  }
  if (!isPercentageOfRevenue && amount > 10000000) {
    return { error: 'הסכום גבוה מדי.' };
  }

  const month = normalizeMonth(body?.month, fallbackMonth);
  if (!month) {
    return { error: 'חודש לא תקין. יש להשתמש בפורמט YYYY-MM.' };
  }

  const notesRaw = body?.notes == null ? '' : String(body.notes).trim();
  if (notesRaw.length > 500) {
    return { error: 'ההערה ארוכה מדי (עד 500 תווים).' };
  }

  return {
    data: {
      title,
      category,
      amount: Number(amount.toFixed(2)),
      isRecurring: Boolean(body?.isRecurring),
      isPercentageOfRevenue,
      month,
      notes: notesRaw || null,
    },
  };
};

export const expenseAppliesToMonth = (
  expense: { month: string; isRecurring: boolean },
  month: string,
) => (expense.isRecurring ? expense.month <= month : expense.month === month);

export const computedExpenseAmount = (
  expense: { amount: number; isPercentageOfRevenue: boolean },
  revenue: number,
) => {
  const amount = Number(expense.amount || 0);
  const value = expense.isPercentageOfRevenue ? (Number(revenue || 0) * amount) / 100 : amount;
  return Number(value.toFixed(2));
};

export const operatingCostForMonth = (
  expenses: Array<{ month: string; isRecurring: boolean; isPercentageOfRevenue: boolean; amount: number }>,
  month: string,
  revenue: number,
) => {
  const total = expenses.reduce((sum, expense) => {
    if (!expenseAppliesToMonth(expense, month)) return sum;
    return sum + computedExpenseAmount(expense, revenue);
  }, 0);
  return Number(total.toFixed(2));
};

export const revenueForMonth = async (month: string) => {
  const [yearText, monthText] = month.split('-');
  const year = Number(yearText);
  const monthIndex = Number(monthText) - 1;
  const start = new Date(Date.UTC(year, monthIndex, 1));
  start.setUTCDate(start.getUTCDate() - 2);
  const end = new Date(Date.UTC(year, monthIndex + 1, 1));
  end.setUTCDate(end.getUTCDate() + 2);

  const payments = await prisma.platformPayment.findMany({
    where: {
      status: 'PAID',
      OR: [{ billingMonth: month }, { createdAt: { gte: start, lt: end } }],
    },
    select: { amount: true, billingMonth: true, createdAt: true },
  });

  const total = payments.reduce((sum, payment) => {
    if (paymentMonthKey(payment) !== month) return sum;
    return sum + Number(payment.amount || 0);
  }, 0);
  return Number(total.toFixed(2));
};

const presentExpense = (expense: ExpenseRecord, month: string, revenue: number) => ({
  id: expense.id,
  title: expense.title,
  category: expense.category,
  amount: Number(expense.amount || 0),
  isRecurring: expense.isRecurring,
  isPercentageOfRevenue: expense.isPercentageOfRevenue,
  month: expense.month,
  notes: expense.notes,
  createdAt: expense.createdAt,
  computedAmount: computedExpenseAmount(expense, revenue),
  activeMonth: month,
});

export const buildExpenseMonthView = async (month: string) => {
  const [expenses, monthRevenue] = await Promise.all([
    prisma.systemExpense.findMany({ orderBy: [{ isRecurring: 'desc' }, { createdAt: 'desc' }] }),
    revenueForMonth(month),
  ]);

  const active = expenses.filter((expense) => expenseAppliesToMonth(expense, month));
  const items = active.map((expense) => presentExpense(expense, month, monthRevenue));
  const categoryTotals = EXPENSE_CATEGORIES
    .map((category) => ({
      category,
      total: Number(
        items
          .filter((item) => item.category === category)
          .reduce((sum, item) => sum + item.computedAmount, 0)
          .toFixed(2),
      ),
      count: items.filter((item) => item.category === category).length,
    }))
    .filter((row) => row.count > 0);

  return {
    month,
    monthRevenue,
    expenses: items,
    categoryTotals,
    totalOperating: Number(items.reduce((sum, item) => sum + item.computedAmount, 0).toFixed(2)),
    categories: EXPENSE_CATEGORIES,
  };
};
