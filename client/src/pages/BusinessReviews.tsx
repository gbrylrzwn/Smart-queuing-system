import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import axiosClient from '../api/axiosClient';
import Navbar from '../components/layout/Navbar';
import StarRating from '../components/common/StarRating';
import BusinessReviewsList from '../components/common/BusinessReviewsList';
import { BusinessReview } from '../types';

const PAGE_LIMIT = 100;
const STAR_LEVELS = [5, 4, 3, 2, 1] as const;

const emptyDistribution = (): Record<number, number> => ({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });

const BusinessReviews: React.FC = () => {
  const navigate = useNavigate();
  const [businessName, setBusinessName] = useState('');
  const [reviews, setReviews] = useState<BusinessReview[]>([]);
  const [averageRating, setAverageRating] = useState(0);
  const [totalReviews, setTotalReviews] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [missingBusiness, setMissingBusiness] = useState(false);

  const loadReviews = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      setMissingBusiness(false);

      const businessRes = await axiosClient.get('/business/my-business');
      const business = businessRes.data?.business;
      const nextBusinessId = Number(business?.id);
      if (!Number.isInteger(nextBusinessId) || nextBusinessId <= 0) {
        setMissingBusiness(true);
        return;
      }

      setBusinessName(String(business?.name || '').trim());

      const collected: BusinessReview[] = [];
      let page = 1;
      let hasMore = true;
      let nextAverage = 0;
      let nextTotal = 0;

      while (hasMore && page <= 20) {
        const response = await axiosClient.get('/reviews', {
          params: { businessId: nextBusinessId, page, limit: PAGE_LIMIT },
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
      if (err?.response?.status === 404) {
        setMissingBusiness(true);
        return;
      }
      setError(err?.response?.data?.error || 'לא ניתן לטעון את ביקורות הלקוחות כרגע.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReviews();
  }, [loadReviews]);

  const reviewCount = totalReviews > 0 ? totalReviews : reviews.length;
  const ratersLabel = reviewCount === 1 ? 'מדרג אחד' : `${reviewCount} מדרגים`;

  const distribution = useMemo(() => {
    const counts = emptyDistribution();
    reviews.forEach((review) => {
      const rating = Math.round(Number(review.rating) || 0);
      if (rating >= 1 && rating <= 5) counts[rating] += 1;
    });
    return counts;
  }, [reviews]);

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col font-sans" dir="rtl">
        <Navbar />
        <div className="flex-1 flex items-center justify-center">
          <p className="text-base font-bold text-slate-600">טוען ביקורות ודירוגי לקוחות...</p>
        </div>
      </div>
    );
  }

  if (missingBusiness) {
    return (
      <div className="min-h-screen bg-gray-50 flex flex-col font-sans" dir="rtl">
        <Navbar />
        <div className="text-center py-16 bg-white rounded-3xl border max-w-xl mx-auto p-8 mt-12 shadow-sm">
          <h3 className="text-2xl font-black text-gray-900 mb-2">טרם הוקם פרופיל עסקי במערכת</h3>
          <p className="text-base text-gray-500 mb-6">כדי לראות ביקורות ודירוגים, עליך להקים פרופיל עסק תחילה.</p>
          <button
            type="button"
            onClick={() => navigate('/create-business')}
            className="py-3 px-6 text-base font-bold rounded-xl text-white bg-blue-600 hover:bg-blue-700 shadow-md cursor-pointer"
          >
            הקם עסק עכשיו
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col font-sans" dir="rtl">
      <Navbar />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6" dir="rtl">
        <div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-xs text-right">
          <h1 className="text-2xl sm:text-3xl font-black text-slate-900">ביקורות ודירוגי לקוחות</h1>
          <p className="text-base text-slate-600 mt-1.5">
            {businessName ? `${businessName} · ` : ''}
            ממוצע הדירוג, התפלגות הכוכבים וכל התגובות שהלקוחות השאירו.
          </p>
        </div>

        {error ? (
          <div className="bg-white p-8 rounded-2xl border border-red-100 shadow-xs text-center space-y-3">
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
          <>
            <section className="bg-white p-6 sm:p-7 rounded-2xl border border-slate-100 shadow-xs text-right">
              <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,16rem)_1fr] gap-6 lg:gap-10 items-start">
                <div className="bg-amber-50 border border-amber-100 rounded-2xl px-5 py-5">
                  <p className="text-xs font-bold text-amber-700">ממוצע דירוג</p>
                  <div className="flex items-end gap-3 mt-2">
                    <span className="text-4xl font-black text-amber-700 tabular-nums leading-none">
                      {reviewCount > 0 ? averageRating.toFixed(1) : '—'}
                    </span>
                    {reviewCount > 0 ? <StarRating value={Math.round(averageRating)} size="md" /> : null}
                  </div>
                  <p className="text-sm font-semibold text-amber-700/80 mt-3">
                    {reviewCount > 0 ? ratersLabel : 'אין דירוגים עדיין'}
                  </p>
                </div>

                <div>
                  <h2 className="text-base font-black text-slate-900 mb-4">התפלגות לפי כוכבים</h2>
                  <ul className="space-y-2.5">
                    {STAR_LEVELS.map((stars) => {
                      const count = distribution[stars] || 0;
                      const counted = reviews.length;
                      const percent = counted > 0 ? Math.round((count / counted) * 100) : 0;
                      return (
                        <li key={stars} className="flex items-center gap-3">
                          <span className="w-16 shrink-0 text-sm font-bold text-slate-600 tabular-nums">
                            {stars === 1 ? 'כוכב אחד' : `${stars} כוכבים`}
                          </span>
                          <div className="flex-1 h-2.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-amber-400 rounded-full transition-all duration-500"
                              style={{ width: `${percent}%` }}
                            />
                          </div>
                          <span className="w-16 shrink-0 text-sm font-black text-slate-700 tabular-nums text-left">
                            {count}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>
            </section>

            <section className="bg-white p-6 sm:p-7 rounded-2xl border border-slate-100 shadow-xs text-right">
              <div className="flex flex-wrap items-end justify-between gap-2 mb-5">
                <div>
                  <h2 className="text-lg font-black text-slate-900">כל הביקורות והתגובות</h2>
                  <p className="text-sm text-slate-500 font-medium mt-1">
                    {reviewCount > 0 ? `${reviewCount} ביקורות מלקוחות` : 'אין ביקורות עדיין'}
                  </p>
                </div>
              </div>
              <BusinessReviewsList
                reviews={reviews}
                spacious
                emptyText="עדיין אין ביקורות מלקוחות. לאחר שתור ישולם, הלקוח יוכל לדרג ולהשאיר תגובה."
              />
            </section>
          </>
        )}
      </main>
    </div>
  );
};

export default BusinessReviews;
