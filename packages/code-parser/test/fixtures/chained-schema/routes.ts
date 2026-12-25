import { Router } from 'express';
import { updateContact, attachContact, extendContact, checkCode, withResponse, withoutResponse } from './handlers';
const router = Router();
router.post('/contact', updateContact);
router.post('/attach', attachContact);
router.post('/extended', extendContact);
router.post('/code', checkCode);
router.post('/response', withResponse);
router.post('/plain', withoutResponse);
