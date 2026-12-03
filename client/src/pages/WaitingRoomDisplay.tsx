import React, { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import axiosClient from '../api/axiosClient';

type QueueItem = {
  id: number;
  queueTicketNumber: number | null;
  name: string;
  serviceName: string;
  startTime: string;
  status: string;
  calledAt: string | null;
  isWalkIn: boolean;
};

type WaitingRoomBoard = {
  enabled: boolean;
  businessName: string;
  nowServing: QueueItem | null;
  queue: QueueItem[];
};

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

const speakCall = (ticket: number, name: string) => {
  try {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const utterance = new SpeechSynthesisUtterance(`מספר ${ticket}, ${name}, לעמדת השירות`);
    utterance.lang = 'he-IL';
    utterance.rate = 0.92;
    const voice = synth.getVoices().find((item) => item.lang.toLowerCase().startsWith('he'));
    if (voice) utterance.voice = voice;
    synth.cancel();
    synth.speak(utterance);
  } catch {
    // אין מנוע דיבור זמין
  }
};

const WaitingRoomDisplay: React.FC = () => {
  const { businessId } = useParams();
  const [board, setBoard] = useState<WaitingRoomBoard | null>(null);
  const [loading, setLoading] = useState(true);
  const [audioReady, setAudioReady] = useState(false);
  const seededRef = useRef(false);
  const announcedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    seededRef.current = false;
    announcedRef.current = new Set();
  }, [businessId]);

  useEffect(() => {
    const unlock = () => setAudioReady(true);
    window.addEventListener('pointerdown', unlock);
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  useEffect(() => {
    if (!businessId) return;
    let active = true;
    const load = async (silent: boolean) => {
      try {
        if (!silent) setLoading(true);
        const res = await axiosClient.get(`/queue/waiting-room/${businessId}`);
        if (active) setBoard(res.data);
      } catch {
        if (active && !silent) setBoard(null);
      } finally {
        if (active && !silent) setLoading(false);
      }
    };
    load(false);
    const timerId = window.setInterval(() => load(true), 3000);
    return () => {
      active = false;
      window.clearInterval(timerId);
    };
  }, [businessId]);

  useEffect(() => {
    const queue = board?.queue || [];
    if (!board?.enabled) return;
    if (!seededRef.current) {
      queue.forEach((item) => {
        if (item.calledAt) announcedRef.current.add(`${item.id}:${item.calledAt}`);
      });
      seededRef.current = true;
      return;
    }
    queue.forEach((item) => {
      if (!item.calledAt || !item.queueTicketNumber) return;
      const key = `${item.id}:${item.calledAt}`;
      if (announcedRef.current.has(key)) return;
      announcedRef.current.add(key);
      playChime();
      window.setTimeout(() => speakCall(item.queueTicketNumber as number, item.name), 420);
    });
  }, [board]);

  const waiting = (board?.queue || []).filter((item) => !item.calledAt);
  const nowServing = board?.nowServing;

  return (
    <div className="min-h-screen bg-slate-950 text-white font-sans" dir="rtl">
      <style>{`@keyframes ticketGlow { 0%, 100% { box-shadow: 0 0 0 rgba(16,185,129,0.2); } 50% { box-shadow: 0 0 48px rgba(16,185,129,0.55); } }`}</style>
      {loading ? (
        <div className="min-h-screen flex items-center justify-center text-lg font-black text-slate-300">טוען את מסך ההמתנה...</div>
      ) : !board ? (
        <div className="min-h-screen flex items-center justify-center text-lg font-black text-slate-300">מסך ההמתנה אינו זמין.</div>
      ) : !board.enabled ? (
        <div className="min-h-screen flex items-center justify-center p-8 text-center">
          <div>
            <p className="text-sm font-bold text-slate-400">{board.businessName}</p>
            <h1 className="text-3xl font-black mt-2">מסך ההמתנה אינו פעיל</h1>
          </div>
        </div>
      ) : (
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

          <section
            className="rounded-[2rem] bg-emerald-500 text-slate-950 p-8 sm:p-12"
            style={{ animation: nowServing ? 'ticketGlow 1.6s ease-in-out infinite' : undefined }}
          >
            <p className="text-sm font-black">נקרא כעת לעמדת השירות</p>
            {nowServing ? (
              <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="text-7xl sm:text-8xl font-black leading-none">{nowServing.queueTicketNumber || '—'}</p>
                  <p className="text-3xl font-black mt-3">{nowServing.name}</p>
                  {nowServing.serviceName && <p className="text-lg font-bold mt-1">{nowServing.serviceName}</p>}
                </div>
              </div>
            ) : (
              <p className="text-4xl font-black mt-4">ממתין לקריאה</p>
            )}
          </section>

          <section>
            <h2 className="text-lg font-black text-slate-200 mb-3">ממתינים ({waiting.length})</h2>
            {waiting.length === 0 ? (
              <p className="text-slate-400 font-bold">אין כרגע ממתינים נוספים.</p>
            ) : (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {waiting.map((item) => (
                  <div key={item.id} className="rounded-3xl bg-slate-900 border border-slate-800 p-5">
                    <p className="text-4xl font-black">{item.queueTicketNumber || '—'}</p>
                    <p className="text-lg font-black mt-1">{item.name}</p>
                    <p className="text-sm text-slate-400 font-bold">{item.serviceName}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};

export default WaitingRoomDisplay;
