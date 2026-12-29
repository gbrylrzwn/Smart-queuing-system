import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axiosClient from '../../api/axiosClient';
import StarRating from '../common/StarRating';

interface BusinessReviewsPanelProps {
  businessId: number;
}

const BusinessReviewsPanel: React.FC<BusinessReviewsPanelProps> = ({ businessId }) => {
  const navigate = useNavigate();
  const [averageRating, setAverageRating] = useState<number>(0);
  const [totalReviews, setTotalReviews] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await axiosClient.get('/reviews', {
        params: { businessId, page: 1, limit: 1 },
      });
      setAverageRating(Number(response.data?.averageRating || 0));
      setTotalReviews(Number(response.data?.totalReviews || 0));
    } catch (err: any) {
      setError(err?.response?.data?.error || 'לא ניתן לטעון את סיכום הדירוגים כרגע.');
    } finally {
      setLoading(false);
    }
  }, [businessId]);

  useEffect(() => {
    if (!businessId) return;
    loadSummary();
  }, [businessId, loadSummary]);

  const reviewCount = totalReviews;
  const ratersLabel = reviewCount === 1 ? 'מדרג אחד' : `${reviewCount} מדרגים`;

  return (
    <button
      type="button"
      onClick={() => navigate('/business-reviews')}
      className="w-full bg-white p-5 sm:p-6 rounded-2xl border border-slate-100 shadow-xs text-right hover:border-amber-200 hover:shadow-sm transition-all cursor-pointer"
      dir="rtl"
      aria-label="מעבר לעמוד ביקורות לקוחות"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="text-lg font-black text-slate-900">ביקורות לקוחות</h3>
          <p className="text-sm text-slate-500 font-medium mt-1">
            ממוצע הדירוג ומספר המדרגים. לחצו לצפייה בכל הביקורות והתגובות.
          </p>
        </div>

        {loading ? (
          <p className="text-sm font-bold text-slate-400">טוען דירוגים...</p>
        ) : error ? (
          <p className="text-sm font-semibold text-red-600">{error}</p>
        ) : (
          <div className="bg-amber-50 border border-amber-100 rounded-2xl px-4 py-3 min-w-[9.5rem]">
            <p className="text-[11px] font-bold text-amber-700">ממוצע דירוג</p>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-2xl font-black text-amber-700 tabular-nums">
                {reviewCount > 0 ? averageRating.toFixed(1) : '—'}
              </span>
              {reviewCount > 0 ? <StarRating value={Math.round(averageRating)} size="sm" /> : null}
            </div>
            <p className="text-[11px] font-semibold text-amber-600/80 mt-1">
              {reviewCount > 0 ? ratersLabel : 'אין דירוגים עדיין'}
            </p>
          </div>
        )}
      </div>
    </button>
  );
};

export default BusinessReviewsPanel;
