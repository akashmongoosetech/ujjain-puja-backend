export const ALLOWED_ICON_KEYS = [
  'shield-check',
  'users',
  'scroll-text',
  'calendar-check',
  'heart-handshake',
  'compass',
  'car',
  'route',
  'phone-call',
  'clock',
  'map-pin',
  'flame',
  'book-open',
  'check-circle',
];

export const DEFAULT_WHY_CHOOSE_ITEMS = [
  {
    id: 'experienced-pandits',
    icon: 'users',
    title: 'Traditionally Trained Pandits',
    description:
      'Rituals are guided by local Vedic acharyas familiar with Ujjain temple customs and scripture-based sequences.',
    order: 1,
  },
  {
    id: 'authentic-vidhi',
    icon: 'scroll-text',
    title: 'Authentic Vedic Procedures',
    description:
      'Every ceremony follows traditional Sankalp, invocation, chanting, and concluding steps explained clearly for families.',
    order: 2,
  },
  {
    id: 'transparent-pricing',
    icon: 'shield-check',
    title: 'Transparent Service Details',
    description:
      'Puja and Kundli pricing is clearly listed upfront, while Taxi and Cab requests require no advance online payment.',
    order: 3,
  },
  {
    id: 'dedicated-travel',
    icon: 'route',
    title: 'Separate Taxi & Cab Planning',
    description:
      'Local darshan sightseeing and long-distance intercity cabs use dedicated booking forms for clearer coordination.',
    order: 4,
  },
  {
    id: 'personalized-support',
    icon: 'phone-call',
    title: 'Direct Coordinator Support',
    description:
      'Helpful phone and WhatsApp guidance for scheduling, arrival tips, senior seating, and ritual preparations.',
    order: 5,
  },
];

export const DEFAULT_HOW_IT_WORKS_STEPS = [
  {
    id: 'step-1',
    stepNumber: 1,
    title: 'Choose Your Service',
    description:
      'Explore Puja rituals, Kundli Making, Local Sightseeing Taxi, or Long-Distance Cab Booking based on your plan.',
    order: 1,
  },
  {
    id: 'step-2',
    stepNumber: 2,
    title: 'Review Details & Preferences',
    description:
      'Check inclusions, travel routes, or required birth details before opening the dedicated booking form.',
    order: 2,
  },
  {
    id: 'step-3',
    stepNumber: 3,
    title: 'Sign In & Submit Request',
    description:
      'Enter your schedule, pickup point, or sankalp details securely from your devotee account.',
    order: 3,
  },
  {
    id: 'step-4',
    stepNumber: 4,
    title: 'Confirm & Complete Accordingly',
    description:
      'Puja and Kundli orders support secure online checkout where enabled. Taxi and Cab requests are confirmed directly with our team with no advance online payment.',
    order: 4,
  },
  {
    id: 'step-5',
    stepNumber: 5,
    title: 'Track Updates in Your Dashboard',
    description:
      'View booking references, status changes, and coordinator contact details anytime inside your account.',
    order: 5,
  },
];

export const DEFAULT_HOMEPAGE_SETTINGS = {
  key: 'homepage',
  hero: {
    enabled: true,
    eyebrow: 'Ujjain, Madhya Pradesh',
    heading: 'Discover Spiritual Experiences & Travel Services with Poojan',
    subheading: 'Authentic Vedic Rituals, Janam Kundli & Dedicated Pilgrimage Travel',
    description:
      'Book traditional pujas, request personalized Vedic Kundli preparation, arrange local temple sightseeing taxis, or plan long-distance intercity cabs from one trusted platform.',
    backgroundImage: '/src/assets/images/hero_mahakaleshwar_ujjain_1798135644428.jpg',
    primaryCtaText: 'Explore Our Services',
    primaryCtaLink: '#our-services',
    secondaryCtaText: 'Contact Us',
    secondaryCtaLink: '/contact',
  },
  featuredServices: {
    enabled: true,
    heading: 'Featured Services',
    description:
      'Quick access to key offerings across traditional rituals, astrology services, and regional pilgrimage travel.',
    maxItems: 4,
    selectedItems: [],
  },
  services: {
    enabled: true,
    heading: 'Our Services',
    description:
      'Explore four dedicated service modules — from Vedic rituals and Janam Kundli to separate local taxi and intercity cab requests.',
    pujaLimit: 4,
    showKundli: true,
    showLocalTaxi: true,
    showLongDistanceCab: true,
    displayOrder: ['puja', 'kundli', 'taxi', 'cab'],
  },
  blogs: {
    enabled: true,
    heading: 'Latest Blogs & Articles',
    description:
      'Thoughtful guides on Ujjain temple traditions, ritual significance, and respectful pilgrimage planning.',
    count: 3,
    mode: 'LATEST',
  },
  testimonials: {
    enabled: true,
    heading: 'What Our Customers Say',
    description:
      'Reflections shared by devotees and visiting families and approved by our editorial team.',
    count: 6,
    displayStyle: 'CAROUSEL',
  },
  whyChooseUs: {
    enabled: true,
    heading: 'Why Choose Poojan',
    description:
      'Practical care, clear communication, and respect for traditional practices across every service.',
    items: DEFAULT_WHY_CHOOSE_ITEMS,
  },
  howItWorks: {
    enabled: true,
    heading: 'How It Works',
    description:
      'Five straightforward steps aligned with our Puja, Kundli, Local Taxi, and Long-Distance Cab booking flows.',
    steps: DEFAULT_HOW_IT_WORKS_STEPS,
  },
  seo: {
    metaTitle: '',
    metaDescription: '',
    canonicalUrl: '',
    ogTitle: '',
    ogDescription: '',
    ogImageUrl: '',
    twitterTitle: '',
    twitterDescription: '',
    twitterImageUrl: '',
    focusKeyword: '',
    secondaryKeywords: [],
    schemaType: 'WebSite',
    noIndex: false,
    noFollow: false,
  },
};

export const ALLOWED_SERVICE_KEYS = ['puja', 'kundli', 'taxi', 'cab'];
export const ALLOWED_BLOG_MODES = ['LATEST', 'FEATURED'];
export const ALLOWED_TESTIMONIAL_STYLES = ['CAROUSEL', 'GRID'];
export const TESTIMONIAL_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'];

/**
 * Validates URLs allowed in href/src attributes.
 * Permits relative paths (/foo), hash anchors (#section), and http(s) URLs.
 * Rejects javascript:, data:, vbscript:, file:, and protocol-relative // URLs.
 */
export function isSafeUrl(value, { allowEmpty = true, allowHash = false } = {}) {
  if (value === null || value === undefined) return allowEmpty;
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return allowEmpty;
  if (trimmed.length > 1000) return false;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return false;

  if (allowHash && trimmed.startsWith('#')) {
    return /^#[a-zA-Z][a-zA-Z0-9_-]*$/.test(trimmed);
  }
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function sanitizeString(value, maxLen = 300) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ').slice(0, maxLen);
}

export function clampInt(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function normalizeDisplayOrder(input) {
  if (!Array.isArray(input)) return [...DEFAULT_HOMEPAGE_SETTINGS.services.displayOrder];
  const seen = new Set();
  const ordered = [];
  for (const raw of input) {
    const key = String(raw || '').trim().toLowerCase();
    if (ALLOWED_SERVICE_KEYS.includes(key) && !seen.has(key)) {
      seen.add(key);
      ordered.push(key);
    }
  }
  for (const key of ALLOWED_SERVICE_KEYS) {
    if (!seen.has(key)) ordered.push(key);
  }
  return ordered;
}

export function normalizeFeaturedKeys(input) {
  if (!Array.isArray(input)) return [];
  const seen = new Set();
  const result = [];
  for (const raw of input) {
    const key = String(raw || '').trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    const isBuiltIn = ['service:kundli', 'service:taxi', 'service:cab'].includes(key);
    const isPuja = /^puja:[a-z0-9]+(?:-[a-z0-9]+)*$/.test(key);
    if (isBuiltIn || isPuja) {
      seen.add(key);
      result.push(key);
    }
    if (result.length >= 12) break;
  }
  return result;
}

export function normalizeWhyChooseItems(input) {
  if (!Array.isArray(input)) return DEFAULT_WHY_CHOOSE_ITEMS;
  const items = [];
  for (let i = 0; i < input.length && items.length < 10; i++) {
    const row = input[i];
    if (!row || typeof row !== 'object') continue;
    const title = sanitizeString(row.title, 100);
    const description = sanitizeString(row.description, 320);
    if (!title || !description) continue;
    const iconCandidate = sanitizeString(row.icon, 40).toLowerCase();
    const icon = ALLOWED_ICON_KEYS.includes(iconCandidate) ? iconCandidate : 'shield-check';
    items.push({
      id: sanitizeString(row.id, 60) || `why-${i + 1}`,
      icon,
      title,
      description,
      order: clampInt(row.order, 1, 99, i + 1),
    });
  }
  return items.sort((a, b) => a.order - b.order);
}

export function normalizeHowItWorksSteps(input) {
  if (!Array.isArray(input)) return DEFAULT_HOW_IT_WORKS_STEPS;
  const steps = [];
  for (let i = 0; i < input.length && steps.length < 8; i++) {
    const row = input[i];
    if (!row || typeof row !== 'object') continue;
    const title = sanitizeString(row.title, 100);
    const description = sanitizeString(row.description, 360);
    if (!title || !description) continue;
    steps.push({
      id: sanitizeString(row.id, 60) || `step-${i + 1}`,
      stepNumber: i + 1,
      title,
      description,
      order: clampInt(row.order, 1, 99, i + 1),
    });
  }
  return steps
    .sort((a, b) => a.order - b.order)
    .map((s, idx) => ({ ...s, stepNumber: idx + 1, order: idx + 1 }));
}

export function mergeHomepageSettings(doc) {
  const src = doc || {};
  const hero = src.hero || {};
  const featured = src.featuredServices || {};
  const services = src.services || {};
  const blogs = src.blogs || {};
  const testimonials = src.testimonials || {};
  const why = src.whyChooseUs || {};
  const how = src.howItWorks || {};

  return {
    hero: {
      enabled: typeof hero.enabled === 'boolean' ? hero.enabled : DEFAULT_HOMEPAGE_SETTINGS.hero.enabled,
      eyebrow: sanitizeString(hero.eyebrow, 100) || DEFAULT_HOMEPAGE_SETTINGS.hero.eyebrow,
      heading: sanitizeString(hero.heading, 160) || DEFAULT_HOMEPAGE_SETTINGS.hero.heading,
      subheading: sanitizeString(hero.subheading, 180) || DEFAULT_HOMEPAGE_SETTINGS.hero.subheading,
      description: sanitizeString(hero.description, 500) || DEFAULT_HOMEPAGE_SETTINGS.hero.description,
      backgroundImage: isSafeUrl(hero.backgroundImage, { allowEmpty: false })
        ? hero.backgroundImage.trim()
        : DEFAULT_HOMEPAGE_SETTINGS.hero.backgroundImage,
      primaryCtaText: sanitizeString(hero.primaryCtaText, 60) || DEFAULT_HOMEPAGE_SETTINGS.hero.primaryCtaText,
      primaryCtaLink: isSafeUrl(hero.primaryCtaLink, { allowEmpty: false, allowHash: true })
        ? hero.primaryCtaLink.trim()
        : DEFAULT_HOMEPAGE_SETTINGS.hero.primaryCtaLink,
      secondaryCtaText: sanitizeString(hero.secondaryCtaText, 60) || DEFAULT_HOMEPAGE_SETTINGS.hero.secondaryCtaText,
      secondaryCtaLink: isSafeUrl(hero.secondaryCtaLink, { allowEmpty: false, allowHash: true })
        ? hero.secondaryCtaLink.trim()
        : DEFAULT_HOMEPAGE_SETTINGS.hero.secondaryCtaLink,
    },
    featuredServices: {
      enabled: typeof featured.enabled === 'boolean' ? featured.enabled : true,
      heading: sanitizeString(featured.heading, 120) || DEFAULT_HOMEPAGE_SETTINGS.featuredServices.heading,
      description: sanitizeString(featured.description, 320) || DEFAULT_HOMEPAGE_SETTINGS.featuredServices.description,
      maxItems: clampInt(featured.maxItems, 1, 8, DEFAULT_HOMEPAGE_SETTINGS.featuredServices.maxItems),
      selectedItems: normalizeFeaturedKeys(featured.selectedItems),
    },
    services: {
      enabled: typeof services.enabled === 'boolean' ? services.enabled : true,
      heading: sanitizeString(services.heading, 120) || DEFAULT_HOMEPAGE_SETTINGS.services.heading,
      description: sanitizeString(services.description, 360) || DEFAULT_HOMEPAGE_SETTINGS.services.description,
      pujaLimit: clampInt(services.pujaLimit, 1, 8, DEFAULT_HOMEPAGE_SETTINGS.services.pujaLimit),
      showKundli: typeof services.showKundli === 'boolean' ? services.showKundli : true,
      showLocalTaxi: typeof services.showLocalTaxi === 'boolean' ? services.showLocalTaxi : true,
      showLongDistanceCab: typeof services.showLongDistanceCab === 'boolean' ? services.showLongDistanceCab : true,
      displayOrder: normalizeDisplayOrder(services.displayOrder),
    },
    blogs: {
      enabled: typeof blogs.enabled === 'boolean' ? blogs.enabled : true,
      heading: sanitizeString(blogs.heading, 120) || DEFAULT_HOMEPAGE_SETTINGS.blogs.heading,
      description: sanitizeString(blogs.description, 320) || DEFAULT_HOMEPAGE_SETTINGS.blogs.description,
      count: clampInt(blogs.count, 1, 6, DEFAULT_HOMEPAGE_SETTINGS.blogs.count),
      mode: ALLOWED_BLOG_MODES.includes(String(blogs.mode || '').toUpperCase())
        ? String(blogs.mode).toUpperCase()
        : 'LATEST',
    },
    testimonials: {
      enabled: typeof testimonials.enabled === 'boolean' ? testimonials.enabled : true,
      heading: sanitizeString(testimonials.heading, 120) || DEFAULT_HOMEPAGE_SETTINGS.testimonials.heading,
      description: sanitizeString(testimonials.description, 320) || DEFAULT_HOMEPAGE_SETTINGS.testimonials.description,
      count: clampInt(testimonials.count, 1, 12, DEFAULT_HOMEPAGE_SETTINGS.testimonials.count),
      displayStyle: ALLOWED_TESTIMONIAL_STYLES.includes(String(testimonials.displayStyle || '').toUpperCase())
        ? String(testimonials.displayStyle).toUpperCase()
        : 'CAROUSEL',
    },
    whyChooseUs: {
      enabled: typeof why.enabled === 'boolean' ? why.enabled : true,
      heading: sanitizeString(why.heading, 120) || DEFAULT_HOMEPAGE_SETTINGS.whyChooseUs.heading,
      description: sanitizeString(why.description, 320) || DEFAULT_HOMEPAGE_SETTINGS.whyChooseUs.description,
      items: Array.isArray(why.items) ? normalizeWhyChooseItems(why.items) : DEFAULT_WHY_CHOOSE_ITEMS,
    },
    howItWorks: {
      enabled: typeof how.enabled === 'boolean' ? how.enabled : true,
      heading: sanitizeString(how.heading, 120) || DEFAULT_HOMEPAGE_SETTINGS.howItWorks.heading,
      description: sanitizeString(how.description, 320) || DEFAULT_HOMEPAGE_SETTINGS.howItWorks.description,
      steps: Array.isArray(how.steps) ? normalizeHowItWorksSteps(how.steps) : DEFAULT_HOW_IT_WORKS_STEPS,
    },
    seo: {
      metaTitle: sanitizeString(seo?.metaTitle, 160) || '',
      metaDescription: sanitizeString(seo?.metaDescription, 320) || '',
      canonicalUrl: sanitizeString(seo?.canonicalUrl, 500) || '',
      ogTitle: sanitizeString(seo?.ogTitle, 160) || '',
      ogDescription: sanitizeString(seo?.ogDescription, 320) || '',
      ogImageUrl: sanitizeString(seo?.ogImageUrl, 1000) || '',
      twitterTitle: sanitizeString(seo?.twitterTitle, 160) || '',
      twitterDescription: sanitizeString(seo?.twitterDescription, 320) || '',
      twitterImageUrl: sanitizeString(seo?.twitterImageUrl, 1000) || '',
      focusKeyword: sanitizeString(seo?.focusKeyword, 120) || '',
      secondaryKeywords: Array.isArray(seo?.secondaryKeywords)
        ? seo.secondaryKeywords.map(k => sanitizeString(k, 80)).filter(Boolean)
        : [],
      schemaType: sanitizeString(seo?.schemaType, 40) || 'WebSite',
      noIndex: Boolean(seo?.noIndex),
      noFollow: Boolean(seo?.noFollow),
    },
    updatedAt: doc?.updatedAt ? new Date(doc.updatedAt).toISOString() : null,
  };
}

/** Strict public serializer for Puja documents — never leaks internal/admin fields. */
export function formatPublicPujaSummary(doc) {
  if (!doc) return null;
  return {
    id: doc._id ? doc._id.toString() : String(doc.id || ''),
    slug: String(doc.slug || ''),
    name: String(doc.name || ''),
    sanskritName: String(doc.sanskritName || ''),
    category: String(doc.category || ''),
    shortDescription: String(doc.shortDescription || ''),
    image: isSafeUrl(doc.image) ? String(doc.image || '') : '',
    imageAlt: String(doc.imageAlt || doc.name || ''),
    startingPrice: Number.isFinite(Number(doc.startingPrice)) ? Number(doc.startingPrice) : 0,
    duration: String(doc.duration || ''),
    featured: Boolean(doc.featured),
    popularity: Number.isFinite(Number(doc.popularity)) ? Number(doc.popularity) : 0,
  };
}

/** Strict public serializer for Blog documents — never exposes author IDs or unpublished metadata. */
export function formatPublicBlogSummary(doc) {
  if (!doc) return null;
  return {
    id: doc._id ? doc._id.toString() : String(doc.id || ''),
    slug: String(doc.slug || ''),
    title: String(doc.title || ''),
    excerpt: String(doc.excerpt || ''),
    featuredImage: isSafeUrl(doc.featuredImage) ? String(doc.featuredImage || '') : '',
    featuredImageAltText: String(doc.featuredImageAltText || doc.title || ''),
    category: String(doc.category || 'Vedic Knowledge'),
    tags: Array.isArray(doc.tags) ? doc.tags.slice(0, 5).map(String) : [],
    isFeatured: Boolean(doc.isFeatured),
    publishedAt: doc.publishedAt ? new Date(doc.publishedAt).toISOString() : null,
  };
}

/** Strict public serializer for Approved Testimonials — strips email, userId, adminNote. */
export function formatPublicTestimonial(doc) {
  if (!doc) return null;
  return {
    id: doc._id ? doc._id.toString() : String(doc.id || ''),
    name: String(doc.name || ''),
    city: String(doc.city || ''),
    state: String(doc.state || ''),
    serviceUsed: String(doc.serviceUsed || ''),
    rating: clampInt(doc.rating, 1, 5, 5),
    content: String(doc.content || ''),
    profileImageUrl: isSafeUrl(doc.profileImageUrl) ? String(doc.profileImageUrl || '') : '',
    isFeatured: Boolean(doc.isFeatured),
    publishedAt: doc.publishedAt
      ? new Date(doc.publishedAt).toISOString()
      : doc.createdAt
        ? new Date(doc.createdAt).toISOString()
        : null,
  };
}

export function formatAdminTestimonial(doc) {
  if (!doc) return null;
  return {
    ...formatPublicTestimonial(doc),
    status: String(doc.status || 'PENDING'),
    displayOrder: Number.isFinite(Number(doc.displayOrder)) ? Number(doc.displayOrder) : 0,
    email: String(doc.email || ''),
    adminNote: String(doc.adminNote || ''),
    createdAt: doc.createdAt ? new Date(doc.createdAt).toISOString() : null,
    updatedAt: doc.updatedAt ? new Date(doc.updatedAt).toISOString() : null,
  };
}

export function buildPublicTravelServicesMeta() {
  return {
    localTaxi: {
      key: 'taxi',
      title: 'Local Taxi Booking',
      shortDescription:
        'Dedicated local sightseeing taxis for sacred temples, river ghats, and nearby heritage visits with direct coordinator confirmation.',
      image: '/assets/taxi/taxi-hero-ujjain.jpg',
      imageAlt: 'Local sightseeing taxi in Ujjain near carved temple architecture',
      route: '/taxi-booking',
      ctaText: 'Explore Taxi Services',
      paymentNote: 'No advance online payment required',
      highlights: [
        { label: 'Ujjain Darshan', route: '/taxi-booking/ujjain-darshan' },
        { label: 'Nalkheda Darshan', route: '/taxi-booking/nalkheda-darshan' },
        { label: 'Omkareshwar Darshan', route: '/taxi-booking/omkareshwar-darshan' },
        { label: 'Indore Visiting', route: '/taxi-booking/indore-visiting' },
      ],
    },
    longDistanceCab: {
      key: 'cab',
      title: 'Long-Distance Cab Booking',
      shortDescription:
        'Point-to-point intercity cab requests between Ujjain, Indore, Nalkheda, Omkareshwar, and custom destinations with optional return travel.',
      image: '/assets/taxi/cab-highway-hero.jpg',
      imageAlt: 'Comfortable intercity highway cab traveling between Madhya Pradesh cities',
      route: '/cab-booking',
      ctaText: 'Book a Cab',
      paymentNote: 'No advance online payment required',
      popularRoutes: [
        { from: 'Ujjain', to: 'Indore', label: 'Ujjain ↔ Indore' },
        { from: 'Ujjain', to: 'Nalkheda', label: 'Ujjain → Nalkheda' },
        { from: 'Ujjain', to: 'Omkareshwar', label: 'Ujjain → Omkareshwar' },
      ],
    },
  };
}
