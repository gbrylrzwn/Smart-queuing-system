import React, { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import axiosClient from '../api/axiosClient';

type QueueItem = {
  id: number;
  queueTicketNumber: number | null;
  label: string;
  announceText: string;
  serviceName: string;
  startTime: string;
  calledAt: string | null;
  arrived?: boolean;
};

type WaitingRoomBoard = {
  enabled: boolean;
  locked?: boolean;
  businessName: string;
  identificationMode?: 'ticket' | 'name';
  called?: QueueItem[];
  upcoming?: QueueItem[];
  error?: string;
};

const accessKey = (businessId?: string) => `sq-display-access:${businessId || ''}`;

const playChime = () => {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(784, ctx.currentTime);
    osc.frequency.setValueAtTime(1046.5, ctx.currentTime + 0.16);
    osc.frequency.setValueAtTime(1318.5, ctx.currentTime + 0.32);
    gain.gain.setValueAtTime(0.22, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.75);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.onended = () => ctx.close().catch(() => undefined);
    osc.start();
    osc.stop(ctx.currentTime + 0.75);
  } catch {
    // הדפדפן חסם שמע עד לחיצה
  }
};

const speakCall = (text: string) => {
  try {
    const synth = window.speechSynthesis;
    if (!synth || !text.trim()) return;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'he-IL';
    utterance.rate = 0.92;
    const voice = synth.getVoices().find((item) => item.lang.toLowerCase().startsWith('he'));
    if (voice) utterance.voice = voice;
    synth.speak(utterance);
  } catch {
    // אין מנוע דיבור זמין
  }
};

const WaitingRoomDisplay: React.FC = () => {
  const { businessId } = useParams();
  const [board, setBoard] = useState<WaitingRoomBoard | null>(null);
  const [loading, setLoading] = useState(true);
  const [locked, setLocked] = useState(false);
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [audioReady, setAudioReady] = useState(false);
  const seededRef = useRef(false);
  const announcedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    seededRef.current = false;
    announcedRef.current = new Set();
    setPin('');
    setPinError('');
  }, [businessId]);

  useEffect(() => {
    const unlock = () => setAudioReady(true);
    window.addEventListener('pointerdown', unlock);
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  useEffect(() => {
    if (!businessId) return;
    const stored = sessionStorage.getItem(accessKey(businessId)) || localStorage.getItem('token') || '';
    if (!stored) {
      setLocked(true);
      setLoading(false);
      return;
    }
    let active = true;
    const load = async (silent: boolean) => {
      try {
        if (!silent) setLoading(true);
        const token = sessionStorage.getItem(accessKey(businessId)) || '';
        const res = await axiosClient.get(`/queue/waiting-room/${businessId}`, {
          headers: token ? { 'x-display-access': token } : {},
        });
        if (!active) return;
        setLocked(false);
        setBoard(res.data);
      } catch (err: any) {
        if (!active) return;
        if (err.response?.status === 403 && err.response?.data?.locked) {
          sessionStorage.removeItem(accessKey(businessId));
          setLocked(true);
          setPinError(err.response.data.error || 'החיבור למסך נותק.');
          setBoard({
            enabled: true,
            locked: true,
            businessName: err.response.data.businessName || '',
            error: err.response.data.error,
          });
          return;
        }
        if (!silent) setBoard(null);
      } finally {
        if (active && !silent) setLoading(false);
      }
    };
    load(false);
    const timerId = window.setInterval(() => {
      if (sessionStorage.getItem(accessKey(businessId)) || localStorage.getItem('token')) load(true);
    }, 3000);
    return () => {
      active = false;
      window.clearInterval(timerId);
    };
  }, [businessId, locked]);

  useEffect(() => {
    const called = board?.called || [];
    if (!board?.enabled || board.locked) return;
    if (!seededRef.current) {
      called.forEach((item) => {
        if (!item.calledAt) return;
        const age = Date.now() - new Date(item.calledAt).getTime();
        if (age > 20000) announcedRef.current.add(`${item.id}:${item.calledAt}`);
      });
      seededRef.current = true;
    }
    const fresh = called.filter((item) => {
      if (!item.calledAt || !item.announceText) return false;
      const key = `${item.id}:${item.calledAt}`;
      if (announcedRef.current.has(key)) return false;
      announcedRef.current.add(key);
      return true;
    });
    if (fresh.length === 0) return;
    playChime();
    fresh.forEach((item, index) => {
      window.setTimeout(() => speakCall(item.announceText), 420 + index * 2800);
    });
  }, [board]);

  const submitPin = async (nextPin: string) => {
    if (!businessId || nextPin.length !== 4 || unlocking) return;
    try {
      setUnlocking(true);
      setPinError('');
      const res = await axiosClient.post(`/queue/display-unlock/${businessId}`, { pin: nextPin, screen: 'waiting-room' });
      sessionStorage.setItem(accessKey(businessId), res.data?.accessToken || '');
      setLocked(false);
      setPin('');
    } catch (err: any) {
      setPinError(err.response?.data?.error || 'קוד הגישה שגוי.');
      setPin('');
    } finally {
      setUnlocking(false);
    }
  };

  const pressDigit = (digit: string) => {
    if (unlocking) return;
    const next = `${pin}${digit}`.slice(0, 4);
    setPin(next);
    if (next.length === 4) submitPin(next);
  };

  const called = board?.called || [];
  const upcoming = board?.upcoming || [];
  const ticketMode = board?.identificationMode === 'ticket';

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center font-sans" dir="rtl">
        <p className="text-lg font-black text-slate-300">טוען את מסך ההמתנה...</p>
      </div>
    );
  }

  if (locked) {
    return (
      <div className="min-h-screen bg-slate-950 text-white font-sans flex items-center justify-center p-6" dir="rtl">
        <div className="w-full max-w-md text-center">
          <p className="text-sm font-bold text-emerald-300">{board?.businessName || 'מסך המתנה'}</p>
          <h1 className="text-3xl font-black mt-2">הזינו קוד גישה</h1>
          <p className="text-sm font-bold text-slate-400 mt-2">4 ספרות שקיבלתם מבעל העסק, או חיבור דרך עמוד הכניסה הייעודי</p>
          <p className="mt-6 text-5xl font-black tracking-[0.4em]" dir="ltr">{pin.padEnd(4, '•')}</p>
          {pinError && <p className="text-sm font-bold text-red-400 mt-3">{pinError}</p>}
          <div className="grid grid-cols-3 gap-3 mt-6">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'מחק', '0', ''].map((key) => (
              <button
                key={key || 'blank'}
                type="button"
                disabled={!key || unlocking}
                onClick={() => {
                  if (key === 'מחק') setPin((current) => current.slice(0, -1));
                  else if (key) pressDigit(key);
                }}
                className={`h-16 rounded-2xl text-xl font-black ${key ? 'bg-slate-800 cursor-pointer' : 'bg-transparent'}`}
              >
                {key}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!board) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center font-sans" dir="rtl">
        <p className="text-lg font-black text-slate-300">מסך ההמתנה אינו זמין.</p>
      </div>
    );
  }

  if (!board.enabled) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-8 text-center font-sans" dir="rtl">
        <div>
          <p className="text-sm font-bold text-slate-400">{board.businessName}</p>
          <h1 className="text-3xl font-black mt-2">מסך ההמתנה אינו פעיל</h1>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-white font-sans" dir="rtl">
      <div className="max-w-6xl mx-auto px-6 py-8 space-y-6">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-emerald-300">מסך המתנה</p>
            <h1 className="text-3xl sm:text-4xl font-black">{board.businessName}</h1>
          </div>
          {!audioReady && (
            <button
              type="button"
              onClick={() => setAudioReady(true)}
              className="px-4 py-2 rounded-full bg-white text-slate-900 text-sm font-black cursor-pointer"
            >
              לחצו להפעלת כריזה
            </button>
          )}
        </header>

        <div className="grid lg:grid-cols-2 gap-5">
          <section className="rounded-[2rem] bg-emerald-500 text-slate-950 p-6 sm:p-8 min-h-[18rem]">
            <h2 className="text-lg font-black">נקראים כעת לשירות</h2>
            {called.length === 0 ? (
              <p className="text-3xl font-black mt-6">ממתין לקריאה</p>
            ) : (
              <div className="mt-4 space-y-4">
                {called.map((item) => (
                  <div key={`${item.id}-${item.calledAt}`}>
                    <p className={`${ticketMode ? 'text-7xl' : 'text-5xl'} font-black leading-none`}>{item.label}</p>
                    {item.serviceName && <p className="text-lg font-bold mt-2">{item.serviceName}</p>}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-[2rem] bg-slate-900 border border-slate-800 p-6 sm:p-8">
            <h2 className="text-lg font-black text-slate-100">הבאים בתור</h2>
            {upcoming.length === 0 ? (
              <p className="text-slate-400 font-bold mt-6">אין ממתינים נוספים להיום.</p>
            ) : (
              <div className="mt-4 space-y-3">
                {upcoming.map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-3 border-b border-slate-800 pb-3">
                    <div>
                      <p className={`${ticketMode ? 'text-4xl' : 'text-2xl'} font-black`}>{item.label}</p>
                      {item.serviceName && <p className="text-sm font-bold text-slate-400">{item.serviceName}</p>}
                    </div>
                    <div className="text-left">
                      <p className={`text-sm font-black ${item.arrived ? 'text-emerald-300' : 'text-slate-300'}`}>
                        {item.arrived ? 'הגיע' : 'ממתין'}
                      </p>
                      <p className="text-sm font-black text-emerald-300" dir="ltr">{item.startTime}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};

export default WaitingRoomDisplay;
