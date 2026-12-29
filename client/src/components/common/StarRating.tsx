import React from 'react';

interface StarRatingProps {
  value: number;
  onChange?: (value: number) => void;
  size?: 'sm' | 'md';
}

const StarRating: React.FC<StarRatingProps> = ({ value, onChange, size = 'md' }) => {
  const interactive = typeof onChange === 'function';
  const starClass = size === 'sm' ? 'text-base' : 'text-2xl';

  return (
    <div className="flex items-center justify-center gap-1" dir="ltr" role={interactive ? 'radiogroup' : 'img'} aria-label={`דירוג ${value} מתוך 5`}>
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = star <= value;
        if (!interactive) {
          return (
            <span key={star} className={`${starClass} leading-none ${filled ? 'text-amber-400' : 'text-gray-200'}`} aria-hidden="true">
              {filled ? '★' : '☆'}
            </span>
          );
        }

        return (
          <button
            key={star}
            type="button"
            role="radio"
            aria-checked={value === star}
            aria-label={`${star} כוכבים`}
            onClick={() => onChange(star)}
            className={`${starClass} leading-none transition-transform active:scale-90 cursor-pointer ${filled ? 'text-amber-400' : 'text-gray-300 hover:text-amber-300'}`}
          >
            {filled ? '★' : '☆'}
          </button>
        );
      })}
    </div>
  );
};

export default StarRating;
