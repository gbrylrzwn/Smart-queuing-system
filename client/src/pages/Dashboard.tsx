import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import { useAuth } from '../context/AuthContext';
import Navbar from '../components/layout/Navbar';
import { showConfirm, showToast } from '../components/common/GlobalAlertModal';
import ClientProfileModal from '../components/business/ClientProfileModal';
import SmartBiPanel from '../components/business/SmartBiPanel';
import StaffAccessModal from '../components/business/StaffAccessModal';
import { hebrewDayInfo, hebrewMonthHeading, loadCalendarSystem, saveCalendarSystem, CalendarSystem } from '../utils/hebrewCalendar';
import HebrewDatePicker from '../components/common/HebrewDatePicker';
import { hasAppointmentStartArrived, isLiveEntryWindow, useJerusalemClock } from '../utils/liveSlot';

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

const jerusalemTodayKey = () => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
}).format(new Date());

const shiftIsoDays = (iso: string, days: number) => {
    const [year, month, day] = iso.split('-').map(Number);
    const date = new Date(year, (month || 1) - 1, (day || 1) + days, 12, 0, 0, 0);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

const timeInputMax = (closeTime?: string) => (closeTime && !isMidnightEnd(closeTime) ? closeTime : undefined);

const validateBusinessHours = (hoursList: Array<{ day: number; isOpen?: boolean; openTime?: string; closeTime?: string }>): string | null => {
    for (const hours of hoursList) {
        if (!hours?.isOpen) continue;
        const dayNum = Number(hours.day);
        const openMin = clockToMinutes(String(hours.openTime || ''));
        const closeMin = clockToMinutes(String(hours.closeTime || ''), true);
        if (Number.isNaN(openMin) || Number.isNaN(closeMin) || openMin >= closeMin) {
            return `שעת הסיום חייבת להיות מאוחרת משעת ההתחלה ביום ${SCHEDULE_DAY_NAMES[dayNum]}.`;
        }
    }
    return null;
};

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

const seedStaffSchedule = (member: any, bizHours: any[]) => {
    const existingStaffHours = member?.workingHours || [];
    const initialHours = Array.from({ length: 7 }, (_, day) => {
        const bizDay = bizHours.find((item: any) => Number(item.day) === day);
        const staffDay = existingStaffHours.find((item: any) => Number(item.day) === day);
        if (!bizDay || !bizDay.isOpen) {
            return { day, isOpen: false, openTime: '09:00', closeTime: '17:00' };
        }
        return {
            day,
            isOpen: staffDay ? Boolean(staffDay.isOpen) : true,
            openTime: staffDay ? staffDay.openTime : bizDay.openTime,
            closeTime: staffDay ? staffDay.closeTime : bizDay.closeTime,
        };
    });
    return clampStaffSchedule(initialHours, member?.breaks ? [...member.breaks] : [], bizHours);
};

const appointmentHasStarted = (app: { date: string | Date; startTime?: string }, nowMs: number) => {
    const start = new Date(app.date);
    const [hour, minute] = String(app.startTime || '00:00').split(':').map(Number);
    start.setHours(Number.isFinite(hour) ? hour : 0, Number.isFinite(minute) ? minute : 0, 0, 0);
    return !Number.isNaN(start.getTime()) && start.getTime() <= nowMs;
};

type OwnerSection = 'calendar' | 'services' | 'staff' | 'settings';

const OWNER_SECTIONS: Array<{ id: OwnerSection; label: string }> = [
    { id: 'calendar', label: 'ניהול יומן ותורים' },
    { id: 'services', label: 'שירותים ומחירון' },
    { id: 'staff', label: 'צוות ושעות פעילות' },
    { id: 'settings', label: 'הגדרות ומדיניות' },
];

const parseOwnerSection = (value: string | null): OwnerSection => (
    OWNER_SECTIONS.some((item) => item.id === value) ? value as OwnerSection : 'calendar'
);

const policyControlClass = 'w-full px-3.5 py-2 border border-gray-200 bg-gray-50 rounded-xl text-xs font-black text-gray-800 cursor-pointer';

const Dashboard: React.FC = () => {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const activeSection = parseOwnerSection(searchParams.get('section'));
    const openSection = (section: OwnerSection) => {
        const next = new URLSearchParams(searchParams);
        if (section === 'calendar') next.delete('section');
        else next.set('section', section);
        setSearchParams(next, { replace: true });
    };
    const { user } = useAuth();

    const [myBusiness, setMyBusiness] = useState<any>(null);
    const [appointments, setAppointments] = useState<any[]>([]);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);
    const [waitlist, setWaitlist] = useState<any[]>([]);
    const dashboardLoadedRef = useRef(false);

    const [showInviteMenu, setShowInviteMenu] = useState<boolean>(false);
    const [nowTick, setNowTick] = useState<number>(() => Date.now());
    const slotNow = useJerusalemClock(15000);
    const [callingId, setCallingId] = useState<number | null>(null);
    useEffect(() => {
        const timerId = window.setInterval(() => setNowTick(Date.now()), 30000);
        return () => window.clearInterval(timerId);
    }, []);
    const [platformSupportPhone, setPlatformSupportPhone] = useState<string>('972500000000');
    const [selectedClientIdForCrm, setSelectedClientIdForCrm] = useState<number | null>(null);
    const [showSmartBiModal, setShowSmartBiModal] = useState<boolean>(false);
    const [noShowConfirmApp, setNoShowConfirmApp] = useState<any>(null);

    const [selectedDate, setSelectedDate] = useState<string>(() => {
        const d = new Date();
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    });
    const [calendarView, setCalendarView] = useState<'DAY' | 'WEEK' | 'MONTH'>('DAY');
    const [calendarSystem, setCalendarSystem] = useState<CalendarSystem>(loadCalendarSystem);
    const chooseCalendarSystem = (mode: CalendarSystem) => {
        setCalendarSystem(mode);
        saveCalendarSystem(mode);
    };

    const ordersQueryForView = () => {
        let queryStr = `date=${selectedDate}`;
        if (calendarView === 'WEEK') {
            const base = new Date(selectedDate);
            const dayOfWeek = base.getDay();
            const start = new Date(base);
            start.setDate(base.getDate() - dayOfWeek);
            const end = new Date(start);
            end.setDate(start.getDate() + 6);
            queryStr = `startDate=${start.toISOString().split('T')[0]}&endDate=${end.toISOString().split('T')[0]}`;
        } else if (calendarView === 'MONTH') {
            const base = new Date(selectedDate);
            const start = new Date(base.getFullYear(), base.getMonth(), 1);
            const end = new Date(base.getFullYear(), base.getMonth() + 1, 0);
            queryStr = `startDate=${start.toISOString().split('T')[0]}&endDate=${end.toISOString().split('T')[0]}`;
        }
        return queryStr;
    };

    const refreshAppointmentsQuietly = async () => {
        try {
            const appRes = await axiosClient.get(`/appointments/business-orders?${ordersQueryForView()}`);
            if (appRes.data) {
                setAppointments(appRes.data.appointments || []);
                setWaitlist(appRes.data.waitlist || []);
            }
        } catch {
            // רענון שקט של היומן בלי מסך טעינה
        }
    };

    const callOwnerClient = async (app: any) => {
        try {
            setCallingId(app.id);
            const res = await axiosClient.put(`/appointments/${app.id}/call`);
            const updated = res.data?.appointment || {};
            setAppointments((prev: any[]) => prev.map((item) => item.id === app.id ? { ...item, ...updated } : item));
            showToast('הלקוח נקרא לעמדת השירות.');
        } catch (err: any) {
            showToast(err.response?.data?.error || 'לא הצלחנו לקרוא ללקוח.');
        } finally {
            setCallingId(null);
        }
    };

    const bookingInviteText = () => {
        const smartUrl = myBusiness?.id ? `${window.location.origin}/business/${myBusiness.id}` : window.location.origin;
        return `היי! מוזמנים לקבוע תור אונליין בקליק אחד אצל ${myBusiness?.name || 'העסק'}:\n${smartUrl}`;
    };

    const shareInviteByWhatsApp = () => {
        const waLink = ['https:/', 'wa.me', `?text=${encodeURIComponent(bookingInviteText())}`].join('/');
        window.open(waLink, '_blank', 'noopener,noreferrer');
        setShowInviteMenu(false);
    };

    const shareInviteBySms = async () => {
        const msg = bookingInviteText();
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(msg);
            } else {
                const area = document.createElement('textarea');
                area.value = msg;
                area.setAttribute('readonly', 'true');
                area.style.position = 'fixed';
                area.style.left = '-9999px';
                document.body.appendChild(area);
                area.select();
                document.execCommand('copy');
                document.body.removeChild(area);
            }
            showToast('ההזמנה והקישור הועתקו ללוח. אפשר להדביק אותם במסרון.');
        } catch {
            showToast('לא הצלחנו להעתיק את ההזמנה. נסו שוב.');
        }
        const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
        if (isMobile) {
            window.location.href = `sms:?body=${encodeURIComponent(msg)}`;
        }
        setShowInviteMenu(false);
    };

    const shareInviteByEmail = () => {
        const subject = `הזמנה לקביעת תור ב-${myBusiness?.name || 'העסק'}`;
        window.location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(bookingInviteText())}`;
        setShowInviteMenu(false);
    };

    const [staffName, setStaffName] = useState<string>('');
    const [staffImage, setStaffImage] = useState<string>('');
    const [isAddingStaff, setIsAddingStaff] = useState<boolean>(false);
    const [editingStaffId, setEditingStaffId] = useState<number | null>(null);
    const [staffServiceIds, setStaffServiceIds] = useState<number[]>([]);


    // סטייטים לניהול משמרות והפסקות אישיות לכל עובד
    const [scheduleStaff, setScheduleStaff] = useState<any | null>(null);
    const [staffHours, setStaffHours] = useState<any[]>([]);
    const [staffBreaks, setStaffBreaks] = useState<any[]>([]);
    const [savingSchedule, setSavingSchedule] = useState<boolean>(false);
    const [accessStaffMember, setAccessStaffMember] = useState<any | null>(null);


    const openStaffScheduleModal = (member: any, businessOverride?: any) => {
        const source = businessOverride || myBusiness;
        const seeded = seedStaffSchedule(member, source?.workingHours || []);
        setScheduleStaff(member);
        setStaffHours(seeded.workingHours);
        setStaffBreaks(seeded.breaks);
    };

    const handleSaveStaffSchedule = async () => {
        if (!scheduleStaff) return;
        const scheduleError = validateStaffSchedule(staffHours, staffBreaks, myBusiness?.workingHours || []);
        if (scheduleError) {
            showToast(scheduleError);
            return;
        }
        try {
            setSavingSchedule(true);
            await axiosClient.put(`/business/staff/${scheduleStaff.id}/working-hours`, {
                workingHours: staffHours,
                breaks: staffBreaks
            });
            showToast(`משמרות והפסקות עבור ${scheduleStaff.name} נשמרו בהצלחה!`);
            setScheduleStaff(null);
            const businessRes = await axiosClient.get('/business/my-business');
            setMyBusiness(businessRes.data.business);
            axiosClient.get('/admin/settings').then((res) => {
                if (res.data?.settings?.supportPhone) {
                    setPlatformSupportPhone(res.data.settings.supportPhone);
                }
            }).catch(() => { });

        } catch (err: any) {
            showToast(err.response?.data?.error || 'נכשלנו בשמירת משמרות העובד.');
        } finally {
            setSavingSchedule(false);
        }
    };
    // סטייטים ופונקציות להוספת תור ידני / טלפוני על ידי בעל העסק
    const [showManualModal, setShowManualModal] = useState<boolean>(false);
    const [manualName, setManualName] = useState<string>('');
    const [manualPhone, setManualPhone] = useState<string>('');
    const [manualStaffId, setManualStaffId] = useState<number | null>(null);
    const [manualServiceIds, setManualServiceIds] = useState<number[]>([]);
    const [manualDate, setManualDate] = useState<string>(selectedDate);
    const [manualSlots, setManualSlots] = useState<string[]>([]);
    const [manualSlot, setManualSlot] = useState<string>('');
    const [loadingManualSlots, setLoadingManualSlots] = useState<boolean>(false);
    const [savingManual, setSavingManual] = useState<boolean>(false);

    useEffect(() => {
        const fetchManualSlots = async () => {
            if (!showManualModal || !myBusiness?.id || manualServiceIds.length === 0 || !manualDate) {
                setManualSlots([]);
                return;
            }
            try {
                setLoadingManualSlots(true);
                setManualSlot('');
                const staffParam = manualStaffId ? `&staffId=${manualStaffId}` : '';
                const res = await axiosClient.get(
                    `/appointments/available?businessId=${myBusiness.id}&serviceId=${manualServiceIds.join(',')}&date=${manualDate}${staffParam}&_=${Date.now()}`
                );
                const rawSlots: string[] = res.data.slots || [];
                const now = new Date();
                const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

                const minAdvance = Number(myBusiness?.minAdvanceMinutes || 0);
                const earliest = now.getTime() + Math.max(minAdvance, 0) * 60 * 1000;
                const validSlots = rawSlots.filter((slot) => {
                    const [sH, sM] = slot.split(':').map(Number);
                    const [y, mo, d] = manualDate.split('-').map(Number);
                    const start = new Date(y, mo - 1, d, sH, sM, 0, 0);
                    if (start.getTime() < earliest) return false;
                    if (manualDate !== todayStr) return true;
                    return sH > now.getHours() || (sH === now.getHours() && sM > now.getMinutes());
                });

                setManualSlots(validSlots);

            } catch {
                setManualSlots([]);
            } finally {
                setLoadingManualSlots(false);
            }
        };
        fetchManualSlots();
    }, [showManualModal, myBusiness, manualServiceIds, manualDate, manualStaffId]);

    const handleSaveManualAppointment = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!manualName.trim() || !manualPhone.trim() || manualServiceIds.length === 0 || !manualSlot) {
            showToast('אנא מלא שם לקוח, טלפון, שירות ושעה פנויה.');
            return;
        }
        try {
            setSavingManual(true);
            await axiosClient.post('/appointments/manual-book', {
                clientName: manualName,
                clientPhone: manualPhone,
                serviceIds: manualServiceIds,
                staffId: manualStaffId,
                date: manualDate,
                startTime: manualSlot
            });
            showToast('התור הידני שוריין בהצלחה ביומן!');
            setShowManualModal(false);
            setManualName('');
            setManualPhone('');
            setManualServiceIds([]);
            setManualSlot('');
            await refreshAppointmentsQuietly();
        } catch (err: any) {
            showToast(err.response?.data?.error || 'נכשלנו בשריון התור הידני.');
        } finally {
            setSavingManual(false);
        }
    };
    // חופשות וסגירת עסק לפי לוח שנה
    const [showBlockModal, setShowBlockModal] = useState<boolean>(false);
    const [blockedTimes, setBlockedTimes] = useState<any[]>([]);
    const [closureStart, setClosureStart] = useState<string>(selectedDate);
    const [closureEnd, setClosureEnd] = useState<string>(selectedDate);
    const [closureAnchor, setClosureAnchor] = useState<string | null>(null);
    const [closureMonth, setClosureMonth] = useState<string>(selectedDate.slice(0, 7));
    const [closureNote, setClosureNote] = useState<string>('');
    const [savingBlock, setSavingBlock] = useState<boolean>(false);

    const fetchBlockedTimes = async (bizId: number) => {
        try {
            const res = await axiosClient.get(`/business/${bizId}/blocked-times`);
            setBlockedTimes(res.data.blockedTimes || []);
        } catch {
            setBlockedTimes([]);
        }
    };

    const closureDateKey = (value: string) => {
        const parsed = new Date(value);
        if (Number.isNaN(parsed.getTime())) return String(value).slice(0, 10);
        return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
    };

    const shiftDateKey = (key: string, days: number) => {
        const [year, month, day] = key.split('-').map(Number);
        const next = new Date(year, month - 1, day);
        next.setDate(next.getDate() + days);
        return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`;
    };

    const closureGroups = (() => {
        const fullDays = blockedTimes
            .filter((row) => !row.staffId && row.startTime === '00:00' && row.endTime === '23:59')
            .map((row) => ({ ...row, key: closureDateKey(row.date) }))
            .sort((a, b) => a.key.localeCompare(b.key) || a.id - b.id);
        const groups: Array<{ ids: number[]; start: string; end: string; reason: string; legacy: boolean; detail: string }> = [];
        fullDays.forEach((row) => {
            const reason = row.reason || '';
            const last = groups[groups.length - 1];
            if (last && !last.legacy && last.reason === reason && shiftDateKey(last.end, 1) === row.key) {
                last.end = row.key;
                last.ids.push(row.id);
            } else {
                groups.push({ ids: [row.id], start: row.key, end: row.key, reason, legacy: false, detail: '' });
            }
        });
        blockedTimes
            .filter((row) => row.staffId || row.startTime !== '00:00' || row.endTime !== '23:59')
            .forEach((row) => {
                groups.push({
                    ids: [row.id],
                    start: closureDateKey(row.date),
                    end: closureDateKey(row.date),
                    reason: row.reason || '',
                    legacy: true,
                    detail: row.staff?.name
                        ? `${row.staff.name} • ${displayClock(row.startTime)}-${displayClock(row.endTime)}`
                        : `${displayClock(row.startTime)}-${displayClock(row.endTime)}`,
                });
            });
        return groups;
    })();

    const handlePickClosureDate = (key: string) => {
        if (!closureAnchor) {
            setClosureAnchor(key);
            setClosureStart(key);
            setClosureEnd(key);
            return;
        }
        setClosureStart(key < closureAnchor ? key : closureAnchor);
        setClosureEnd(key < closureAnchor ? closureAnchor : key);
        setClosureAnchor(null);
    };

    const handleAddClosure = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!myBusiness?.id || !closureStart || !closureEnd) return;
        try {
            setSavingBlock(true);
            const saved = await axiosClient.post(`/business/${myBusiness.id}/blocked-times`, {
                startDate: closureStart,
                endDate: closureEnd,
                isFullDay: true,
                reason: closureNote
            });
            const canceledAppointments = Number(saved.data?.canceledAppointments || 0);
            showToast(canceledAppointments > 0
                ? `ימי הסגירה נשמרו. ${canceledAppointments} תורים בוטלו והלקוחות קיבלו הודעה.`
                : 'ימי הסגירה נשמרו והתאריכים נחסמו לקביעת תורים.');
            setClosureNote('');
            setClosureAnchor(null);
            await fetchBlockedTimes(myBusiness.id);
            await refreshAppointmentsQuietly();
        } catch (err: any) {
            showToast(err.response?.data?.error || 'נכשלנו בשמירת ימי הסגירה.');
        } finally {
            setSavingBlock(false);
        }
    };

    const handleDeleteClosureGroup = async (ids: number[]) => {
        const ok = await showConfirm({
            title: 'ביטול סגירת עסק',
            message: 'האם לבטל את הסגירה ולפתוח את התאריכים האלה לקביעת תורים?',
            confirmText: 'כן, פתח תאריכים',
            cancelText: 'ביטול',
            isDanger: true,
        });

        if (!ok) return;

        try {
            for (const blockId of ids) {
                await axiosClient.delete(`/business/blocked-times/${blockId}`);
            }
            if (myBusiness?.id) await fetchBlockedTimes(myBusiness.id);
        } catch {
            showToast('נכשלנו בביטול הסגירה.');
            if (myBusiness?.id) await fetchBlockedTimes(myBusiness.id);
        }
    };
    useEffect(() => {
        const fetchDashboardData = async () => {
            try {
                if (!dashboardLoadedRef.current) setLoading(true);
                setError(null);

                try {
                    const businessRes = await axiosClient.get('/business/my-business');
                    setMyBusiness(businessRes.data.business);
                } catch (bErr) {
                    console.error("Business fetch failed:", bErr);
                    setMyBusiness(null);
                }

                try {
                    const appRes = await axiosClient.get(`/appointments/business-orders?${ordersQueryForView()}`);

                    if (appRes.data) {
                        setAppointments(appRes.data.appointments || []);
                        setWaitlist(appRes.data.waitlist || []);
                    }
                } catch (aErr) {
                    console.error("Appointments fetch failed:", aErr);
                    setAppointments([]);
                    setWaitlist([]);
                }

            } catch (err: any) {
                setError('נכשלנו בטעינת נתוני לוח הבקרה. אנא רענן את העמוד.');
            } finally {
                dashboardLoadedRef.current = true;
                setLoading(false);
            }
        };

        fetchDashboardData();

        const refreshTimer = window.setInterval(() => {
            refreshAppointmentsQuietly();
        }, 20000);
        return () => window.clearInterval(refreshTimer);
    }, [selectedDate, calendarView]);

    useEffect(() => {
        if (!myBusiness?.hasWaitingRoomAddon && !myBusiness?.hasKioskAddon) return;
        const timerId = window.setInterval(() => {
            refreshAppointmentsQuietly();
        }, 3000);
        return () => window.clearInterval(timerId);
    }, [myBusiness?.hasWaitingRoomAddon, myBusiness?.hasKioskAddon, selectedDate, calendarView]);

    const handleAddOrUpdateStaff = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!staffName.trim() || !myBusiness) return;
        try {
            setIsAddingStaff(true);
            if (editingStaffId) {
                await axiosClient.put(`/business/staff/${editingStaffId}`, {
                    name: staffName,
                    imageUrl: staffImage,
                    serviceIds: staffServiceIds
                });
                showToast('פרטי איש הצוות והשירותים שלו עודכנו בהצלחה!');
            } else {
                await axiosClient.post(`/business/${myBusiness.id}/staff`, {
                    name: staffName,
                    imageUrl: staffImage,
                    serviceIds: staffServiceIds
                });
                showToast('איש הצוות התווסף בהצלחה ליומן העסק!');
            }

            setStaffName('');
            setStaffImage('');
            setStaffServiceIds([]);
            setEditingStaffId(null);

            const businessRes = await axiosClient.get('/business/my-business');
            setMyBusiness(businessRes.data.business);
        } catch (err) {
            showToast('נכשלנו בשמירת איש הצוות במערכת.');
        } finally {
            setIsAddingStaff(false);
        }
    };


    const handleDeleteStaff = async (staffId: number) => {
        const ok = await showConfirm({
            title: 'אישור פעולה',
            message: 'האם אתה בטוח שברצונך לבצע פעולה זו?',
            confirmText: 'כן, המשך',
            cancelText: 'ביטול',
            isDanger: true,
        });

        if (!ok) return;

        try {
            await axiosClient.delete(`/business/staff/${staffId}`);
            showToast('איש הצוות נמחק בהצלחה מהמערכת!');
            const businessRes = await axiosClient.get('/business/my-business');
            setMyBusiness(businessRes.data.business);
        } catch (err) {
            showToast('נכשלנו במחיקת איש הצוות.');
        }
    };

    const startEditStaff = (member: any) => {
        setEditingStaffId(member.id);
        setStaffName(member.name);
        setStaffImage(member.imageUrl || '');
        setStaffServiceIds(member.services ? member.services.map((s: any) => s.id) : []);
    };

    const countedAppointmentTotal = appointments.filter((app) =>
        ['CONFIRMED', 'PENDING', 'PAID'].includes(String(app.status || '').toUpperCase())
    ).length;

    const isTrialExpired =
        myBusiness?.subscriptionStatus === 'TRIAL' &&
        myBusiness?.trialEndsAt &&
        new Date(myBusiness.trialEndsAt).getTime() < Date.now();

    if (myBusiness && (myBusiness.subscriptionStatus === 'SUSPENDED' || isTrialExpired)) {
        const supportMessage = isTrialExpired
            ? `שלום, תקופת הניסיון של העסק "${myBusiness.name}" (מזהה #${myBusiness.id}) הסתיימה. אשמח להסדיר תשלום ולהפעיל מנוי קבוע.`
            : `שלום, המנוי של העסק "${myBusiness.name}" (מזהה #${myBusiness.id}) ממתין להסדרה ואישור. אשמח להפעיל את המנוי.`;
        const waBase = 'https://' + 'wa.me/';
        const whatsappSupportUrl = `${waBase}${platformSupportPhone}?text=${encodeURIComponent(supportMessage)}`;

        return (
            <div className="min-h-screen bg-gray-50 flex flex-col font-sans" dir="rtl">
                <Navbar />
                <div className="flex-1 flex items-center justify-center p-4">
                    <div className="max-w-md w-full bg-white rounded-3xl p-8 shadow-xl border border-red-100 text-center space-y-5">
                        <div className="w-16 h-16 bg-red-50 text-red-600 rounded-2xl flex items-center justify-center text-3xl mx-auto">
                            🔒
                        </div>
                        <h2 className="text-xl font-black text-gray-900">
                            {isTrialExpired ? 'תקופת הניסיון הסתיימה' : 'המנוי של העסק ממתין להסדרת תשלום'}
                        </h2>
                        <p className="text-xs text-gray-600 leading-relaxed">
                            הגישה ללוח הבקרה של <strong>{myBusiness.name}</strong> הושהתה זמנית. להפעלת המנוי מחדש ופתיחת היומן ללקוחות, לחץ על הכפתור מטה ליצירת קשר מיידי עם הנהלת המערכת.
                        </p>
                        <a
                            href={whatsappSupportUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-sm rounded-2xl shadow-md transition-all"
                        >
                            💬 צור קשר להסדרת מנוי בווצאפ
                        </a>
                    </div>
                </div>
            </div>
        );
    }


    return (
        <div className="min-h-screen bg-gray-50 flex flex-col font-sans" dir="rtl">
            <Navbar />

            <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8" dir="rtl">
                <div className="mb-6 bg-white p-6 rounded-2xl shadow-sm border border-gray-100 text-right" dir="rtl">
                    <div className="text-right">
                        <h1 className="text-2xl font-black text-gray-900">לוח בקרה וניהול יומן</h1>
                        <p className="text-xs text-gray-500 mt-1">
                            שלום <span className="font-bold text-gray-800">{user?.name}</span>, כאן אתה מנהל את סדר היום עבור העסק שלך:{' '}
                            <span className="font-black text-blue-600">{myBusiness?.name}</span>
                        </p>
                    </div>
                    <nav aria-label="נושאי ניהול העסק" role="tablist" className="mt-5 pt-4 border-t border-gray-100 flex flex-wrap gap-2">
                        {OWNER_SECTIONS.map((item) => {
                            const selected = activeSection === item.id;
                            return (
                                <button
                                    key={item.id}
                                    type="button"
                                    role="tab"
                                    id={`owner-tab-${item.id}`}
                                    aria-selected={selected}
                                    aria-controls={`owner-panel-${item.id}`}
                                    onClick={() => openSection(item.id)}
                                    className={`inline-flex items-center min-h-9 px-3.5 py-2 rounded-xl text-xs font-black border transition-all duration-200 cursor-pointer ${selected
                                        ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-200/70'
                                    }`}
                                >
                                    {item.label}
                                </button>
                            );
                        })}
                    </nav>
                </div>

                {myBusiness && (
                    <div hidden={activeSection !== 'calendar' || loading} className="mb-6">
                    <div
                        className="bg-white p-4 sm:p-5 rounded-2xl shadow-sm border border-gray-100 flex flex-wrap items-center gap-2 justify-start text-right"
                        dir="rtl"
                    >
                            <div className="flex flex-col gap-2 w-full sm:w-auto sm:flex-row sm:items-center bg-gray-50 px-3 py-2 rounded-xl border border-gray-200">
                                <span className="text-xs font-bold text-gray-600 shrink-0">הצג תאריך:</span>
                                <div className="w-full sm:w-72">
                                    {calendarSystem === 'hebrew' ? (
                                        <HebrewDatePicker value={selectedDate} onChange={setSelectedDate} className="bg-white" />
                                    ) : (
                                        <input
                                            type="date"
                                            value={selectedDate}
                                            onChange={(e) => setSelectedDate(e.target.value)}
                                            className={policyControlClass}
                                        />
                                    )}
                                </div>
                            </div>

                            {myBusiness && (
                                <>
                                    <div className="relative">
                                        <button
                                            type="button"
                                            onClick={() => setShowInviteMenu((open) => !open)}
                                            className="inline-flex items-center justify-center gap-1.5 min-h-9 px-3.5 py-2 rounded-xl text-xs font-black bg-white text-slate-700 border border-slate-200 hover:bg-slate-100 transition-all duration-200 cursor-pointer"
                                        >
                                            <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                                <circle cx="18" cy="5" r="3" />
                                                <circle cx="6" cy="12" r="3" />
                                                <circle cx="18" cy="19" r="3" />
                                                <path d="M8.59 13.51l6.83 3.98M15.41 6.51l-6.82 3.98" />
                                            </svg>
                                            שיתוף הזמנת תור
                                        </button>
                                        {showInviteMenu && (
                                            <div className="absolute left-0 top-full mt-2 z-40 w-44 bg-white border border-slate-200 rounded-xl shadow-lg p-1.5 space-y-1 text-right">
                                                <button type="button" onClick={shareInviteByWhatsApp} className="w-full min-h-9 px-3 py-2 rounded-xl text-xs font-black text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 transition-all duration-200 cursor-pointer">וואטסאפ</button>
                                                <button type="button" onClick={shareInviteBySms} className="w-full min-h-9 px-3 py-2 rounded-xl text-xs font-black text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 transition-all duration-200 cursor-pointer">מסרון</button>
                                                <button type="button" onClick={shareInviteByEmail} className="w-full min-h-9 px-3 py-2 rounded-xl text-xs font-black text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 transition-all duration-200 cursor-pointer">דואר אלקטרוני</button>
                                            </div>
                                        )}
                                    </div>

                                    <button
                                        type="button"
                                        onClick={async () => {
                                            try {
                                                const res = await axiosClient.put(`/business/${myBusiness.id}/toggle-mute`);
                                                setMyBusiness({ ...myBusiness, muteNotifications: res.data.muteNotifications });
                                            } catch {
                                                showToast('נכשלנו בעדכון מצב ההתראות.');
                                            }
                                        }}
                                        className={`inline-flex items-center justify-center gap-1.5 min-h-9 px-3.5 py-2 rounded-xl text-xs font-black border transition-all duration-200 cursor-pointer ${myBusiness.muteNotifications
                                            ? 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200/70'
                                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                                            }`}
                                    >
                                        <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
                                            {myBusiness.muteNotifications && <path strokeLinecap="round" d="M4 4l16 16" />}
                                        </svg>
                                        {myBusiness.muteNotifications ? 'התראות מושתקות' : 'התראות'}
                                    </button>
                                </>
                            )}
                    </div>
                    </div>
                )}

                {myBusiness && (
                    <div
                        role="tabpanel"
                        id="owner-panel-settings"
                        aria-labelledby="owner-tab-settings"
                        hidden={activeSection !== 'settings' || loading}
                        className="max-w-3xl bg-white rounded-2xl shadow-sm border border-gray-100 px-5 sm:px-6 text-right"
                        dir="rtl"
                    >
                        <div className="py-5 border-b border-gray-100">
                            <h2 className="text-base font-black text-gray-900">הגדרות ומדיניות</h2>
                            <p className="text-[11px] text-gray-400 mt-1">מדיניות ביטול, תזכורות, חלון ההזמנות ורשימת ההמתנה של העסק</p>
                        </div>
                        <div className="divide-y divide-gray-100">
                        <div className="grid grid-cols-1 items-start gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_18rem] sm:items-center sm:gap-8 [&>*]:min-w-0">
                            <div>
                                <span className="block text-xs font-black text-gray-800">⏳ מדיניות ביטול תור עצמי על ידי לקוח:</span>
                                <span className="block text-[11px] text-gray-400">קבע כמה שעות מראש הלקוח רשאי לבטל תור בעצמו באפליקציה</span>
                            </div>
                            <select
                                value={myBusiness.cancellationHours ?? 0}
                                onChange={async (e) => {
                                    const newHours = Number(e.target.value);
                                    try {
                                        await axiosClient.put('/business/update-my-business', {
                                            ...myBusiness,
                                            cancellationHours: newHours
                                        });
                                        setMyBusiness({ ...myBusiness, cancellationHours: newHours });
                                        showToast('מדיניות הביטולים עודכנה בהצלחה!');
                                    } catch {
                                        showToast('נכשלנו בעדכון מדיניות הביטולים.');
                                    }
                                }}
                                className={policyControlClass}
                            >
                                <option value={0}>ללא הגבלת זמן (מותר תמיד)</option>
                                <option value={2}>עד 2 שעות לפני התור</option>
                                <option value={6}>עד 6 שעות לפני התור</option>
                                <option value={12}>עד 12 שעות לפני התור</option>
                                <option value={24}>עד 24 שעות לפני התור</option>
                                <option value={48}>עד 48 שעות לפני התור</option>
                            </select>
                        </div>
                        <div className="grid grid-cols-1 items-start gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_18rem] sm:items-center sm:gap-8 [&>*]:min-w-0">
                            <div>
                                <span className="block text-xs font-black text-gray-800">תזכורת אוטומטית ללקוח לפני התור</span>
                                <span className="block text-[11px] text-gray-400">התזכורת נשלחת לבד. כאן בוחרים כמה זמן מראש</span>
                            </div>
                            <select
                                value={[1, 2, 3].includes(Number(myBusiness.reminderLeadHours)) ? myBusiness.reminderLeadHours : 2}
                                onChange={async (e) => {
                                    const reminderLeadHours = Number(e.target.value);
                                    try {
                                        await axiosClient.put('/business/update-my-business', {
                                            ...myBusiness,
                                            reminderLeadHours,
                                        });
                                        setMyBusiness({ ...myBusiness, reminderLeadHours });
                                        showToast('מועד התזכורת האוטומטית עודכן.');
                                    } catch {
                                        showToast('נכשלנו בעדכון מועד התזכורת.');
                                    }
                                }}
                                className={policyControlClass}
                            >
                                <option value={1}>שעה לפני התור</option>
                                <option value={2}>שעתיים לפני התור</option>
                                <option value={3}>3 שעות לפני התור</option>
                            </select>
                        </div>
                        <div className="grid grid-cols-1 items-start gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_18rem] sm:items-center sm:gap-8 [&>*]:min-w-0">
                            <div>
                                <span className="block text-xs font-black text-gray-800">מדיניות זמן מינימום מראש לקביעת תור</span>
                                <span className="block text-[11px] text-gray-400">משבצות שקרובות מדי לזמן הנוכחי לא יוצגו ללקוחות</span>
                            </div>
                            <select
                                value={[0, 30, 60, 120, 180].includes(Number(myBusiness.minAdvanceMinutes)) ? myBusiness.minAdvanceMinutes : 0}
                                onChange={async (e) => {
                                    const minAdvanceMinutes = Number(e.target.value);
                                    try {
                                        await axiosClient.put('/business/update-my-business', {
                                            ...myBusiness,
                                            minAdvanceMinutes,
                                        });
                                        setMyBusiness({ ...myBusiness, minAdvanceMinutes });
                                        showToast('מדיניות זמן המינימום מראש עודכנה.');
                                    } catch {
                                        showToast('נכשלנו בעדכון מדיניות זמן המינימום.');
                                    }
                                }}
                                className={policyControlClass}
                            >
                                <option value={0}>ללא הגבלה</option>
                                <option value={30}>30 דקות לפני</option>
                                <option value={60}>שעה לפני</option>
                                <option value={120}>שעתיים לפני</option>
                                <option value={180}>3 שעות לפני</option>
                            </select>
                        </div>
                        <div className="grid grid-cols-1 items-start gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_18rem] sm:items-center sm:gap-8 [&>*]:min-w-0">
                            <div>
                                <span className="block text-xs font-black text-gray-800">פתיחת יומן להזמנות עד תאריך</span>
                                <span className="block text-[11px] text-gray-400">לקוחות יוכלו לקבוע תור עד התאריך הזה. התצוגה עוקבת אחרי מתג לוח לועזי / לוח עברי</span>
                            </div>
                            <div className="w-full">
                                {(() => {
                                    const storedUntil = String(myBusiness.bookingOpenUntil || '').slice(0, 10);
                                    const fallbackDays = [14, 30, 60, 90].includes(Number(myBusiness.maxAdvanceDays)) ? Number(myBusiness.maxAdvanceDays) : 30;
                                    const bookingOpenUntilValue = /^\d{4}-\d{2}-\d{2}$/.test(storedUntil)
                                        ? storedUntil
                                        : shiftIsoDays(jerusalemTodayKey(), fallbackDays);
                                    const saveBookingOpenUntil = async (iso: string) => {
                                        if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return;
                                        if (iso < jerusalemTodayKey()) {
                                            showToast('תאריך הפתיחה חייב להיות היום או תאריך עתידי.');
                                            return;
                                        }
                                        try {
                                            await axiosClient.put('/business/update-my-business', {
                                                ...myBusiness,
                                                bookingOpenUntil: iso,
                                            });
                                            setMyBusiness({ ...myBusiness, bookingOpenUntil: iso });
                                            showToast('תאריך פתיחת היומן עודכן.');
                                        } catch {
                                            showToast('נכשלנו בעדכון תאריך פתיחת היומן.');
                                        }
                                    };
                                    return calendarSystem === 'hebrew' ? (
                                        <HebrewDatePicker value={bookingOpenUntilValue} onChange={saveBookingOpenUntil} min={jerusalemTodayKey()} className="bg-gray-50" />
                                    ) : (
                                        <input
                                            type="date"
                                            value={bookingOpenUntilValue}
                                            min={jerusalemTodayKey()}
                                            onChange={(e) => { if (e.target.value) saveBookingOpenUntil(e.target.value); }}
                                            className={policyControlClass}
                                        />
                                    );
                                })()}
                            </div>
                        </div>
                        <div className="grid grid-cols-1 items-start gap-3 py-4 sm:grid-cols-[minmax(0,1fr)_18rem] sm:items-center sm:gap-8 [&>*]:min-w-0">
                            <div>
                                <span className="block text-xs font-black text-gray-800">מדיניות פקיעת רשימת המתנה לפני התור</span>
                                <span className="block text-[11px] text-gray-400">המתנה שלא שובצה עד הזמן הזה לפני התור נמחקת, והלקוח מקבל הודעה</span>
                            </div>
                            <select
                                value={[30, 60, 120, 180].includes(Number(myBusiness.waitlistCutoffMinutes)) ? myBusiness.waitlistCutoffMinutes : 60}
                                onChange={async (e) => {
                                    const waitlistCutoffMinutes = Number(e.target.value);
                                    try {
                                        await axiosClient.put('/business/update-my-business', {
                                            ...myBusiness,
                                            waitlistCutoffMinutes,
                                        });
                                        setMyBusiness({ ...myBusiness, waitlistCutoffMinutes });
                                        showToast('מדיניות פקיעת רשימת ההמתנה עודכנה.');
                                    } catch {
                                        showToast('נכשלנו בעדכון מדיניות רשימת ההמתנה.');
                                    }
                                }}
                                className={policyControlClass}
                            >
                                <option value={30}>30 דקות לפני התור</option>
                                <option value={60}>שעה לפני התור (ברירת מחדל)</option>
                                <option value={120}>שעתיים לפני התור</option>
                                <option value={180}>3 שעות לפני התור</option>
                            </select>
                        </div>
                        </div>
                    </div>
                )}
                {error && <div className="mb-6 p-4 bg-red-50 text-red-700 border border-red-200 rounded-xl text-sm text-right" dir="rtl">{error}</div>}
                {loading ? (
                    <div className="text-center py-12 text-gray-500 text-lg font-medium animate-pulse">טוען את לוח הזמנים...</div>
                ) : !myBusiness ? (
                    <div className="text-center py-16 bg-white rounded-3xl border border-gray-100 shadow-sm max-w-xl mx-auto p-8" dir="rtl">
                        <span className="text-4xl block mb-4 text-center">🏬</span>
                        <h3 className="text-xl font-black text-gray-900 mb-2 text-center">טרם הקמת פרופיל עסקי</h3>
                        <button onClick={() => navigate('/create-business')} className="py-3 px-6 text-sm font-bold rounded-xl text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 shadow-md text-center">הקם פרופיל עסק עכשיו</button>
                    </div>
                ) : (
                    <>
                        <div
                            role="tabpanel"
                            id="owner-panel-calendar"
                            aria-labelledby="owner-tab-calendar"
                            hidden={activeSection !== 'calendar'}
                            className="space-y-6 text-right"
                            dir="rtl"
                        >
                            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden text-right" dir="rtl">
                                <div className="px-6 py-4 border-b border-gray-100 bg-gray-50/50 flex flex-wrap items-center gap-4 w-full" dir="rtl">
                                    <div className="flex flex-wrap items-center gap-3">
                                        <h2 className="text-sm font-black text-gray-800 text-right">
                                            {calendarView === 'DAY'
                                                ? `📅 סדר יום: ${calendarSystem === 'hebrew' ? `${hebrewDayInfo(selectedDate).dateLabel} ${hebrewDayInfo(selectedDate).yearLabel}` : new Date(selectedDate).toLocaleDateString('he-IL')}`
                                                : calendarView === 'WEEK'
                                                    ? '🗓️ פריסה שבועית (7 ימים)'
                                                    : `📆 מבט חודשי (${calendarSystem === 'hebrew' ? hebrewMonthHeading(new Date(selectedDate).getFullYear(), new Date(selectedDate).getMonth() + 1) : new Date(selectedDate).toLocaleDateString('he-IL', { month: 'long', year: 'numeric' })})`}
                                        </h2>
                                        <div className="bg-slate-100 p-1 rounded-xl flex items-center text-[11px] font-black">
                                            <button type="button" onClick={() => chooseCalendarSystem('gregorian')} className={`min-h-8 px-2.5 py-1 rounded-lg transition-all duration-200 cursor-pointer ${calendarSystem === 'gregorian' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-700 hover:bg-slate-200/70'}`}>לוח לועזי</button>
                                            <button type="button" onClick={() => chooseCalendarSystem('hebrew')} className={`min-h-8 px-2.5 py-1 rounded-lg transition-all duration-200 cursor-pointer ${calendarSystem === 'hebrew' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-700 hover:bg-slate-200/70'}`}>לוח עברי</button>
                                        </div>
                                        <div className="bg-slate-100 p-1 rounded-xl flex items-center gap-1 text-[11px] font-black">
                                            {[
                                                { id: 'DAY', label: 'יום' },
                                                { id: 'WEEK', label: 'שבוע' },
                                                { id: 'MONTH', label: 'חודש' },
                                            ].map((v) => (
                                                <button
                                                    key={v.id}
                                                    type="button"
                                                    onClick={() => setCalendarView(v.id as any)}
                                                    className={`min-h-8 px-2.5 py-1 rounded-lg transition-all duration-200 cursor-pointer ${calendarView === v.id
                                                        ? 'bg-blue-600 text-white shadow-sm'
                                                        : 'text-slate-700 hover:bg-slate-200/70'
                                                        }`}
                                                >
                                                    {v.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-2.5">
                                        <button
                                            type="button"
                                            onClick={() => setShowSmartBiModal(true)}
                                            className="inline-flex items-center min-h-9 px-3.5 py-2 bg-white hover:bg-violet-50 text-violet-700 border border-violet-200 text-xs font-black rounded-xl transition-all duration-200 cursor-pointer"
                                        >
                                            ⚡ בינה עסקית וממלא חורים
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => {
                                                setClosureStart(selectedDate);
                                                setClosureEnd(selectedDate);
                                                setClosureAnchor(null);
                                                setClosureMonth(selectedDate.slice(0, 7));
                                                if (myBusiness?.id) fetchBlockedTimes(myBusiness.id);
                                                setShowBlockModal(true);
                                            }}
                                            className="px-3 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-black rounded-xl transition-all cursor-pointer"
                                        >
                                            חופשות וסגירת עסק
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => {
                                                setManualDate(selectedDate);
                                                setShowManualModal(true);
                                            }}
                                            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-black rounded-xl shadow-xs transition-all cursor-pointer"
                                        >
                                            + הוסף תור ידני
                                        </button>
                                        <span className="text-[10px] bg-blue-50 text-blue-700 px-2.5 py-0.5 rounded-full font-bold">סה"כ: {countedAppointmentTotal} תורים</span>
                                    </div>

                                </div>

                                <div className="p-6 text-right">
                                    {calendarView === 'MONTH' ? (
                                        <div>
                                            <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-black text-gray-400 mb-2">
                                                {['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'].map((d) => (
                                                    <div key={d} className="py-1">{d}</div>
                                                ))}
                                            </div>
                                            <div className="grid grid-cols-7 gap-1.5">
                                                {(() => {
                                                    const base = new Date(selectedDate);
                                                    const year = base.getFullYear();
                                                    const month = base.getMonth();
                                                    const firstDayIndex = new Date(year, month, 1).getDay();
                                                    const daysInMonth = new Date(year, month + 1, 0).getDate();
                                                    const cells = [];

                                                    for (let i = 0; i < firstDayIndex; i++) {
                                                        cells.push(<div key={`empty-${i}`} className="h-16 rounded-xl bg-gray-50/40" />);
                                                    }

                                                    for (let day = 1; day <= daysInMonth; day++) {
                                                        const cellDateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                                                        const count = appointments.filter(
                                                            (a: any) => new Date(a.date).toISOString().split('T')[0] === cellDateStr
                                                        ).length;
                                                        const isSelected = cellDateStr === selectedDate;
                                                        const heb = calendarSystem === 'hebrew' ? hebrewDayInfo(cellDateStr) : null;

                                                        cells.push(
                                                            <button
                                                                key={day}
                                                                type="button"
                                                                onClick={() => {
                                                                    setSelectedDate(cellDateStr);
                                                                    setCalendarView('DAY');
                                                                }}
                                                                className={`${heb ? 'min-h-[4.6rem]' : 'h-16'} p-1.5 rounded-xl border text-right flex flex-col justify-between transition-all cursor-pointer ${isSelected
                                                                    ? 'border-blue-600 bg-blue-50/60'
                                                                    : heb?.holiday
                                                                        ? 'border-red-100 bg-red-50/40 hover:border-red-200'
                                                                        : count > 0
                                                                        ? 'border-indigo-100 bg-indigo-50/30 hover:border-indigo-300'
                                                                        : 'border-gray-100 bg-white hover:bg-gray-50'
                                                                    }`}
                                                            >
                                                                <span className={`${heb ? 'text-[10px] leading-tight' : 'text-xs'} font-black text-gray-800`}>{heb ? heb.dateLabel : day}</span>
                                                                {heb?.holiday && (
                                                                    <span className="text-[8px] font-black text-red-600 leading-tight">{heb.holiday}</span>
                                                                )}
                                                                {count > 0 && (
                                                                    <span className="px-1.5 py-0.5 bg-blue-600 text-white text-[9px] font-black rounded-md self-end">
                                                                        {count} תורים
                                                                    </span>
                                                                )}
                                                            </button>
                                                        );
                                                    }
                                                    return cells;
                                                })()}
                                            </div>
                                        </div>
                                    ) : (


                                        appointments.length === 0 ? (
                                            <div className="text-center py-12 text-xs font-bold text-gray-400 bg-white rounded-xl border border-dashed border-gray-200">אין תורים רשומים ביומן לתאריך זה.</div>
                                        ) : (
                                            <div className="space-y-4" dir="rtl">
                                                {appointments.map((app: any) => {
                                                    const isPending = app.status === 'PENDING' || app.status === 'WAITING';
                                                    const isCanceled = app.status === 'CANCELED';
                                                    const isNoShow = app.status === 'NO_SHOW';
                                                    const isLiveNow = isLiveEntryWindow(app, slotNow);
                                                    const showTicket = Boolean((myBusiness?.hasWaitingRoomAddon || myBusiness?.hasKioskAddon) && app.queueTicketNumber);

                                                    return (
                                                        <div key={app.id} className={`p-4 rounded-xl shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-right ${isCanceled || isNoShow ? 'opacity-50 bg-gray-50/40 border border-gray-100' : isLiveNow ? 'bg-emerald-50 border-2 border-emerald-400 ring-2 ring-emerald-300 shadow-lg shadow-emerald-200' : 'bg-white border border-gray-100'}`} dir="rtl">
                                                            <div className="text-right">
                                                                {calendarView === 'WEEK' && (
                                                                    <span className="inline-block mb-1 px-2 py-0.5 bg-blue-50 text-blue-700 text-[10px] font-black rounded-md">
                                                                        📆 {calendarSystem === 'hebrew'
                                                                            ? (() => {
                                                                                const shown = new Date(app.date);
                                                                                const key = `${shown.getFullYear()}-${String(shown.getMonth() + 1).padStart(2, '0')}-${String(shown.getDate()).padStart(2, '0')}`;
                                                                                const heb = hebrewDayInfo(key);
                                                                                return `${heb.dateLabel}${heb.holiday ? ` · ${heb.holiday}` : ''}`;
                                                                            })()
                                                                            : new Date(app.date).toLocaleDateString('he-IL', { weekday: 'long', day: '2-digit', month: '2-digit' })}
                                                                    </span>
                                                                )}

                                                                <div className="flex flex-wrap items-center gap-2">
                                                                    <p className="text-sm font-black text-gray-900 text-right">{app.client?.name || app.walkInName || 'לקוח/ה במערכת'}</p>
                                                                    {isLiveNow && (
                                                                        <span className="px-2 py-0.5 text-[10px] font-black rounded-full bg-emerald-500 text-white animate-pulse shadow-md shadow-emerald-300">הגיע זמן התור כעת!</span>
                                                                    )}
                                                                    {showTicket && (
                                                                        <span className="px-2 py-0.5 text-[10px] font-black rounded-full bg-slate-900 text-white">מס׳ {app.queueTicketNumber}</span>
                                                                    )}
                                                                    {myBusiness?.smartBiEnabled !== false && app.client && (
                                                                        <span
                                                                            className={`px-2 py-0.5 text-[10px] font-black rounded-full ${(app.client.reliabilityScore ?? 100) >= 80
                                                                                ? 'bg-emerald-50 text-emerald-700'
                                                                                : (app.client.reliabilityScore ?? 100) >= 60
                                                                                    ? 'bg-amber-50 text-amber-700'
                                                                                    : 'bg-red-100 text-red-700'
                                                                                }`}
                                                                        >
                                                                            אמינות {app.client.reliabilityScore ?? 100}%
                                                                        </span>
                                                                    )}
                                                                    {myBusiness?.smartBiEnabled !== false && (app.client?.noShowCount || 0) > 0 && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={async () => {
                                                                                try {
                                                                                    await axiosClient.post(`/smart-bi/reset-reliability/${app.client.id}`);
                                                                                    setAppointments((prev: any[]) => prev.map((item) => item.client?.id === app.client.id ? { ...item, client: { ...item.client, noShowCount: 0, reliabilityScore: 100 } } : item));
                                                                                    showToast('ציון האמינות שוקם ל-100!');
                                                                                } catch {
                                                                                    showToast('נכשלנו באיפוס ציון האמינות.');
                                                                                }
                                                                            }}
                                                                            className="text-[10px] font-bold text-indigo-600 hover:underline cursor-pointer"
                                                                        >
                                                                            (אפס מונה)
                                                                        </button>
                                                                    )}
                                                                </div>

                                                                <p className="text-xs font-bold text-cyan-600 text-right mt-0.5">{app.service?.name || 'שירות טיפול'}</p>
                                                                {app.staffName && (
                                                                    <span className="inline-block mt-1 px-2 py-0.5 bg-indigo-50 text-indigo-700 text-[10px] font-black rounded-md">
                                                                        👤 איש צוות: {app.staffName}
                                                                    </span>
                                                                )}
                                                                <p className="text-xs text-gray-400 font-medium text-right mt-1">⏱ שעות: <span className="font-bold text-gray-700">{displayClock(app.startTime)} - {displayClock(app.endTime)}</span> | 📞 נייד: {app.client?.phone || 'לא הוזן'}</p>
                                                            </div>

                                                            <div className="flex items-center gap-2 justify-end">
                                                                {isPending ? (
                                                                    <div className="flex items-center gap-1.5" dir="rtl">
                                                                        <button type="button" onClick={async () => { try { const res = await axiosClient.put(`/appointments/${app.id}/approve`); setAppointments((prev: any[]) => prev.map((item) => item.id === app.id ? { ...item, ...(res.data?.appointment || {}), status: 'CONFIRMED' } : item)); showToast('התור אושר ביומן.'); } catch (err: any) { showToast(err.response?.data?.error || 'לא הצלחנו לאשר את התור.'); } }} className="px-2.5 py-1 bg-green-50 text-green-700 border border-green-200 text-[10px] font-bold rounded-lg cursor-pointer">✓ אשר תור</button>
                                                                        <button
                                                                            type="button"
                                                                            onClick={async () => {
                                                                                const ok = await showConfirm({
                                                                                    title: 'דחיית תור',
                                                                                    message: 'האם לדחות תור זה?',
                                                                                    confirmText: 'כן, דחה תור',
                                                                                    cancelText: 'חזרה',
                                                                                    isDanger: true,
                                                                                });
                                                                                if (!ok) return;
                                                                                try {
                                                                                    await axiosClient.put(`/appointments/${app.id}/reject`);
                                                                                    setAppointments((prev: any[]) => prev.map((item) => item.id === app.id ? { ...item, status: 'CANCELED' } : item));
                                                                                    showToast('התור נדחה.');
                                                                                } catch (err: any) {
                                                                                    showToast(err.response?.data?.error || 'לא הצלחנו לדחות את התור.');
                                                                                }
                                                                            }}
                                                                            className="px-2.5 py-1 bg-red-50 text-red-700 border border-red-200 text-[10px] font-bold rounded-lg cursor-pointer"
                                                                        >
                                                                            ✕ דחה תור
                                                                        </button>
                                                                    </div>
                                                                ) : isCanceled ? (
                                                                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-gray-100 text-gray-400 border border-gray-200/50">בוטל</span>
                                                                ) : isNoShow ? (
                                                                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-red-50 text-red-700 border border-red-100">לא הגיע</span>
                                                                ) : (
                                                                    <div className="flex items-center gap-3">
                                                                        {app.status === 'PAID' ? (
                                                                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-100">בוצע ושולם ✓</span>
                                                                        ) : (
                                                                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-green-50 text-green-700 border border-green-100">מאושר</span>
                                                                        )}
                                                                        {myBusiness?.hasWaitingRoomAddon && app.status !== 'PAID' && (() => {
                                                                            const canCall = hasAppointmentStartArrived(app, slotNow);
                                                                            return (
                                                                            <button
                                                                                type="button"
                                                                                disabled={!canCall || callingId === app.id}
                                                                                title={canCall ? undefined : 'הקריאה מתבצעת אוטומטית בשעת התור'}
                                                                                onClick={() => callOwnerClient(app)}
                                                                                className={`px-2.5 py-0.5 rounded-full text-[10px] font-black text-white ${canCall ? 'bg-emerald-600 cursor-pointer' : 'bg-gray-300 cursor-not-allowed'} disabled:opacity-60`}
                                                                            >
                                                                                {callingId === app.id ? 'קורא...' : !canCall ? 'ממתין לשעת התור' : app.calledAt ? 'קרא שוב' : 'קרא ללקוח'}
                                                                            </button>
                                                                            );
                                                                        })()}
                                                                        {app.clientConfirmed && app.status !== 'PAID' && (
                                                                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
                                                                                ✅ אישר הגעה
                                                                            </span>
                                                                        )}

                                                                        {(app.client?.id || app.clientId) && (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => setSelectedClientIdForCrm(app.client?.id || app.clientId)}
                                                                                className="px-2 py-0.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[10px] font-black rounded-lg transition-all cursor-pointer"
                                                                            >
                                                                                📂 תיק לקוח
                                                                            </button>
                                                                        )}
                                                                        {app.status !== 'PAID' && (() => {
                                                                            const started = appointmentHasStarted(app, nowTick);
                                                                            const lockedTitle = 'הכפתור ייפתח ברגע ששעת התור מגיעה';
                                                                            return (
                                                                                <span title={started ? undefined : lockedTitle} className="inline-flex">
                                                                                    <button
                                                                                        type="button"
                                                                                        disabled={!started}
                                                                                        onClick={() => setNoShowConfirmApp(app)}
                                                                                        className={`px-2 py-0.5 text-[10px] font-black rounded-lg border ${started ? 'bg-red-50 hover:bg-red-100 text-red-700 border-red-200 cursor-pointer' : 'bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed'}`}
                                                                                    >
                                                                                        לא הגיע
                                                                                    </button>
                                                                                </span>
                                                                            );
                                                                        })()}

                                                                        <button
                                                                            type="button"
                                                                            aria-pressed={Boolean(app.isUnpaid)}
                                                                            onClick={async () => {
                                                                                try {
                                                                                    const res = await axiosClient.put(`/appointments/${app.id}/unpaid`, { isUnpaid: !app.isUnpaid });
                                                                                    const nextUnpaid = Boolean(res.data?.appointment?.isUnpaid);
                                                                                    setAppointments((prev: any[]) => prev.map((item) => item.id === app.id ? { ...item, ...(res.data?.appointment || {}), isUnpaid: nextUnpaid } : item));
                                                                                    showToast(nextUnpaid ? 'התור סומן כלא שולם.' : 'סימון לא שילם הוסר.');
                                                                                } catch (err: any) {
                                                                                    showToast(err.response?.data?.error || 'לא הצלחנו לעדכן את סימון התשלום.');
                                                                                }
                                                                            }}
                                                                            className={`px-2.5 py-0.5 text-[10px] font-black rounded-lg border cursor-pointer ${app.isUnpaid ? 'bg-amber-500 text-white border-amber-500' : 'bg-amber-50 text-amber-800 border-amber-200'}`}
                                                                        >
                                                                            לא שילם
                                                                        </button>

                                                                        <button
                                                                            type="button"
                                                                            onClick={async () => {
                                                                                const ok = await showConfirm({
                                                                                    title: 'ביטול תור',
                                                                                    message: 'האם לבטל תור זה? (אם התור כבר נסכם בהכנסות, הסכום ייגרע אוטומטית)',
                                                                                    confirmText: 'כן, בטל תור',
                                                                                    cancelText: 'חזרה',
                                                                                    isDanger: true,
                                                                                });
                                                                                if (!ok) return;
                                                                                try {
                                                                                    await axiosClient.put(`/appointments/${app.id}/reject`);
                                                                                    setAppointments((prev: any[]) => prev.map((item) => item.id === app.id ? { ...item, status: 'CANCELED' } : item));
                                                                                    showToast('התור בוטל והסכום עודכן.');
                                                                                } catch (err: any) {
                                                                                    showToast(err.response?.data?.error || 'לא הצלחנו לבטל את התור.');
                                                                                }
                                                                            }}
                                                                            className="text-[10px] text-red-500 hover:text-red-700 font-bold underline cursor-pointer"
                                                                        >
                                                                            ביטול תור
                                                                        </button>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        ))}

                                </div>
                            </div>

                            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden text-right" dir="rtl">
                                <div className="px-6 py-4 border-b border-gray-100 bg-red-50/30 text-right flex justify-between items-center w-full" dir="rtl">
                                    <h3 className="text-xs font-black text-red-800 text-right">🔔 לקוחות בהמתנה להיום ({new Date(selectedDate).toLocaleDateString('he-IL')})</h3>
                                    <span className="text-[10px] bg-red-100 text-red-700 px-2 py-0.5 rounded-full font-bold">{waitlist.length} ממתינים</span>
                                </div>

                                <div className="p-5 text-right">
                                    {waitlist.length === 0 ? (
                                        <div className="text-center py-6 text-[11px] font-bold text-gray-400 bg-gray-50/50 rounded-xl border border-dashed border-gray-200 p-4">אין לקוחות ברשימת ההמתנה לתאריך זה.</div>
                                    ) : (
                                        <div className="space-y-3" dir="rtl">
                                            {waitlist.map((waitItem: any) => (
                                                <div key={waitItem.id} className="p-3 bg-red-50/20 border border-red-100/50 rounded-xl flex items-center justify-between gap-3 text-right" dir="rtl">
                                                    <div className="text-right">
                                                        <p className="text-xs font-black text-gray-800 text-right">{waitItem.client?.name}</p>
                                                        <p className="text-[10px] font-bold text-red-600 text-right mt-0.5">מבקש: {waitItem.service?.name} | 📞 {waitItem.client?.phone}</p>
                                                    </div>
                                                    <div className="flex flex-col items-end gap-2 shrink-0">
                                                        <p className="max-w-[9.5rem] text-[10px] font-medium leading-snug text-gray-400 text-right">השיבוץ מתבצע אוטומטית כשמתפנה תור</p>
                                                        <button
                                                            type="button"
                                                            onClick={async () => {
                                                                const ok = await showConfirm({
                                                                    title: 'הסרה מרשימת המתנה',
                                                                    message: `להסיר את ${waitItem.client?.name || 'הלקוח'} מרשימת ההמתנה? תישלח אליו הודעה שהבקשה בוטלה על ידי העסק.`,
                                                                    confirmText: 'הסר מהמתנה',
                                                                    cancelText: 'ביטול',
                                                                    isDanger: true,
                                                                });
                                                                if (!ok) return;
                                                                try {
                                                                    await axiosClient.delete(`/appointments/waitlist/${waitItem.id}`);
                                                                    setWaitlist((prev) => prev.filter((item) => item.id !== waitItem.id));
                                                                    showToast('הלקוח הוסר מרשימת ההמתנה ונשלחה אליו הודעה.');
                                                                } catch (err: any) {
                                                                    showToast(err.response?.data?.error || 'לא הצלחנו להסיר את ההמתנה.');
                                                                }
                                                            }}
                                                            className="px-2.5 py-1 rounded-lg bg-white border border-red-200 text-red-600 text-[10px] font-black cursor-pointer hover:bg-red-50"
                                                        >
                                                            הסר מהמתנה
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                        <div
                            role="tabpanel"
                            id="owner-panel-staff"
                            aria-labelledby="owner-tab-staff"
                            hidden={activeSection !== 'staff'}
                            className="max-w-3xl space-y-8 text-right"
                            dir="rtl"
                        >
                            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 text-right animate-fade-in" dir="rtl">
                                <h3 className="text-base font-black text-gray-900 mb-1.5 text-right">
                                    {editingStaffId ? '📝 עריכת פרטי עובד' : '👤 ניהול צוות עובדים'}
                                </h3>
                                <p className="text-[11px] text-gray-400 font-medium mb-4 text-right">הוסף מטפלים, ספרים או אנשי שירות ושלוט בפרטיהם ובמשמרותיהם</p>

                                <form onSubmit={handleAddOrUpdateStaff} className="space-y-3 mb-4 border-b border-gray-50 pb-4" dir="rtl">
                                    <input
                                        type="text"
                                        placeholder="שם המטפל/ת (לדוגמה: דניאל)"
                                        required
                                        value={staffName}
                                        onChange={(e) => setStaffName(e.target.value)}
                                        className="w-full px-3 py-2 border border-gray-200 bg-gray-50 rounded-xl text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500 text-right"
                                    />
                                    <div className="flex items-center gap-4">
                                        <div className="w-16 h-16 rounded-full overflow-hidden border-2 border-white shadow-md bg-slate-100 shrink-0">
                                            {staffImage ? (
                                                <img src={staffImage} alt="תמונת איש צוות" className="w-full h-full object-cover" />
                                            ) : (
                                                <div className="w-full h-full flex items-center justify-center text-slate-400 text-xl">👤</div>
                                            )}
                                        </div>
                                        <div className="flex flex-wrap items-center gap-2">
                                            <label className="cursor-pointer inline-flex items-center min-h-9 px-3.5 py-2 rounded-xl bg-white text-slate-700 border border-slate-200 text-[11px] font-black hover:bg-slate-100 transition-all duration-200">
                                                {staffImage ? 'החלפת תמונה' : 'העלאת תמונה'}
                                                <input
                                                    type="file"
                                                    accept="image/*"
                                                    className="hidden"
                                                    onChange={(e) => {
                                                        const file = e.target.files?.[0];
                                                        if (!file) return;
                                                        const reader = new FileReader();
                                                        reader.onloadend = () => setStaffImage(reader.result as string);
                                                        reader.readAsDataURL(file);
                                                        e.target.value = '';
                                                    }}
                                                />
                                            </label>
                                            {staffImage && (
                                                <button
                                                    type="button"
                                                    onClick={async () => {
                                                        const ok = await showConfirm({
                                                            title: 'הסרת תמונת עובד',
                                                            message: 'להסיר את תמונת איש הצוות?',
                                                            confirmText: 'כן, הסר',
                                                            cancelText: 'ביטול',
                                                            isDanger: true,
                                                        });

                                                        if (!ok) return;

                                                        try {
                                                            setStaffImage('');
                                                            if (editingStaffId) {
                                                                await axiosClient.put(`/business/staff/${editingStaffId}`, {
                                                                    name: staffName,
                                                                    imageUrl: ""
                                                                });
                                                                showToast('תמונת העובד נמחקה בהצלחה מהמערכת!');
                                                                const businessRes = await axiosClient.get('/business/my-business');
                                                                setMyBusiness(businessRes.data.business);
                                                            } else {
                                                                showToast('תמונת העובד אופסה.');
                                                            }
                                                        } catch (err) {
                                                            showToast('נכשלנו במחיקת תמונת העובד מהשרת.');
                                                        }
                                                    }}
                                                    className="px-3 py-1.5 rounded-full bg-white text-red-600 border border-red-200 text-[11px] font-black cursor-pointer"
                                                >
                                                    הסרה
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                    {myBusiness?.services && myBusiness.services.length > 0 && (
                                        <div className="bg-gray-50 p-3 rounded-xl border border-gray-200 text-right">
                                            <label className="block text-[11px] font-black text-gray-700 mb-1.5">
                                                ✂️ אילו שירותים עובד זה מבצע? (אם לא סומן כלום — מבצע הכל)
                                            </label>
                                            <div className="flex flex-wrap gap-1.5">
                                                {myBusiness.services.map((srv: any) => {
                                                    const isChecked = staffServiceIds.includes(srv.id);
                                                    return (
                                                        <button
                                                            key={srv.id}
                                                            type="button"
                                                            onClick={() => {
                                                                setStaffServiceIds(prev =>
                                                                    isChecked ? prev.filter(id => id !== srv.id) : [...prev, srv.id]
                                                                );
                                                            }}
                                                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${isChecked
                                                                ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                                                                : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-100'
                                                                }`}
                                                        >
                                                            {isChecked ? '✓ ' : '+ '}{srv.name}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}

                                    <button type="submit" disabled={isAddingStaff} className="w-full py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-sm text-center">
                                        {editingStaffId ? 'עדכן איש צוות' : 'הוסף עובד לצוות'}
                                    </button>
                                    {editingStaffId && (
                                        <button type="button" onClick={() => { setEditingStaffId(null); setStaffName(''); setStaffImage(''); }} className="w-full mt-1 py-1 bg-gray-100 text-gray-600 text-xs font-bold rounded-xl text-center">ביטול עריכה</button>
                                    )}
                                </form>

                                <div className="space-y-2 max-h-48 overflow-y-auto pr-1" dir="rtl">
                                    {(!myBusiness?.staff || myBusiness.staff.length === 0) ? (
                                        <p className="text-xs text-gray-400 font-medium italic text-right py-4">אין עובדים רשומים במערכת.</p>
                                    ) : (
                                        myBusiness.staff.map((member: any) => (
                                            <div key={member.id} className="flex items-center justify-between p-2 rounded-xl border border-gray-50 bg-gray-50/40 text-right" dir="rtl">
                                                <div className="flex items-center gap-2.5 text-right">
                                                    {member.imageUrl ? (
                                                        <img src={member.imageUrl} alt={member.name} className="w-7 h-7 rounded-full object-cover border border-white shadow-sm" />
                                                    ) : (
                                                        <div className="w-7 h-7 rounded-full bg-slate-200 text-slate-600 text-[9px] font-black flex items-center justify-center shadow-inner">{member.name.substring(0, 2).toUpperCase()}</div>
                                                    )}
                                                    <span className="text-xs font-bold text-gray-800 text-right">{member.name}</span>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => setAccessStaffMember(member)}
                                                    className={`text-[10px] font-black min-h-8 px-2.5 py-1 rounded-lg cursor-pointer border transition-all duration-200 ${member.userId
                                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                                                        }`}
                                                >
                                                    {member.userId ? '🔐 פעיל' : '🔑 גישה'}
                                                </button>

                                                <div className="flex gap-1.5 items-center">
                                                    <button type="button" onClick={() => openStaffScheduleModal(member)} className="text-[10px] bg-white text-slate-700 border border-slate-200 px-2.5 py-1 rounded-lg hover:bg-slate-100 font-black cursor-pointer transition-all duration-200">משמרות והפסקות</button>
                                                    <button type="button" onClick={() => startEditStaff(member)} className="text-[10px] text-blue-500 hover:underline font-black p-1 cursor-pointer">ערוך</button>
                                                    <button type="button" onClick={() => handleDeleteStaff(member.id)} className="text-[10px] text-red-500 hover:underline font-black p-1 cursor-pointer">מחק</button>
                                                </div>
                                            </div>
                                        ))
                                    )}
                                </div>
                            </div>

                            <WorkingHoursPanel
                                myBusiness={myBusiness}
                                setMyBusiness={setMyBusiness}
                                onStaffRefresh={(fresh) => {
                                    if (!scheduleStaff?.id) return;
                                    const updated = fresh?.staff?.find((member: any) => member.id === scheduleStaff.id);
                                    if (!updated) return;
                                    openStaffScheduleModal(updated, fresh);
                                }}
                            />
                        </div>
                        <div
                            role="tabpanel"
                            id="owner-panel-services"
                            aria-labelledby="owner-tab-services"
                            hidden={activeSection !== 'services'}
                            className="max-w-3xl text-right"
                            dir="rtl"
                        >
                            <ServicesPanel myBusiness={myBusiness} setMyBusiness={setMyBusiness} />
                        </div>
                    </>
                )}
            </main>
            {selectedClientIdForCrm && myBusiness && (
                <ClientProfileModal
                    businessId={myBusiness.id}
                    businessName={myBusiness.name}
                    clientId={selectedClientIdForCrm}
                    onClose={() => setSelectedClientIdForCrm(null)}
                />
            )}
                        {accessStaffMember && myBusiness && (
                <StaffAccessModal
                    staff={accessStaffMember}
                    businessName={myBusiness.name}
                    onClose={() => setAccessStaffMember(null)}
                    onUpdated={async () => {
                        try {
                            const businessRes = await axiosClient.get('/business/my-business');
                            setMyBusiness(businessRes.data.business);
                        } catch {
                            showToast('הפרטים נשמרו, אך רענון הצוות נכשל.');
                        }
                    }}
                />
            )}

            {showSmartBiModal && myBusiness && (
                <SmartBiPanel
                    myBusiness={myBusiness}
                    setMyBusiness={setMyBusiness}
                    selectedDate={selectedDate}
                    onClose={() => setShowSmartBiModal(false)}
                />
            )}
            {noShowConfirmApp && (
                <div
                    dir="rtl"
                    style={{ zIndex: 9999 }}
                    className="fixed inset-0 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4"
                    onClick={() => setNoShowConfirmApp(null)}
                >
                    <div
                        className="bg-white rounded-3xl shadow-2xl border border-gray-100 max-w-md w-full p-6 text-right space-y-4"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center gap-3">
                            <div className="w-11 h-11 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center text-xl font-black">
                                🚫
                            </div>
                            <div>
                                <h3 className="text-base font-black text-gray-900">דיווח אי-הגעה לתור</h3>
                                <p className="text-xs text-gray-500 font-bold">
                                    לקוח: {noShowConfirmApp.client?.name || 'לקוח'} • שעה {displayClock(noShowConfirmApp.startTime)}
                                </p>
                            </div>
                        </div>

                        <p className="text-xs text-gray-600 leading-relaxed bg-gray-50 p-3.5 rounded-2xl border border-gray-100">
                            התור יסומן כאי-הגעה ולא ייספר בהכנסות, וציון האמינות של הלקוח יתעדכן אוטומטית בהתאם להגדרות העסק.
                        </p>

                        <div className="flex items-center justify-end gap-2.5 pt-2">
                            <button
                                type="button"
                                onClick={() => setNoShowConfirmApp(null)}
                                className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-black rounded-xl cursor-pointer"
                            >
                                ביטול
                            </button>
                            <button
                                type="button"
                                onClick={async () => {
                                    const targetApp = noShowConfirmApp;
                                    setNoShowConfirmApp(null);
                                    try {
                                        const res = await axiosClient.post(`/smart-bi/no-show/${targetApp.id}`);
                                        const updatedClient = res.data?.client;
                                        setAppointments((prev: any[]) =>
                                            prev.map((item) =>
                                                item.id === targetApp.id
                                                    ? {
                                                        ...item,
                                                        status: 'NO_SHOW',
                                                        client: updatedClient ? { ...item.client, ...updatedClient } : item.client,
                                                    }
                                                    : item
                                            )
                                        );
                                    } catch (err: any) {
                                        showToast(err.response?.data?.error || 'נכשלנו בעדכון התור.');
                                    }
                                }}
                                className="px-5 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-black rounded-xl shadow-sm cursor-pointer"
                            >
                                אשר דיווח אי-הגעה
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {scheduleStaff && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-4" dir="rtl">
                    <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-gray-100 max-h-[85vh] flex flex-col text-right">
                        <div className="flex items-center justify-between border-b pb-3 mb-4">
                            <div>
                                <h3 className="text-base font-black text-gray-900">⏰ משמרות והפסקות: {scheduleStaff.name}</h3>
                                <p className="text-[11px] text-gray-400">השעות מוגבלות אוטומטית לשעות הפתיחה של העסק</p>
                            </div>
                            <button type="button" onClick={() => setScheduleStaff(null)} className="w-8 h-8 rounded-full bg-gray-100 text-gray-600 font-black cursor-pointer">✕</button>
                        </div>

                        <div className="flex-1 overflow-y-auto space-y-3 pr-1">
                            {['יום ראשון', 'יום שני', 'יום שלישי', 'יום רביעי', 'חמישי', 'יום שישי', 'שבת'].map((dayLabel, dayIdx) => {
                                const bizDay = myBusiness?.workingHours?.find((h: any) => h.day === dayIdx);
                                const isBusinessOpen = bizDay && bizDay.isOpen;
                                const currentDay = staffHours.find(h => h.day === dayIdx) || { day: dayIdx, isOpen: false, openTime: '09:00', closeTime: '17:00' };
                                const dayBreaks = staffBreaks.map((b, idx) => ({ ...b, originalIdx: idx })).filter(b => b.day === dayIdx);

                                return (
                                    <div key={dayIdx} className={`p-3 rounded-2xl border text-xs ${!isBusinessOpen ? 'bg-gray-100/70 opacity-60' : 'bg-gray-50'}`}>
                                        <div className="flex items-center justify-between">
                                            <span className="font-black text-gray-800">{dayLabel}</span>
                                            {!isBusinessOpen ? (
                                                <span className="text-[10px] font-bold text-red-500 bg-red-50 px-2.5 py-0.5 rounded-full">העסק סגור</span>
                                            ) : (
                                                <button
                                                    type="button"
                                                    onClick={() => setStaffHours(prev => prev.map(h => h.day === dayIdx ? { ...h, isOpen: !h.isOpen } : h))}
                                                    className={`px-3 py-1 rounded-full text-[10px] font-black cursor-pointer ${currentDay.isOpen ? 'bg-emerald-500 text-white' : 'bg-gray-200 text-gray-500'}`}
                                                >
                                                    {currentDay.isOpen ? '● עובד' : '○ חופש'}
                                                </button>
                                            )}
                                        </div>

                                        {isBusinessOpen && currentDay.isOpen && (
                                            <div className="mt-2.5 pt-2.5 border-t border-gray-200/70 space-y-2">
                                                <div className="flex items-center justify-between text-[10px] text-gray-400">
                                                    <span>טווח מותר בעסק: {displayClock(bizDay.openTime)} - {displayClock(bizDay.closeTime)}</span>
                                                </div>
                                                <div className="grid grid-cols-2 gap-2">
                                                    <div className="flex items-center gap-1.5">
                                                        <span className="text-[10px] font-bold text-gray-500">התחלה:</span>
                                                        <input
                                                            type="time"
                                                            min={bizDay.openTime}
                                                            max={timeInputMax(bizDay.closeTime)}
                                                            value={timeInputValue(currentDay.openTime)}
                                                            onChange={(e) => setStaffHours(prev => prev.map(h => h.day === dayIdx ? { ...h, openTime: e.target.value } : h))}
                                                            className="w-full border rounded-lg px-2 py-1 text-center bg-white font-bold"
                                                        />
                                                    </div>
                                                    <div className="flex items-center gap-1.5">
                                                        <span className="text-[10px] font-bold text-gray-500">סיום:</span>
                                                        <input
                                                            type="time"
                                                            min={isMidnightEnd(bizDay.closeTime) ? undefined : bizDay.openTime}
                                                            max={timeInputMax(bizDay.closeTime)}
                                                            value={timeInputValue(currentDay.closeTime)}
                                                            onChange={(e) => setStaffHours(prev => prev.map(h => h.day === dayIdx ? { ...h, closeTime: e.target.value } : h))}
                                                            className="w-full border rounded-lg px-2 py-1 text-center bg-white font-bold"
                                                        />
                                                    </div>
                                                </div>

                                                <div className="pt-1 space-y-1.5">
                                                    <div className="flex items-center justify-between">
                                                        <span className="text-[10px] font-bold text-gray-500">הפסקות ביום זה ({dayBreaks.length}):</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => setStaffBreaks(prev => [...prev, { day: dayIdx, startTime: '13:00', endTime: '13:30' }])}
                                                            className="text-[10px] font-black text-blue-600 hover:underline cursor-pointer"
                                                        >
                                                            + הוסף הפסקה
                                                        </button>
                                                    </div>

                                                    {dayBreaks.map((brk) => (
                                                        <div key={brk.originalIdx} className="flex items-center gap-2 bg-white p-1.5 rounded-xl border border-gray-200">
                                                            <span className="text-[10px] text-gray-400">מ-</span>
                                                            <input
                                                                type="time"
                                                                min={currentDay.openTime}
                                                                max={timeInputMax(currentDay.closeTime)}
                                                                value={timeInputValue(brk.startTime)}
                                                                onChange={(e) => setStaffBreaks(prev => prev.map((item, i) => i === brk.originalIdx ? { ...item, startTime: e.target.value } : item))}
                                                                className="border rounded px-1.5 py-0.5 text-center text-[11px] font-bold"
                                                            />
                                                            <span className="text-[10px] text-gray-400">עד-</span>
                                                            <input
                                                                type="time"
                                                                min={isMidnightEnd(currentDay.closeTime) ? undefined : currentDay.openTime}
                                                                max={timeInputMax(currentDay.closeTime)}
                                                                value={timeInputValue(brk.endTime)}
                                                                onChange={(e) => setStaffBreaks(prev => prev.map((item, i) => i === brk.originalIdx ? { ...item, endTime: e.target.value } : item))}
                                                                className="border rounded px-1.5 py-0.5 text-center text-[11px] font-bold"
                                                            />
                                                            <button
                                                                type="button"
                                                                onClick={() => setStaffBreaks(prev => prev.filter((_, i) => i !== brk.originalIdx))}
                                                                className="mr-auto text-red-500 hover:text-red-700 font-black text-xs px-1.5 cursor-pointer"
                                                                title="מחק הפסקה"
                                                            >
                                                                ✕
                                                            </button>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>

                        <div className="pt-4 mt-3 border-t flex gap-3">
                            <button
                                type="button"
                                onClick={handleSaveStaffSchedule}
                                disabled={savingSchedule}
                                className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-black rounded-xl shadow-md cursor-pointer"
                            >
                                {savingSchedule ? 'שומר...' : 'שמור משמרות והפסקות'}
                            </button>
                            <button type="button" onClick={() => setScheduleStaff(null)} className="px-4 py-2.5 bg-gray-100 text-gray-600 text-xs font-bold rounded-xl cursor-pointer">
                                ביטול
                            </button>
                        </div>

                    </div>
                </div>
            )}
            {showManualModal && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-4" dir="rtl">
                    <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-gray-100 max-h-[90vh] overflow-y-auto text-right">
                        <div className="flex items-center justify-between border-b pb-3 mb-4">
                            <div>
                                <h3 className="text-base font-black text-gray-900">📞 שריון תור ידני / טלפוני</h3>
                                <p className="text-[11px] text-gray-400">התור יישמר ביומן ויתפוס את השעה אוטומטית</p>
                            </div>
                            <button type="button" onClick={() => setShowManualModal(false)} className="w-8 h-8 rounded-full bg-gray-100 text-gray-600 font-black cursor-pointer">✕</button>
                        </div>

                        <form onSubmit={handleSaveManualAppointment} className="space-y-3.5 text-xs">
                            <div className="grid grid-cols-2 gap-2.5">
                                <div>
                                    <label className="block font-bold text-gray-700 mb-1">שם הלקוח/ה *</label>
                                    <input type="text" required placeholder="לדוגמה: יוסי כהן" value={manualName} onChange={(e) => setManualName(e.target.value)} className="w-full px-3 py-2 border rounded-xl bg-gray-50 font-semibold text-right" />
                                </div>
                                <div>
                                    <label className="block font-bold text-gray-700 mb-1">טלפון נייד *</label>
                                    <input type="tel" required placeholder="050-0000000" value={manualPhone} onChange={(e) => setManualPhone(e.target.value)} className="w-full px-3 py-2 border rounded-xl bg-gray-50 font-semibold text-right" />
                                </div>
                            </div>

                            {myBusiness?.staff && myBusiness.staff.length > 0 && (
                                <div>
                                    <label className="block font-bold text-gray-700 mb-1">בחירת איש צוות</label>
                                    <select
                                        value={manualStaffId ?? ''}
                                        onChange={(e) => {
                                            const val = e.target.value ? Number(e.target.value) : null;
                                            setManualStaffId(val);
                                            setManualServiceIds([]);
                                        }}
                                        className="w-full px-3 py-2 border rounded-xl bg-white font-bold text-gray-800 text-right"
                                    >
                                        <option value="">👥 הראשון שמתפנה</option>
                                        {myBusiness.staff.map((m: any) => (
                                            <option key={m.id} value={m.id}>👤 {m.name}</option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            <div>
                                <label className="block font-bold text-gray-700 mb-1">בחירת שירותים (עד 2) *</label>
                                <div className="flex flex-wrap gap-1.5 bg-gray-50 p-2.5 rounded-xl border">
                                    {(() => {
                                        const activeMember = manualStaffId ? myBusiness?.staff?.find((m: any) => m.id === manualStaffId) : null;
                                        const availableServices = activeMember && activeMember.services && activeMember.services.length > 0
                                            ? myBusiness?.services?.filter((s: any) => activeMember.services.some((ms: any) => ms.id === s.id))
                                            : myBusiness?.services;

                                        return availableServices?.map((srv: any) => {
                                            const isChecked = manualServiceIds.includes(srv.id);
                                            return (
                                                <button
                                                    key={srv.id}
                                                    type="button"
                                                    onClick={() => {
                                                        setManualServiceIds(prev => {
                                                            if (isChecked) return prev.filter(id => id !== srv.id);
                                                            if (prev.length >= 2) return prev;
                                                            return [...prev, srv.id];
                                                        });
                                                    }}
                                                    className={`min-h-8 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border transition-all duration-200 cursor-pointer ${isChecked ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-200/70'}`}
                                                >
                                                    {isChecked ? '✓ ' : '+ '}{srv.name} ({srv.durationMinutes} דק' | ₪{srv.price})
                                                </button>
                                            );
                                        });
                                    })()}
                                </div>
                            </div>

                            <div>
                                <label className="block font-bold text-gray-700 mb-1">תאריך התור *</label>
                                <input type="date" required value={manualDate} onChange={(e) => setManualDate(e.target.value)} className="w-full px-3 py-2 border rounded-xl bg-white font-bold text-right" />
                            </div>

                            <div>
                                <label className="block font-bold text-gray-700 mb-1">שעה פנויה ביומן *</label>
                                {manualServiceIds.length === 0 ? (
                                    <p className="text-[11px] text-gray-400 bg-gray-50 p-2.5 rounded-xl border border-dashed">בחר תחילה שירות כדי להציג שעות פנויות</p>
                                ) : loadingManualSlots ? (
                                    <p className="text-[11px] text-blue-600 font-bold animate-pulse">בודק זמינות ביומן...</p>
                                ) : manualSlots.length === 0 ? (
                                    <p className="text-[11px] text-red-600 font-bold bg-red-50 p-2.5 rounded-xl border border-red-100">אין שעות פנויות בתאריך זה עבור השירות והעובד שנבחרו</p>
                                ) : (
                                    <div className="grid grid-cols-4 gap-1.5 max-h-36 overflow-y-auto p-1">
                                        {manualSlots.map(slot => (
                                            <button
                                                key={slot}
                                                type="button"
                                                onClick={() => setManualSlot(slot)}
                                                className={`py-1.5 rounded-lg font-black text-[11px] border cursor-pointer ${manualSlot === slot ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-800 border-gray-200 hover:border-blue-400'}`}
                                            >
                                                {displayClock(slot)}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>

                            <div className="pt-3 border-t flex gap-2">
                                <button type="submit" disabled={savingManual || !manualSlot} className="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 text-white font-black rounded-xl shadow-md cursor-pointer">
                                    {savingManual ? 'משריין תור...' : 'שריין תור ביומן'}
                                </button>
                                <button type="button" onClick={() => setShowManualModal(false)} className="px-4 py-2.5 bg-gray-100 text-gray-600 font-bold rounded-xl cursor-pointer">
                                    ביטול
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
            {showBlockModal && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-xs z-50 flex items-center justify-center p-4" dir="rtl">
                    <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-gray-100 max-h-[90vh] overflow-y-auto text-right">
                        <div className="flex items-center justify-between border-b pb-3 mb-4">
                            <div>
                                <h3 className="text-base font-black text-gray-900">חופשות וסגירת עסק לפי לוח שנה</h3>
                                <p className="text-[11px] text-gray-400">בחרו תאריך או טווח תאריכים. הימים ייחסמו אוטומטית לקביעת תורים.</p>
                            </div>
                            <button type="button" onClick={() => setShowBlockModal(false)} className="w-8 h-8 rounded-full bg-gray-100 text-gray-600 font-black cursor-pointer">✕</button>
                        </div>

                        <form onSubmit={handleAddClosure} className="space-y-3 text-xs border-b pb-4 mb-4">
                            {(() => {
                                const [year, month] = closureMonth.split('-').map(Number);
                                const firstDayIndex = new Date(year, month - 1, 1).getDay();
                                const daysInMonth = new Date(year, month, 0).getDate();
                                const monthLabel = calendarSystem === 'hebrew'
                                    ? hebrewMonthHeading(year, month)
                                    : new Date(year, month - 1, 1).toLocaleDateString('he-IL', { month: 'long', year: 'numeric' });
                                const closedKeys = new Set(
                                    blockedTimes
                                        .filter((row) => !row.staffId && row.startTime === '00:00' && row.endTime === '23:59')
                                        .map((row) => closureDateKey(row.date))
                                );
                                const cells = [];
                                for (let i = 0; i < firstDayIndex; i++) {
                                    cells.push(<div key={`empty-${i}`} className="h-9 rounded-lg bg-gray-50/50" />);
                                }
                                for (let day = 1; day <= daysInMonth; day++) {
                                    const key = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                                    const selected = key >= closureStart && key <= closureEnd;
                                    const heb = calendarSystem === 'hebrew' ? hebrewDayInfo(key) : null;
                                    cells.push(
                                        <button
                                            key={key}
                                            type="button"
                                            onClick={() => handlePickClosureDate(key)}
                                            className={`${heb ? 'min-h-12 px-0.5' : 'h-9'} rounded-lg border text-[10px] font-black cursor-pointer leading-tight ${selected ? 'bg-amber-500 text-white border-amber-500' : heb?.holiday ? 'bg-red-50 text-red-700 border-red-100' : closedKeys.has(key) ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-white text-gray-800 border-gray-100 hover:border-amber-300'}`}
                                        >
                                            {heb ? (
                                                <span className="flex flex-col items-center">
                                                    <span>{heb.dateLabel}</span>
                                                    {heb.holiday && <span className={`text-[7px] ${selected ? 'text-white' : 'text-red-600'}`}>{heb.holiday}</span>}
                                                </span>
                                            ) : day}
                                        </button>
                                    );
                                }
                                return (
                                    <div>
                                        <div className="flex items-center justify-between gap-2 mb-2">
                                            <button type="button" onClick={() => setClosureMonth(shiftDateKey(`${closureMonth}-01`, -1).slice(0, 7))} className="px-2 py-1 rounded-lg bg-gray-100 font-black cursor-pointer">הקודם</button>
                                            <span className="font-black text-gray-800 text-center">{monthLabel}</span>
                                            <button type="button" onClick={() => setClosureMonth(shiftDateKey(`${closureMonth}-01`, 32).slice(0, 7))} className="px-2 py-1 rounded-lg bg-gray-100 font-black cursor-pointer">הבא</button>
                                        </div>
                                        <div className="bg-slate-100 p-1 rounded-xl flex items-center gap-1 text-[11px] font-black mb-2">
                                            <button type="button" onClick={() => chooseCalendarSystem('gregorian')} className={`flex-1 min-h-8 py-1 rounded-lg transition-all duration-200 cursor-pointer ${calendarSystem === 'gregorian' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-700 hover:bg-slate-200/70'}`}>לוח לועזי</button>
                                            <button type="button" onClick={() => chooseCalendarSystem('hebrew')} className={`flex-1 min-h-8 py-1 rounded-lg transition-all duration-200 cursor-pointer ${calendarSystem === 'hebrew' ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-700 hover:bg-slate-200/70'}`}>לוח עברי</button>
                                        </div>
                                        <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-black text-gray-400 mb-1">
                                            {['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'].map((label) => <div key={label}>{label}</div>)}
                                        </div>
                                        <div className="grid grid-cols-7 gap-1">{cells}</div>
                                        <p className="text-[10px] text-gray-400 mt-2">לחיצה ראשונה בוחרת התחלה, לחיצה שנייה סוגרת טווח. יום בודד נשמר בלי לחיצה נוספת.</p>
                                    </div>
                                );
                            })()}

                            <div className="grid grid-cols-2 gap-2.5">
                                <div>
                                    <label className="block font-bold text-gray-700 mb-1">מתאריך</label>
                                    {calendarSystem === 'hebrew' ? (
                                        <HebrewDatePicker
                                            value={closureStart}
                                            onChange={(iso) => {
                                                setClosureStart(iso);
                                                setClosureAnchor(null);
                                                if (iso > closureEnd) setClosureEnd(iso);
                                                setClosureMonth(iso.slice(0, 7));
                                            }}
                                        />
                                    ) : (
                                        <input type="date" required value={closureStart} onChange={(e) => { setClosureStart(e.target.value); setClosureAnchor(null); if (e.target.value > closureEnd) setClosureEnd(e.target.value); }} className="w-full px-3 py-2 border rounded-xl bg-white font-bold text-right" />
                                    )}
                                </div>
                                <div>
                                    <label className="block font-bold text-gray-700 mb-1">עד תאריך</label>
                                    {calendarSystem === 'hebrew' ? (
                                        <HebrewDatePicker
                                            value={closureEnd}
                                            onChange={(iso) => {
                                                setClosureEnd(iso);
                                                setClosureAnchor(null);
                                                if (iso < closureStart) setClosureStart(iso);
                                                setClosureMonth(iso.slice(0, 7));
                                            }}
                                        />
                                    ) : (
                                        <input type="date" required value={closureEnd} onChange={(e) => { setClosureEnd(e.target.value); setClosureAnchor(null); if (e.target.value < closureStart) setClosureStart(e.target.value); }} className="w-full px-3 py-2 border rounded-xl bg-white font-bold text-right" />
                                    )}
                                </div>
                            </div>

                            <div>
                                <label className="block font-bold text-gray-700 mb-1">הערה (אופציונלי)</label>
                                <input type="text" placeholder="לדוגמה: חג, חופשה, סגירת עסק" value={closureNote} onChange={(e) => setClosureNote(e.target.value)} className="w-full px-3 py-2 border rounded-xl bg-gray-50 font-semibold text-right" />
                            </div>

                            <button type="submit" disabled={savingBlock} className="w-full py-2.5 bg-amber-600 hover:bg-amber-700 text-white font-black rounded-xl shadow-sm cursor-pointer">
                                {savingBlock ? 'שומר סגירה...' : 'שמור סגירה ביומן'}
                            </button>
                        </form>

                        <div>
                            <h4 className="font-black text-gray-800 text-xs mb-2">סגירות וחופשות פעילות ({closureGroups.length}):</h4>
                            {closureGroups.length === 0 ? (
                                <p className="text-[11px] text-gray-400 bg-gray-50 p-3 rounded-xl text-center">אין ימי סגירה רשומים כרגע.</p>
                            ) : (
                                <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                                    {closureGroups.map((group) => (
                                        <div key={group.ids.join('-')} className="flex items-center justify-between p-2.5 bg-gray-50 rounded-xl border text-[11px]">
                                            <div>
                                                <span className="font-black text-gray-900 block">
                                                    {group.start === group.end
                                                        ? group.start.split('-').reverse().join('/')
                                                        : `${group.start.split('-').reverse().join('/')} – ${group.end.split('-').reverse().join('/')}`}
                                                </span>
                                                <span className="text-gray-500 font-bold">
                                                    {group.legacy ? `חסימה ישנה • ${group.detail}` : 'העסק סגור'} {group.reason ? `• ${group.reason}` : ''}
                                                </span>
                                            </div>
                                            <button type="button" onClick={() => handleDeleteClosureGroup(group.ids)} className="text-red-500 hover:underline font-black px-2 cursor-pointer">בטל</button>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}

        </div>
    );
};
const ServicesPanel: React.FC<{ myBusiness: any, setMyBusiness: any }> = ({ myBusiness, setMyBusiness }) => {
    const [serviceName, setServiceName] = useState<string>('');
    const [servicePrice, setServicePrice] = useState<string>('');
    const [serviceDuration, setServiceDuration] = useState<string>('30');
    const [loading, setLoading] = useState<boolean>(false);
    const [editingServiceId, setEditingServiceId] = useState<number | null>(null);

    const handleAddOrUpdateService = async (e: React.FormEvent) => {
        e.preventDefault();
        const durationMinutes = Math.round(Number(serviceDuration));
        if (!serviceName.trim() || !servicePrice || !Number.isFinite(durationMinutes)) return;
        if (durationMinutes < 5 || durationMinutes > 480) {
            showToast('משך השירות חייב להיות בין 5 ל-480 דקות.');
            return;
        }
        try {
            setLoading(true);
            if (editingServiceId) {
                const res = await axiosClient.put(`/business/services/${editingServiceId}`, {
                    name: serviceName,
                    price: Number(servicePrice),
                    durationMinutes
                });
                const updated = res.data?.service;
                setMyBusiness((prev: any) => prev ? {
                    ...prev,
                    services: (prev.services || []).map((service: any) => service.id === editingServiceId ? (updated || { ...service, name: serviceName, price: Number(servicePrice), durationMinutes }) : service),
                } : prev);
                showToast('השירות עודכן בהצלחה!');
            } else {
                const res = await axiosClient.post(`/business/${myBusiness.id}/services`, {
                    name: serviceName,
                    price: Number(servicePrice),
                    durationMinutes
                });
                const created = res.data?.service;
                if (created) {
                    setMyBusiness((prev: any) => prev ? { ...prev, services: [...(prev.services || []), created] } : prev);
                }
                showToast('השירות והמחירון התווספו בהצלחה!');
            }
            setServiceName(''); setServicePrice(''); setServiceDuration('30'); setEditingServiceId(null);
        } catch (err) {
            showToast('נכשלנו בשמירת השירות.');
        } finally {
            setLoading(false);
        }
    };

    const handleDeleteService = async (serviceId: number) => {
        const ok = await showConfirm({
            title: 'מחיקת שירות מהמחירון',
            message: 'האם למחוק שירות זה מהמחירון?',
            confirmText: 'כן, מחק שירות',
            cancelText: 'ביטול',
            isDanger: true,
        });
        if (!ok) return;

        try {
            await axiosClient.delete(`/business/services/${serviceId}`);
            setMyBusiness((prev: any) => prev ? { ...prev, services: (prev.services || []).filter((service: any) => service.id !== serviceId) } : prev);
            showToast('השירות נמחק בהצלחה!');
        } catch (err) {
            showToast('נכשלנו במחיקת השירות.');
        }
    };

    const startEditService = (service: any) => {
        setEditingServiceId(service.id);
        setServiceName(service.name);
        setServicePrice(String(service.price));
        setServiceDuration(String(service.durationMinutes));
    };

    return (
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 text-right" dir="rtl">
            <h3 className="text-base font-black text-gray-900 mb-1.5 text-right">
                {editingServiceId ? '📝 עריכת ועדכון שירות' : '✂️ ניהול שירותים ומחירון'}
            </h3>
            <form onSubmit={handleAddOrUpdateService} className="space-y-3 mb-4 border-b pb-4">
                <input type="text" placeholder="שם הטיפול" required value={serviceName} onChange={(e) => setServiceName(e.target.value)} className="w-full px-3 py-2 border rounded-xl text-xs font-semibold text-right" />
                <div className="flex gap-2">
                    <input type="number" placeholder="מחיר" required value={servicePrice} onChange={(e) => setServicePrice(e.target.value)} className="flex-1 px-3 py-2 border rounded-xl text-xs text-right" />
                    <input type="number" min={5} max={480} step={5} required aria-label="משך בדקות" placeholder="דקות" value={serviceDuration} onChange={(e) => setServiceDuration(e.target.value)} className="w-24 px-3 py-2 border rounded-xl text-xs font-bold text-gray-700 bg-white text-right" />
                </div>
                <div className="flex flex-wrap gap-1.5">
                    {[15, 30, 45, 60].map((minutes) => (
                        <button key={minutes} type="button" onClick={() => setServiceDuration(String(minutes))} className={`min-h-8 px-2.5 py-1 rounded-lg text-[10px] font-black border transition-all duration-200 cursor-pointer ${serviceDuration === String(minutes) ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-200/70'}`}>
                            {minutes} דק'
                        </button>
                    ))}
                </div>
                <button type="submit" disabled={loading} className="w-full min-h-9 py-2 bg-blue-600 hover:bg-blue-700 disabled:bg-gray-300 text-white text-xs font-black rounded-xl shadow-sm transition-all duration-200 text-center cursor-pointer">
                    {editingServiceId ? 'עדכן ושמור שינויים' : 'הוסף שירות למחירון'}
                </button>
                {editingServiceId && (
                    <button type="button" onClick={() => { setEditingServiceId(null); setServiceName(''); setServicePrice(''); }} className="w-full mt-1 py-1 bg-gray-100 text-gray-600 text-xs font-bold rounded-xl text-center">ביטול עריכה</button>
                )}
            </form>
            <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                {myBusiness.services?.map((s: any) => (
                    <div key={s.id} className="flex justify-between items-center text-xs p-2.5 bg-gray-50 rounded-xl border">
                        <div className="text-right">
                            <span className="font-bold text-gray-800 block text-right">{s.name} ({s.durationMinutes} דק')</span>
                            <span className="font-black text-cyan-600 block text-right mt-0.5">₪{s.price}</span>
                        </div>
                        <div className="flex gap-2">
                            <button type="button" onClick={() => startEditService(s)} className="text-[10px] text-blue-500 font-bold p-1 cursor-pointer">ערוך</button>
                            <button type="button" onClick={() => handleDeleteService(s.id)} className="text-[10px] text-red-500 font-bold p-1 cursor-pointer">מחק</button>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
};

const WorkingHoursPanel: React.FC<{ myBusiness: any; setMyBusiness: any; onStaffRefresh?: (business: any) => void }> = ({ myBusiness, setMyBusiness, onStaffRefresh }) => {
    const [hoursList, setHoursList] = useState<any[]>([]);
    const [loading, setLoading] = useState<boolean>(false);
    const daysNames = ['יום ראשון', 'יום שני', 'יום שלישי', 'יום רביעי', 'יום חמישי', 'יום שישי', 'שבת'];

    useEffect(() => {
        if (myBusiness?.workingHours) {
            setHoursList([...myBusiness.workingHours].sort((a, b) => a.day - b.day));
        }
    }, [myBusiness]);

    const handleToggleDay = (index: number) => {
        setHoursList(prev => prev.map((h, i) => i === index ? { ...h, isOpen: !h.isOpen } : h));
    };

    const handleTimeChange = (index: number, field: string, value: string) => {
        setHoursList(prev => prev.map((h, i) => i === index ? { ...h, [field]: value } : h));
    };

    const handleSaveHours = async () => {
        const hoursError = validateBusinessHours(hoursList);
        if (hoursError) {
            showToast(hoursError);
            return;
        }
        try {
            setLoading(true);
            await axiosClient.put(`/business/${myBusiness.id}/working-hours`, { workingHours: hoursList });
            try {
                const businessRes = await axiosClient.get('/business/my-business');
                const fresh = businessRes.data?.business;
                if (fresh) {
                    setMyBusiness(fresh);
                    onStaffRefresh?.(fresh);
                } else {
                    setMyBusiness((prev: any) => prev ? { ...prev, workingHours: hoursList } : prev);
                }
            } catch {
                setMyBusiness((prev: any) => prev ? { ...prev, workingHours: hoursList } : prev);
                showToast('שעות הפעילות נשמרו, אך רענון המשמרות נכשל.');
                return;
            }
            showToast('שעות הפעילות של העסק עודכנו בהצלחה!');
        } catch (err) {
            showToast('עדכון נכשל.');
        } finally {
            setLoading(false);
        }
    };

    if (!hoursList || hoursList.length === 0) return null;

    return (
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 text-right" dir="rtl">
            <h3 className="text-base font-black text-gray-900 mb-1.5 text-right">📅 שעות פעילות העסק</h3>
            <p className="text-[11px] text-gray-400 font-medium mb-3 text-right">הגדר את שעות הפתיחה והסגירה הכלליות (הפסקות מוגדרות ברמת כל עובד)</p>
            <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
                {hoursList.map((hours, index) => (
                    <div key={index} className="flex flex-col gap-1.5 p-3 bg-gray-50 rounded-xl border text-xs">
                        <div className="flex justify-between items-center w-full">
                            <span className="font-bold text-gray-800">{daysNames[hours.day]}</span>
                            <button type="button" onClick={() => handleToggleDay(index)} className={`px-3 py-1 rounded-full text-[10px] font-black transition-all cursor-pointer ${hours.isOpen ? 'bg-emerald-500 text-white' : 'bg-gray-200 text-gray-500'}`}>{hours.isOpen ? '● פתוח' : '○ סגור'}</button>
                        </div>
                        {hours.isOpen && (
                            <div className="mt-2 pt-2 border-t" dir="rtl">
                                <div className="grid grid-cols-2 gap-2">
                                    <div className="flex items-center gap-1"><span className="text-[10px] text-gray-400">פתיחה:</span><input type="time" value={hours.openTime} onChange={(e) => handleTimeChange(index, 'openTime', e.target.value)} className="w-full border rounded text-center bg-white" /></div>
                                    <div className="flex items-center gap-1"><span className="text-[10px] text-gray-400">סגירה:</span><input type="time" value={timeInputValue(hours.closeTime)} onChange={(e) => handleTimeChange(index, 'closeTime', e.target.value)} className="w-full border rounded text-center bg-white" /></div>
                                </div>
                            </div>
                        )}
                    </div>
                ))}
            </div>
            <button onClick={handleSaveHours} disabled={loading} className="w-full mt-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-sm text-center">שמור שעות פעילות העסק</button>
        </div>
    );
};

export default Dashboard;
