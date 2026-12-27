import React, { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import Navbar from '../components/layout/Navbar';
import { downloadReceipt, printReceiptPdf, whatsappReceiptLink } from '../utils/digitalReceipt';

const DigitalReceiptPage: React.FC = () => {
  const { receiptNumber } = useParams();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const [receipt, setReceipt] = useState<any>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!receiptNumber) return;
    const query = token ? `?token=${encodeURIComponent(token)}` : '';
    axiosClient
      .get(`/receipts/${encodeURIComponent(receiptNumber)}${query}`)
      .then((res) => setReceipt(res.data?.receipt || null))
      .catch((err) => setError(err.response?.data?.error || 'לא ניתן לטעון את הקבלה.'))
      .finally(() => setLoading(false));
  }, [receiptNumber, token]);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans" dir="rtl">
      <Navbar />
      <main className="flex-1 max-w-3xl w-full mx-auto px-4 sm:px-6 py-8 space-y-5">
        {loading ? (
          <div className="bg-white rounded-3xl border border-slate-100 p-8 text-base font-bold text-slate-500">טוען קבלה...</div>
        ) : error ? (
          <div className="bg-white rounded-3xl border border-red-100 p-8 text-base font-bold text-red-700">{error}</div>
        ) : (
          <>
            <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-6 space-y-3">
              <p className="text-base font-bold text-blue-700">קבלה דיגיטלית ממוספרת</p>
              <h1 className="text-2xl sm:text-3xl font-black text-slate-900">קבלה {receipt?.number}</h1>
              <p className="text-base text-slate-600">{receipt?.businessName}</p>
              <p className="text-base font-black text-slate-900">סה״כ {Number(receipt?.amount || 0).toLocaleString('he-IL')} ₪</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => printReceiptPdf(receipt)} className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-base font-black rounded-xl cursor-pointer">
                הורדת PDF
              </button>
              <button type="button" onClick={() => downloadReceipt(receipt)} className="px-4 py-2.5 bg-white border border-slate-200 text-slate-800 text-base font-black rounded-xl cursor-pointer">
                הורדת קבלה
              </button>
              <a
                href={whatsappReceiptLink(receipt)}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-base font-black rounded-xl"
              >
                שליחה בוואטסאפ
              </a>
            </div>
            <iframe title="תצוגת קבלה" className="w-full min-h-[640px] bg-white rounded-3xl border border-slate-100" srcDoc={receipt?.htmlSnapshot || ''} />
          </>
        )}
      </main>
    </div>
  );
};

export default DigitalReceiptPage;
