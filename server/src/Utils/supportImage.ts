import { CloudinaryService } from '../Services/cloudinaryService';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_DATA_URL_CHARS = 8_000_000;
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export class SupportImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SupportImageError';
  }
}

const magicMatches = (bytes: Buffer, mime: string) => {
  if (mime === 'image/jpeg') return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mime === 'image/png') {
    return bytes.length >= 8
      && bytes[0] === 0x89
      && bytes[1] === 0x50
      && bytes[2] === 0x4e
      && bytes[3] === 0x47
      && bytes[4] === 0x0d
      && bytes[5] === 0x0a
      && bytes[6] === 0x1a
      && bytes[7] === 0x0a;
  }
  if (mime === 'image/webp') {
    return bytes.length >= 12
      && bytes.toString('ascii', 0, 4) === 'RIFF'
      && bytes.toString('ascii', 8, 12) === 'WEBP';
  }
  return false;
};

/** מאמת data URL של תמונת תמיכה: רק JPEG, PNG או WebP, ועד 5MB אחרי הפענוח. */
export function assertSupportImageDataUrl(input: unknown): string | null {
  if (input == null || input === '') return null;
  if (typeof input !== 'string') {
    throw new SupportImageError('אפשר לצרף רק תמונות JPEG, PNG או WebP.');
  }
  const raw = input.trim();
  if (raw.length > MAX_DATA_URL_CHARS) {
    throw new SupportImageError('גודל התמונה המרבי הוא 5MB.');
  }
  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\r\n]+)$/i.exec(raw);
  if (!match) {
    throw new SupportImageError('אפשר לצרף רק תמונות JPEG, PNG או WebP.');
  }
  const mime = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
  if (!ALLOWED_TYPES.has(mime)) {
    throw new SupportImageError('אפשר לצרף רק תמונות JPEG, PNG או WebP.');
  }
  const base64 = match[2].replace(/\s/g, '');
  const bytes = Buffer.from(base64, 'base64');
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES || !magicMatches(bytes, mime)) {
    throw new SupportImageError(!bytes.length || bytes.length > MAX_IMAGE_BYTES
      ? 'גודל התמונה המרבי הוא 5MB.'
      : 'הקובץ אינו תמונה תקינה מהסוג שהוצהר.');
  }
  return `data:${mime};base64,${base64}`;
}

/**
 * שומר תמונה מאומתת.
 * כש-Cloudinary מוגדר, הנכס נשמר כפרטי והלקוח מקבל רק כתובת חתומה דרך נתיבי השיחה המורשים.
 * בלי ספק אחסון, נשמר data URL שחוזר רק בתשובת API מאומתת.
 */
export async function persistSupportImage(dataUrl: string | null): Promise<string | null> {
  if (!dataUrl) return null;
  if (!CloudinaryService.isConfigured()) return dataUrl;
  try {
    const publicId = await CloudinaryService.uploadAuthenticatedImage(dataUrl, 'smart-queue/support');
    if (!publicId) throw new SupportImageError('העלאת התמונה נכשלה.');
    return `cloudinary:${publicId}`;
  } catch (error) {
    if (error instanceof SupportImageError) throw error;
    console.error('support image upload failed:', error);
    throw new SupportImageError('העלאת התמונה נכשלה. נסו שוב.');
  }
}

export async function resolveIncomingSupportImage(input: unknown): Promise<string | null> {
  return persistSupportImage(assertSupportImageDataUrl(input));
}

/** כתובת שהדפדפן יכול להציג. מזהה Cloudinary הופך לכתובת חתומה רק אחרי שהקורא כבר אומת. */
export function presentSupportImage(stored: string | null | undefined): string | null {
  if (!stored) return null;
  if (stored.startsWith('cloudinary:')) {
    const publicId = stored.slice('cloudinary:'.length).trim();
    if (!publicId || !CloudinaryService.isConfigured()) return null;
    return CloudinaryService.signedAuthenticatedUrl(publicId);
  }
  if (stored.startsWith('data:image/jpeg;') || stored.startsWith('data:image/png;') || stored.startsWith('data:image/webp;')) {
    return stored;
  }
  if (stored.startsWith('https://res.cloudinary.com/')) return stored;
  return null;
}

export function supportTextError(text: string, hasImage: boolean, minWithoutImage: number): string | null {
  if (text.length > 1000) return 'ההודעה ארוכה מדי (עד 1000 תווים).';
  if (!hasImage && text.length < minWithoutImage) {
    return minWithoutImage >= 5
      ? 'יש לכתוב פנייה בין 5 ל-1000 תווים, או לצרף תמונה.'
      : 'יש לכתוב תשובה עד 1000 תווים, או לצרף תמונה.';
  }
  return null;
}
