import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarDays, ChevronLeft, ChevronRight, Clock, Phone, Scissors, User } from 'lucide-react';
import axiosClient from '../api/axiosClient';
import Navbar from '../components/layout/Navbar';
import { hebrewDayInfo, hebrewMonthHeading, loadCalendarSystem, saveCalendarSystem, CalendarSystem } from '../utils/hebrewCalendar';
import { showToast } from '../components/common/GlobalAlertModal';
import { hasAppointmentStartArrived, isLiveEntryWindow, useJerusalemClock } from '../utils/liveSlot';

const DAY_LABELS = ['יום ראשון', 'יום שני', 'יום שלישי', 'יום רביעי', 'יום חמישי', 'יום שישי', 'שבת'];
const SCHEDULE_DAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];

const isMidnightEnd = (value?: string) => {
  const time = String(value || '').trim();
  return time === '00:00' || time === '24:00' || time === '0:00';
};

const clockToMinutes = (timeStr: string, asEnd = false): number => {
  const match = String(timeStr || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return Number.NaN;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours < 0 || minutes < 0 || minutes > 59) return Number.NaN;
  if (hours === 24 && minutes === 0) return 1440;
  if (asEnd && hours === 0 && minutes === 0) return 1440;
  if (hours > 23) return Number.NaN;
  return hours * 60 + minutes;
};

const displayClock = (value?: string) => (String(value || '').trim() === '24:00' ? '00:00' : String(value || ''));

const timeInputValue = (value?: string) => displayClock(value);

const timeInputMax = (closeTime?: string) => (closeTime && !isMidnightEnd(closeTime) ? closeTime : undefined);

const validateStaffSchedule = (
  workingHours: Array<{ day: number; isOpen?: boolean; openTime?: string; closeTime?: string }>,
  breaks: Array<{ day: number; startTime?: string; endTime?: string }>,
  businessHours: Array<{ day: number; isOpen?: boolean; openTime?: string; closeTime?: string }>
): string | null => {
  for (const hours of workingHours) {
    if (!hours?.isOpen) continue;
    const dayNum = Number(hours.day);
    const businessDay = businessHours.find((item) => Number(item.day) === dayNum);
    if (!businessDay || !businessDay.isOpen) {
      return `לא ניתן להגדיר משמרת ביום ${SCHEDULE_DAY_NAMES[dayNum]} כי העסק סגור.`;
    }
    const openMin = clockToMinutes(String(hours.openTime || ''));
    const closeMin = clockToMinutes(String(hours.closeTime || ''), true);
    const bizOpen = clockToMinutes(String(businessDay.openTime || ''));
    const bizClose = clockToMinutes(String(businessDay.closeTime || ''), true);
    if (Number.isNaN(openMin) || Number.isNaN(closeMin) || Number.isNaN(bizOpen) || Number.isNaN(bizClose) || openMin < bizOpen || closeMin > bizClose) {
      return `שעות העובד ביום ${SCHEDULE_DAY_NAMES[dayNum]} (${displayClock(hours.openTime)}-${displayClock(hours.closeTime)}) חורגות משעות העסק (${displayClock(businessDay.openTime)}-${displayClock(businessDay.closeTime)}).`;
    }
    if (openMin >= closeMin) {
      return `שעת הסיום חייבת להיות מאוחרת משעת ההתחלה ביום ${SCHEDULE_DAY_NAMES[dayNum]}.`;
    }
  }

  for (const brk of breaks) {
    const dayNum = Number(brk.day);
    const staffDay = workingHours.find((item) => Number(item.day) === dayNum);
    if (!staffDay || !staffDay.isOpen) {
      return `לא ניתן להגדיר הפסקה ביום ${SCHEDULE_DAY_NAMES[dayNum]} שבו העובד אינו עובד.`;
    }
    const breakStart = clockToMinutes(String(brk.startTime || ''));
    const breakEnd = clockToMinutes(String(brk.endTime || ''), true);
    const shiftOpen = clockToMinutes(String(staffDay.openTime || ''));
    const shiftClose = clockToMinutes(String(staffDay.closeTime || ''), true);
    if (Number.isNaN(breakStart) || Number.isNaN(breakEnd) || Number.isNaN(shiftOpen) || Number.isNaN(shiftClose) || breakStart < shiftOpen || breakEnd > shiftClose || breakStart >= breakEnd) {
      return `הפסקה (${displayClock(brk.startTime)}-${displayClock(brk.endTime)}) ביום ${SCHEDULE_DAY_NAMES[dayNum]} חייבת להיות בתוך משמרת העובד (${displayClock(staffDay.openTime)}-${displayClock(staffDay.closeTime)}).`;
    }
  }
  return null;
};

const minutesToClock = (totalMinutes: number): string => {
  if (totalMinutes >= 1440) return '00:00';
  const safe = Math.max(0, Math.min(1439, Math.round(totalMinutes)));
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(safe % 60).padStart(2, '0')}`;
};

const clampStaffSchedule = (
  workingHours: Array<{ day: number; isOpen?: boolean; openTime?: string; closeTime?: string }>,
  breaks: Array<{ day: number; startTime?: string; endTime?: string }>,
  businessHours: Array<{ day: number; isOpen?: boolean; openTime?: string; closeTime?: string }>
) => {
  const nextHours = workingHours.map((hours) => {
    if (!hours?.isOpen) return { ...hours };
    const dayNum = Number(hours.day);
    const businessDay = businessHours.find((item) => Number(item.day) === dayNum);
    if (!businessDay || !businessDay.isOpen) return { ...hours, isOpen: false };
    const bizOpen = clockToMinutes(String(businessDay.openTime || ''));
    const bizClose = clockToMinutes(String(businessDay.closeTime || ''), true);
    if (Number.isNaN(bizOpen) || Number.isNaN(bizClose) || bizOpen >= bizClose) return { ...hours, isOpen: false };
    let openMin = clockToMinutes(String(hours.openTime || ''));
    let closeMin = clockToMinutes(String(hours.closeTime || ''), true);
    if (Number.isNaN(openMin)) openMin = bizOpen;
    if (Number.isNaN(closeMin)) closeMin = bizClose;
    if (openMin < bizOpen) openMin = bizOpen;
    if (closeMin > bizClose) closeMin = bizClose;
    if (openMin >= closeMin) return { ...hours, isOpen: false };
    return { ...hours, isOpen: true, openTime: minutesToClock(openMin), closeTime: minutesToClock(closeMin) };
  });

  const nextBreaks = breaks.flatMap((brk) => {
    const staffDay = nextHours.find((item) => Number(item.day) === Number(brk.day));
    if (!staffDay?.isOpen) return [];
    const shiftOpen = clockToMinutes(String(staffDay.openTime || ''));
    const shiftClose = clockToMinutes(String(staffDay.closeTime || ''), true);
    let start = clockToMinutes(String(brk.startTime || ''));
    let end = clockToMinutes(String(brk.endTime || ''), true);
    if (Number.isNaN(shiftOpen) || Number.isNaN(shiftClose) || Number.isNaN(start) || Number.isNaN(end)) return [];
    if (start < shiftOpen) start = shiftOpen;
    if (end > shiftClose) end = shiftClose;
    if (start >= end) return [];
    return [{ ...brk, startTime: minutesToClock(start), endTime: minutesToClock(end) }];
  });

  return { workingHours: nextHours, breaks: nextBreaks };
};

const toDateKey = (value: string | Date) => {
  const parsed = new Date(value);
  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
};

const todayKey = () => toDateKey(new Date());

const StaffDashboard: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [staff, setStaff] = useState<any>(null);
  const [appointments, setAppointments] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [selectedDate, setSelectedDate] = useState<string>(todayKey);
  const [visibleMonth, setVisibleMonth] = useState<string>(todayKey().slice(0, 7));
  const [calendarSystem, setCalendarSystem] = useState<CalendarSystem>(loadCalendarSystem);
  const chooseCalendarSystem = (mode: CalendarSystem) => {
    setCalendarSystem(mode);
    saveCalendarSystem(mode);
  };
  const [selectedAppointment, setSelectedAppointment] = useState<any>(null);
  const [staffHours, setStaffHours] = useState<any[]>([]);
  const [staffBreaks, setStaffBreaks] = useState<any[]>([]);
  const [savingSchedule, setSavingSchedule] = useState<boolean>(false);
  const [callingId, setCallingId] = useState<number | null>(null);
  const [accessSuspended, setAccessSuspended] = useState<boolean>(false);
  const slotNow = useJerusalemClock(15000);

  const suspendedResponse = (err: any) => err?.response?.data?.code === 'BUSINESS_SUSPENDED';

  const loadDashboard = async () => {
    try {
      setLoading(true);
      const res = await axiosClient.get('/staff/my-dashboard');
      const profile = res.data.staff;
      if (profile?.business?.subscriptionStatus === 'SUSPENDED') {
        setAccessSuspended(true);
        return;
      }
      setAccessSuspended(false);
      setStaff(profile);
      const nextAppointments = res.data.appointments || [];
      setAppointments(nextAppointments);
      setSelectedAppointment((current: any) => {
        if (!current) return null;
        return nextAppointments.find((app: any) => app.id === current.id) || null;
      });

      const bizHours = profile?.business?.workingHours || [];
      const existingStaffHours = profile?.workingHours || [];
      const seededHours = Array.from({ length: 7 }, (_, day) => {
        const bizDay = bizHours.find((hours: any) => hours.day === day);
        const staffDay = existingStaffHours.find((hours: any) => hours.day === day);
        if (!bizDay || !bizDay.isOpen) {
          return { day, isOpen: false, openTime: '09:00', closeTime: '17:00' };
        }
        return {
          day,
          isOpen: staffDay ? staffDay.isOpen : true,
          openTime: staffDay ? staffDay.openTime : bizDay.openTime,
          closeTime: staffDay ? staffDay.closeTime : bizDay.closeTime,
        };
      });
      const clamped = clampStaffSchedule(seededHours, profile?.breaks ? [...profile.breaks] : [], bizHours);
      setStaffHours(clamped.workingHours);
      setStaffBreaks(clamped.breaks);
    } catch (err: any) {
      if (suspendedResponse(err)) {
        setAccessSuspended(true);
        return;
      }
      showToast(err.response?.data?.error || 'שגיאה בטעינת יומן העובד.');
    } finally {
      setLoading(false);
    }
  };

  const refreshAppointmentsQuietly = async () => {
    try {
      const res = await axiosClient.get('/staff/my-dashboard');
      const nextAppointments = res.data.appointments || [];
      setAppointments(nextAppointments);
      setSelectedAppointment((current: any) => {
        if (!current) return null;
        return nextAppointments.find((app: any) => app.id === current.id) || current;
      });
      if (res.data.staff?.business?.subscriptionStatus === 'SUSPENDED') {
        setAccessSuspended(true);
        return;
      }
      if (res.data.staff?.business) {
        setStaff((current: any) => current ? { ...current, business: { ...current.business, ...res.data.staff.business } } : current);
      }
    } catch (err: any) {
      if (suspendedResponse(err)) setAccessSuspended(true);
    }
  };

  const changeAppointmentStatus = async (app: any, status: 'IN_PROGRESS' | 'COMPLETED' | 'NO_SHOW') => {
    const previousApp = app;
    const optimisticNext = {
      ...app,
      status: status === 'COMPLETED' ? 'PAID' : status === 'IN_PROGRESS' ? 'CONFIRMED' : status,
      calledAt: status === 'NO_SHOW' ? null : app.calledAt || new Date().toISOString(),
      ...(status === 'NO_SHOW' ? { isUnpaid: false } : {}),
    };
    setAppointments((prev) => prev.map((item) => item.id === app.id ? optimisticNext : item));
    setSelectedAppointment((current: any) => current?.id === app.id ? optimisticNext : current);
    try {
      const res = await axiosClient.patch(`/staff/appointments/${app.id}/status`, { status });
      const updated = res.data?.appointment || { status: optimisticNext.status };
      const next = {
        ...optimisticNext,
        ...updated,
        calledAt: status === 'NO_SHOW' ? null : updated.calledAt || optimisticNext.calledAt,
      };
      setAppointments((prev) => prev.map((item) => item.id === app.id ? { ...item, ...next } : item));
      setSelectedAppointment((current: any) => current?.id === app.id ? { ...current, ...next } : current);
      showToast(status === 'NO_SHOW' ? 'התור סומן כאי-הגעה.' : status === 'COMPLETED' ? 'הטיפול הושלם.' : 'התור בטיפול.');
    } catch (err: any) {
      setAppointments((prev) => prev.map((item) => item.id === app.id ? previousApp : item));
      setSelectedAppointment((current: any) => current?.id === app.id ? previousApp : current);
      showToast(err.response?.data?.error || 'לא הצלחנו לעדכן את סטטוס התור.');
    }
  };

  const callStaffClient = async (app: any) => {
    try {
      setCallingId(app.id);
      const res = await axiosClient.put(`/appointments/${app.id}/call`);
      const updated = res.data?.appointment || {};
      setAppointments((prev) => prev.map((item) => item.id === app.id ? { ...item, ...updated } : item));
      setSelectedAppointment((current: any) => current?.id === app.id ? { ...current, ...updated } : current);
      showToast('הלקוח נקרא לעמדת השירות.');
    } catch (err: any) {
      showToast(err.response?.data?.error || 'לא הצלחנו לקרוא ללקוח.');
    } finally {
      setCallingId(null);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  useEffect(() => {
    const view = searchParams.get('view');
    const sync = searchParams.get('googleSync');
    if (sync === 'success') {
      showToast('יומן Google חובר בהצלחה.');
    } else if (sync === 'error') {
      showToast('חיבור יומן Google נכשל.');
    }
    if (view === 'history') {
      navigate('/staff-history', { replace: true });
    } else if (view === 'settings') {
      navigate('/staff-profile', { replace: true });
    }
  }, [searchParams, navigate]);

  // בדיקת השעיית העסק מנוהלת באופן מרכזי ב-ProtectedRoute (מונע polling כפול לאותו Endpoint)

  useEffect(() => {
    if (accessSuspended || (!staff?.business?.hasWaitingRoomAddon && !staff?.business?.hasKioskAddon)) return;
    const timerId = window.setInterval(() => {
      refreshAppointmentsQuietly();
    }, 3000);
    return () => window.clearInterval(timerId);
  }, [staff?.business?.hasWaitingRoomAddon, staff?.business?.hasKioskAddon, accessSuspended]);

  const handleSaveSchedule = async () => {
    const openDays = new Set(staffHours.filter((hours) => hours.isOpen).map((hours) => hours.day));
    const breaksToSave = staffBreaks.filter((brk) => openDays.has(Number(brk.day)));
    const scheduleError = validateStaffSchedule(staffHours, breaksToSave, staff?.business?.workingHours || []);
    if (scheduleError) {
      showToast(scheduleError);
      return;
    }
    try {
      setSavingSchedule(true);
      await axiosClient.put('/staff/my-schedule', {
        workingHours: staffHours,
        breaks: breaksToSave,
      });
      showToast('המשמרות וההפסקות נשמרו וסונכרנו ליומן הלקוחות.');
      await loadDashboard();
    } catch (err: any) {
      showToast(err.response?.data?.error || 'נכשלנו בשמירת המשמרות.');
    } finally {
      setSavingSchedule(false);
    }
  };

  const countsByDate = useMemo(() => {
    const counts = new Map<string, number>();
    appointments.forEach((app) => {
      const key = toDateKey(app.date);
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    return counts;
  }, [appointments]);

  const dayAppointments = appointments
    .filter((app) => toDateKey(app.date) === selectedDate)
    .sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)));

  const [year, month] = visibleMonth.split('-').map(Number);
  const firstDayIndex = new Date(year, month - 1, 1).getDay();
  const daysInMonth = new Date(year, month, 0).getDate();
  const monthLabel = calendarSystem === 'hebrew'
    ? hebrewMonthHeading(year, month)
    : new Date(year, month - 1, 1).toLocaleDateString('he-IL', { month: 'long', year: 'numeric' });

  const shiftMonth = (delta: number) => {
    const next = new Date(year, month - 1 + delta, 1);
    setVisibleMonth(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`);
  };

  if (!loading && accessSuspended) {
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

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans" dir="rtl">
      <Navbar />

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        {loading ? (
          <div className="bg-white p-12 rounded-3xl border border-slate-100 text-center text-sm font-black text-slate-500">
            טוען את היומן האישי שלך...
          </div>
        ) : !staff ? (
          <div className="bg-white p-12 rounded-3xl border border-red-100 text-center text-sm font-black text-red-600">
            פרופיל איש הצוות לא נמצא. פנה לבעל העסק.
          </div>
        ) : (
          <>
            <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-xs flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div className="flex items-start sm:items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white font-black text-lg flex items-center justify-center shadow-sm shrink-0">
                  {staff.name ? staff.name.charAt(0).toUpperCase() : 'צ'}
                </div>
                <div>
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-blue-50 text-blue-700 border border-blue-100 text-sm font-black rounded-full">
                    אזור איש צוות • {staff.business?.name}
                  </span>
                  <h1 className="text-2xl sm:text-3xl font-black text-slate-900 mt-1.5">שלום, {staff.name}</h1>
                  <p className="text-base text-slate-600 mt-1">
                    היומן מציג רק את התורים, פרטי הלקוחות והמשמרות שלך.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 sm:gap-3 shrink-0">
                <div className="rounded-2xl bg-blue-50/70 border border-blue-100 px-4 py-3 text-center">
                  <span className="block text-sm font-bold text-blue-700">תורים היום</span>
                  <span className="block text-2xl font-black text-blue-900 tabular-nums mt-0.5">
                    {countsByDate.get(todayKey()) || 0}
                  </span>
                </div>
                <div className="rounded-2xl bg-slate-50 border border-slate-200/70 px-4 py-3 text-center">
                  <span className="block text-sm font-bold text-slate-600">ליום שנבחר</span>
                  <span className="block text-2xl font-black text-slate-900 tabular-nums mt-0.5">
                    {dayAppointments.length}
                  </span>
                </div>
                <div className="rounded-2xl bg-emerald-50/70 border border-emerald-100 px-4 py-3 text-center">
                  <span className="block text-sm font-bold text-emerald-700">ימי משמרת</span>
                  <span className="block text-2xl font-black text-emerald-900 tabular-nums mt-0.5">
                    {staffHours.filter((h) => h.isOpen).length}
                  </span>
                </div>
              </div>
            </div>

            <section className="bg-white p-6 rounded-3xl border border-slate-100 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                    <CalendarDays className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <h2 className="text-lg font-black text-slate-900">היומן שלי</h2>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
                  <div className="bg-slate-100 p-1 rounded-xl flex items-center gap-1 text-sm">
                    <button
                      type="button"
                      onClick={() => chooseCalendarSystem('gregorian')}
                      className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${calendarSystem === 'gregorian' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-200/70'}`}
                    >
                      לוח לועזי
                    </button>
                    <button
                      type="button"
                      onClick={() => chooseCalendarSystem('hebrew')}
                      className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${calendarSystem === 'hebrew' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-200/70'}`}
                    >
                      לוח עברי
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const today = todayKey();
                      setSelectedDate(today);
                      setVisibleMonth(today.slice(0, 7));
                      setSelectedAppointment(null);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-100 cursor-pointer transition-colors"
                  >
                    היום
                  </button>
                  <div className="inline-flex items-center gap-1 bg-slate-50 border border-slate-200/80 rounded-xl p-1">
                    <button
                      type="button"
                      onClick={() => shiftMonth(-1)}
                      aria-label="חודש קודם"
                      className="inline-flex items-center gap-0.5 px-2.5 py-1 rounded-lg hover:bg-white text-slate-700 cursor-pointer transition-colors"
                    >
                      <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                      הקודם
                    </button>
                    <span className="px-2 text-slate-900 min-w-[7rem] text-center">{monthLabel}</span>
                    <button
                      type="button"
                      onClick={() => shiftMonth(1)}
                      aria-label="חודש הבא"
                      className="inline-flex items-center gap-0.5 px-2.5 py-1 rounded-lg hover:bg-white text-slate-700 cursor-pointer transition-colors"
                    >
                      הבא
                      <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-7 gap-2 text-center text-[11px] font-black text-slate-400">
                {['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'].map((label) => <div key={label} className="py-1">{label}</div>)}
              </div>
              <div className="grid grid-cols-7 gap-2">
                {Array.from({ length: firstDayIndex }).map((_, index) => (
                  <div key={`empty-${index}`} className="h-16 rounded-xl bg-slate-50/60" />
                ))}
                {Array.from({ length: daysInMonth }).map((_, index) => {
                  const day = index + 1;
                  const key = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                  const count = countsByDate.get(key) || 0;
                  const selected = key === selectedDate;
                  const isToday = key === todayKey();
                  const heb = calendarSystem === 'hebrew' ? hebrewDayInfo(key) : null;
                  return (
                    <button
                      key={key}
                      type="button"
                      data-date={key}
                      onClick={() => {
                        setSelectedDate(key);
                        setSelectedAppointment(null);
                      }}
                      className={`${heb ? 'min-h-[4.4rem]' : 'h-16'} p-2 rounded-xl border text-right flex flex-col justify-between cursor-pointer transition-all ${selected
                        ? 'border-blue-600 bg-blue-50/90 shadow-xs ring-2 ring-blue-500/20'
                        : heb?.holiday
                          ? 'border-red-100 bg-red-50/40 hover:border-red-200'
                          : count > 0
                            ? 'border-indigo-100 bg-indigo-50/30 hover:border-blue-300'
                            : 'border-slate-100 bg-white hover:bg-slate-50 hover:border-slate-200'
                        } ${isToday && !selected ? 'ring-1 ring-blue-400/60' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className={`${heb ? 'text-[10px] leading-tight' : 'text-xs'} font-black ${selected ? 'text-blue-700' : 'text-slate-800'}`}>{heb ? heb.dateLabel : day}</span>
                        {isToday && <span className="w-1.5 h-1.5 rounded-full bg-blue-600 shrink-0" aria-hidden="true" />}
                      </div>
                      {heb?.holiday && <span className="text-[8px] font-black text-red-600 leading-tight">{heb.holiday}</span>}
                      {count > 0 && (
                        <span className={`self-end px-1.5 py-0.5 rounded-md text-[9px] font-black ${selected ? 'bg-blue-600 text-white' : 'bg-blue-100/80 text-blue-700'}`}>
                          {count} תורים
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-7 bg-white p-6 rounded-3xl border border-slate-100 shadow-xs space-y-4">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <h2 className="text-base font-black text-slate-900">
                    תורים ל-{calendarSystem === 'hebrew' ? `${hebrewDayInfo(selectedDate).dateLabel}${hebrewDayInfo(selectedDate).holiday ? ` · ${hebrewDayInfo(selectedDate).holiday}` : ''}` : selectedDate.split('-').reverse().join('/')}
                  </h2>
                  <span className="px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 text-[11px] font-black tabular-nums">
                    {dayAppointments.length} תורים
                  </span>
                </div>
                {dayAppointments.length === 0 ? (
                  <div className="py-12 px-4 text-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 space-y-2">
                    <CalendarDays className="w-7 h-7 text-slate-300 mx-auto" aria-hidden="true" />
                    <p className="text-xs font-bold text-slate-400">אין תורים משויכים אליך בתאריך שנבחר.</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {dayAppointments.map((app) => {
                      const isCanceled = app.status === 'CANCELED';
                      const isNoShow = app.status === 'NO_SHOW';
                      const isCompleted = app.status === 'COMPLETED' || app.status === 'PAID';
                      const isLiveNow = isLiveEntryWindow(app, slotNow);
                      const showTicket = Boolean((staff?.business?.hasWaitingRoomAddon || staff?.business?.hasKioskAddon) && app.queueTicketNumber);
                      return (
                        <div
                          key={app.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => setSelectedAppointment(app)}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter') setSelectedAppointment(app);
                          }}
                          className={`w-full text-right p-4 rounded-2xl border cursor-pointer transition-all ${isLiveNow ? 'border-emerald-400 bg-emerald-50 ring-2 ring-emerald-300 shadow-md shadow-emerald-100' : selectedAppointment?.id === app.id ? 'border-blue-500 bg-blue-50/60 shadow-xs' : isCanceled ? 'border-red-100 bg-red-50/40' : 'border-slate-200/80 bg-white hover:border-blue-200 hover:bg-slate-50/60'}`}
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2.5 py-1 bg-blue-600 text-white text-xs font-black rounded-lg tabular-nums">{displayClock(app.startTime)} - {displayClock(app.endTime)}</span>
                            <span className="text-sm font-black text-slate-900">{app.client?.name || app.walkInName || 'לקוח/ה'}</span>
                            {isLiveNow && <span className="px-2 py-0.5 text-[10px] font-black rounded-full bg-emerald-500 text-white animate-pulse">הגיע זמן התור כעת!</span>}
                            {app.calledAt && !isCompleted && !isNoShow && !isCanceled && <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-[10px] font-black text-emerald-700">בטיפול כעת</span>}
                            {showTicket && <span className="px-2 py-0.5 text-[10px] font-black rounded-full bg-slate-900 text-white">מס׳ {app.queueTicketNumber}</span>}
                          </div>
                          <p className="text-xs text-slate-600 font-bold mt-2">{app.service?.name} • {app.client?.phone || (app.isWalkIn ? 'אורח מהעמדה' : 'ללא טלפון')}</p>
                          <div className="flex flex-wrap items-center gap-2 mt-2">
                            {isCompleted && !app.isUnpaid && <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-[11px] font-black text-emerald-700">הטיפול הושלם</span>}
                            {app.isUnpaid && <span className="px-2 py-0.5 rounded-md bg-amber-50 text-[11px] font-black text-amber-700">לא שילם</span>}
                            {isCanceled && <span className="px-2 py-0.5 rounded-md bg-red-50 text-[11px] font-black text-red-600">בוטל</span>}
                            {isNoShow && <span className="px-2 py-0.5 rounded-md bg-red-50 text-[11px] font-black text-red-600">לא הגיע</span>}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 mt-3">
                            {!isCanceled && !isNoShow && (
                              <button
                                type="button"
                                aria-pressed={Boolean(app.isUnpaid)}
                                onClick={async (event) => {
                                  event.stopPropagation();
                                  const previousApp = app;
                                  const optimisticUnpaid = !app.isUnpaid;
                                  setAppointments((prev) => prev.map((item) => item.id === app.id ? { ...item, isUnpaid: optimisticUnpaid } : item));
                                  setSelectedAppointment((current: any) => current?.id === app.id ? { ...current, isUnpaid: optimisticUnpaid } : current);
                                  try {
                                    const res = await axiosClient.patch(`/staff/appointments/${app.id}/unpaid`, { isUnpaid: optimisticUnpaid });
                                    const nextUnpaid = Boolean(res.data?.appointment?.isUnpaid);
                                    setAppointments((prev) => prev.map((item) => item.id === app.id ? { ...item, ...(res.data?.appointment || {}), isUnpaid: nextUnpaid } : item));
                                    setSelectedAppointment((current: any) => current?.id === app.id ? { ...current, ...(res.data?.appointment || {}), isUnpaid: nextUnpaid } : current);
                                    showToast(nextUnpaid ? 'התור סומן כלא שולם.' : 'סימון לא שילם הוסר.');
                                  } catch (err: any) {
                                    setAppointments((prev) => prev.map((item) => item.id === app.id ? previousApp : item));
                                    setSelectedAppointment((current: any) => current?.id === app.id ? previousApp : current);
                                    showToast(err.response?.data?.error || 'אין הרשאה לעדכן את התור.');
                                  }
                                }}
                                className={`px-3 py-1.5 text-[11px] font-black rounded-xl cursor-pointer border transition-colors ${app.isUnpaid ? 'bg-amber-500 text-white border-amber-500' : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'}`}
                              >
                                לא שילם
                              </button>
                            )}
                            {staff?.business?.hasWaitingRoomAddon && !isCanceled && !isCompleted && (() => {
                              const canCall = hasAppointmentStartArrived(app, slotNow);
                              return (
                              <button
                                type="button"
                                disabled={!canCall || callingId === app.id}
                                title={canCall ? undefined : 'הקריאה מתבצעת אוטומטית בשעת התור'}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  if (!canCall) return;
                                  callStaffClient(app);
                                }}
                                className={`px-3 py-1.5 text-white text-[11px] font-black rounded-xl disabled:opacity-60 transition-colors ${canCall ? 'bg-emerald-600 hover:bg-emerald-700 cursor-pointer' : 'bg-slate-300 cursor-not-allowed'}`}
                              >
                                {callingId === app.id ? 'קורא...' : !canCall ? 'ממתין לשעת התור' : app.calledAt ? 'קרא שוב' : 'קרא ללקוח'}
                              </button>
                              );
                            })()}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 lg:sticky lg:top-20 bg-white p-6 rounded-3xl border border-slate-100 shadow-xs space-y-4">
                <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
                  <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center">
                    <User className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <h2 className="text-base font-black text-slate-900">פרטי לקוח</h2>
                </div>
                {!selectedAppointment ? (
                  <div className="py-10 px-4 text-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 space-y-2">
                    <User className="w-7 h-7 text-slate-300 mx-auto" aria-hidden="true" />
                    <p className="text-xs font-bold text-slate-400">בחרו תור מהרשימה כדי לצפות בפרטי הלקוח ולעדכן סטטוס.</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-center gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-100">
                      <div className="w-10 h-10 rounded-xl bg-blue-100 text-blue-700 font-black text-sm flex items-center justify-center shrink-0">
                        {(selectedAppointment.client?.name || selectedAppointment.walkInName || 'ל').charAt(0)}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-black text-slate-900 truncate">{selectedAppointment.client?.name || selectedAppointment.walkInName || 'לקוח/ה'}</p>
                        <p className="text-[11px] font-bold text-slate-500">פרטי התור שנבחר</p>
                      </div>
                    </div>

                    <div className="space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50/70 border border-slate-100">
                        <span className="inline-flex items-center gap-1.5 font-bold text-slate-500">
                          <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                          טלפון
                        </span>
                        {selectedAppointment.client?.phone ? (
                          <a href={`tel:${selectedAppointment.client.phone}`} className="font-black text-blue-700 hover:underline" dir="ltr">
                            {selectedAppointment.client.phone}
                          </a>
                        ) : (
                          <span className="font-bold text-slate-400">לא הוזן</span>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50/70 border border-slate-100">
                        <span className="inline-flex items-center gap-1.5 font-bold text-slate-500">
                          <Scissors className="w-3.5 h-3.5" aria-hidden="true" />
                          טיפול
                        </span>
                        <span className="font-black text-slate-800">{selectedAppointment.service?.name} ({selectedAppointment.service?.durationMinutes} דק׳)</span>
                      </div>

                      <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50/70 border border-slate-100">
                        <span className="inline-flex items-center gap-1.5 font-bold text-slate-500">
                          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                          שעה
                        </span>
                        <span className="font-black text-slate-800 tabular-nums">{displayClock(selectedAppointment.startTime)} - {displayClock(selectedAppointment.endTime)}</span>
                      </div>

                      {selectedAppointment.clientPackage && (
                        <div className="p-2.5 rounded-xl bg-indigo-50 border border-indigo-100 text-xs font-black text-indigo-700">
                          כרטיסייה: {selectedAppointment.clientPackage.title}
                        </div>
                      )}
                    </div>

                    {selectedAppointment.status !== 'CANCELED' && selectedAppointment.status !== 'COMPLETED' && selectedAppointment.status !== 'PAID' && selectedAppointment.status !== 'NO_SHOW' && (
                      <div className="pt-3 border-t border-slate-100 grid grid-cols-3 gap-2">
                        <button
                          type="button"
                          onClick={() => changeAppointmentStatus(selectedAppointment, 'IN_PROGRESS')}
                          className="px-2.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-black rounded-xl cursor-pointer transition-colors"
                        >
                          בטיפול
                        </button>
                        <button
                          type="button"
                          onClick={() => changeAppointmentStatus(selectedAppointment, 'COMPLETED')}
                          className="px-2.5 py-2.5 bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-black rounded-xl cursor-pointer transition-colors"
                        >
                          סיום טיפול
                        </button>
                        <button
                          type="button"
                          onClick={() => changeAppointmentStatus(selectedAppointment, 'NO_SHOW')}
                          className="px-2.5 py-2.5 bg-red-600 hover:bg-red-700 text-white text-[11px] font-black rounded-xl cursor-pointer transition-colors"
                        >
                          אי-הגעה
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>

            <section className="bg-white p-6 rounded-3xl border border-slate-100 shadow-xs space-y-4">
              <div className="pb-3 border-b border-slate-100">
                <h2 className="text-base font-black text-slate-900">המשמרות וההפסקות שלי</h2>
                <p className="text-xs text-slate-500 mt-0.5">השעות מוגבלות לשעות הפתיחה של העסק. שמירה מעדכנת מיד את המשבצות ללקוחות.</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {DAY_LABELS.map((label, dayIdx) => {
                  const bizDay = staff?.business?.workingHours?.find((hours: any) => hours.day === dayIdx);
                  const currentDay = staffHours.find((hours) => hours.day === dayIdx) || { day: dayIdx, isOpen: false, openTime: '09:00', closeTime: '17:00' };
                  const dayBreaks = staffBreaks.map((brk, index) => ({ ...brk, originalIdx: index })).filter((brk) => Number(brk.day) === dayIdx);
                  const businessOpen = Boolean(bizDay?.isOpen);
                  return (
                    <div key={label} className={`p-3.5 rounded-2xl border text-xs ${businessOpen ? 'bg-slate-50/70 border-slate-200/80' : 'bg-slate-100/80 border-slate-200/60 opacity-70'}`}>
                      <div className="flex items-center justify-between">
                        <span className="font-black text-slate-800">{label}</span>
                        {!businessOpen ? (
                          <span className="px-2.5 py-0.5 rounded-full bg-red-50 text-[10px] font-bold text-red-500">העסק סגור</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setStaffHours((prev) => prev.map((hours) => hours.day === dayIdx ? { ...hours, isOpen: !hours.isOpen } : hours));
                              if (currentDay.isOpen) {
                                setStaffBreaks((prev) => prev.filter((brk) => Number(brk.day) !== dayIdx));
                              }
                            }}
                            className={`px-3 py-1 rounded-full text-[10px] font-black cursor-pointer transition-colors ${currentDay.isOpen ? 'bg-emerald-500 text-white' : 'bg-slate-200 text-slate-600'}`}
                          >
                            {currentDay.isOpen ? 'במשמרת' : 'חופש'}
                          </button>
                        )}
                      </div>
                      {businessOpen && currentDay.isOpen && (
                        <div className="mt-2.5 pt-2.5 border-t border-slate-200/60 space-y-2">
                          <p className="text-[10px] text-slate-400">טווח מותר: {displayClock(bizDay.openTime)} - {displayClock(bizDay.closeTime)}</p>
                          <div className="grid grid-cols-2 gap-2">
                            <input type="time" value={timeInputValue(currentDay.openTime)} min={bizDay.openTime} max={timeInputMax(bizDay.closeTime)} onChange={(e) => setStaffHours((prev) => prev.map((hours) => hours.day === dayIdx ? { ...hours, openTime: e.target.value } : hours))} className="border border-slate-200 rounded-xl px-2 py-1.5 text-center bg-white font-bold" />
                            <input type="time" value={timeInputValue(currentDay.closeTime)} min={isMidnightEnd(bizDay.closeTime) ? undefined : bizDay.openTime} max={timeInputMax(bizDay.closeTime)} onChange={(e) => setStaffHours((prev) => prev.map((hours) => hours.day === dayIdx ? { ...hours, closeTime: e.target.value } : hours))} className="border border-slate-200 rounded-xl px-2 py-1.5 text-center bg-white font-bold" />
                          </div>
                          <div className="flex items-center justify-between pt-1">
                            <span className="text-[10px] font-bold text-slate-500">הפסקות ({dayBreaks.length})</span>
                            <button type="button" onClick={() => setStaffBreaks((prev) => [...prev, { day: dayIdx, startTime: '13:00', endTime: '13:30' }])} className="text-[10px] font-black text-blue-600 hover:underline cursor-pointer">+ הוסף הפסקה</button>
                          </div>
                          {dayBreaks.map((brk) => (
                            <div key={brk.originalIdx} className="flex items-center gap-2 bg-white p-1.5 rounded-xl border border-slate-200">
                              <input type="time" value={timeInputValue(brk.startTime)} min={currentDay.openTime} max={timeInputMax(currentDay.closeTime)} onChange={(e) => setStaffBreaks((prev) => prev.map((item, index) => index === brk.originalIdx ? { ...item, startTime: e.target.value } : item))} className="border border-slate-200 rounded-lg px-1.5 py-0.5 text-center text-[11px] font-bold" />
                              <span className="text-[10px] text-slate-400">עד</span>
                              <input type="time" value={timeInputValue(brk.endTime)} min={isMidnightEnd(currentDay.closeTime) ? undefined : currentDay.openTime} max={timeInputMax(currentDay.closeTime)} onChange={(e) => setStaffBreaks((prev) => prev.map((item, index) => index === brk.originalIdx ? { ...item, endTime: e.target.value } : item))} className="border border-slate-200 rounded-lg px-1.5 py-0.5 text-center text-[11px] font-bold" />
                              <button type="button" onClick={() => setStaffBreaks((prev) => prev.filter((_, index) => index !== brk.originalIdx))} className="mr-auto text-red-500 hover:text-red-700 font-black cursor-pointer px-1">✕</button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="pt-2 flex justify-end">
                <button type="button" disabled={savingSchedule} onClick={handleSaveSchedule} className="w-full sm:w-auto px-8 py-3 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-xs font-black rounded-xl shadow-xs cursor-pointer transition-colors">
                  {savingSchedule ? 'שומר...' : 'שמור משמרות והפסקות'}
                </button>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
};

export default StaffDashboard;
