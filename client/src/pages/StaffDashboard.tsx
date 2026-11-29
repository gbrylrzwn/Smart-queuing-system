import React, { useEffect, useState } from 'react';
import axiosClient from '../api/axiosClient';
import Navbar from '../components/layout/Navbar';

const StaffDashboard: React.FC = () => {
  const [staff, setStaff] = useState<any>(null);
  const [appointments, setAppointments] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [updatingId, setUpdatingId] = useState<number | null>(null);

  const loadDashboard = async () => {
    try {
      setLoading(true);
      const res = await axiosClient.get('/staff/my-dashboard');
      setStaff(res.data.staff);
      setAppointments(res.data.appointments || []);
    } catch (err: any) {
      alert(err.response?.data?.error || 'שגיאה בטעינת יומן העובד.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, []);

  const handleStatusChange = async (appointmentId: number, status: 'CONFIRMED' | 'COMPLETED') => {
    try {
      setUpdatingId(appointmentId);
      await axiosClient.patch(`/staff/appointments/${appointmentId}/status`, { status });
      await loadDashboard();
    } catch (err: any) {
      alert(err.response?.data?.error || 'נכשלנו בעדכון סטטוס התור.');
    } finally {
      setUpdatingId(null);
    }
  };

  const dayAppointments = appointments.filter((app) => {
    const d = new Date(app.date);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return key === selectedDate;
  });

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans" dir="rtl">
      <Navbar />

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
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
            <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <span className="inline-block px-3 py-1 bg-indigo-50 text-indigo-700 text-[11px] font-black rounded-full">
                  👤 אזור איש צוות • {staff.business?.name}
                </span>
                <h1 className="text-xl sm:text-2xl font-black text-slate-900 mt-2">
                  שלום, {staff.name}
                </h1>
                <p className="text-xs text-slate-500 mt-0.5">
                  כאן מוצגים אך ורק התורים האישיים המשויכים אליך ביומן.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="px-3.5 py-2.5 border border-slate-200 rounded-xl text-xs font-black text-slate-900 bg-slate-50"
                />
                <button
                  type="button"
                  onClick={loadDashboard}
                  className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black rounded-xl cursor-pointer"
                >
                  רענן
                </button>
              </div>
            </div>

            <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h2 className="text-base font-black text-slate-900">
                  התורים שלי לתאריך {new Date(selectedDate).toLocaleDateString('he-IL')} ({dayAppointments.length})
                </h2>
              </div>

              {dayAppointments.length === 0 ? (
                <div className="py-12 text-center text-xs font-bold text-slate-400">
                  אין תורים משויכים אליך בתאריך שנבחר.
                </div>
              ) : (
                <div className="space-y-3">
                  {dayAppointments.map((app: any) => {
                    const isCanceled = app.status === 'CANCELED';
                    const isCompleted = app.status === 'COMPLETED' || app.status === 'PAID';
                    return (
                      <div
                        key={app.id}
                        className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
                          isCanceled
                            ? 'bg-red-50/40 border-red-100 opacity-65'
                            : isCompleted
                            ? 'bg-emerald-50/50 border-emerald-200'
                            : 'bg-slate-50/70 border-slate-200/80'
                        }`}
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="px-2.5 py-1 bg-indigo-600 text-white text-xs font-black rounded-lg">
                              {app.startTime} - {app.endTime}
                            </span>
                            <span className="text-sm font-black text-slate-900">
                              {app.client?.name || 'לקוח/ה'}
                            </span>
                            {app.clientPackage && (
                              <span className="px-2 py-0.5 bg-indigo-50 text-indigo-700 border border-indigo-100 rounded-md text-[10px] font-black">
                                🎟️ כרטיסייה
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-600 font-bold">
                            טיפול: {app.service?.name} ({app.service?.durationMinutes} דק׳)
                            {app.client?.phone ? ` • 📞 ${app.client.phone}` : ''}
                          </p>
                        </div>

                        {!isCanceled && !isCompleted && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={updatingId === app.id}
                              onClick={() => handleStatusChange(app.id, 'COMPLETED')}
                              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl cursor-pointer shadow-2xs"
                            >
                              ✅ סמן כהושלם
                            </button>
                          </div>
                        )}

                        {isCompleted && (
                          <span className="text-xs font-black text-emerald-700">✅ הטיפול הושלם</span>
                        )}
                        {isCanceled && (
                          <span className="text-xs font-black text-red-600">❌ בוטל</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
};

export default StaffDashboard;
