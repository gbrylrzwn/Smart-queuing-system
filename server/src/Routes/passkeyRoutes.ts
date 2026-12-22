import { Router } from 'express';
import { PasskeyController } from '../Controllers/passkeyController';
import { authMiddleware } from '../Middlewares/authMiddleware';
import { authLimiter } from '../Middlewares/rateLimiters';

const router = Router();

router.post('/register-options', authMiddleware, PasskeyController.registerOptions);
router.post('/register-verify', authMiddleware, PasskeyController.registerVerify);
router.post('/login-options', authLimiter, PasskeyController.loginOptions);
router.post('/login-verify', authLimiter, PasskeyController.loginVerify);

export default router;
