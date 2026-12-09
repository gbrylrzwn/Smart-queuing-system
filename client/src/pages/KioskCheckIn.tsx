import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import axiosClient from '../api/axiosClient';

type KioskService = {
  id: number;
  name: string;
  durationMinutes: number;
  price: number;
};

type IssuedTicket = {
  id: number;
  queueTicketNumber: number | null;
  firstName: string;
  serviceName: string;
  startTime: string;
  dateLabel: string;
  businessName: string;
};

const accessKey = (businessId?: string) => `sq-display-access:${businessId || ''}`;

const displayHeaders = (businessId?: string) => {
  const token = sessionStorage.getItem(accessKey(businessId)) || '';
  return token ? { 'x-display-access': token } : {};
};

const KioskCheckIn: React.FC = () => {
  const { businessId } = useParams();
  const [businessName, setBusinessName] = useState('');
  const [enabled, setEnabled] = useState(false);
  const [locked, setLocked] = useState(false);
  const [services, setServices] = useState<KioskService[]>([]);
  const [step, setStep] = useState<'pin' | 'phone' | 'otp' | 'service' | 'ticket'>('phone');
  const [phone, setPhone] = useState('');
  const [devicePin, setDevicePin] = useState('');
  const [otp, setOtp] = useState('');
  const [checkInToken, setCheckInToken] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [ticket, setTicket] = useState<IssuedTicket | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(10);
  const [error, setError] = useState('');

  const resetVisitor = () => {
    setStep('phone');
    setPhone('');
    setDevicePin('');
    setOtp('');
    setCheckInToken('');
    setTicket(null);
    setError('');
    setSending(false);
  };

  useEffect(() => {
    if (!businessId) return;
    const token = sessionStorage.getItem(accessKey(businessId)) || '';
    if (!token) {
      setLocked(true);
      setStep('pin');
      setLoading(false);
      return;
    }
    let active = true;
    axiosClient
      .get(`/queue/kiosk/${businessId}`, { headers: token ? { 'x-display-access': token } : {} })
      .then((res) => {
        if (!active) return;
        setBusinessName(res.data?.businessName || '');
        setEnabled(Boolean(res.data?.enabled));
        setServices(res.data?.services || []);
        setLocked(false);
        setStep('phone');
      })
      .catch((err) => {
        if (!active) return;
        if (err.response?.status === 403 && err.response?.data?.locked) {
          sessionStorage.removeItem(accessKey(businessId));
          setBusinessName(err.response.data.businessName || '');
          setEnabled(true);
          setLocked(true);
          setStep('pin');
          setError(err.response.data.error || 'החיבור למסך נותק.');
          return;
        }
        setError(err.response?.data?.error || 'לא הצלחנו לטעון את עמדת הכניסה.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [businessId]);

  useEffect(() => {
    if (!businessId || loading) return;
    let active = true;
    const timerId = window.setInterval(async () => {
      if (!sessionStorage.getItem(accessKey(businessId))) return;
      try {
        const res = await axiosClient.get(`/queue/kiosk/${businessId}`, { headers: displayHeaders(businessId) });
        if (!active) return;
        setBusinessName(res.data?.businessName || '');
        setEnabled(Boolean(res.data?.enabled));
        setServices(res.data?.services || []);
        if (res.data?.enabled === false) {
          sessionStorage.removeItem(accessKey(businessId));
          setLocked(false);
          setStep('phone');
        }
      } catch (err: any) {
        if (!active) return;
        if (err.response?.status === 403 && err.response?.data?.locked) {
          sessionStorage.removeItem(accessKey(businessId));
          setBusinessName(err.response.data.businessName || '');
          setEnabled(true);
          setLocked(true);
          setStep('pin');
          setPhone('');
          setDevicePin('');
          setOtp('');
          setCheckInToken('');
          setTicket(null);
          setError(err.response.data.error || 'החיבור למסך נותק.');
        }
      }
    }, 3000);
    return () => {
      active = false;
      window.clearInterval(timerId);
    };
  }, [businessId, loading]);

  useEffect(() => {
    if (!ticket) return;
    setSecondsLeft(10);
    const intervalId = window.setInterval(() => {
      setSecondsLeft((current) => Math.max(0, current - 1));
    }, 1000);
    const timeoutId = window.setTimeout(() => resetVisitor(), 10000);
    return () => {
      window.clearInterval(intervalId);
      window.clearTimeout(timeoutId);
    };
  }, [ticket]);

  const unlock = async (nextPin: string) => {
    if (!businessId || nextPin.length !== 4 || sending) return;
    try {
      setSending(true);
      setError('');
      const res = await axiosClient.post(`/queue/display-unlock/${businessId}`, { pin: nextPin, screen: 'kiosk' });
      sessionStorage.setItem(accessKey(businessId), res.data?.accessToken || '');
      setDevicePin('');
      const board = await axiosClient.get(`/queue/kiosk/${businessId}`, { headers: displayHeaders(businessId) });
      setBusinessName(board.data?.businessName || res.data?.businessName || '');
      setEnabled(Boolean(board.data?.enabled));
      setServices(board.data?.services || []);
      setLocked(false);
      setStep('phone');
    } catch (err: any) {
      setDevicePin('');
      setError(err.response?.data?.error || 'קוד הגישה שגוי.');
    } finally {
      setSending(false);
    }
  };

  const sendOtp = async () => {
    if (!businessId || phone.length < 10 || sending) return;
    try {
      setSending(true);
      setError('');
      await axiosClient.post(`/queue/kiosk/${businessId}/otp`, { phone }, { headers: displayHeaders(businessId) });
      setOtp('');
      setStep('otp');
    } catch (err: any) {
      if (err.response?.status === 403 && err.response?.data?.locked && businessId) {
        sessionStorage.removeItem(accessKey(businessId));
        setLocked(true);
        setEnabled(true);
        setStep('pin');
        setPhone('');
        setOtp('');
        setCheckInToken('');
      }
      setError(err.response?.data?.error || 'לא הצלחנו לשלוח קוד אימות.');
    } finally {
      setSending(false);
    }
  };

  const verifyOtp = async (nextCode: string) => {
    if (!businessId || nextCode.length !== 4 || sending) return;
    try {
      setSending(true);
      setError('');
      const res = await axiosClient.post(
        `/queue/kiosk/${businessId}/verify`,
        { phone, code: nextCode },
        { headers: displayHeaders(businessId) }
      );
      if (res.data?.mode === 'appointment' && res.data?.ticket) {
        setTicket(res.data.ticket);
        setStep('ticket');
        return;
      }
      setCheckInToken(res.data?.checkInToken || '');
      setStep('service');
    } catch (err: any) {
      if (err.response?.status === 403 && err.response?.data?.locked && businessId) {
        sessionStorage.removeItem(accessKey(businessId));
        setLocked(true);
        setEnabled(true);
        setStep('pin');
        setPhone('');
        setOtp('');
        setCheckInToken('');
      }
      setError(err.response?.data?.error || 'קוד האימות שגוי.');
      setOtp('');
    } finally {
      setSending(false);
    }
  };

  const bookWalkIn = async (serviceId: number) => {
    if (!businessId || !checkInToken || sending) return;
    try {
      setSending(true);
      setError('');
      const res = await axiosClient.post(
        `/queue/kiosk/${businessId}/walk-in`,
        { serviceId, checkInToken },
        { headers: displayHeaders(businessId) }
      );
      setTicket(res.data?.ticket || null);
      setStep('ticket');
    } catch (err: any) {
      if (err.response?.status === 403 && err.response?.data?.locked && businessId) {
        sessionStorage.removeItem(accessKey(businessId));
        setLocked(true);
        setEnabled(true);
        setStep('pin');
        setPhone('');
        setOtp('');
        setCheckInToken('');
        setTicket(null);
      }
      setError(err.response?.data?.error || 'לא הצלחנו לקבוע תור.');
    } finally {
      setSending(false);
    }
  };

  const phoneKeys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'מחק', '0', 'אישור'];
  const otpKeys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'מחק', '0', ''];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans" dir="rtl">
      <style>{`@media print { .no-print { display: none !important; } body { background: white; } }`}</style>
      <main className="max-w-3xl mx-auto px-5 py-8">
        {loading ? (
          <p className="text-center text-lg font-black text-slate-400 py-24">טוען את העמדה...</p>
        ) : !enabled && !locked ? (
          <div className="text-center py-24">
            <p className="text-sm font-bold text-slate-400">{businessName}</p>
            <h1 className="text-3xl font-black mt-2">{error || 'עמדת הכניסה אינה פעילה'}</h1>
          </div>
        ) : step === 'ticket' && ticket ? (
          <div className="bg-white rounded-[2rem] border border-emerald-200 shadow-xl p-8 sm:p-12 text-center">
            <p className="text-sm font-black text-emerald-700">{ticket.businessName}</p>
            <p className="text-lg font-bold text-slate-500 mt-2">מספר תור יומי</p>
            <p className="text-8xl sm:text-9xl font-black text-emerald-600 leading-none mt-2">{ticket.queueTicketNumber || '—'}</p>
            <p className="text-3xl font-black mt-4">{ticket.firstName}</p>
            <p className="text-lg font-bold text-slate-600 mt-1">{ticket.serviceName}</p>
            <p className="text-base font-black text-slate-800 mt-4">{ticket.dateLabel} · {ticket.startTime}</p>
            <p className="no-print text-sm font-bold text-slate-400 mt-4">המסך יתאפס בעוד {secondsLeft} שניות</p>
            <div className="no-print mt-6">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-6 py-3 bg-slate-900 text-white text-sm font-black rounded-2xl cursor-pointer"
              >
                הדפסה
              </button>
            </div>
          </div>
        ) : step === 'pin' ? (
          <PinStep
            title={businessName || 'עמדת כניסה'}
            subtitle="הזינו את קוד הגישה בן 4 הספרות"
            value={devicePin}
            error={error}
            keys={otpKeys}
            onDigit={(digit) => {
              const next = `${devicePin}${digit}`.slice(0, 4);
              setDevicePin(next);
              if (next.length === 4) unlock(next);
            }}
            onDelete={() => setDevicePin((current) => current.slice(0, -1))}
          />
        ) : step === 'otp' ? (
          <div className="space-y-5">
            <header>
              <p className="text-sm font-black text-emerald-700">{businessName}</p>
              <h1 className="text-3xl font-black mt-1">קוד אימות</h1>
              <p className="text-sm font-bold text-slate-500 mt-1">שלחנו קוד בן 4 ספרות אל {phone}</p>
            </header>
            <PinStep
              title=""
              subtitle=""
              value={otp}
              error={error}
              keys={otpKeys}
              onDigit={(digit) => {
                const next = `${otp}${digit}`.slice(0, 4);
                setOtp(next);
                if (next.length === 4) verifyOtp(next);
              }}
              onDelete={() => setOtp((current) => current.slice(0, -1))}
            />
            <button type="button" onClick={() => { setStep('phone'); setOtp(''); setError(''); }} className="no-print text-sm font-black text-slate-500 cursor-pointer">
              חזרה למספר הנייד
            </button>
          </div>
        ) : step === 'service' ? (
          <div className="space-y-5">
            <header>
              <p className="text-sm font-black text-emerald-700">{businessName}</p>
              <h1 className="text-3xl font-black mt-1">אין תור להיום</h1>
              <p className="text-sm font-bold text-slate-500 mt-1">בחרו שירות ונקבע את המשבצת הפנויה המוקדמת</p>
            </header>
            {error && <p className="text-sm font-bold text-red-600">{error}</p>}
            <div className="grid sm:grid-cols-2 gap-3">
              {services.length === 0 ? (
                <p className="text-sm font-bold text-slate-400">אין שירותים להצגה.</p>
              ) : services.map((service) => (
                <button
                  key={service.id}
                  type="button"
                  disabled={sending}
                  onClick={() => bookWalkIn(service.id)}
                  className="text-right bg-white border border-slate-200 hover:border-emerald-400 rounded-3xl p-6 shadow-sm cursor-pointer disabled:opacity-60 min-h-28"
                >
                  <p className="text-2xl font-black">{service.name}</p>
                  <p className="text-sm font-bold text-slate-500 mt-1">{service.durationMinutes} דקות</p>
                  <p className="text-sm font-black text-emerald-700 mt-3">{sending ? 'קובע תור...' : 'קביעת התור המוקדם'}</p>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            <header>
              <p className="text-sm font-black text-emerald-700">עמדת כניסה</p>
              <h1 className="text-3xl font-black">{businessName}</h1>
              <p className="text-sm font-bold text-slate-500 mt-1">הזינו מספר נייד לקבלת קוד אימות</p>
            </header>
            <p className="text-4xl font-black tracking-widest text-center bg-white border border-slate-200 rounded-3xl py-5" dir="ltr">
              {phone || '05X-XXXXXXX'}
            </p>
            {error && <p className="text-sm font-bold text-red-600 text-center">{error}</p>}
            <div className="grid grid-cols-3 gap-3">
              {phoneKeys.map((key) => (
                <button
                  key={key}
                  type="button"
                  disabled={sending}
                  onClick={() => {
                    if (key === 'מחק') {
                      setPhone((current) => current.slice(0, -1));
                      return;
                    }
                    if (key === 'אישור') {
                      sendOtp();
                      return;
                    }
                    setPhone((current) => (current.length >= 10 ? current : `${current}${key}`));
                  }}
                  className={`h-16 rounded-2xl text-xl font-black cursor-pointer ${key === 'אישור' ? 'bg-emerald-600 text-white' : 'bg-white border border-slate-200'}`}
                >
                  {sending && key === 'אישור' ? 'שולח...' : key}
                </button>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

const PinStep: React.FC<{
  title: string;
  subtitle: string;
  value: string;
  error: string;
  keys: string[];
  onDigit: (digit: string) => void;
  onDelete: () => void;
}> = ({ title, subtitle, value, error, keys, onDigit, onDelete }) => (
  <div className="text-center space-y-4">
    {title && <h1 className="text-3xl font-black">{title}</h1>}
    {subtitle && <p className="text-sm font-bold text-slate-500">{subtitle}</p>}
    <p className="text-5xl font-black tracking-[0.35em]" dir="ltr">{value.padEnd(4, '•')}</p>
    {error && <p className="text-sm font-bold text-red-600">{error}</p>}
    <div className="grid grid-cols-3 gap-3">
      {keys.map((key) => (
        <button
          key={key || 'blank'}
          type="button"
          disabled={!key}
          onClick={() => {
            if (key === 'מחק') onDelete();
            else if (key) onDigit(key);
          }}
          className={`h-16 rounded-2xl text-xl font-black ${key ? 'bg-white border border-slate-200 cursor-pointer' : 'bg-transparent'}`}
        >
          {key}
        </button>
      ))}
    </div>
  </div>
);

export default KioskCheckIn;
