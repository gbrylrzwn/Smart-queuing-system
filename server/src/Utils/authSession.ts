import { Response } from 'express';
import jwt from 'jsonwebtoken';
import prisma from '../Config/db';
import { sessionExpiresIn } from './sessionExpiry';

type SessionUser = {
  id: number;
  name: string;
  email: string | null;
  phone: string;
  secondaryPhone?: string | null;
  secondaryEmail?: string | null;
  role: string;
};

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
