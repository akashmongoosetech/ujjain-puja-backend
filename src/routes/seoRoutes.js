import { Router } from 'express';
import { getPublicSeoConfig, lookupSlugRedirect } from '../controllers/seoController.js';

const router = Router();

router.get('/config', getPublicSeoConfig);
router.get('/redirect', lookupSlugRedirect);

export default router;
