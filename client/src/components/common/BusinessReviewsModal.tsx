import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import axiosClient from '../../api/axiosClient';
import { BusinessReview } from '../../types';
import StarRating from './StarRating';
import BusinessReviewsList from './BusinessReviewsList';

interface BusinessReviewsModalProps {
  businessId: number;
  businessName?: string;
  onClose: () => void;
}

const PAGE_LIMIT = 50;

const BusinessReviewsModal: React.FC<BusinessReviewsModalProps> = ({
  businessId,
  businessName,
  onClose,
}) => {
  const [reviews, setReviews] = useState<BusinessReview[]>([]);
  const [averageRating, setAverageRating] = useState<number>(0);
  const [totalReviews, setTotalReviews] = useState<number>(0);
  const [page, setPage] = useState<number>(1);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const loadReviews = useCallback(async (nextPage: number, append: boolean) => {
    try {
      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setError(null);
      }

      const response = await axiosClient.get('/reviews', {
        params: { businessId, page: nextPage, limit: PAGE_LIMIT },
      });

      const nextReviews: BusinessReview[] = Array.isArray(response.data?.reviews)
        ? response.data.reviews
        : [];

      setAverageRating(Number(response.data?.averageRating || 0));
      setTotalReviews(Number(response.data?.totalReviews || 0));
      setReviews((prev) => (append ? [...prev, ...nextReviews] : nextReviews));
      setHasMore(Boolean(response.data?.pagination?.hasMore));
      setPage(nextPage);
    } catch (err: any) {
      setError(err?.response?.data?.error || 'לא ניתן לטעון את הביקורות כרגע.');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [businessId]);

  useEffect(() => {
    loadReviews(1, false);
  }, [loadReviews]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const ratersLabel = totalReviews === 1 ? 'מדרג אחד' : `${totalReviews} מדרגים`;

  return createPortal(
    <div
      className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-[80] animate-fade-in"
      dir="rtl"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="business-reviews-title"
        className="bg-white rounded-3xl p-5 sm:p-6 max-w-md w-full border border-gray-100 shadow-xl text-right max-h-[85vh] flex flex-col"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="business-reviews-title" className="text-base font-black text-gray-900">
              ביקורות ודירוגים
            </h3>
            {businessName ? (
              <p className="text-xs text-gray-400 font-semibold mt-1">{businessName}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-gray-50 hover:bg-gray-100 text-gray-500 font-black text-sm cursor-pointer"
            aria-label="סגור"
          >
            ×
          </button>
        </div>

        {!loading && !error && (
          <div className="mt-4 bg-amber-50 border border-amber-100 rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold text-amber-700">ממוצע דירוג</p>
              <p className="text-2xl font-black text-amber-700 tabular-nums mt-0.5">
                {totalReviews > 0 ? averageRating.toFixed(1) : '—'}
              </p>
              <p className="text-[11px] font-semibold text-amber-600/80 mt-0.5">
                {totalReviews > 0 ? ratersLabel : 'אין דירוגים עדיין'}
              </p>
            </div>
            {totalReviews > 0 ? (
              <StarRating value={Math.round(averageRating)} size="sm" />
            ) : null}
          </div>
        )}

        <div className="mt-4 overflow-y-auto flex-1 min-h-0 pe-1">
          {loading ? (
            <p className="text-sm font-bold text-gray-400 text-center py-10">טוען ביקורות...</p>
          ) : error ? (
            <div className="text-center py-8 space-y-3">
              <p className="text-sm font-semibold text-red-600">{error}</p>
              <button
                type="button"
                onClick={() => loadReviews(1, false)}
                className="px-4 py-2 text-xs font-black text-white bg-gray-900 hover:bg-gray-800 rounded-xl cursor-pointer"
              >
                נסה שוב
              </button>
            </div>
          ) : (
            <>
              <BusinessReviewsList reviews={reviews} />
              {hasMore ? (
                <button
                  type="button"
                  onClick={() => loadReviews(page + 1, true)}
                  disabled={loadingMore}
                  className="mt-3 w-full py-2.5 text-xs font-black text-gray-700 bg-gray-50 hover:bg-gray-100 border border-gray-100 rounded-xl disabled:opacity-50 cursor-pointer"
                >
                  {loadingMore ? 'טוען...' : 'הצג ביקורות נוספות'}
                </button>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

export default BusinessReviewsModal;
