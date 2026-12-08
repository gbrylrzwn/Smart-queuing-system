import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authMiddleware as verifyToken } from '../Middlewares/authMiddleware';
import {
  askAiAssistant,
  askClientAiChat,
  createAiConversation,
  deleteAiConversation,
  deleteAllAiConversations,
  listAiConversations,
  updateAiConversation,
} from '../Controllers/aiAssistantController';

const router = Router();

const aiLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 40,
  message: { error: 'שלחת שאלות רבות בזמן קצר. אנא המתן מספר דקות.' },
});

router.get('/conversations', listAiConversations);
router.post('/conversations', createAiConversation);
router.delete('/conversations', deleteAllAiConversations);
router.put('/conversations/:id', updateAiConversation);
router.delete('/conversations/:id', deleteAiConversation);
router.post('/assistant', aiLimiter, verifyToken, askAiAssistant);
router.post('/client-chat', aiLimiter, verifyToken, askClientAiChat);

export default router;
