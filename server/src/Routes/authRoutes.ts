import { Router } from 'express';
import { authMiddleware } from '../Middlewares/authMiddleware';
import { authLimiter, smsOtpLimiter } from '../Middlewares/rateLimiters';
import {
  register,
  login,
  logout,
  deleteMyAccount,
  requestAccountDeletionOtp,
  getMe,
  updateProfile,
  updatePassword,
  sendOtp,
  verifyOtp,
  sendAdminDeviceOtp,
  verifyAdminDevice,
  requestPasswordReset,
  confirmPasswordReset,
  transferSystemOwnership,
} from '../Controllers/authController';

const router = Router();

router.post('/register', authLimiter, register);
router.post('/login', authLimiter, login);
router.post('/logout', logout);

// נתיבי כניסה מהירה באמצעות קוד חד-פעמי ב-SMS
router.post('/send-otp', smsOtpLimiter, sendOtp);
router.post('/verify-otp', authLimiter, verifyOtp);
router.post('/admin-device/send-otp', smsOtpLimiter, sendAdminDeviceOtp);
router.post('/admin-device/verify', authLimiter, verifyAdminDevice);

// נתיבי שחזור ואיפוס סיסמה מאובטח (OTP בן 6 ספרות)
router.post('/forgot-password', smsOtpLimiter, requestPasswordReset);
router.post('/reset-password', authLimiter, confirmPasswordReset);

router.get('/me', authMiddleware, getMe);
router.post('/request-account-deletion-otp', authMiddleware, smsOtpLimiter, requestAccountDeletionOtp);
router.delete('/delete-my-account', authMiddleware, deleteMyAccount);
router.put('/update-profile', authMiddleware, updateProfile);
router.put('/update-password', authMiddleware, updatePassword);
router.post('/transfer-ownership', authMiddleware, transferSystemOwnership);

export default router;
