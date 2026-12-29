import React from 'react';
import StarRating from './StarRating';
import { BusinessReview } from '../../types';

const formatReviewDate = (value?: string) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('he-IL', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
};

interface BusinessReviewsListProps {
  reviews: BusinessReview[];
  emptyText?: string;
  spacious?: boolean;
}

const BusinessReviewsList: React.FC<BusinessReviewsListProps> = ({
  reviews,
  emptyText = 'עדיין אין ביקורות לעסק זה.',
  spacious = false,
}) => {
  if (reviews.length === 0) {
    return (
      <p className="text-sm font-semibold text-gray-400 text-center py-8">{emptyText}</p>
    );
  }

  return (
    <ul className={spacious ? 'space-y-4' : 'space-y-3'} dir="rtl">
      {reviews.map((review) => {
        const comment = String(review.comment || '').trim();
        const clientName = String(review.client?.name || '').trim() || 'לקוח';
        return (
          <li
            key={review.id}
            className={`bg-gray-50 border border-gray-100 rounded-2xl text-right ${spacious ? 'p-5 sm:p-6' : 'p-3.5'}`}
          >
            <div className={`flex items-start justify-between gap-3 ${spacious ? 'flex-col sm:flex-row' : ''}`}>
              <div className="min-w-0">
                <p className={`${spacious ? 'text-base' : 'text-sm'} font-black text-gray-900 ${spacious ? 'break-words' : 'truncate'}`}>{clientName}</p>
                <p className={`${spacious ? 'text-xs' : 'text-[11px]'} font-semibold text-gray-400 mt-0.5`}>
                  {formatReviewDate(review.createdAt)}
                </p>
              </div>
              <div className="shrink-0 flex flex-col items-end gap-1">
                <StarRating value={Number(review.rating) || 0} size={spacious ? 'md' : 'sm'} />
                <span className={`${spacious ? 'text-xs' : 'text-[10px]'} font-black text-amber-600`}>
                  {Number(review.rating) === 1 ? 'כוכב אחד' : `${Number(review.rating) || 0} כוכבים`}
                </span>
              </div>
            </div>
            <p className={`${spacious ? 'mt-4 text-sm' : 'mt-2.5 text-xs'} leading-relaxed ${comment ? 'font-semibold text-gray-700' : 'font-medium text-gray-400'}`}>
              {comment || 'ללא הערה מילולית'}
            </p>
          </li>
        );
      })}
    </ul>
  );
};

export default BusinessReviewsList;
