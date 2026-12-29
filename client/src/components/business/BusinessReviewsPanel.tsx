import React, { useCallback, useEffect, useState } from 'react';
import axiosClient from '../../api/axiosClient';
import { BusinessReview } from '../../types';
import StarRating from '../common/StarRating';
import BusinessReviewsList from '../common/BusinessReviewsList';

interface BusinessReviewsPanelProps {
  businessId: number;
}

const PAGE_LIMIT = 100;

const BusinessReviewsPanel: React.FC<BusinessReviewsPanelProps> = ({ businessId }) => {
  const [reviews, setReviews] = useState<BusinessReview[]>([]);
  const [averageRating, setAverageRating] = useState<number>(0);
  const [totalReviews, setTotalReviews] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadReviews = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const collected: BusinessReview[] = [];
      let page = 1;
      let hasMore = true;
      let nextAverage = 0;
      let nextTotal = 0;

      while (hasMore && page <= 20) {
        const response = await axiosClient.get('/reviews', {
          params: { businessId, page, limit: PAGE_LIMIT },
        });
        const pageReviews: BusinessReview[] = Array.isArray(response.data?.reviews)
          ? response.data.reviews
          : [];
        collected.push(...pageReviews);
        nextAverage = Number(response.data?.averageRating || 0);
        nextTotal = Number(response.data?.totalReviews || 0);
        hasMore = Boolean(response.data?.pagination?.hasMore);
        page += 1;
      }

      setReviews(collected);
      setAverageRating(nextAverage);
      setTotalReviews(nextTotal);
    } catch (err: any) {
      setError(err?.response?.data?.error || 'לא ניתן לטעון את ביקורות הלקוחות כרגע.');
    } finally {
      setLoading(false);
    }
  }, [businessId]);

  useEffect(() => {
    if (!businessId) return;
    loadReviews();
  }, [businessId, loadReviews]);

  const ratersLabel = totalReviews === 1 ? 'מדרג אחד' : `${totalReviews} מדרגים`;

  return (
    <section className="bg-white p-6 rounded-2xl border border-slate-100 shadow-xs text-right" dir="rtl">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div>
          <h3 className="text-lg font-black text-slate-900">ביקורות ודירוגי לקוחות</h3>
          <p className="text-sm text-slate-500 font-medium mt-1">
            ממוצע הדירוג של העסק וכל התגובות שהלקוחות השאירו.
          </p>
        </div>
        {!loading && !error ? (
          <div className="bg-amber-50 border border-amber-100 rounded-2xl px-4 py-3 min-w-[9.5rem]">
            <p className="text-[11px] font-bold text-amber-700">ממוצע דירוג</p>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-2xl font-black text-amber-700 tabular-nums">
                {totalReviews > 0 ? averageRating.toFixed(1) : '—'}
              </span>
              {totalReviews > 0 ? <StarRating value={Math.round(averageRating)} size="sm" /> : null}
            </div>
            <p className="text-[11px] font-semibold text-amber-600/80 mt-1">
              {totalReviews > 0 ? ratersLabel : 'אין דירוגים עדיין'}
            </p>
          </div>
        ) : null}
      </div>

      {loading ? (
        <p className="text-sm font-bold text-slate-400 text-center py-8">טוען ביקורות...</p>
      ) : error ? (
        <div className="text-center py-6 space-y-3">
          <p className="text-sm font-semibold text-red-600">{error}</p>
          <button
            type="button"
            onClick={loadReviews}
            className="px-4 py-2 text-xs font-black text-white bg-blue-600 hover:bg-blue-700 rounded-xl cursor-pointer"
          >
            נסה שוב
          </button>
        </div>
      ) : (
        <div className="max-h-[28rem] overflow-y-auto pe-1">
          <BusinessReviewsList
            reviews={reviews}
            emptyText="עדיין אין ביקורות מלקוחות. לאחר שתור ישולם, הלקוח יוכל לדרג ולהשאיר תגובה."
          />
        </div>
      )}
    </section>
  );
};

export default BusinessReviewsPanel;
