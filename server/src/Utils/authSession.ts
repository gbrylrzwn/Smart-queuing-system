import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import prisma from '../Config/db';
import { sessionExpiresIn } from './sessionExpiry';

export const AUTH_COOKIE_NAME = 'sq_session';

type SessionUser = {
  id: number;
  name: string;
  email: string | null;
  phone: string;
  secondaryPhone?: string | null;
  secondaryEmail?: string | null;
  role: string;
};

const sessionMaxAgeMs = (role?: string | null): number => {
  const normalized = String(role || '').trim().toUpperCase();
  const dayMs = 24 * 60 * 60 * 1000;
  if (normalized === 'SUPER_ADMIN') return 2 * dayMs;
  if (normalized === 'BUSINESS_OWNER' || normalized === 'STAFF') return 7 * dayMs;
  return 30 * dayMs;
};

export function setAuthCookie(res: Response, token: string, role?: string | null): void {
  const isProd = process.env.NODE_ENV === 'production';
  res.cookie(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    path: '/',
    maxAge: sessionMaxAgeMs(role),
  });
}

export function clearAuthCookie(res: Response): void {
  const isProd = process.env.NODE_ENV === 'production';
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax',
    path: '/',
  });
}

export function readAuthCookie(req: Request): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const trimmed = part.trim();
    if (!trimmed.startsWith(`${AUTH_COOKIE_NAME}=`)) continue;
    const raw = trimmed.slice(AUTH_COOKIE_NAME.length + 1).trim();
    if (!raw) return null;
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return null;
}

export async function sendAuthSession(res: Response, user: SessionUser, message: string): Promise<void> {
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    throw new Error('JWT_SECRET is missing from the environment variables.');
  }

  const token = jwt.sign(
    { userId: user.id, role: user.role },
    jwtSecret,
    { expiresIn: sessionExpiresIn(user.role) },
  );
  const businessProfile = await prisma.business.findFirst({
    where: { ownerId: user.id },
    select: { id: true },
  });

  setAuthCookie(res, token, user.role);

  res.status(200).json({
    message,
    token,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      secondaryPhone: user.secondaryPhone || null,
      secondaryEmail: user.secondaryEmail || null,
      role: user.role,
      businessId: businessProfile ? businessProfile.id : null,
    },
  });
}
