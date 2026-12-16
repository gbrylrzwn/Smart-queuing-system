import { Router } from 'express';
import { authMiddleware } from '../Middlewares/authMiddleware';
import {
  register,
  login,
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

router.post('/register', register);
router.post('/login', login);

// נתיבי כניסה מהירה באמצעות קוד חד-פעמי ב-SMS
router.post('/send-otp', sendOtp);
router.post('/verify-otp', verifyOtp);
router.post('/admin-device/send-otp', sendAdminDeviceOtp);
router.post('/admin-device/verify', verifyAdminDevice);

// נתיבי שחזור ואיפוס סיסמה מאובטח (OTP בן 6 ספרות)
router.post('/forgot-password', requestPasswordReset);
router.post('/reset-password', confirmPasswordReset);

router.get('/me', authMiddleware, getMe);
router.post('/request-account-deletion-otp', authMiddleware, requestAccountDeletionOtp);
router.delete('/delete-my-account', authMiddleware, deleteMyAccount);
router.put('/update-profile', authMiddleware, updateProfile);
router.put('/update-password', authMiddleware, updatePassword);
router.post('/transfer-ownership', authMiddleware, transferSystemOwnership);

export default router;
