import { Router } from 'express';
import { approveOrder } from './handler';
export const router = Router();
router.post('/orders/:id/approve', approveOrder);
