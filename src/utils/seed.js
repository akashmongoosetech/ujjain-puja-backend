import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { env } from '../config/env.js';
import { Admin } from '../models/Admin.js';
import { Setting } from '../models/Setting.js';
import { Category } from '../models/Category.js';
import { DonationCategory } from '../models/DonationCategory.js';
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

const DEFAULT_DONATION_CATEGORIES = [
  {
    slug: 'gau-seva',
    nameHindi: 'गौ सेवा',
    nameEnglish: 'Gau Seva',
    descriptionEnglish: 'Care, fodder and shelter for sacred cows in Ujjain.',
    descriptionHindi: 'उज्जैन में गौ माता की सेवा, चारा और आश्रय।',
    purpose: 'Cow care, fodder, medicine and shelter upkeep.',
    suggestedAmounts: [501, 1001, 5001, 11000, 21000],
    displayOrder: 1,
  },
  {
    slug: 'annadan',
    nameHindi: 'अन्नदान',
    nameEnglish: 'Annadan',
    descriptionEnglish: 'Free meals for devotees and the needy.',
    descriptionHindi: 'भक्तों और जरूरतमंदों के लिए अन्नदान।',
    purpose: 'Bhandara, daily meals and food grain support.',
    suggestedAmounts: [501, 1001, 5001, 11000, 21000],
    displayOrder: 2,
  },
  {
    slug: 'shiksha-sahayata',
    nameHindi: 'शिक्षा सहायता',
    nameEnglish: 'Education Support',
    descriptionEnglish: 'Books, fees and learning support for underprivileged students.',
    descriptionHindi: 'वंचित छात्रों के लिए पुस्तकें, फीस और शिक्षा सहायता।',
    purpose: 'School fees, books and stationery for poor students.',
    suggestedAmounts: [501, 1001, 5001, 11000, 21000],
    displayOrder: 3,
  },
  {
    slug: 'mandir-nirman',
    nameHindi: 'मंदिर निर्माण',
    nameEnglish: 'Mandir Development',
    descriptionEnglish: 'Construction and upkeep of temple premises.',
    descriptionHindi: 'मंदिर परिसर के निर्माण और रखरखाव में सहयोग।',
    purpose: 'Temple construction, repair and maintenance.',
    suggestedAmounts: [501, 1001, 5001, 11000, 21000],
    displayOrder: 4,
  },
  {
    slug: 'samanya-daan',
    nameHindi: 'सामान्य दान',
    nameEnglish: 'General Donation',
    descriptionEnglish: 'General seva where your contribution is directed with blessings.',
    descriptionHindi: 'सामान्य सेवा हेतु दान।',
    purpose: 'General religious and charitable seva.',
    suggestedAmounts: [501, 1001, 5001, 11000, 21000],
    displayOrder: 5,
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

  // 4. Seed default donation categories idempotently
  for (const cat of DEFAULT_DONATION_CATEGORIES) {
    await DonationCategory.findOneAndUpdate(
      { slug: cat.slug },
      { $setOnInsert: cat },
      { upsert: true, new: true }
    );
  }
  console.log(`[SEED] Ensured ${DEFAULT_DONATION_CATEGORIES.length} donation categories.`);

  await disconnectDatabase();
  console.log('[SEED] Completed.');
}

runSeed().catch(async (err) => {
  console.error('[SEED] Failed:', err);
  await disconnectDatabase().catch(() => {});
  process.exit(1);
});
