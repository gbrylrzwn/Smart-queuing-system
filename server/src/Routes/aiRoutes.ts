import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { askAiAssistant } from '../Controllers/aiAssistantController';

const router = Router();

const aiLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 40,
  message: { error: 'שלחת שאלות רבות בזמן קצר. אנא המתן מספר דקות.' },
});

router.post('/assistant', aiLimiter, askAiAssistant);

export default router;
