import { Router } from 'express';
import { getPublicHomepage } from '../controllers/homepageController.js';

const router = Router();

// Public — returns only publicly displayable homepage config and active/published/approved records
router.get('/', getPublicHomepage);

export default router;
