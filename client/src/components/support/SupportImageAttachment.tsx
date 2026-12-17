import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Paperclip, X } from 'lucide-react';
import { showToast } from '../common/GlobalAlertModal';

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_BYTES = 5 * 1024 * 1024;

const readAsDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result || ''));
  reader.onerror = () => reject(new Error('לא הצלחנו לקרוא את התמונה.'));
  reader.readAsDataURL(file);
});

const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
  const image = new Image();
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error('התמונה אינה תקינה.'));
  image.src = src;
});

const shrinkIfNeeded = async (dataUrl: string, mime: string) => {
  const image = await loadImage(dataUrl);
  const longest = Math.max(image.width, image.height);
  if (longest <= 1600 && dataUrl.length < 1_400_000) return dataUrl;
  const scale = longest > 1600 ? 1600 / longest : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext('2d');
  if (!context) return dataUrl;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const output = canvas.toDataURL(mime, mime === 'image/png' ? undefined : 0.82);
  return output.startsWith(`data:${mime}`) ? output : dataUrl;
};

export async function readSupportImageFile(file: File): Promise<string> {
  const mime = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
  if (!ALLOWED_TYPES.has(mime)) {
    throw new Error('אפשר לצרף רק תמונות JPEG, PNG או WebP.');
  }
  if (file.size > MAX_BYTES) {
    throw new Error('גודל התמונה המרבי הוא 5MB.');
  }
  const raw = await readAsDataUrl(file);
  if (!raw.startsWith(`data:${mime}`)) {
    throw new Error('התמונה אינה תקינה.');
  }
  try {
    const prepared = await shrinkIfNeeded(raw, mime);
    if (prepared.length > 8_000_000) throw new Error('גודל התמונה המרבי הוא 5MB.');
    return prepared;
  } catch (error) {
    if (error instanceof Error && error.message.includes('5MB')) throw error;
    return raw;
  }
}

export const SupportImagePreview: React.FC<{ preview: string | null; onClear: () => void }> = ({ preview, onClear }) => {
  if (!preview) return null;
  return (
    <div className="relative inline-flex">
      <img src={preview} alt="תצוגה מקדימה של התמונה" className="h-16 w-16 rounded-lg object-cover border border-slate-200" />
      <button
        type="button"
        aria-label="הסרת תמונה"
        onClick={onClear}
        className="absolute -top-2 -left-2 h-5 w-5 rounded-full bg-slate-900 text-white flex items-center justify-center cursor-pointer"
      >
        <X className="w-3 h-3" />
      </button>
    </div>
  );
};

export const SupportImageButton: React.FC<{ disabled?: boolean; onPick: (dataUrl: string) => void }> = ({ disabled, onPick }) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  return (
    <>
      <button
        type="button"
        aria-label="צירוף תמונה"
        disabled={disabled}
        onClick={() => inputRef.current?.click()}
        className="inline-flex items-center justify-center min-h-9 w-9 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer shrink-0"
      >
        <Paperclip className="w-4 h-4" />
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          try {
            onPick(await readSupportImageFile(file));
          } catch (error) {
            showToast(error instanceof Error ? error.message : 'לא הצלחנו לצרף את התמונה.');
          }
        }}
      />
    </>
  );
};

const downloadImage = async (src: string) => {
  const extension = src.startsWith('data:image/png') ? 'png' : src.startsWith('data:image/webp') ? 'webp' : 'jpg';
  try {
    const response = await fetch(src);
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `support-image.${extension}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  } catch {
    window.open(src, '_blank', 'noopener,noreferrer');
  }
};

const SupportImageLightbox: React.FC<{ src: string; onClose: () => void }> = ({ src, onClose }) => {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-[80] bg-slate-950/80 flex items-center justify-center p-4" onClick={onClose} role="dialog" aria-modal="true" aria-label="תצוגת תמונה מוגדלת">
      <div className="relative max-w-5xl w-full flex flex-col items-center gap-3" onClick={(event) => event.stopPropagation()}>
        <div className="flex gap-2 self-end">
          <button type="button" onClick={() => downloadImage(src)} className="px-3 py-2 rounded-xl bg-white text-slate-800 text-xs font-black cursor-pointer">הורדה</button>
          <button type="button" onClick={onClose} className="px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-black cursor-pointer">סגירה</button>
        </div>
        <img src={src} alt="תמונה מצורפת מוגדלת" className="max-h-[80vh] max-w-full rounded-lg object-contain bg-white" />
      </div>
    </div>,
    document.body
  );
};

export const SupportMessageImage: React.FC<{ src?: string | null }> = ({ src }) => {
  const [open, setOpen] = useState(false);
  if (!src) return null;
  return (
    <div className="mt-1">
      <img
        src={src}
        alt="תמונה מצורפת"
        onClick={() => setOpen(true)}
        className="max-w-[260px] rounded-lg object-cover cursor-pointer border border-slate-200"
      />
      {open ? <SupportImageLightbox src={src} onClose={() => setOpen(false)} /> : null}
    </div>
  );
};
