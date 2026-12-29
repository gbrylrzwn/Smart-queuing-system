import React, { useState } from 'react';
import BusinessReviewsModal from './BusinessReviewsModal';

interface BusinessRatingProps {
  averageRating?: number | null;
  totalReviews?: number | null;
  className?: string;
  businessId?: number;
  businessName?: string;
}

const BusinessRating: React.FC<BusinessRatingProps> = ({
  averageRating,
  totalReviews,
  className = '',
  businessId,
  businessName,
}) => {
  const [open, setOpen] = useState(false);
  const count = Number(totalReviews || 0);
  const average = Number(averageRating || 0);
  if (count <= 0 || !Number.isFinite(average) || average <= 0) return null;

  const ratersLabel = count === 1 ? 'מדרג אחד' : `${count} מדרגים`;
  const canOpen = Number.isInteger(Number(businessId)) && Number(businessId) > 0;

  const content = (
    <>
      <span aria-hidden="true" className="text-sm leading-none">★</span>
      <span>{average.toFixed(1)}</span>
      <span className="text-gray-400 font-semibold">({ratersLabel})</span>
    </>
  );

  if (!canOpen) {
    return (
      <div className={`inline-flex items-center gap-1.5 text-xs font-bold text-amber-600 ${className}`} dir="rtl">
        {content}
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        dir="rtl"
        onClick={(event) => {
          event.stopPropagation();
          event.preventDefault();
          setOpen(true);
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
        }}
        className={`inline-flex items-center gap-1.5 text-xs font-bold text-amber-600 hover:text-amber-700 underline-offset-2 hover:underline cursor-pointer ${className}`}
        aria-label={`הצג ביקורות: ממוצע ${average.toFixed(1)}, ${ratersLabel}`}
      >
        {content}
      </button>
      {open ? (
        <BusinessReviewsModal
          businessId={Number(businessId)}
          businessName={businessName}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
};

export default BusinessRating;
