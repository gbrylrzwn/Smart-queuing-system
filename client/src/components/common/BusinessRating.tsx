import React from 'react';

interface BusinessRatingProps {
  averageRating?: number | null;
  totalReviews?: number | null;
  className?: string;
}

const BusinessRating: React.FC<BusinessRatingProps> = ({ averageRating, totalReviews, className = '' }) => {
  const count = Number(totalReviews || 0);
  const average = Number(averageRating || 0);
  if (count <= 0 || !Number.isFinite(average) || average <= 0) return null;

  const ratersLabel = count === 1 ? 'מדרג אחד' : `${count} מדרגים`;

  return (
    <div className={`inline-flex items-center gap-1.5 text-xs font-bold text-amber-600 ${className}`} dir="rtl">
      <span aria-hidden="true" className="text-sm leading-none">★</span>
      <span>{average.toFixed(1)}</span>
      <span className="text-gray-400 font-semibold">({ratersLabel})</span>
    </div>
  );
};

export default BusinessRating;
