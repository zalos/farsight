import { Router } from 'express';
import { archiveOrder, inspectOrder, reviewOrder } from './handlers';

export const router = Router();
router.post('/orders/:id/review', reviewOrder);
router.post('/orders/:id/archive', archiveOrder);
router.post('/orders/:id/inspect', inspectOrder);
