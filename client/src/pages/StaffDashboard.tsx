import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import Navbar from '../components/layout/Navbar';
import { registerBiometricPasskey, getBiometricCapability, BiometricCapability } from '../utils/passkeyHelper';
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
  const [historyRows, setHistoryRows] = useState<any[]>([]);
  const [historySummary, setHistorySummary] = useState<any>(null);
  const [googleConnected, setGoogleConnected] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [biometricCap, setBiometricCap] = useState<BiometricCapability>({ supported: false, label: '' });
  const [biometricBusy, setBiometricBusy] = useState(false);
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
      setGoogleConnected(Boolean(profile?.googleConnected));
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
    getBiometricCapability().then(setBiometricCap).catch(() => undefined);
    axiosClient.get('/staff/my-history').then((res) => {
      setHistoryRows(res.data?.appointments || []);
      setHistorySummary(res.data?.monthlySummary || null);
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    const view = searchParams.get('view');
    const sync = searchParams.get('googleSync');
    if (sync === 'success') {
      setGoogleConnected(true);
      showToast('יומן Google חובר בהצלחה.');
    } else if (sync === 'error') {
      showToast('חיבור יומן Google נכשל.');
    }
    if (view === 'history' || view === 'settings') {
      window.setTimeout(() => {
        document.getElementById(view === 'history' ? 'staff-history' : 'staff-settings')?.scrollIntoView({ behavior: 'smooth' });
      }, 250);
    }
  }, [searchParams, loading]);

  const connectGoogle = async () => {
    try {
      const res = await axiosClient.get('/google-calendar/auth-url');
      if (res.data?.isConnected) setGoogleConnected(true);
      if (res.data?.url) window.location.href = res.data.url;
    } catch {
      showToast('שגיאה בפתיחת חלון ההתחברות ליומן Google.');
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

  useEffect(() => {
    if (accessSuspended) return;
    const timerId = window.setInterval(() => {
      axiosClient.get('/staff/my-dashboard?access=1').catch((err: any) => {
        if (err?.response?.data?.code === 'BUSINESS_SUSPENDED') setAccessSuspended(true);
      });
    }, 15000);
    return () => window.clearInterval(timerId);
  }, [accessSuspended]);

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
            <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-xs">
              <span className="inline-block px-3 py-1 bg-indigo-50 text-indigo-700 text-[11px] font-black rounded-full">
                אזור איש צוות • {staff.business?.name}
              </span>
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 mt-2">שלום, {staff.name}</h1>
              <p className="text-xs text-slate-500 mt-0.5">
                היומן מציג רק את התורים, פרטי הלקוחות והמשמרות שלך.
              </p>
              <div className="flex flex-wrap gap-2 mt-3">
                <button type="button" onClick={connectGoogle} className="px-3 py-2 bg-blue-600 text-white text-[11px] font-black rounded-xl cursor-pointer">
                  {googleConnected ? 'מחובר ליומן Google • סנכרון מחדש' : 'סנכרון ליומן Google'}
                </button>
              </div>
              {(staff.business?.hasWaitingRoomAddon || staff.business?.hasKioskAddon) && (
                <div className="flex flex-wrap gap-2 mt-3">
                  {staff.business?.hasWaitingRoomAddon && (
                    <a href={`/waiting-room/${staff.business.id}`} target="_blank" rel="noreferrer" className="px-3 py-2 bg-emerald-600 text-white text-[11px] font-black rounded-xl">מסך המתנה</a>
                  )}
                  {staff.business?.hasKioskAddon && (
                    <a href={`/kiosk/${staff.business.id}`} target="_blank" rel="noreferrer" className="px-3 py-2 bg-slate-900 text-white text-[11px] font-black rounded-xl">עמדת כניסה</a>
                  )}
                </div>
              )}
            </div>

            <section className="bg-white p-6 rounded-3xl border border-slate-100 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-black text-slate-900">היומן שלי</h2>
                <div className="flex flex-wrap items-center gap-2 text-xs font-black">
                  <div className="bg-slate-100 p-0.5 rounded-lg flex items-center text-[10px]">
                    <button type="button" onClick={() => chooseCalendarSystem('gregorian')} className={`px-2 py-1 rounded-md cursor-pointer ${calendarSystem === 'gregorian' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'}`}>לוח לועזי</button>
                    <button type="button" onClick={() => chooseCalendarSystem('hebrew')} className={`px-2 py-1 rounded-md cursor-pointer ${calendarSystem === 'hebrew' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-500'}`}>לוח עברי</button>
                  </div>
                  <button type="button" onClick={() => shiftMonth(-1)} className="px-3 py-1.5 rounded-xl bg-slate-100 cursor-pointer">הקודם</button>
                  <span>{monthLabel}</span>
                  <button type="button" onClick={() => shiftMonth(1)} className="px-3 py-1.5 rounded-xl bg-slate-100 cursor-pointer">הבא</button>
                </div>
              </div>
              <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-black text-slate-400">
                {['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'].map((label) => <div key={label}>{label}</div>)}
              </div>
              <div className="grid grid-cols-7 gap-1.5">
                {Array.from({ length: firstDayIndex }).map((_, index) => (
                  <div key={`empty-${index}`} className="h-14 rounded-xl bg-slate-50/60" />
                ))}
                {Array.from({ length: daysInMonth }).map((_, index) => {
                  const day = index + 1;
                  const key = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                  const count = countsByDate.get(key) || 0;
                  const selected = key === selectedDate;
                  const heb = calendarSystem === 'hebrew' ? hebrewDayInfo(key) : null;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setSelectedDate(key);
                        setSelectedAppointment(null);
                      }}
                      className={`${heb ? 'min-h-16' : 'h-14'} p-1.5 rounded-xl border text-right flex flex-col justify-between cursor-pointer ${selected ? 'border-indigo-600 bg-indigo-50' : heb?.holiday ? 'border-red-100 bg-red-50/50' : count > 0 ? 'border-indigo-100 bg-indigo-50/40' : 'border-slate-100 bg-white'}`}
                    >
                      <span className={`${heb ? 'text-[10px] leading-tight' : 'text-xs'} font-black text-slate-800`}>{heb ? heb.dateLabel : day}</span>
                      {heb?.holiday && <span className="text-[8px] font-black text-red-600 leading-tight">{heb.holiday}</span>}
                      {count > 0 && <span className="text-[9px] font-black text-indigo-700">{count} תורים</span>}
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="grid grid-cols-1 lg:grid-cols-5 gap-4">
              <div className="lg:col-span-3 bg-white p-6 rounded-3xl border border-slate-100 shadow-xs space-y-3">
                <h2 className="text-base font-black text-slate-900">
                  תורים ל-{calendarSystem === 'hebrew' ? `${hebrewDayInfo(selectedDate).dateLabel}${hebrewDayInfo(selectedDate).holiday ? ` · ${hebrewDayInfo(selectedDate).holiday}` : ''}` : selectedDate.split('-').reverse().join('/')} ({dayAppointments.length})
                </h2>
                {dayAppointments.length === 0 ? (
                  <div className="py-10 text-center text-xs font-bold text-slate-400">אין תורים משויכים אליך בתאריך שנבחר.</div>
                ) : dayAppointments.map((app) => {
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
                      className={`w-full text-right p-4 rounded-2xl border cursor-pointer ${isLiveNow ? 'border-emerald-400 bg-emerald-50 ring-2 ring-emerald-300 shadow-lg shadow-emerald-200' : selectedAppointment?.id === app.id ? 'border-indigo-400 bg-indigo-50/60' : isCanceled ? 'border-red-100 bg-red-50/40' : 'border-slate-200 bg-slate-50/70'}`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-1 bg-indigo-600 text-white text-xs font-black rounded-lg">{displayClock(app.startTime)} - {displayClock(app.endTime)}</span>
                        <span className="text-sm font-black text-slate-900">{app.client?.name || app.walkInName || 'לקוח/ה'}</span>
                        {isLiveNow && <span className="px-2 py-0.5 text-[10px] font-black rounded-full bg-emerald-500 text-white animate-pulse">הגיע זמן התור כעת!</span>}
                        {showTicket && <span className="px-2 py-0.5 text-[10px] font-black rounded-full bg-slate-900 text-white">מס׳ {app.queueTicketNumber}</span>}
                      </div>
                      <p className="text-xs text-slate-600 font-bold mt-1">{app.service?.name} • {app.client?.phone || (app.isWalkIn ? 'אורח מהעמדה' : 'ללא טלפון')}</p>
                      {isCompleted && !app.isUnpaid && <span className="text-[11px] font-black text-emerald-700">הטיפול הושלם</span>}
                      {app.isUnpaid && <span className="text-[11px] font-black text-amber-700">לא שילם</span>}
                      {isCanceled && <span className="text-[11px] font-black text-red-600">בוטל</span>}
                      {isNoShow && <span className="text-[11px] font-black text-red-600">לא הגיע</span>}
                      {!isCanceled && !isNoShow && (
                        <button
                          type="button"
                          aria-pressed={Boolean(app.isUnpaid)}
                          onClick={async (event) => {
                            event.stopPropagation();
                            try {
                              const res = await axiosClient.patch(`/staff/appointments/${app.id}/unpaid`, { isUnpaid: !app.isUnpaid });
                              const nextUnpaid = Boolean(res.data?.appointment?.isUnpaid);
                              setAppointments((prev) => prev.map((item) => item.id === app.id ? { ...item, ...(res.data?.appointment || {}), isUnpaid: nextUnpaid } : item));
                              setSelectedAppointment((current: any) => current?.id === app.id ? { ...current, ...(res.data?.appointment || {}), isUnpaid: nextUnpaid } : current);
                              showToast(nextUnpaid ? 'התור סומן כלא שולם.' : 'סימון לא שילם הוסר.');
                            } catch (err: any) {
                              showToast(err.response?.data?.error || 'אין הרשאה לעדכן את התור.');
                            }
                          }}
                          className={`mt-2 mr-2 px-3 py-1.5 text-[11px] font-black rounded-xl cursor-pointer border ${app.isUnpaid ? 'bg-amber-500 text-white border-amber-500' : 'bg-amber-50 text-amber-800 border-amber-200'}`}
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
                          className={`mt-2 px-3 py-1.5 text-white text-[11px] font-black rounded-xl disabled:opacity-60 ${canCall ? 'bg-emerald-600 cursor-pointer' : 'bg-slate-300 cursor-not-allowed'}`}
                        >
                          {callingId === app.id ? 'קורא...' : !canCall ? 'ממתין לשעת התור' : app.calledAt ? 'קרא שוב' : 'קרא ללקוח'}
                        </button>
                        );
                      })()}
                    </div>
                  );
                })}
              </div>

              <div className="lg:col-span-2 bg-white p-6 rounded-3xl border border-slate-100 shadow-xs space-y-3">
                <h2 className="text-base font-black text-slate-900">פרטי לקוח</h2>
                {!selectedAppointment ? (
                  <p className="text-xs font-bold text-slate-400">בחרו תור מהיומן כדי לראות את פרטי הלקוח.</p>
                ) : (
                  <>
                    <p className="text-sm font-black text-slate-900">{selectedAppointment.client?.name || 'לקוח/ה'}</p>
                    <p className="text-xs font-bold text-slate-600">טלפון: {selectedAppointment.client?.phone || 'לא הוזן'}</p>
                    <p className="text-xs font-bold text-slate-600">טיפול: {selectedAppointment.service?.name} ({selectedAppointment.service?.durationMinutes} דק׳)</p>
                    <p className="text-xs font-bold text-slate-600">שעה: {displayClock(selectedAppointment.startTime)} - {displayClock(selectedAppointment.endTime)}</p>
                    {selectedAppointment.clientPackage && (
                      <p className="text-xs font-black text-indigo-700">כרטיסייה: {selectedAppointment.clientPackage.title}</p>
                    )}
                    {selectedAppointment.status !== 'CANCELED' && selectedAppointment.status !== 'COMPLETED' && selectedAppointment.status !== 'PAID' && (
                      <p className="text-[11px] font-bold text-slate-500 bg-slate-50 border border-slate-100 rounded-xl px-3 py-2">
                        התור מסומן כהושלם אוטומטית כשזמן התור עובר.
                      </p>
                    )}
                  </>
                )}
              </div>
            </section>

            <section id="staff-history" className="bg-white p-6 rounded-3xl border border-slate-100 shadow-xs space-y-4">
              <div>
                <h2 className="text-base font-black text-slate-900">היסטוריית התורים שלי</h2>
                <p className="text-[11px] text-slate-500 mt-1">צפייה בלבד. אין אפשרות למחוק תורים מההיסטוריה האישית.</p>
              </div>
              {historySummary && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="rounded-2xl bg-slate-50 p-3"><p className="text-[10px] font-bold text-slate-400">{historySummary.monthLabel}</p><p className="text-lg font-black">{historySummary.total}</p><p className="text-[10px] font-bold text-slate-500">תורים החודש</p></div>
                  <div className="rounded-2xl bg-emerald-50 p-3"><p className="text-lg font-black text-emerald-800">{historySummary.completed}</p><p className="text-[10px] font-bold text-emerald-700">הושלמו</p></div>
                  <div className="rounded-2xl bg-slate-50 p-3"><p className="text-lg font-black">{historySummary.canceled}</p><p className="text-[10px] font-bold text-slate-500">בוטלו</p></div>
                  <div className="rounded-2xl bg-amber-50 p-3"><p className="text-lg font-black text-amber-800">{historySummary.noShow}</p><p className="text-[10px] font-bold text-amber-700">לא הגיעו</p></div>
                </div>
              )}
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-right text-xs">
                  <thead className="text-slate-400 font-black">
                    <tr><th className="py-2">תאריך</th><th className="py-2">לקוח</th><th className="py-2">שירות</th><th className="py-2">סטטוס</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {historyRows.length === 0 ? (
                      <tr><td colSpan={4} className="py-6 text-slate-400">אין תורים קודמים להצגה.</td></tr>
                    ) : historyRows.map((row) => (
                      <tr key={row.id}>
                        <td className="py-2 font-bold"><span dir="ltr" className="inline-block">{new Date(row.date).toLocaleDateString('he-IL')} {row.startTime}</span></td>
                        <td className="py-2 font-black">{row.clientName}</td>
                        <td className="py-2 font-bold">{row.serviceName}</td>
                        <td className="py-2 font-bold">{row.status === 'PAID' ? 'הושלם' : row.status === 'CANCELED' ? 'בוטל' : row.status === 'NO_SHOW' ? 'לא הגיע' : row.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section id="staff-settings" className="bg-white p-6 rounded-3xl border border-slate-100 shadow-xs space-y-4">
              <div>
                <h2 className="text-base font-black text-slate-900">הגדרות ופרטי חשבון</h2>
                <p className="text-[11px] text-slate-500 mt-1">שינוי סיסמה והפעלת זיהוי ביומטרי במכשיר הזה.</p>
              </div>
              <form onSubmit={savePassword} className="space-y-3">
                <input type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} placeholder="סיסמה נוכחית" autoComplete="current-password" className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm font-bold" required />
                <input type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder="סיסמה חדשה" autoComplete="new-password" className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm font-bold" required />
                <input type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="אימות סיסמה חדשה" autoComplete="new-password" className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-sm font-bold" required />
                <button type="submit" disabled={passwordSaving} className="w-full py-2.5 bg-slate-900 text-white text-xs font-black rounded-xl cursor-pointer">{passwordSaving ? 'מעדכן...' : 'עדכון סיסמה'}</button>
              </form>
              {biometricCap.supported ? (
                <button type="button" disabled={biometricBusy} onClick={enableBiometric} className="w-full py-2.5 bg-indigo-50 text-indigo-800 border border-indigo-100 text-xs font-black rounded-xl cursor-pointer">
                  {biometricBusy ? 'מגדיר...' : `הפעל ${biometricCap.label}`}
                </button>
              ) : (
                <p className="text-[11px] font-bold text-slate-400">הגדרת זיהוי ביומטרי זמינה ממכשיר שתומך בטביעת אצבע או בזיהוי פנים.</p>
              )}
            </section>

            <section className="bg-white p-6 rounded-3xl border border-slate-100 shadow-xs space-y-3">
              <div>
                <h2 className="text-base font-black text-slate-900">המשמרות וההפסקות שלי</h2>
                <p className="text-[11px] text-slate-400">השעות מוגבלות לשעות הפתיחה של העסק. שמירה מעדכנת מיד את המשבצות ללקוחות.</p>
              </div>
              <div className="space-y-3">
                {DAY_LABELS.map((label, dayIdx) => {
                  const bizDay = staff?.business?.workingHours?.find((hours: any) => hours.day === dayIdx);
                  const currentDay = staffHours.find((hours) => hours.day === dayIdx) || { day: dayIdx, isOpen: false, openTime: '09:00', closeTime: '17:00' };
                  const dayBreaks = staffBreaks.map((brk, index) => ({ ...brk, originalIdx: index })).filter((brk) => Number(brk.day) === dayIdx);
                  const businessOpen = Boolean(bizDay?.isOpen);
                  return (
                    <div key={label} className={`p-3 rounded-2xl border text-xs ${businessOpen ? 'bg-slate-50' : 'bg-slate-100/80 opacity-70'}`}>
                      <div className="flex items-center justify-between">
                        <span className="font-black text-slate-800">{label}</span>
                        {!businessOpen ? (
                          <span className="text-[10px] font-bold text-red-500">העסק סגור</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setStaffHours((prev) => prev.map((hours) => hours.day === dayIdx ? { ...hours, isOpen: !hours.isOpen } : hours));
                              if (currentDay.isOpen) {
                                setStaffBreaks((prev) => prev.filter((brk) => Number(brk.day) !== dayIdx));
                              }
                            }}
                            className={`px-3 py-1 rounded-full text-[10px] font-black cursor-pointer ${currentDay.isOpen ? 'bg-emerald-500 text-white' : 'bg-slate-200 text-slate-500'}`}
                          >
                            {currentDay.isOpen ? 'במשמרת' : 'חופש'}
                          </button>
                        )}
                      </div>
                      {businessOpen && currentDay.isOpen && (
                        <div className="mt-2 space-y-2">
                          <p className="text-[10px] text-slate-400">טווח מותר: {displayClock(bizDay.openTime)} - {displayClock(bizDay.closeTime)}</p>
                          <div className="grid grid-cols-2 gap-2">
                            <input type="time" value={timeInputValue(currentDay.openTime)} min={bizDay.openTime} max={timeInputMax(bizDay.closeTime)} onChange={(e) => setStaffHours((prev) => prev.map((hours) => hours.day === dayIdx ? { ...hours, openTime: e.target.value } : hours))} className="border rounded-lg px-2 py-1 text-center bg-white font-bold" />
                            <input type="time" value={timeInputValue(currentDay.closeTime)} min={isMidnightEnd(bizDay.closeTime) ? undefined : bizDay.openTime} max={timeInputMax(bizDay.closeTime)} onChange={(e) => setStaffHours((prev) => prev.map((hours) => hours.day === dayIdx ? { ...hours, closeTime: e.target.value } : hours))} className="border rounded-lg px-2 py-1 text-center bg-white font-bold" />
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-bold text-slate-500">הפסקות ({dayBreaks.length})</span>
                            <button type="button" onClick={() => setStaffBreaks((prev) => [...prev, { day: dayIdx, startTime: '13:00', endTime: '13:30' }])} className="text-[10px] font-black text-indigo-600 cursor-pointer">+ הוסף הפסקה</button>
                          </div>
                          {dayBreaks.map((brk) => (
                            <div key={brk.originalIdx} className="flex items-center gap-2 bg-white p-1.5 rounded-xl border">
                              <input type="time" value={timeInputValue(brk.startTime)} min={currentDay.openTime} max={timeInputMax(currentDay.closeTime)} onChange={(e) => setStaffBreaks((prev) => prev.map((item, index) => index === brk.originalIdx ? { ...item, startTime: e.target.value } : item))} className="border rounded px-1.5 py-0.5 text-center text-[11px] font-bold" />
                              <span className="text-[10px] text-slate-400">עד</span>
                              <input type="time" value={timeInputValue(brk.endTime)} min={isMidnightEnd(currentDay.closeTime) ? undefined : currentDay.openTime} max={timeInputMax(currentDay.closeTime)} onChange={(e) => setStaffBreaks((prev) => prev.map((item, index) => index === brk.originalIdx ? { ...item, endTime: e.target.value } : item))} className="border rounded px-1.5 py-0.5 text-center text-[11px] font-bold" />
                              <button type="button" onClick={() => setStaffBreaks((prev) => prev.filter((_, index) => index !== brk.originalIdx))} className="mr-auto text-red-500 font-black cursor-pointer">✕</button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <button type="button" disabled={savingSchedule} onClick={handleSaveSchedule} className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black rounded-xl cursor-pointer">
                {savingSchedule ? 'שומר...' : 'שמור משמרות והפסקות'}
              </button>
            </section>
          </>
        )}
      </main>
    </div>
  );
};

export default StaffDashboard;
