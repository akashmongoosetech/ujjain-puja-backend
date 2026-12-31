import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { env } from '../config/env.js';
import { Admin } from '../models/Admin.js';
import { Setting } from '../models/Setting.js';
import { Category } from '../models/Category.js';
import { ChatbotSettings } from '../models/ChatbotSettings.js';
import { hashSecret } from '../services/otpService.js';

const DEFAULT_CATEGORIES = [
  {
    slug: 'dosh-nivaran-pujas',
    name: 'Dosh Nivaran Pujas',
    sanskritName: 'दोष निवारण पूजा',
    shortDescription: 'Traditional Vedic ceremonies performed in Ujjain to seek harmony from Mangal, Kaal Sarp, Angarak, and combined planetary doshas.',
    overview: 'Traditional Vedic ceremonies performed in Ujjain to seek harmony from Mangal, Kaal Sarp, Angarak, and combined planetary doshas.',
    keyDeities: 'Lord Mangalnath, Lord Shiva, Nag Devta',
    iconKey: 'flame',
  },
  {
    slug: 'grah-shanti-pujas',
    name: 'Grah Shanti Pujas',
    sanskritName: 'ग्रह शांति पूजा',
    shortDescription: 'Pacification rituals rooted in Jyotisha and Vedic tradition to invite stillness, clarity, and balanced planetary observance.',
    overview: 'Pacification rituals rooted in Jyotisha and Vedic tradition to invite stillness, clarity, and balanced planetary observance.',
    keyDeities: 'Navgraha, Lord Ganesha',
    iconKey: 'sun',
  },
  {
    slug: 'navgraha-pujas',
    name: 'Navgraha Pujas',
    sanskritName: 'नवग्रह पूजा',
    shortDescription: 'Collective worship of the nine celestial bodies with traditional offerings, colored grains, and Vedic recitations.',
    overview: 'Collective worship of the nine celestial bodies with traditional offerings, colored grains, and Vedic recitations.',
    keyDeities: 'Surya, Chandra, Mangal, Budh, Guru, Shukra, Shani, Rahu, Ketu',
    iconKey: 'sparkles',
  },
  {
    slug: 'shiva-pujas',
    name: 'Shiva Pujas',
    sanskritName: 'शिव पूजा एवं अभिषेक',
    shortDescription: 'Sacred Rudrabhishek, Laghu Rudra, and Mahamrityunjaya recitations honoring the timeless presence of Lord Mahakaleshwar.',
    overview: 'Sacred Rudrabhishek, Laghu Rudra, and Mahamrityunjaya recitations honoring the timeless presence of Lord Mahakaleshwar.',
    keyDeities: 'Lord Mahakaleshwar (Shiva)',
    iconKey: 'moon',
  },
  {
    slug: 'pitru-pujas',
    name: 'Pitru Pujas',
    sanskritName: 'पितृ पूजा एवं तर्पण',
    shortDescription: 'Reverent ancestral remembrance rituals traditionally offered along the tranquil ghats of the sacred Shipra River.',
    overview: 'Reverent ancestral remembrance rituals traditionally offered along the tranquil ghats of the sacred Shipra River.',
    keyDeities: 'Pitru Devta, Lord Vishnu',
    iconKey: 'waves',
  },
  {
    slug: 'special-anushthan',
    name: 'Special Anushthan',
    sanskritName: 'विशेष अनुष्ठान',
    shortDescription: 'Dedicated multi-pandit Vedic observances including Maha Mangal, Baglamukhi, and Kaal Bhairav protective recitations.',
    overview: 'Dedicated multi-pandit Vedic observances including Maha Mangal, Baglamukhi, and Kaal Bhairav protective recitations.',
    keyDeities: 'Maa Baglamukhi, Lord Kaal Bhairav',
    iconKey: 'shield',
  },
  {
    slug: 'daily-special-rituals',
    name: 'Daily and Special Rituals',
    sanskritName: 'दैनिक एवं विशेष पूजन',
    shortDescription: 'Auspicious family ceremonies including Satyanarayan Katha, Sankalp Puja, and seasonal festive worship in Ujjain.',
    overview: 'Auspicious family ceremonies including Satyanarayan Katha, Sankalp Puja, and seasonal festive worship in Ujjain.',
    keyDeities: 'Lord Ganesha, Maa Lakshmi, Lord Vishnu',
    iconKey: 'lamp',
  },
];

async function runSeed() {
  await connectDatabase();

  // 1. Seed platform & chatbot settings idempotently
  await Setting.findOneAndUpdate(
    { key: 'platform' },
    { $setOnInsert: { key: 'platform' } },
    { upsert: true, new: true }
  );
  await ChatbotSettings.findOneAndUpdate(
    { key: 'default' },
    {
      $setOnInsert: {
        key: 'default',
        contactNumber: env.chatbotDefaultContactNumber,
        whatsappNumber: env.chatbotDefaultWhatsappNumber,
        supportEmail: env.chatbotDefaultSupportEmail,
      },
    },
    { upsert: true, new: true }
  );
  console.log('[SEED] Platform and chatbot settings ensured.');

  // 2. Seed initial Admin securely from environment variables (never hardcoded password)
  const { email, username, mobile, password, fullName, title } = env.seedAdmin;
  if (!password) {
    console.warn('[SEED] SEED_ADMIN_PASSWORD is not set — skipping admin account creation.');
  } else {
    const existingAdmin = await Admin.findOne({ $or: [{ email }, { username }] });
    if (existingAdmin) {
      console.log(`[SEED] Admin already exists (${existingAdmin.email}). Skipping.`);
    } else {
      const passwordHash = await hashSecret(password);
      await Admin.create({
        email: email.toLowerCase(),
        username: username.toLowerCase(),
        mobile,
        fullName,
        title,
        role: 'ADMIN',
        status: 'ACTIVE',
        passwordHash,
      });
      console.log(`[SEED] Initial admin created: ${email}`);
    }
  }

  // 3. Seed default categories idempotently
  for (const cat of DEFAULT_CATEGORIES) {
    await Category.findOneAndUpdate(
      { slug: cat.slug },
      { $setOnInsert: cat },
      { upsert: true, new: true }
    );
  }
  console.log(`[SEED] Ensured ${DEFAULT_CATEGORIES.length} core categories.`);

  await disconnectDatabase();
  console.log('[SEED] Completed.');
}

runSeed().catch(async (err) => {
  console.error('[SEED] Failed:', err);
  await disconnectDatabase().catch(() => {});
  process.exit(1);
});
