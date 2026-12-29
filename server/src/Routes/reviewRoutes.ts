import { Router } from 'express';
import { ReviewController } from '../Controllers/reviewController';
import { authMiddleware } from '../Middlewares/authMiddleware';
import { roleMiddleware } from '../Middlewares/roleMiddleware';

const router = Router();

router.get('/', authMiddleware, ReviewController.getBusinessReviews);
router.post('/', authMiddleware, roleMiddleware(['CLIENT']), ReviewController.createReview);

export default router;
