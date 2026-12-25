import { Router } from 'express';
import { activate, approve, other } from './service';
const router = Router();
router.post('/orders/:id/activate', activate);
router.post('/orders/:id/approve', approve);
router.post('/orders/:id/other', other);
