import { NextFunction, Request, Response } from 'express';

const preservedKey = (key: string): boolean => {
  const normalized = key.replace(/[_-]/g, '').toLowerCase();
  return normalized.includes('password') || normalized === 'signaturedataurl' || normalized === 'imageurl' || normalized === 'signature';
};

/** מסיר תגיות סקריפט, פרוטוקול javascript: ומטפלי אירועים כמו onerror= משדה טקסט. */
export function stripDangerousMarkup(value: string): string {
  if (value.startsWith('data:image/') || value.startsWith('data:application/')) return value;
  return value
    .replace(/<\s*script\b[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, '')
    .replace(/<\s*\/?\s*script\b[^>]*>/gi, '')
    .replace(/<\s*\/?\s*(iframe|object|embed|svg|math|link|meta|base|form)\b[^>]*>/gi, '')
    .replace(/\bon[a-z0-9]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]*)/gi, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/data\s*:\s*text\/html/gi, '');
}

function sanitizeValue(value: unknown, key?: string): unknown {
  if (key && preservedKey(key)) return value;
  if (typeof value === 'string') return stripDangerousMarkup(value);
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      value[index] = sanitizeValue(value[index]);
    }
    return value;
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    for (const childKey of Object.keys(record)) {
      record[childKey] = sanitizeValue(record[childKey], childKey);
    }
  }
  return value;
}

export function sanitizeRequestBody(req: Request, _res: Response, next: NextFunction): void {
  if (req.body && typeof req.body === 'object') {
    sanitizeValue(req.body);
  }
  next();
}
