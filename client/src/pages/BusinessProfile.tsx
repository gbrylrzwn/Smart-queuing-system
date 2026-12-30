import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import { Business, Service } from '../types';
import Navbar from '../components/layout/Navbar';
import { useAuth } from '../context/AuthContext';
import { showToast } from '../components/common/GlobalAlertModal';
import { formatHebrewFullDate } from '../utils/hebrewCalendar';
import BusinessRating from '../components/common/BusinessRating';

const displayClock = (value?: string) => (String(value || '').trim() === '24:00' ? '00:00' : String(value || ''));

const jerusalemTodayKey = () => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
}).format(new Date());

const parseIsoDate = (iso: string) => {
    const [year, month, day] = String(iso || '').split('-').map(Number);
    return new Date(year || 1970, (month || 1) - 1, day || 1, 12, 0, 0, 0);
};

const BusinessProfile: React.FC = () => {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const location = useLocation();
    const { user, loading: authLoading, logout } = useAuth();

    useEffect(() => {
        if (authLoading) return;

        if (user && user.role !== 'CLIENT') {
            logout();
            navigate(`/login?redirect=${encodeURIComponent(location.pathname)}`, { replace: true });
            return;
        }

        if (!user) {
            navigate(`/login?redirect=${encodeURIComponent(location.pathname)}`, { replace: true });
        }
    }, [authLoading, user, location.pathname, logout, navigate]);



    const [business, setBusiness] = useState<Business | null>(null);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);

    const [currentStep, setCurrentStep] = useState<number>(1);

    const [selectedStaff, setSelectedStaff] = useState<string>('הראשון שמתפנה');
    const [selectedStaffId, setSelectedStaffId] = useState<number | null>(null);

    const [selectedServices, setSelectedServices] = useState<number[]>([]);
    const [selectedDate, setSelectedDate] = useState<string>(() => {
        const today = jerusalemTodayKey();
        const queryDate = searchParams.get('date');
        if (queryDate && /^\d{4}-\d{2}-\d{2}$/.test(queryDate) && queryDate >= today) {
            return queryDate;
        }
        return today;
    });

    const [selectedSlot, setSelectedSlot] = useState<string | null>(null);

    const [availableSlots, setAvailableSlots] = useState<string[]>([]);
    const [shabbatMessage, setShabbatMessage] = useState<string | null>(null);

    const [slotsLoading, setSlotsLoading] = useState<boolean>(false);
    const [bookingLoading, setBookingLoading] = useState<boolean>(false);
    const [awaitingOwnerApproval, setAwaitingOwnerApproval] = useState<boolean>(false);

    const [showWaitlistModal, setShowWaitlistModal] = useState<boolean>(false);
    const [isDayClosed, setIsDayClosed] = useState<boolean>(false);
    const [dayClosureNote, setDayClosureNote] = useState<string>('');
    const [staffOffDay, setStaffOffDay] = useState<boolean>(false);
    const [dayFullyBooked, setDayFullyBooked] = useState<boolean>(false);
    const [tooSoonOnly, setTooSoonOnly] = useState<boolean>(false);
    const [beyondHorizon, setBeyondHorizon] = useState<boolean>(false);

    const maxAdvanceDays = [14, 30, 60, 90].includes(Number(business?.maxAdvanceDays))
        ? Number(business?.maxAdvanceDays)
        : 30;
    const explicitOpenUntil = String(business?.bookingOpenUntil || '').slice(0, 10);
    const maxBookableKey = /^\d{4}-\d{2}-\d{2}$/.test(explicitOpenUntil)
        ? explicitOpenUntil
        : (() => {
            const today = parseIsoDate(jerusalemTodayKey());
            const limit = new Date(today.getFullYear(), today.getMonth(), today.getDate() + maxAdvanceDays, 12, 0, 0, 0);
            const month = String(limit.getMonth() + 1).padStart(2, '0');
            const day = String(limit.getDate()).padStart(2, '0');
            return `${limit.getFullYear()}-${month}-${day}`;
        })();
    const isBeyondHorizon = (key: string) => Boolean(key) && key > maxBookableKey;
    const weekStartKey = (iso: string) => {
        const date = parseIsoDate(iso);
        date.setDate(date.getDate() - date.getDay());
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${date.getFullYear()}-${month}-${day}`;
    };
    const isPastOpenWeek = (iso: string) => weekStartKey(iso) > weekStartKey(maxBookableKey);

    const [currentCalendarDate, setCurrentCalendarDate] = useState<Date>(() => parseIsoDate(jerusalemTodayKey()));
    const [calendarMode, setCalendarMode] = useState<'gregorian' | 'hebrew'>('gregorian');
    const openUntilLabel = calendarMode === 'hebrew'
        ? (formatHebrewFullDate(maxBookableKey) || maxBookableKey.split('-').reverse().join('/'))
        : maxBookableKey.split('-').reverse().join('/');

    useEffect(() => {
        const today = jerusalemTodayKey();
        if (selectedDate > maxBookableKey || isPastOpenWeek(selectedDate)) {
            setSelectedDate(maxBookableKey >= today ? maxBookableKey : today);
        }
        const viewedMonth = `${currentCalendarDate.getFullYear()}-${String(currentCalendarDate.getMonth() + 1).padStart(2, '0')}`;
        if (viewedMonth > maxBookableKey.slice(0, 7)) {
            setCurrentCalendarDate(parseIsoDate(`${maxBookableKey.slice(0, 7)}-01`));
        }
    }, [selectedDate, maxBookableKey, currentCalendarDate]);

    useEffect(() => {
        const fetchBusinessProfile = async () => {
            try {
                setLoading(true);
                const response = await axiosClient.get(`/business/${id}`);
                setBusiness(response.data.business);
            } catch (err: any) {
                setError(err.response?.data?.error || 'נכשלנו בטעינת פרופיל העסק. אנא נסה שנית.');

            } finally {
                setLoading(false);
            }
        };
        if (id) fetchBusinessProfile();
    }, [id]);

    useEffect(() => {
        const fetchSlots = async () => {
            if (currentStep !== 3 || !id || selectedServices.length === 0 || !selectedDate) return;
            if (isBeyondHorizon(selectedDate)) {
                setSlotsLoading(false);
                setAvailableSlots([]);
                setSelectedSlot(null);
                setBeyondHorizon(true);
                setIsDayClosed(false);
                setDayFullyBooked(false);
                setTooSoonOnly(false);
                setStaffOffDay(false);
                setShabbatMessage(null);
                return;
            }
            try {
                setSlotsLoading(true);
                setSelectedSlot(null);
                setIsDayClosed(false);
                setDayClosureNote('');
                setStaffOffDay(false);
                setDayFullyBooked(false);
                setTooSoonOnly(false);
                setBeyondHorizon(false);

                const staffQuery = selectedStaffId ? `&staffId=${selectedStaffId}` : '';
                const response = await axiosClient.get(
                    `/appointments/available?businessId=${id}&serviceId=${selectedServices.join(',')}&date=${selectedDate}${staffQuery}&_=${Date.now()}`
                );
                setIsDayClosed(Boolean(response.data?.closedToday));
                setDayClosureNote(response.data?.note ? String(response.data.note) : '');
                setStaffOffDay(Boolean(response.data?.staffOffDay) || response.data?.staffWorks === false);
                setDayFullyBooked(Boolean(response.data?.fullyBooked));
                setTooSoonOnly(Boolean(response.data?.tooSoonOnly));
                setBeyondHorizon(Boolean(response.data?.beyondHorizon));
                setShabbatMessage(response.data?.isShabbatNow ? (response.data.message || '🕯️ לא ניתן לקבוע תורים בשבת') : null);

                setAvailableSlots(response.data.slots || []);
            } catch (err: any) {
                setAvailableSlots([]);
                if (err.response?.data?.error === 'BUSINESS_CLOSED_TODAY') {
                    setIsDayClosed(true);
                }
            } finally {
                setSlotsLoading(false);
            }
        };
        fetchSlots();
    }, [currentStep, selectedDate, id, selectedServices, selectedStaffId, maxBookableKey]);

    useEffect(() => {
        if (!id) return;
        let active = true;

        const syncAvailability = async () => {
            try {
                const [profileRes, blocksRes] = await Promise.all([
                    axiosClient.get(`/business/${id}`),
                    axiosClient.get(`/business/${id}/blocked-times`),
                ]);
                if (!active) return;
                const fresh = profileRes.data?.business;
                if (fresh) {
                    setBusiness((prev) => {
                        if (!prev) return prev;
                        const current = prev as Business & { blockedTimes?: unknown; staff?: any[] };
                        const freshStaff = Array.isArray(fresh.staff) ? fresh.staff : [];
                        const staff = freshStaff.length > 0
                            ? freshStaff.map((member: any) => {
                                const existing = (current.staff || []).find((item: any) => item.id === member.id);
                                if (!existing) return member;
                                return {
                                    ...existing,
                                    workingHours: member.workingHours ?? existing.workingHours,
                                    breaks: member.breaks ?? existing.breaks,
                                };
                            })
                            : current.staff;
                        return {
                            ...current,
                            bookingOpenUntil: fresh.bookingOpenUntil ?? current.bookingOpenUntil,
                            maxAdvanceDays: fresh.maxAdvanceDays ?? current.maxAdvanceDays,
                            workingHours: fresh.workingHours ?? current.workingHours,
                            blockedTimes: blocksRes.data?.blockedTimes ?? current.blockedTimes,
                            staff,
                        };
                    });
                }
            } catch {
                // רענון שקט של זמינות בלי הבהוב מסך
            }

            if (currentStep !== 3 || selectedServices.length === 0 || !selectedDate || isBeyondHorizon(selectedDate)) return;
            try {
                const staffQuery = selectedStaffId ? `&staffId=${selectedStaffId}` : '';
                const res = await axiosClient.get(
                    `/appointments/available?businessId=${id}&serviceId=${selectedServices.join(',')}&date=${selectedDate}${staffQuery}&_=${Date.now()}`
                );
                if (!active) return;
                const freshSlots: string[] = res.data.slots || [];
                setAvailableSlots(freshSlots);
                setIsDayClosed(Boolean(res.data?.closedToday));
                setDayClosureNote(res.data?.note ? String(res.data.note) : '');
                setStaffOffDay(Boolean(res.data?.staffOffDay) || res.data?.staffWorks === false);
                setDayFullyBooked(Boolean(res.data?.fullyBooked));
                setTooSoonOnly(Boolean(res.data?.tooSoonOnly));
                setBeyondHorizon(Boolean(res.data?.beyondHorizon));
                setShabbatMessage(res.data?.isShabbatNow ? (res.data.message || '🕯️ לא ניתן לקבוע תורים בשבת') : null);
                setSelectedSlot((prev) => (prev && !freshSlots.includes(prev) ? null : prev));
            } catch {
                // השארת המשבצות הקיימות אם הרענון השקט נכשל
            }
        };

        const intervalId = window.setInterval(syncAvailability, 10000);
        return () => {
            active = false;
            window.clearInterval(intervalId);
        };
    }, [id, currentStep, selectedDate, selectedServices, selectedStaffId, maxBookableKey]);

    // מניעת חזרה אחורה בדפדפן לאחר שהתור כבר נקבע בהצלחה (שלב 5)
    useEffect(() => {
        if (currentStep === 5) {
            window.history.pushState(null, '', window.location.href);
            const handlePopState = () => {
                navigate('/', { replace: true });
            };
            window.addEventListener('popstate', handlePopState);
            return () => window.removeEventListener('popstate', handlePopState);
        }
    }, [currentStep, navigate]);

    const toggleService = (serviceId: number) => {
        setSelectedServices((prev) => {
            if (prev.includes(serviceId)) {
                return prev.filter((sid) => sid !== serviceId);
            }
            if (prev.length >= 2) {
                showToast('ניתן לבחור עד 2 שירותים בלבד בתור אחד.');
                return prev;
            }
            return [...prev, serviceId];
        });
    };


    const getTotals = () => {
        if (!business || !business.services) return { price: 0, duration: 0, name: '' };
        const items = business.services.filter((s: any) => selectedServices.includes(s.id));
        return {
            price: items.reduce((acc, c) => acc + c.price, 0),
            duration: items.reduce((acc, c) => acc + c.durationMinutes, 0),
            name: items.map(s => s.name).join(', ')
        };
    };
    const totals = getTotals();

    const getCategorizedSlots = () => {
        const morning: string[] = [];
        const afternoon: string[] = [];
        const evening: string[] = [];
        availableSlots.forEach(slot => {
            const [hour] = slot.split(':').map(Number);
            if (hour < 12) morning.push(slot);
            else if (hour >= 12 && hour < 17) afternoon.push(slot);
            else evening.push(slot);
        });
        return { morning, afternoon, evening };
    };
    const categorizedSlots = getCategorizedSlots();
    // המרת מספר יום עברי לאותיות גימטריות רשמיות ללוח השנה ללא מספרים
    const getHebrewDayLetter = (dayNum: number): string => {
        const letters: { [key: number]: string } = {
            1: "א'", 2: "ב'", 3: "ג'", 4: "ד'", 5: "ה'", 6: "ו'", 7: "ז'", 8: "ח'", 9: "ט'",
            10: "י'", 11: 'יא', 12: 'יב', 13: 'יג', 14: 'יד', 15: 'טו', 16: 'טז', 17: 'יז',
            18: 'יח', 19: 'יט', 20: "כ'", 21: 'כא', 22: 'כב', 23: 'כג', 24: 'כד', 25: 'כה',
            26: 'כו', 27: 'כז', 28: 'כח', 29: 'כט', 30: "ל'"
        };
        return letters[dayNum] || String(dayNum);
    };

    const getHebrewDateAndHoliday = (dateStr: string) => {
        if (!dateStr) return { hebStr: '', hebDayShort: '', holiday: '', hebMonthStr: '' };
        try {
            const dateObj = parseIsoDate(dateStr);

            const currentYear = dateObj.getFullYear();
            let hebYearStr = "ה'תשפ\"ז";
            if (currentYear === 2025) hebYearStr = "ה'תשפ\"ו";
            if (currentYear === 2027) hebYearStr = "ה'תשפ\"ח";

            const monthFormatter = new Intl.DateTimeFormat('he-IL-u-ca-hebrew', { month: 'long' });
            const hebMonth = monthFormatter.format(dateObj).replace(/[\u200e\u200f]/g, '').trim();

            const dayOptions = { day: 'numeric' } as const;
            const rawDayStr = dateObj.toLocaleDateString('he-IL-u-ca-hebrew', dayOptions);
            const hebDayNum = parseInt(rawDayStr.replace(/[^0-9]/g, '')) || 1;
            const hebDayShort = getHebrewDayLetter(hebDayNum);

            let holiday = '';
            if (hebMonth.includes('תשרי')) {
                if (hebDayNum === 1 || hebDayNum === 2) holiday = 'ראש השנה';
                else if (hebDayNum === 3) holiday = 'צום גדליה';
                else if (hebDayNum === 10) holiday = 'יום כיפור';
                else if (hebDayNum >= 15 && hebDayNum <= 21) holiday = 'חג סוכות';
                else if (hebDayNum === 22) holiday = 'שמיני עצרת';
            } else if (hebMonth.includes('כסלו') && hebDayNum >= 25) {
                holiday = 'חנוכה';
            } else if (hebMonth.includes('טבת')) {
                if (hebDayNum <= 2) holiday = 'חנוכה';
                else if (hebDayNum === 10) holiday = 'עשרה בטבת';
            } else if (hebMonth.includes('שבט') && hebDayNum === 15) {
                holiday = 'ט"ו בשבט';
            } else if (hebMonth.includes('אדר')) {
                if (hebDayNum === 13) holiday = 'תענית אסתר';
                else if (hebDayNum === 14) holiday = 'פורים';
                else if (hebDayNum === 15) holiday = 'שושן פורים';
            } else if (hebMonth.includes('ניסן') && hebDayNum >= 15 && hebDayNum <= 21) {
                holiday = 'חג הפסח';
            } else if (hebMonth.includes('אייר')) {
                if (hebDayNum === 4) holiday = 'יום הזיכרון';
                else if (hebDayNum === 5) holiday = 'יום העצמאות';
                else if (hebDayNum === 18) holiday = 'ל"ג בעומר';
            } else if (hebMonth.includes('סיון') && hebDayNum === 6) {
                holiday = 'שבועות';
            } else if (hebMonth.includes('אב') && hebDayNum === 9) {
                holiday = 'תשעה באב';
            }

            return {
                hebStr: `${hebDayShort} ב${hebMonth} ${hebYearStr}`,
                hebDayShort,
                holiday,
                hebMonthStr: `${hebMonth} ${hebYearStr}`
            };
        } catch (e) {
            return { hebStr: '', hebDayShort: '', holiday: '', hebMonthStr: '' };
        }
    };

    const getDaysInMonthGrid = () => {
        const year = currentCalendarDate.getFullYear();
        const month = currentCalendarDate.getMonth();
        const firstDayIndex = new Date(year, month, 1).getDay();
        const totalDays = new Date(year, month + 1, 0).getDate();
        const grid = [];
        for (let i = 0; i < firstDayIndex; i++) {
            grid.push({ dayNum: null, fullDate: '', hebData: { hebStr: '', hebDayShort: '', holiday: '', hebMonthStr: '' } });
        }
        for (let d = 1; d <= totalDays; d++) {
            const mStr = String(month + 1).padStart(2, '0');
            const dStr = String(d).padStart(2, '0');
            const fullDate = `${year}-${mStr}-${dStr}`;
            grid.push({ dayNum: d, fullDate, hebData: getHebrewDateAndHoliday(fullDate) });
        }
        return grid;
    };

    const getWeeklyDays = () => {
        const list = [];
        const today = jerusalemTodayKey();
        const currentSelected = parseIsoDate(selectedDate && selectedDate >= today ? selectedDate : today);
        const startOfWeek = new Date(currentSelected);
        startOfWeek.setDate(currentSelected.getDate() - currentSelected.getDay());
        const dayNames = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
        for (let i = 0; i < 7; i++) {
            const loopDate = new Date(startOfWeek);
            loopDate.setDate(startOfWeek.getDate() + i);
            const year = loopDate.getFullYear();
            const month = String(loopDate.getMonth() + 1).padStart(2, '0');
            const day = String(loopDate.getDate()).padStart(2, '0');
            const fullDate = `${year}-${month}-${day}`;
            if (fullDate < today) continue;
            list.push({ dayName: dayNames[i], dayNum: loopDate.getDate(), fullDate, hebData: getHebrewDateAndHoliday(fullDate) });
        }
        return list;
    };
    const [myBusinessPackages, setMyBusinessPackages] = useState<any[]>([]);
    const [selectedClientPackageId, setSelectedClientPackageId] = useState<number | null>(null);

    useEffect(() => {
        if (!id || !localStorage.getItem('token')) return;
        axiosClient
            .get(`/crm/packages/my?businessId=${id}`)
            .then((res) => setMyBusinessPackages(res.data?.packages || []))
            .catch(() => setMyBusinessPackages([]));
    }, [id]);

    const handleFinalBook = async () => {
        if (bookingLoading) return;
        try {
            setBookingLoading(true);

            const staffQuery = selectedStaffId ? `&staffId=${selectedStaffId}` : '';
            const freshResponse = await axiosClient.get(
                `/appointments/available?businessId=${id}&serviceId=${selectedServices.join(',')}&date=${selectedDate}${staffQuery}&_=${Date.now()}`
            );
            const freshSlots: string[] = freshResponse.data?.slots || [];
            const freshStaffOffDay = Boolean(freshResponse.data?.staffOffDay);
            const freshClosed = Boolean(freshResponse.data?.closedToday);
            const freshNote = freshResponse.data?.note ? String(freshResponse.data.note) : '';
            const freshShabbat = Boolean(freshResponse.data?.isShabbatNow);
            setAvailableSlots(freshSlots);
            setStaffOffDay(freshStaffOffDay || freshResponse.data?.staffWorks === false);
            setDayFullyBooked(Boolean(freshResponse.data?.fullyBooked));
            setTooSoonOnly(Boolean(freshResponse.data?.tooSoonOnly));
            setIsDayClosed(freshClosed);
            setDayClosureNote(freshNote);
            setShabbatMessage(freshShabbat ? (freshResponse.data?.message || '🕯️ לא ניתן לקבוע תורים בשבת') : null);

            const slotStillOpen = Boolean(selectedSlot) && freshSlots.includes(selectedSlot as string);
            if (freshStaffOffDay || freshClosed || freshShabbat || !slotStillOpen) {
                setSelectedSlot(null);
                setCurrentStep(3);
                if (freshStaffOffDay) {
                    showToast('העובד אינו עובד ביום זה');
                } else if (freshShabbat) {
                    showToast(freshResponse.data?.message || 'לא ניתן לקבוע תורים בשבת.');
                } else if (freshClosed) {
                    showToast(freshNote ? `העסק סגור ביום זה: ${freshNote}` : 'העסק סגור בתאריך זה (חופשה או סגירה ביומן). אנא בחר תאריך אחר.');
                } else if (freshSlots.length === 0) {
                    showToast('שעות הפעילות של העסק עודכנו והשעה שנבחרה אינה בתוך שעות העבודה. אנא בחר משבצת אחרת.');
                } else {
                    showToast('המשבצת נתפסה. נא לבחור שעה אחרת.');
                }
                return;
            }

            const bookingResponse = await axiosClient.post('/appointments/book', {
                businessId: Number(id),
                serviceId: selectedServices,
                serviceIds: selectedServices,
                staffId: selectedStaffId,
                clientPackageId: selectedClientPackageId,
                date: selectedDate,
                startTime: selectedSlot
            });
            const bookedStatus = String(
                bookingResponse.data?.appointment?.status || bookingResponse.data?.status || ''
            ).toUpperCase();
            setAwaitingOwnerApproval(bookedStatus === 'PENDING');

            try {
                const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
                const ctx = new AudioCtx();
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.setValueAtTime(880, ctx.currentTime);
                osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.12);
                gain.gain.setValueAtTime(0.15, ctx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start();
                osc.stop(ctx.currentTime + 0.35);
            } catch { }

            setCurrentStep(5);
        } catch (err: any) {
            showToast(err.response?.data?.error || 'המשבצת נתפסה. נא לבחור שעה אחרת.');
            if (err.response?.status === 409) {
                setSelectedSlot(null);
                setCurrentStep(3);
            }
        } finally {
            setBookingLoading(false);
        }
    };



    const handleJoinWaitlist = async () => {
        if (!id || selectedServices.length === 0 || !selectedDate) {
            showToast('בחרו שירות ותאריך לפני ההצטרפות לרשימת ההמתנה.');
            return;
        }
        if (isBeyondHorizon(selectedDate) || isPastOpenWeek(selectedDate)) {
            showToast(`ההזמנות פתוחות כרגע עד ${openUntilLabel}.`);
            return;
        }
        try {
            await axiosClient.post('/appointments/waitlist', {
                businessId: Number(id),
                serviceId: selectedServices[0],
                serviceIds: selectedServices,
                date: selectedDate,
                staffId: selectedStaffId,
            });
            showToast('נרשמת לרשימת ההמתנה. אם יתפנה מקום, התור יישמר אוטומטית ותישלח אליך הודעה.');
            setShowWaitlistModal(false);
        } catch (err: any) {
            showToast(err.response?.data?.error || 'לא הצלחנו לרשום אותך לרשימת ההמתנה.');
        }
    };
    if (loading) return <div className="text-center py-20 text-gray-500 font-sans">טוען את פרטי העסק...</div>;
    if (error || !business) {
        return (
            <div className="min-h-screen bg-gray-50 flex flex-col font-sans" dir="rtl">
                <Navbar />
                <div className="flex-1 flex items-center justify-center p-6">
                    <div className="max-w-md w-full bg-white rounded-3xl p-8 shadow-sm border border-gray-100 text-center space-y-5">
                        <div className="w-16 h-16 bg-amber-50 text-amber-600 rounded-2xl flex items-center justify-center text-3xl mx-auto">
                            🚫
                        </div>
                        <h1 className="text-xl font-black text-gray-900">העסק אינו זמין כרגע</h1>
                        <p className="text-sm text-gray-500 leading-relaxed">
                            {error || 'עסק זה אינו זמין כרגע לקבלת תורים.'}
                        </p>
                        <button
                            type="button"
                            onClick={() => navigate('/')}
                            className="w-full py-3.5 bg-slate-900 hover:bg-slate-800 text-white font-black text-sm rounded-2xl shadow-md transition-all cursor-pointer"
                        >
                            חזרה לחיפוש עסקים ←
                        </button>
                    </div>
                </div>
            </div>
        );
    }


    const isDateUnbookable = (isoDate: string) => {
        const parsed = new Date(`${isoDate}T12:00:00`);
        const weekday = parsed.getDay();
        const hours = (business as any)?.workingHours || [];
        if (hours.some((item: any) => Number(item.day) === weekday && item.isOpen === false)) return true;
        const blocks = (business as any)?.blockedTimes || [];
        return blocks.some((block: any) => {
            if (String(block.startTime || '') !== '00:00') return false;
            if (!String(block.endTime || '').startsWith('23:59')) return false;
            const when = new Date(block.date);
            const key = `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, '0')}-${String(when.getDate()).padStart(2, '0')}`;
            return key === isoDate;
        });
    };

    return (
        <div className="min-h-screen bg-gray-50 flex flex-col font-sans relative pb-20" dir="rtl">
            <Navbar />

            <div className="h-44 w-full bg-slate-800 bg-cover bg-center relative" style={business.imageUrl ? { backgroundImage: `url(${business.imageUrl})` } : undefined}>
                <div className="absolute inset-0 bg-black/30" />

                {currentStep < 5 && (
                    <button
                        type="button"
                        onClick={() => {
                            if (currentStep === 1) navigate('/');
                            else setCurrentStep(prev => prev - 1);
                        }}
                        className="absolute top-4 right-4 w-10 h-10 bg-white rounded-full flex items-center justify-center text-gray-800 shadow-lg border border-gray-100 hover:scale-105 active:scale-95 transition-all text-sm font-black z-50 cursor-pointer"
                    >
                        ➔
                    </button>
                )}


                <div className="absolute -bottom-8 left-1/2 -translate-x-1/2 w-20 h-20 bg-gradient-to-tr from-slate-800 to-slate-950 text-white font-black text-lg rounded-full border-2 border-white shadow-md flex items-center justify-center overflow-hidden z-20">
                    {business.name ? business.name.substring(0, 2).toUpperCase() : 'iT'}
                </div>
            </div>

            <div className="pt-10 pb-4 text-center bg-white border-b border-gray-100">
                <h1 className="text-xl font-black text-gray-900">{business.name}</h1>
                <div className="mt-1.5 flex justify-center">
                    <BusinessRating averageRating={business.averageRating} totalReviews={business.totalReviews} businessId={business.id} businessName={business.name} />
                </div>
                <p className="text-gray-400 text-xs mt-0.5"> {business.address}</p>
                {business.contactPhone && (
                    <a
                        href={`tel:${String(business.contactPhone).replace(/[^\d+]/g, '')}`}
                        className="inline-flex mt-2 text-xs font-black text-cyan-700 bg-cyan-50 border border-cyan-100 px-3 py-1.5 rounded-full"
                    >
                        התקשר לעסק
                    </a>
                )}
            </div>

            <main className="flex-1 max-w-md w-full mx-auto px-4 py-6 flex flex-col items-center">
                {/* סרגל שלבים אינטראקטיבי עם מספר שלב ושם מלא */}
                {currentStep < 5 && (
                    <div className="w-full max-w-lg mb-8 px-2" dir="rtl">
                        <div className="flex items-start justify-between relative">
                            {/* קו רקע מקשר בין השלבים */}
                            <div className="absolute top-4 right-7 left-7 h-0.5 bg-gray-200 z-0" />

                            {[
                                { step: 1, title: 'שלב 1', label: 'בחירת איש צוות' },
                                { step: 2, title: 'שלב 2', label: 'בחירת שירותים' },
                                { step: 3, title: 'שלב 3', label: ' מועד התור' },
                                { step: 4, title: 'שלב 4', label: 'אישור פרטים' }
                            ].map((item) => {
                                const isCompleted = currentStep > item.step;
                                const isActive = currentStep === item.step;
                                const canClick = item.step < currentStep;

                                return (
                                    <button
                                        key={item.step}
                                        type="button"
                                        disabled={!canClick}
                                        onClick={() => {
                                            if (canClick) setCurrentStep(item.step);
                                        }}
                                        className={`relative z-10 flex flex-col items-center text-center w-20 group focus:outline-none ${canClick ? 'cursor-pointer' : 'cursor-default'
                                            }`}
                                    >
                                        <div
                                            className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-black transition-all border-2 mb-1.5 ${isActive
                                                ? 'bg-cyan-500 border-cyan-500 text-white shadow-md scale-110'
                                                : isCompleted
                                                    ? 'bg-slate-900 border-slate-900 text-white group-hover:bg-cyan-600 group-hover:border-cyan-600'
                                                    : 'bg-white border-gray-200 text-gray-400'
                                                }`}
                                        >
                                            {isCompleted ? '✓' : item.step}
                                        </div>
                                        <span
                                            className={`text-[10px] font-bold leading-tight ${isActive ? 'text-cyan-600' : isCompleted ? 'text-gray-500' : 'text-gray-400'
                                                }`}
                                        >
                                            {item.title}
                                        </span>
                                        <span
                                            className={`text-[11px] leading-tight mt-0.5 transition-colors ${isActive
                                                ? 'font-black text-gray-900'
                                                : isCompleted
                                                    ? 'font-bold text-gray-700 group-hover:text-cyan-600'
                                                    : 'font-medium text-gray-400'
                                                }`}
                                        >
                                            {item.label}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}

                {currentStep === 1 && (
                    <div className="w-full flex flex-col items-center space-y-6 text-center animate-fade-in">
                        <h3 className="text-base font-black text-gray-800">בחירת איש צוות</h3>
                        <div className="flex flex-row flex-wrap justify-center gap-6 py-2" dir="rtl">
                            <div onClick={() => { setSelectedStaff('הראשון שמתפנה'); setSelectedStaffId(null); setSelectedServices([]); }} className="flex flex-col items-center cursor-pointer transition-all select-none">
                                <div className={`w-16 h-16 rounded-full flex items-center justify-center text-xl transition-all border-2 ${selectedStaff === 'הראשון שמתפנה' ? 'bg-cyan-500 border-cyan-500 text-white shadow-md scale-105' : 'bg-gray-100 border-transparent text-gray-500'}`}>👥</div>
                                <span className={`text-xs mt-2 truncate ${selectedStaff === 'הראשון שמתפנה' ? 'font-black text-cyan-600' : 'font-semibold text-gray-600'}`}>הראשון שמתפנה</span>
                            </div>
                            {business.staff && business.staff.map((member: any) => {
                                const isSelected = selectedStaffId === member.id;
                                return (
                                    <div key={member.id} onClick={() => { setSelectedStaff(member.name); setSelectedStaffId(member.id); setSelectedServices([]); }} className="flex flex-col items-center cursor-pointer transition-all select-none">
                                        {member.imageUrl ? (
                                            <img src={member.imageUrl} alt={member.name} className={`w-16 h-16 rounded-full object-cover transition-all border-2 ${isSelected ? 'border-cyan-500 shadow-md scale-105' : 'border-transparent'}`} />
                                        ) : (
                                            <div className={`w-16 h-16 rounded-full flex items-center justify-center font-black text-xs transition-all border-2 ${isSelected ? 'bg-cyan-500 border-cyan-500 text-white shadow-md scale-105' : 'bg-slate-400 text-white'}`}>{member.name.substring(0, 2).toUpperCase()}</div>
                                        )}
                                        <span className={`text-xs mt-2 truncate ${isSelected ? 'font-black text-cyan-600' : 'font-semibold text-gray-600'}`}>{member.name}</span>
                                    </div>
                                );
                            })}
                        </div>
                        <button onClick={() => setCurrentStep(2)} className="w-full max-w-[260px] py-3 bg-cyan-500 text-white text-sm font-bold rounded-full shadow-md text-center cursor-pointer">המשך לבחירת שירות</button>
                    </div>
                )}

                {currentStep === 2 && (
                    <div className="w-full flex flex-col items-center space-y-4">
                        <h3 className="text-base font-black text-gray-800 text-center w-full">בחירת שירותים</h3>
                        <div className="space-y-2.5 w-full">
                            {(() => {
                                const activeMember = selectedStaffId ? business.staff?.find((m: any) => m.id === selectedStaffId) : null;
                                const filteredServices = activeMember && activeMember.services && activeMember.services.length > 0
                                    ? business.services?.filter((s: any) => activeMember.services.some((ms: any) => ms.id === s.id))
                                    : business.services;

                                return filteredServices?.map((service: any) => {
                                    const isSelected = selectedServices.includes(service.id);
                                    return (
                                        <div key={service.id} onClick={() => toggleService(service.id)} className={`p-4 rounded-2xl border flex items-center justify-between cursor-pointer transition-all w-full ${isSelected ? 'border-cyan-500 bg-cyan-50/30' : 'border-gray-100 bg-white shadow-sm'}`}>
                                            <div className="flex items-center gap-3">
                                                <div className={`w-4 h-4 rounded border flex items-center justify-center text-[10px] ${isSelected ? 'bg-cyan-500 border-cyan-500 text-white font-bold' : 'border-gray-300 bg-white'}`}>{isSelected && '✓'}</div>
                                                <div>
                                                    <p className="text-xs font-bold text-gray-800 text-right">{service.name}</p>
                                                    <p className="text-[10px] text-gray-400 mt-0.5 text-right">⏱ {service.durationMinutes} דקות</p>
                                                </div>
                                            </div>
                                            <span className="text-xs font-black text-gray-800">₪{service.price}</span>
                                        </div>
                                    );
                                });
                            })()}
                        </div>
                        <div className="flex gap-3 w-full max-w-[280px] pt-4">
                            <button onClick={() => setCurrentStep(3)} disabled={selectedServices.length === 0} className={`w-full py-2.5 text-white text-xs font-bold rounded-full shadow-md text-center cursor-pointer ${selectedServices.length > 0 ? 'bg-cyan-500' : 'bg-gray-200 text-gray-400'}`}>המשך לבחירת מועד</button>
                        </div>
                    </div>
                )}

                {currentStep === 3 && (
                    <div className="w-full flex flex-col items-center space-y-5 animate-fade-in text-right">

                        <div className="w-full max-w-md bg-white p-4 rounded-3xl border border-gray-100 shadow-sm flex items-center gap-3" dir="rtl">
                            <button type="button" onClick={() => { setCurrentCalendarDate(parseIsoDate(selectedDate || jerusalemTodayKey())); const m = document.getElementById('calendar-popup-modal'); if (m) m.classList.remove('hidden'); }} className="w-12 h-12 bg-cyan-50 border border-cyan-100 text-cyan-600 rounded-2xl flex flex-col items-center justify-center cursor-pointer">
                                <span className="text-base">📅</span>
                                <span className="text-[9px] font-black -mt-0.5">חודש</span>
                            </button>

                            <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto pb-1.5" dir="rtl">
                                {getWeeklyDays().map((day) => {
                                    const isSelected = selectedDate === day.fullDate;
                                    const blockedByHorizon = isBeyondHorizon(day.fullDate) || isPastOpenWeek(day.fullDate);
                                    return (
                                        <div key={day.fullDate} onClick={() => { if (!blockedByHorizon && day.fullDate >= jerusalemTodayKey()) setSelectedDate(day.fullDate); }} className={`flex flex-col items-center gap-1 flex-shrink-0 min-w-[44px] ${blockedByHorizon ? 'opacity-40 cursor-not-allowed pointer-events-none' : 'cursor-pointer'}`}>
                                            <span className={`text-[10px] font-bold ${blockedByHorizon ? 'text-gray-300' : isSelected ? 'text-cyan-500 font-black' : 'text-gray-400'}`}>{day.dayName}</span>
                                            <div className={`w-10 h-10 rounded-xl flex flex-col items-center justify-center text-xs font-black transition-all ${blockedByHorizon ? 'bg-gray-100 text-gray-300' : isSelected ? 'bg-cyan-500 text-white shadow-md scale-105' : 'bg-slate-50 text-gray-700'}`}>
                                                <span>{calendarMode === 'hebrew' ? day.hebData?.hebDayShort : day.dayNum}</span>
                                                {day.hebData?.holiday && !blockedByHorizon && <span className="text-[7px] text-red-500">●</span>}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                        </div>

                        <div id="calendar-popup-modal" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs hidden" dir="rtl">
                            <div className="bg-white rounded-3xl p-5 max-w-sm w-full shadow-2xl border flex flex-col">

                                <div className="flex bg-gray-100 p-1 rounded-xl mb-4 w-full">
                                    <button type="button" onClick={() => setCalendarMode('gregorian')} className={`flex-1 py-1.5 text-center text-xs font-black rounded-lg transition-all ${calendarMode === 'gregorian' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-400'}`}>📅 לועזי נקי</button>
                                    <button type="button" onClick={() => setCalendarMode('hebrew')} className={`flex-1 py-1.5 text-center text-xs font-black rounded-lg transition-all ${calendarMode === 'hebrew' ? 'bg-slate-900 text-white shadow-xs' : 'text-gray-400'}`}>📜 עברי וחגים</button>
                                </div>

                                <div className="flex items-center justify-between w-full bg-gray-50 p-2.5 rounded-2xl border mb-3">
                                    <button type="button" disabled={currentCalendarDate.getFullYear() < parseIsoDate(jerusalemTodayKey()).getFullYear() || (currentCalendarDate.getFullYear() === parseIsoDate(jerusalemTodayKey()).getFullYear() && currentCalendarDate.getMonth() <= parseIsoDate(jerusalemTodayKey()).getMonth())} onClick={() => { const today = parseIsoDate(jerusalemTodayKey()); const previous = new Date(currentCalendarDate.getFullYear(), currentCalendarDate.getMonth() - 1, 1, 12, 0, 0, 0); if (previous.getFullYear() < today.getFullYear() || (previous.getFullYear() === today.getFullYear() && previous.getMonth() < today.getMonth())) return; setCurrentCalendarDate(previous); }} className="w-8 h-8 bg-white rounded-xl flex items-center justify-center text-xs font-black disabled:opacity-30">▶</button>
                                    {/* 🔥 שדרוג פרימיום: הצגת שני החודשים העבריים המיוצגים בטבלה הנוכחית במידה ויש פיצול חודשים */}
                                    <span className="text-sm font-black text-gray-800 select-none">
                                        {calendarMode === 'hebrew' ? (() => {
                                            const gridDays = getDaysInMonthGrid().filter(d => d.dayNum !== null);
                                            if (gridDays.length > 0) {
                                                const firstMonth = gridDays[0].hebData?.hebMonthStr.split(' ')[0] || '';
                                                const lastMonthStr = gridDays[gridDays.length - 1].hebData?.hebMonthStr || '';
                                                const lastMonthName = lastMonthStr.split(' ')[0] || '';
                                                const hebYear = lastMonthStr.split(' ')[1] || '';

                                                // אם החודש של תחילת היומן שונה מסופו, נציג את שניהם משולבים (לדוגמה: מרחשוון - כסלו ה'תשפ"ז)
                                                if (firstMonth && firstMonth !== lastMonthName) {
                                                    return `${firstMonth} - ${lastMonthName} ${hebYear}`;
                                                }
                                                return lastMonthStr;
                                            }
                                            return currentCalendarDate.toLocaleDateString('he-IL-u-ca-hebrew', { month: 'long', year: 'numeric' });
                                        })() : currentCalendarDate.toLocaleDateString('he-IL', { month: 'long', year: 'numeric' })}
                                    </span>

                                    <button type="button" disabled={(() => { const next = new Date(currentCalendarDate.getFullYear(), currentCalendarDate.getMonth() + 1, 1, 12); const key = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-01`; return key > maxBookableKey || isPastOpenWeek(key); })()} onClick={() => { const next = new Date(currentCalendarDate.getFullYear(), currentCalendarDate.getMonth() + 1, 1, 12); const key = `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-01`; if (key > maxBookableKey || isPastOpenWeek(key)) return; setCurrentCalendarDate(next); }} className="w-8 h-8 bg-white rounded-xl flex items-center justify-center text-xs font-black disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed">◀</button>
                                </div>

                                <div className="grid grid-cols-7 gap-0.5 sm:gap-1 text-center text-[10px] font-black text-gray-400 pb-2 border-b mb-2 w-full">
                                    {['א\'', 'ב\'', 'ג\'', 'ד\'', 'ה\'', 'ו\'', 'ש\''].map(d => (
                                        <span key={d} className="truncate">{d}</span>
                                    ))}
                                </div>

                                <div className="grid grid-cols-7 gap-0.5 sm:gap-1 w-full">
                                    {getDaysInMonthGrid().map((day, idx) => {
                                        if (day.dayNum === null) return <div key={`empty-${idx}`} />;
                                        if (day.fullDate < jerusalemTodayKey()) return <div key={day.fullDate} className="h-11 sm:h-12" />;
                                        const blockedByHorizon = isBeyondHorizon(day.fullDate) || isPastOpenWeek(day.fullDate);
                                        const isSelected = selectedDate === day.fullDate;
                                        const hasHoliday = day.hebData?.holiday !== '';
                                        return (
                                            <button
                                                key={day.fullDate}
                                                type="button"
                                                data-date={day.fullDate}
                                                disabled={blockedByHorizon || isDateUnbookable(day.fullDate)}
                                                onClick={() => {
                                                    if (blockedByHorizon || isDateUnbookable(day.fullDate) || day.fullDate < jerusalemTodayKey()) return;
                                                    setSelectedDate(day.fullDate);
                                                    const m = document.getElementById('calendar-popup-modal');
                                                    if (m) m.classList.add('hidden');
                                                }}
                                                className={`h-11 sm:h-12 w-full min-w-0 rounded-lg sm:rounded-xl flex flex-col items-center justify-center p-0.5 border relative overflow-hidden ${blockedByHorizon ? 'opacity-40 cursor-not-allowed pointer-events-none bg-gray-100 border-gray-100 text-gray-300' : isSelected
                                                    ? 'bg-cyan-500 border-cyan-500 text-white shadow-md'
                                                    : hasHoliday
                                                        ? 'bg-red-50 border-red-100 text-gray-800'
                                                        : 'bg-white border-gray-100 text-gray-700 shadow-2xs'
                                                    }`}
                                            >
                                                <span className="text-[11px] sm:text-xs font-black font-mono leading-none">
                                                    {calendarMode === 'hebrew' ? day.hebData?.hebDayShort : day.dayNum}
                                                </span>
                                                {hasHoliday && calendarMode === 'hebrew' && (
                                                    <span className={`text-[6px] font-black tracking-tighter truncate w-full px-0.5 mt-0.5 ${isSelected ? 'text-white' : 'text-red-500'}`}>
                                                        {day.hebData.holiday}
                                                    </span>
                                                )}
                                            </button>
                                        );
                                    })}
                                </div>

                                <button type="button" onClick={() => { const m = document.getElementById('calendar-popup-modal'); if (m) m.classList.add('hidden'); }} className="mt-4 w-full py-2 bg-gray-100 text-gray-700 text-xs font-bold rounded-xl shadow-xs">סגור יומן</button>
                            </div>
                        </div>

                        <div className="text-center bg-gray-100/60 py-2 px-4 rounded-xl mb-2 text-[10px] font-black text-gray-500 w-full max-w-sm leading-relaxed">
                            <span>📅 לועזי: {selectedDate ? `${Number(selectedDate.slice(8, 10))}/${Number(selectedDate.slice(5, 7))}/${selectedDate.slice(0, 4)}` : ''}</span>
                            {getHebrewDateAndHoliday(selectedDate)?.hebStr && <span className="block mt-0.5">📜 עברי: {getHebrewDateAndHoliday(selectedDate).hebStr}</span>}
                            {getHebrewDateAndHoliday(selectedDate)?.holiday && <span className="block text-red-500 font-extrabold mt-0.5">🎉 מועד: {getHebrewDateAndHoliday(selectedDate).holiday}</span>}
                            <span className="block mt-1 text-slate-700">ההזמנות פתוחות כרגע עד {openUntilLabel}.</span>
                        </div>
                        <div className="w-full pt-2 text-right">
                            {slotsLoading ? (
                                <div className="text-center text-xs font-bold text-gray-400 py-10 animate-pulse w-full">היומן בבדיקה...</div>
                            ) : beyondHorizon || isBeyondHorizon(selectedDate) ? (
                                <div className="text-center py-8 bg-slate-50 rounded-2xl border border-slate-200 w-full p-6 text-xs font-bold text-slate-700">
                                    ההזמנות פתוחות כרגע עד {openUntilLabel}. לא ניתן לבחור תאריך מאוחר יותר.
                                </div>
                            ) : isDayClosed ? (
                                <div className="text-center py-10 bg-amber-50 text-amber-900 rounded-2xl border border-amber-200 w-full text-xs font-black px-4">
                                    {dayClosureNote ? `העסק סגור ביום זה: ${dayClosureNote}` : '🔒 בית העסק סגור ביום זה.'}
                                </div>
                            ) : shabbatMessage ? (
                                <div className="text-center py-8 bg-amber-50 rounded-2xl border border-amber-200 w-full p-6 flex flex-col items-center gap-2">
                                    <span className="text-2xl">🕯️</span>
                                    <span className="text-xs font-black text-amber-800">{shabbatMessage}</span>
                                </div>
                            ) : staffOffDay ? (
                                <div className="text-center py-10 bg-slate-50 text-slate-700 rounded-2xl border border-slate-200 w-full text-xs font-black">
                                    העובד אינו עובד ביום זה
                                </div>
                            ) : dayFullyBooked ? (
                                <div className="text-center py-8 bg-red-50 rounded-2xl border border-red-100/50 w-full p-6 flex flex-col items-center gap-3">
                                    <span className="text-xs font-bold text-red-600">🔒 לא נותרו זמנים פנויים ליום זה</span>
                                    <button type="button" onClick={() => setShowWaitlistModal(true)} className="px-4 py-2 bg-red-500 text-white text-xs font-bold rounded-full">🔔 היכנס לרשימת המתנה</button>
                                </div>
                            ) : tooSoonOnly ? (
                                <div className="text-center py-8 bg-amber-50 rounded-2xl border border-amber-100 w-full p-6 text-xs font-bold text-amber-800">
                                    אין משבצות פנויות שעומדות במדיניות זמן המינימום מראש של העסק.
                                </div>
                            ) : availableSlots.length === 0 ? (
                                <div className="text-center py-8 bg-slate-50 rounded-2xl border border-slate-200 w-full p-6 text-xs font-bold text-slate-600">
                                    אין משבצות פנויות למועד זה.
                                </div>
                            ) : (

                                <div className="space-y-5" dir="rtl">
                                    {(() => {
                                        const isToday = selectedDate === jerusalemTodayKey();
                                        const now = new Date();
                                        const currentHour = now.getHours();
                                        const currentMinute = now.getMinutes();

                                        const minAdvanceMinutes = Number(business?.minAdvanceMinutes || 0);
                                        const isSlotPast = (slotTime: string) => {
                                            if (!isToday) return false;
                                            const [slotH, slotM] = slotTime.split(':').map(Number);
                                            return slotH < currentHour || (slotH === currentHour && slotM <= currentMinute);
                                        };
                                        const isSlotTooSoon = (slotTime: string) => {
                                            if (minAdvanceMinutes <= 0 || !selectedDate) return false;
                                            const [year, month, day] = selectedDate.split('-').map(Number);
                                            const [slotH, slotM] = slotTime.split(':').map(Number);
                                            const start = new Date(year, month - 1, day, slotH, slotM, 0, 0);
                                            return start.getTime() < Date.now() + minAdvanceMinutes * 60 * 1000;
                                        };
                                        const isSlotHidden = (slotTime: string) => isSlotPast(slotTime) || isSlotTooSoon(slotTime);

                                        // 🔥 סינון מקדים של המערכים כדי לבדוק אם נשארו תורים עתידיים בכל קטגוריה
                                        const activeMorning = categorizedSlots.morning.filter((slot: string) => !isSlotHidden(slot));
                                        const activeAfternoon = categorizedSlots.afternoon.filter((slot: string) => !isSlotHidden(slot));
                                        const activeEvening = categorizedSlots.evening.filter((slot: string) => !isSlotHidden(slot));

                                        if (
                                            minAdvanceMinutes > 0 &&
                                            activeMorning.length === 0 &&
                                            activeAfternoon.length === 0 &&
                                            activeEvening.length === 0 &&
                                            availableSlots.some((slot: string) => isSlotTooSoon(slot))
                                        ) {
                                            return (
                                                <div className="text-center py-8 bg-amber-50 rounded-2xl border border-amber-100 w-full p-6 text-xs font-bold text-amber-800">
                                                    אין משבצות פנויות שעומדות במדיניות זמן המינימום מראש של העסק.
                                                </div>
                                            );
                                        }

                                        return (
                                            <>
                                                {/* הכותרת תופיע רק אם המערך המסונן מכיל תורים פנויים בעתיד */}
                                                {activeMorning.length > 0 && (
                                                    <div>
                                                        <h4 className="text-[11px] font-black text-gray-400 mb-2 pr-1 text-right">בוקר</h4>
                                                        <div className="grid grid-cols-4 gap-2.5">
                                                            {activeMorning.map((slot: string) => (
                                                                <button key={slot} type="button" onClick={() => setSelectedSlot(slot)} className={`py-2 text-xs font-black rounded-xl border transition-all text-center cursor-pointer active:scale-95 ${selectedSlot === slot
                                                                    ? 'bg-blue-600 border-blue-600 text-white shadow-xs font-black' // הסטייל כשהשעה נבחרת
                                                                    : 'bg-white border-gray-200 text-gray-800 hover:border-blue-500' // הסטייל כשהשעה פנויה וריקה
                                                                    }`}
                                                                >
                                                                    {displayClock(slot)}
                                                                </button>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}

                                                {activeAfternoon.length > 0 && (
                                                    <div>
                                                        <h4 className="text-[11px] font-black text-gray-400 mb-2 pr-1 text-right">אחר הצהריים</h4>
                                                        <div className="grid grid-cols-4 gap-2.5">
                                                            {activeAfternoon.map((slot: string) => (
                                                                <button key={slot} type="button" onClick={() => setSelectedSlot(slot)} className={`py-2 text-xs font-black rounded-xl border transition-all text-center cursor-pointer active:scale-95 ${selectedSlot === slot
                                                                    ? 'bg-blue-600 border-blue-600 text-white shadow-xs font-black' // הסטייל כשהשעה נבחרת
                                                                    : 'bg-white border-gray-200 text-gray-800 hover:border-blue-500' // הסטייל כשהשעה פנויה וריקה
                                                                    }`}
                                                                >
                                                                    {displayClock(slot)}
                                                                </button>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}

                                                {activeEvening.length > 0 && (
                                                    <div>
                                                        <h4 className="text-[11px] font-black text-gray-400 mb-2 pr-1 text-right">ערב</h4>
                                                        <div className="grid grid-cols-4 gap-2.5">
                                                            {activeEvening.map((slot: string) => (
                                                                <button key={slot} type="button" onClick={() => setSelectedSlot(slot)} className={`py-2 text-xs font-black rounded-xl border transition-all text-center cursor-pointer active:scale-95 ${selectedSlot === slot
                                                                    ? 'bg-blue-600 border-blue-600 text-white shadow-xs font-black' // הסטייל כשהשעה נבחרת
                                                                    : 'bg-white border-gray-200 text-gray-800 hover:border-blue-500' // הסטייל כשהשעה פנויה וריקה
                                                                    }`}
                                                                >
                                                                    {displayClock(slot)}
                                                                </button>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}
                                            </>
                                        );
                                    })()}
                                </div>

                            )}
                        </div>
                        <div className="flex justify-center gap-3 pt-4">
                            <button
                                onClick={() => setCurrentStep(4)}
                                disabled={!selectedSlot}
                                className={`px-10 py-2.5 text-white text-xs font-bold rounded-full shadow-md text-center cursor-pointer transition-all ${selectedSlot ? 'bg-cyan-500 hover:bg-cyan-600' : 'bg-gray-200 text-gray-400'
                                    }`}
                            >
                                הבא
                            </button>
                        </div>

                    </div>
                )}

                {currentStep === 4 && (
                    <div className="w-full flex flex-col items-center space-y-6 text-right">
                        <h3 className="text-base font-black text-gray-800 text-center w-full">אישור פרטי התור</h3>
                        <div className="bg-white rounded-3xl p-6 border border-gray-100 shadow-sm space-y-4 w-full">
                            <div className="flex justify-between items-center border-b border-gray-50 pb-3 w-full"><span className="text-xs text-gray-400 font-bold">עסק</span><span className="text-sm font-black text-gray-800">{business.name}</span></div>
                            <div className="flex justify-between items-center border-b border-gray-50 pb-3 w-full"><span className="text-xs text-gray-400 font-bold">איש צוות</span><span className="text-sm font-black text-gray-800">{selectedStaff}</span></div>

                            <div className="flex justify-between items-center border-b border-gray-50 pb-3 w-full"><span className="text-xs text-gray-400 font-bold">תאריך</span><span className="text-sm font-black text-gray-800">{selectedDate ? `${selectedDate.slice(8, 10)}.${selectedDate.slice(5, 7)}.${selectedDate.slice(0, 4)}` : ''}</span></div>
                            <div className="flex justify-between items-center border-b border-gray-50 pb-3 w-full"><span className="text-xs text-gray-400 font-bold">שעת הגעה</span><span className="text-sm font-black text-cyan-600">{displayClock(selectedSlot || '')}</span></div>
                            <div className="flex justify-between items-center border-b border-gray-50 pb-3 w-full"><span className="text-xs text-gray-400 font-bold">טיפול מבוחר</span><span className="text-xs font-bold text-gray-700 truncate max-w-[180px]">{totals.name}</span></div>

                            {myBusinessPackages.length > 0 && (
                                <div className="p-3 rounded-2xl bg-indigo-50/70 border border-indigo-100 space-y-2">
                                    <label className="block text-[11px] font-black text-indigo-900">
                                        🎟️ ברשותך כרטיסייה פעילה (אופציונלי למימוש):
                                    </label>
                                    <select
                                        value={selectedClientPackageId ?? ''}
                                        onChange={(e) =>
                                            setSelectedClientPackageId(e.target.value ? Number(e.target.value) : null)
                                        }
                                        className="w-full px-3 py-2 bg-white border border-indigo-200 rounded-xl text-xs font-bold text-gray-800"
                                    >
                                        <option value="">תשלום רגיל במקום (₪{totals.price})</option>
                                        {myBusinessPackages.map((pkg: any) => (
                                            <option key={pkg.id} value={pkg.id}>
                                                ממש ניקוב מכרטיסייה: {pkg.title} (נותרו {pkg.remainingSessions}/{pkg.totalSessions})
                                            </option>
                                        ))}
                                    </select>
                                </div>
                            )}

                            <div className="flex justify-between items-center pt-1 w-full">
                                <span className="text-xs text-gray-400 font-bold">לתשלום</span>
                                <span className="text-base font-black text-gray-900">
                                    {selectedClientPackageId ? '₪0 (מכוסה בכרטיסייה)' : `₪${totals.price}`}
                                </span>
                            </div>
                        </div>
                        <div className="flex flex-col gap-2.5 w-full max-w-[260px] pt-4">
                            <button onClick={handleFinalBook} disabled={bookingLoading} className="w-full py-3 bg-teal-600 hover:bg-teal-700 text-white text-sm font-bold rounded-full shadow-lg text-center cursor-pointer">{bookingLoading ? 'משריין מקום...' : 'לסיום וקביעת התור'}</button>
                        </div>
                    </div>
                )}


                {currentStep === 5 && (
                    <div className="text-center py-8 space-y-5 flex flex-col items-center w-full">
                        <div className={`w-16 h-16 rounded-full flex items-center justify-center border text-3xl shadow-sm ${awaitingOwnerApproval ? 'bg-amber-50 text-amber-600 border-amber-200' : 'bg-emerald-50 text-emerald-600 border-emerald-100'}`}>{awaitingOwnerApproval ? '⏳' : '✓'}</div>
                        <div>
                            <h3 className="text-xl font-black text-gray-900 mb-1.5 text-center">{awaitingOwnerApproval ? 'הבקשה ממתינה לאישור' : 'נקבע בהצלחה!'}</h3>
                            {awaitingOwnerApproval ? (
                                <p className="text-sm font-bold text-amber-900 bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 max-w-xs mx-auto leading-relaxed text-center">
                                    הבקשה נשלחה לאישור בעל העסק. התור עדיין לא נקבע סופית — תקבלו הודעה כשהעסק יאשר או ידחה את הבקשה.
                                </p>
                            ) : (
                                <p className="text-xs text-gray-400 font-medium max-w-xs mx-auto leading-relaxed text-center">
                                    התור שוריין במערכת בהצלחה ותזכורת תישלח אליך לפני המועד.
                                </p>
                            )}
                        </div>

                        <div className="flex flex-col gap-2.5 w-full max-w-[240px] pt-2">


                            <button
                                type="button"
                                onClick={() => navigate('/')}
                                className="w-full py-2.5 bg-cyan-500 hover:bg-cyan-600 text-white text-xs font-bold rounded-full text-center cursor-pointer transition-all"
                            >
                                סגור וחזור לדף הבית
                            </button>
                        </div>
                    </div>
                )}

            </main>

            {showWaitlistModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-sm" dir="rtl">
                    <div className="bg-white rounded-3xl p-6 max-w-xs w-full shadow-2xl border border-gray-100 flex flex-col items-center text-center">
                        <div className="w-12 h-12 bg-red-50 rounded-full flex items-center justify-center text-red-500 border border-red-100 text-xl shadow-sm mb-4">🔔</div>
                        <h3 className="text-base font-black text-gray-900 mb-1.5 text-center">רשימת המתנה חכמה</h3>
                        <p className="text-xs text-gray-500 leading-relaxed mb-6 text-center">אין תורים פנויים ביום זה. האם ברצונך להיכנס לרשימת ההמתנה ולקבל התראה אוטומטית ברגע שמתפנה חלון זמן?</p>
                        <div className="flex gap-3 w-full">
                            <button type="button" onClick={handleJoinWaitlist} className="flex-1 py-2 bg-cyan-500 text-white text-xs font-bold rounded-xl shadow-md text-center cursor-pointer">כן, תרשום אותי</button>
                            <button type="button" onClick={() => setShowWaitlistModal(false)} className="flex-1 py-2 bg-gray-100 text-gray-700 text-xs font-bold rounded-xl border border-gray-200 text-center cursor-pointer">ביטול</button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default BusinessProfile;
