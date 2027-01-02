import dotenv from 'dotenv';

// Load `.env.<NODE_ENV>` first (e.g. `.env.production` when the host sets
// NODE_ENV=production), falling back to plain `.env`. Real host-provided
// environment variables always take precedence over files (dotenv default).
const envFile = process.env.NODE_ENV ? `.env.${process.env.NODE_ENV}` : '.env';
dotenv.config({ path: [envFile, '.env'] });

const requiredInProd = ['MONGODB_URI', 'JWT_SECRET'];
const requiredAlways = ['JWT_SECRET'];

// JWT_SECRET is required in ALL environments (no default allowed)
const missingAlways = requiredAlways.filter((key) => !process.env[key]);
if (missingAlways.length > 0) {
  throw new Error(`Missing required environment variables: ${missingAlways.join(', ')}. JWT_SECRET must be set in all environments.`);
}

if (process.env.NODE_ENV === 'production') {
  const missing = requiredInProd.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    throw new Error(`Missing required production environment variables: ${missing.join(', ')}`);
  }
}

export const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:3000',
  clientUrl: process.env.CLIENT_URL || process.env.FRONTEND_URL || 'http://localhost:3000',
  siteUrl: (process.env.SITE_URL || process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, ''),
  corsOrigins: (process.env.CORS_ORIGINS || process.env.FRONTEND_URL || 'http://localhost:3000')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  allowedOrigins: (process.env.FRONTEND_URL || 'http://localhost:3000,http://localhost:5173')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),

  mongoUri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/poojan',

  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  jwtCookieName: process.env.JWT_COOKIE_NAME || 'poojan_token',

  // Brevo Transactional Email API (HTTPS API only — no SMTP relay, no Gmail)
  brevoApiKey: process.env.BREVO_API_KEY || '',
  emailFrom: process.env.EMAIL_FROM || 'admin@sosapient.in',
  emailFromName: process.env.EMAIL_FROM_NAME || 'Ujjayini Puja',
  adminEmail: process.env.ADMIN_EMAIL || 'admin@sosapient.in',
  emailReplyTo: process.env.EMAIL_REPLY_TO || 'admin@sosapient.in',
  otpExpiryMinutes: Number(process.env.OTP_EXPIRY_MINUTES) || 5,
  otpResendCooldownSeconds: Number(process.env.OTP_RESEND_COOLDOWN_SECONDS) || 30,
  otpMaxAttempts: Number(process.env.OTP_MAX_ATTEMPTS) || 5,

  paymentProvider: (process.env.PAYMENT_PROVIDER || 'cashfree').toLowerCase(),
  cashfreeEnvironment: (process.env.CASHFREE_ENVIRONMENT || 'SANDBOX').toUpperCase() === 'PRODUCTION'
    ? 'PRODUCTION'
    : 'SANDBOX',
  cashfreeAppId: process.env.CASHFREE_APP_ID || '',
  cashfreeSecretKey: process.env.CASHFREE_SECRET_KEY || '',
  cashfreeApiVersion: process.env.CASHFREE_API_VERSION || '2025-01-01',
  cashfreeWebhookSecret: process.env.CASHFREE_WEBHOOK_SECRET || '',
  backendUrl: (process.env.BACKEND_URL || process.env.PUBLIC_BASE_URL || `http://localhost:${Number(process.env.PORT) || 5000}`).replace(/\/$/, ''),

  uploadDir: process.env.UPLOAD_DIR || 'uploads',
  // Optional built-frontend directory for single-origin serving (Phase 3/5).
  // Empty = auto-detect ../ujjain-pooja-frontend/dist or ./public-frontend.
  frontendDistDir: (process.env.FRONTEND_DIST_DIR || '').trim(),
  maxUploadSizeBytes: (Number(process.env.MAX_UPLOAD_SIZE_MB) || 2) * 1024 * 1024,
  publicBaseUrl: process.env.PUBLIC_BASE_URL || `http://localhost:${Number(process.env.PORT) || 5000}`,

  seedAdmin: {
    email: process.env.SEED_ADMIN_EMAIL || 'admin@ujjayini-pooja.sosapient.in',
    username: process.env.SEED_ADMIN_USERNAME || 'admin',
    mobile: process.env.SEED_ADMIN_MOBILE || '9876543211',
    password: process.env.SEED_ADMIN_PASSWORD || '',
    fullName: process.env.SEED_ADMIN_FULL_NAME || 'Pt. Govind Narayan Sharma',
    title: process.env.SEED_ADMIN_TITLE || 'Chief Coordinator & Administrator',
  },

  // AI Provider & RAG Configuration (Strictly server-side — never exposed to browser)
  aiProvider: (process.env.AI_PROVIDER || 'gemini').toLowerCase(),
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiChatModel: process.env.GEMINI_CHAT_MODEL || 'gemini-helium',
  geminiEmbeddingModel: process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-2',
  openaiApiKey: process.env.OPENAI_API_KEY || '',
  openaiChatModel: process.env.OPENAI_CHAT_MODEL || 'gpt-4o-mini',
  openaiEmbeddingModel: process.env.OPENAI_EMBEDDING_MODEL || 'text-embedding-3-small',

  vectorSearchIndexName: process.env.VECTOR_SEARCH_INDEX_NAME || 'chat_knowledge_vector_index',
  vectorSearchNumCandidates: Number(process.env.VECTOR_SEARCH_NUM_CANDIDATES) || 60,
  ragMinRelevanceScore: Number(process.env.RAG_MIN_RELEVANCE_SCORE) || 0.58,
  ragMaxContextDocs: Number(process.env.RAG_MAX_CONTEXT_DOCS) || 6,
  ragMaxHistoryMessages: Number(process.env.RAG_MAX_HISTORY_MESSAGES) || 8,
  ragEnableCosineFallback: process.env.RAG_ENABLE_COSINE_FALLBACK !== 'false',
  ragAutoSyncOnStart: process.env.RAG_AUTO_SYNC_ON_START === 'true',

  chatbotDefaultContactNumber: process.env.CHATBOT_CONTACT_NUMBER || '',
  chatbotDefaultWhatsappNumber: process.env.CHATBOT_WHATSAPP_NUMBER || '',
  chatbotDefaultSupportEmail: process.env.CHATBOT_SUPPORT_EMAIL || '',

  // Donation Module Configuration (see .env.example)
  donationMinAmount: Number(process.env.DONATION_MIN_AMOUNT) || 501,
  donationMaxAmount: Number(process.env.DONATION_MAX_AMOUNT) || 210000,
  donationReceiptPrefix: process.env.DONATION_RECEIPT_PREFIX || 'UJP-DON',
  donationReceiptYear: process.env.DONATION_RECEIPT_YEAR || 'true',

  // Search Engine Indexing & Webmaster Integrations (Strictly server-side — never exposed to browser)
  gscPropertyUrl: process.env.GSC_PROPERTY_URL || '',
  gscAccessToken: process.env.GOOGLE_SEARCH_CONSOLE_ACCESS_TOKEN || '',
  gscServiceAccountJson: process.env.GSC_SERVICE_ACCOUNT_JSON || '',
  gscClientEmail: process.env.GSC_CLIENT_EMAIL || '',
  gscPrivateKey: process.env.GSC_PRIVATE_KEY || '',
  bingWebmasterApiKey: process.env.BING_WEBMASTER_API_KEY || '',
  bingSiteUrl: process.env.BING_SITE_URL || '',
  seoJobWorkerEnabled: process.env.SEO_JOB_WORKER_ENABLED !== 'false',
  seoJobPollIntervalMs: Number(process.env.SEO_JOB_POLL_INTERVAL_MS) || 15000,

  // IndexNow Protocol (for instant indexing on Bing, Yandex, Seznam, Yep, etc.)
  indexNowKey: process.env.INDEXNOW_KEY || '',
  indexNowHost: process.env.INDEXNOW_HOST || '',
};
