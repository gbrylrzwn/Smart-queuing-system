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
  queueTicketNumber: number;
  name: string;
  serviceName: string;
  startTime: string;
  businessName: string;
};

const KioskCheckIn: React.FC = () => {
  const { businessId } = useParams();
  const [businessName, setBusinessName] = useState('');
  const [enabled, setEnabled] = useState(false);
  const [services, setServices] = useState<KioskService[]>([]);
  const [visitorName, setVisitorName] = useState('');
  const [loading, setLoading] = useState(true);
  const [issuingId, setIssuingId] = useState<number | null>(null);
  const [ticket, setTicket] = useState<IssuedTicket | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!businessId) return;
    let active = true;
    axiosClient
      .get(`/queue/kiosk/${businessId}`)
      .then((res) => {
        if (!active) return;
        setBusinessName(res.data?.businessName || '');
        setEnabled(Boolean(res.data?.enabled));
        setServices(res.data?.services || []);
      })
      .catch(() => {
        if (active) setError('לא הצלחנו לטעון את עמדת הכניסה.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [businessId]);

  const issueTicket = async (serviceId: number) => {
    if (!businessId || issuingId) return;
    try {
      setIssuingId(serviceId);
      setError('');
      const res = await axiosClient.post(`/queue/kiosk/${businessId}/ticket`, {
        serviceId,
        visitorName: visitorName.trim(),
      });
      setTicket(res.data?.ticket || null);
    } catch (err: any) {
      setError(err.response?.data?.error || 'לא הצלחנו להנפיק מספר.');
    } finally {
      setIssuingId(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans" dir="rtl">
      <style>{`@media print { .no-print { display: none !important; } body { background: white; } }`}</style>
      <main className="max-w-4xl mx-auto px-5 py-8">
        {loading ? (
          <p className="text-center text-sm font-black text-slate-400 py-24">טוען את העמדה...</p>
        ) : error && !enabled ? (
          <p className="text-center text-sm font-black text-red-600 py-24">{error}</p>
        ) : !enabled ? (
          <div className="text-center py-24">
            <p className="text-sm font-bold text-slate-400">{businessName}</p>
            <h1 className="text-3xl font-black mt-2">עמדת הכניסה אינה פעילה</h1>
          </div>
        ) : ticket ? (
          <div className="bg-white rounded-[2rem] border border-emerald-200 shadow-xl p-8 sm:p-12 text-center">
            <p className="text-sm font-black text-emerald-700">{ticket.businessName}</p>
            <p className="text-lg font-bold text-slate-500 mt-2">המספר שלך</p>
            <p className="text-8xl sm:text-9xl font-black text-emerald-600 leading-none mt-2">{ticket.queueTicketNumber}</p>
            <p className="text-2xl font-black mt-4">{ticket.name}</p>
            <p className="text-base font-bold text-slate-500 mt-1">{ticket.serviceName}</p>
            <p className="text-sm font-bold text-slate-400 mt-4">המספר נכנס לתור. המתינו לקריאה במסך.</p>
            {error && <p className="text-sm font-bold text-red-600 mt-3">{error}</p>}
            <div className="no-print mt-8 flex flex-wrap justify-center gap-3">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-6 py-3 bg-slate-900 text-white text-sm font-black rounded-2xl cursor-pointer"
              >
                הדפסה
              </button>
              <button
                type="button"
                onClick={() => {
                  setTicket(null);
                  setVisitorName('');
                }}
                className="px-6 py-3 bg-emerald-600 text-white text-sm font-black rounded-2xl cursor-pointer"
              >
                מספר חדש
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <header>
              <p className="text-sm font-black text-emerald-700">עמדת כניסה</p>
              <h1 className="text-3xl font-black">{businessName}</h1>
              <p className="text-sm font-bold text-slate-500 mt-1">בחרו שירות וקבלו מספר לתור</p>
            </header>
            <input
              value={visitorName}
              onChange={(event) => setVisitorName(event.target.value)}
              maxLength={40}
              placeholder="שם (לא חובה)"
              className="w-full px-5 py-4 rounded-2xl border border-slate-200 bg-white text-lg font-bold"
            />
            {error && <p className="text-sm font-bold text-red-600">{error}</p>}
            <div className="grid sm:grid-cols-2 gap-3">
              {services.length === 0 ? (
                <p className="text-sm font-bold text-slate-400">אין שירותים להצגה.</p>
              ) : services.map((service) => (
                <button
                  key={service.id}
                  type="button"
                  disabled={issuingId !== null}
                  onClick={() => issueTicket(service.id)}
                  className="text-right bg-white border border-slate-200 hover:border-emerald-400 rounded-3xl p-6 shadow-sm cursor-pointer disabled:opacity-60"
                >
                  <p className="text-xl font-black">{service.name}</p>
                  <p className="text-sm font-bold text-slate-500 mt-1">{service.durationMinutes} דקות • ₪{service.price}</p>
                  <p className="text-sm font-black text-emerald-700 mt-3">{issuingId === service.id ? 'מנפיק מספר...' : 'קבלו מספר'}</p>
                </button>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default KioskCheckIn;
