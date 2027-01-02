import { Router } from 'express';
import { getPublicSeoConfig, lookupSlugRedirect, getSitemapXml, getRobotsTxt, getLlmsTxt, getLlmsFullTxt, getBlogRssXml, getImageSitemapXml } from '../controllers/seoController.js';

const router = Router();

router.get('/config', getPublicSeoConfig);
router.get('/redirect', lookupSlugRedirect);
router.get('/sitemap.xml', getSitemapXml);
router.get('/image-sitemap.xml', getImageSitemapXml);
router.get('/robots.txt', getRobotsTxt);
router.get('/llms.txt', getLlmsTxt);
router.get('/llms-full.txt', getLlmsFullTxt);
router.get('/rss.xml', getBlogRssXml);

export default router;
