import fs from 'fs';
import path from 'path';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import morgan from 'morgan';
import mongoSanitize from 'express-mongo-sanitize';
import rateLimit from 'express-rate-limit';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';

import authRoutes from './routes/authRoutes.js';
import userRoutes from './routes/userRoutes.js';
import panditRoutes from './routes/panditRoutes.js';
import categoryRoutes from './routes/categoryRoutes.js';
import pujaRoutes from './routes/pujaRoutes.js';
import bookingRoutes from './routes/bookingRoutes.js';
import paymentRoutes from './routes/paymentRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import miscRoutes from './routes/miscRoutes.js';
import chatRoutes from './routes/chatRoutes.js';
import adminChatRoutes from './routes/adminChatRoutes.js';
import adminPaymentRoutes from './routes/adminPaymentRoutes.js';
import donationRoutes from './routes/donationRoutes.js';
import adminDonationRoutes from './routes/adminDonationRoutes.js';
import adminDonationCategoryRoutes from './routes/adminDonationCategoryRoutes.js';
import blogRoutes from './routes/blogRoutes.js';
import adminBlogRoutes from './routes/adminBlogRoutes.js';
import adminBlogCommentRoutes from './routes/adminBlogCommentRoutes.js';
import galleryRoutes from './routes/galleryRoutes.js';
import adminGalleryRoutes from './routes/adminGalleryRoutes.js';
import kundliRoutes from './routes/kundliRoutes.js';
import adminKundliRoutes from './routes/adminKundliRoutes.js';
import localTaxiRoutes from './routes/localTaxiRoutes.js';
import adminLocalTaxiRoutes from './routes/adminLocalTaxiRoutes.js';
import longDistanceCabRoutes from './routes/longDistanceCabRoutes.js';
import adminLongDistanceCabRoutes from './routes/adminLongDistanceCabRoutes.js';
import newsletterRoutes from './routes/newsletterRoutes.js';
import adminNewsletterRoutes from './routes/adminNewsletterRoutes.js';
import homepageRoutes from './routes/homepageRoutes.js';
import adminHomepageRoutes from './routes/adminHomepageRoutes.js';
import testimonialRoutes from './routes/testimonialRoutes.js';
import adminTestimonialRoutes from './routes/adminTestimonialRoutes.js';
import seoRoutes from './routes/seoRoutes.js';
import adminSeoRoutes from './routes/adminSeoRoutes.js';
import {
  getBlogRssXml,
  getLlmsFullTxt,
  getLlmsTxt,
  getRobotsTxt,
  getSitemapXml,
} from './controllers/seoController.js';

function resolveFrontendDistDir() {
  const candidates = [
    env.frontendDistDir ? path.resolve(process.cwd(), env.frontendDistDir) : null,
    path.resolve(process.cwd(), '../ujjain-pooja-frontend/dist'),
    path.resolve(process.cwd(), 'public-frontend'),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'index.html'))) return dir;
  }
  return null;
}

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  // Security headers
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' }, // Allow frontend to render uploaded images
    })
  );

  // CORS
  app.use(
    cors({
      origin(origin, cb) {
        const selfOrigin = `http://localhost:${env.port}`;
        if (
          !origin ||
          env.corsOrigins.includes(origin) ||
          (!env.isProd && origin === selfOrigin)
        ) {
          return cb(null, true);
        }
        return cb(new Error(`Origin ${origin} not allowed by CORS`));
      },
      credentials: true,
    })
  );

  // General API rate limit
  app.use(
    '/api/',
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 300,
      standardHeaders: true,
      legacyHeaders: false,
    })
  );

  // Capture raw body for payment webhook HMAC verification
  app.use(
    express.json({
      limit: '5mb',
      verify(req, _res, buf) {
          if (
            req.originalUrl &&
            (req.originalUrl.includes('/payments/webhook') ||
              req.originalUrl.includes('/kundli/payment/webhook') ||
              req.originalUrl.includes('/donation/webhook'))
          ) {
            req.rawBody = buf.toString('utf8');
          }
      },
    })
  );
  app.use(express.urlencoded({ extended: true, limit: '5mb' }));
  app.use(cookieParser());
  app.use(mongoSanitize());

  if (!env.isProd) {
    app.use(morgan('dev'));
  }

  // Serve uploaded images safely
  app.use(`/${env.uploadDir}`, express.static(path.resolve(process.cwd(), env.uploadDir)));

  // Root SEO & AI Discovery Endpoints (dynamic from MongoDB)
  app.get('/sitemap.xml', getSitemapXml);
  app.get('/robots.txt', getRobotsTxt);
  app.get('/llms.txt', getLlmsTxt);
  app.get('/llms-full.txt', getLlmsFullTxt);
  app.get('/rss.xml', getBlogRssXml);

  // Health check
  app.get('/api/v1/health', (_req, res) => {
    res.json({
      success: true,
      status: 'ok',
      environment: env.nodeEnv,
      timestamp: new Date().toISOString(),
    });
  });

  // REST API v1 routes
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/users', userRoutes);
  app.use('/api/v1/pandits', panditRoutes);
  app.use('/api/v1/categories', categoryRoutes);
  app.use('/api/v1/pujas', pujaRoutes);
  app.use('/api/v1/bookings', bookingRoutes);
  app.use('/api/v1/payments', paymentRoutes);
  app.use('/api/v1/admin/payments', adminPaymentRoutes);
  app.use('/api/v1/dashboard', dashboardRoutes);
  app.use('/api/v1/notifications', notificationRoutes);
  app.use('/api/v1/chat', chatRoutes);
  app.use('/api/v1/admin/chat', adminChatRoutes);
  app.use('/api/v1/blogs', blogRoutes);
  app.use('/api/v1/admin/blogs', adminBlogRoutes);
  app.use('/api/v1/admin/blog-comments', adminBlogCommentRoutes);
  app.use('/api/v1/gallery', galleryRoutes);
  app.use('/api/v1/admin/gallery', adminGalleryRoutes);
  app.use('/api/v1/kundli', kundliRoutes);
  app.use('/api/v1/admin/kundli', adminKundliRoutes);
  app.use('/api/v1/taxi-bookings', localTaxiRoutes);
  app.use('/api/v1/admin/taxi-bookings', adminLocalTaxiRoutes);
  app.use('/api/v1/cab-bookings', longDistanceCabRoutes);
  app.use('/api/v1/admin/cab-bookings', adminLongDistanceCabRoutes);
  app.use('/api/v1/newsletter', newsletterRoutes);
  app.use('/api/v1/admin/newsletter', adminNewsletterRoutes);
  app.use('/api/v1/homepage', homepageRoutes);
  app.use('/api/v1/admin/homepage', adminHomepageRoutes);
  app.use('/api/v1/testimonials', testimonialRoutes);
  app.use('/api/v1/admin/testimonials', adminTestimonialRoutes);
  app.use('/api/v1/seo', seoRoutes);
  app.use('/api/v1/admin/seo', adminSeoRoutes);
  app.use('/api/v1/admin/website-seo', adminSeoRoutes);
  app.use('/api/v1/donation', donationRoutes);
  app.use('/api/v1/admin/donations', adminDonationRoutes);
  app.use('/api/v1/admin/donation-categories', adminDonationCategoryRoutes);
  // Direct /api/* aliases matching REST specification
  app.use('/api/taxi-bookings', localTaxiRoutes);
  app.use('/api/admin/taxi-bookings', adminLocalTaxiRoutes);
  app.use('/api/cab-bookings', longDistanceCabRoutes);
  app.use('/api/admin/cab-bookings', adminLongDistanceCabRoutes);
  app.use('/api/newsletter', newsletterRoutes);
  app.use('/api/admin/newsletter', adminNewsletterRoutes);
  app.use('/api/homepage', homepageRoutes);
  app.use('/api/admin/homepage', adminHomepageRoutes);
  app.use('/api/testimonials', testimonialRoutes);
  app.use('/api/admin/testimonials', adminTestimonialRoutes);
  app.use('/api/seo', seoRoutes);
  app.use('/api/admin/seo', adminSeoRoutes);
  app.use('/api/admin/website-seo', adminSeoRoutes);
  app.use('/api/v1', miscRoutes);

  // Single-origin frontend serving (Phase 3/5): when a built frontend dist
  // is present, serve it from this origin so /api, /uploads and the dynamic
  // SEO endpoints share one domain. Prerendered route shells
  // (dist/<path>.html, see frontend scripts/prerender.mjs) take precedence,
  // then the SPA index.html fallback. API/SEO/upload paths never fall through.
  const frontendDistDir = resolveFrontendDistDir();
  if (frontendDistDir) {
    app.use(express.static(frontendDistDir, { index: false }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith(`/${env.uploadDir}/`)) {
        return next();
      }
      const relPath = req.path.replace(/^\/+/, '').replace(/^(\.\.[/\\])+/, '');
      const candidates = [
        path.join(frontendDistDir, `${relPath}.html`),
        path.join(frontendDistDir, relPath, 'index.html'),
        path.join(frontendDistDir, 'index.html'),
      ].filter((file) => file === frontendDistDir || file.startsWith(`${frontendDistDir}${path.sep}`));
      for (const file of candidates) {
        if (fs.existsSync(file)) return res.sendFile(file);
      }
      return next();
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
