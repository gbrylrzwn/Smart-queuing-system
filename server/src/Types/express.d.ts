// src/Types/express.d.ts

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: number;
        userId?: number;
        role: string;
        email?: string;
        businessId?: number;
      };
    }
  }
}

export {};
