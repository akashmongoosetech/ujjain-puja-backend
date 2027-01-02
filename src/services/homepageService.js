import { HomepageSettings } from '../models/HomepageSettings.js';
import { Puja } from '../models/Puja.js';
import { KundliServiceSetting, DEFAULT_KUNDLI_SETTINGS } from '../models/KundliServiceSetting.js';
import { Blog } from '../models/Blog.js';
import { Testimonial } from '../models/Testimonial.js';
import { notFound, badRequest } from '../utils/ApiError.js';
import {
  DEFAULT_HOMEPAGE_SETTINGS,
  TESTIMONIAL_STATUSES,
  buildPublicTravelServicesMeta,
  clampInt,
  formatAdminTestimonial,
  formatPublicBlogSummary,
  formatPublicPujaSummary,
  formatPublicTestimonial,
  isSafeUrl,
  mergeHomepageSettings,
  sanitizeString,
} from './homepageRules.js';

export async function getOrCreateHomepageSettingsDoc() {
  let doc = await HomepageSettings.findOne({ key: 'homepage' }).lean();
  if (!doc) {
    const created = await HomepageSettings.create(DEFAULT_HOMEPAGE_SETTINGS);
    doc = created.toObject();
  }
  return doc;
}

export async function getAdminHomepageSettings() {
  const doc = await getOrCreateHomepageSettingsDoc();
  const availablePujas = await Puja.find({ isActive: true })
    .select('slug name category startingPrice featured')
    .sort({ featured: -1, popularity: -1, name: 1 })
    .limit(50)
    .lean();

  return {
    settings: mergeHomepageSettings(doc),
    availableFeaturedOptions: [
      { key: 'service:kundli', label: 'Kundli Making Service', type: 'service' },
      { key: 'service:taxi', label: 'Local Taxi Booking', type: 'service' },
      { key: 'service:cab', label: 'Long-Distance Cab Booking', type: 'service' },
      ...availablePujas.map((p) => ({
        key: `puja:${p.slug}`,
        label: `Puja: ${p.name}`,
        type: 'puja',
      })),
    ],
  };
}

export async function updateAdminHomepageSettings(payload, adminId) {
  const currentDoc = await getOrCreateHomepageSettingsDoc();
  const merged = mergeHomepageSettings({
    ...currentDoc,
    ...payload,
    hero: { ...(currentDoc.hero || {}), ...(payload?.hero || {}) },
    featuredServices: {
      ...(currentDoc.featuredServices || {}),
      ...(payload?.featuredServices || {}),
    },
    services: { ...(currentDoc.services || {}), ...(payload?.services || {}) },
    blogs: { ...(currentDoc.blogs || {}), ...(payload?.blogs || {}) },
    testimonials: { ...(currentDoc.testimonials || {}), ...(payload?.testimonials || {}) },
    whyChooseUs: { ...(currentDoc.whyChooseUs || {}), ...(payload?.whyChooseUs || {}) },
    howItWorks: { ...(currentDoc.howItWorks || {}), ...(payload?.howItWorks || {}) },
    seo: { ...(currentDoc.seo || {}), ...(payload?.seo || {}) },
  });

  const updated = await HomepageSettings.findOneAndUpdate(
    { key: 'homepage' },
    {
      $set: {
        hero: merged.hero,
        featuredServices: merged.featuredServices,
        services: merged.services,
        blogs: merged.blogs,
        testimonials: merged.testimonials,
        whyChooseUs: merged.whyChooseUs,
        howItWorks: merged.howItWorks,
        seo: merged.seo,
        updatedBy: adminId || null,
      },
    },
    { upsert: true, new: true, runValidators: true }
  ).lean();

  return mergeHomepageSettings(updated);
}

export async function resetAdminHomepageSettings(adminId) {
  const updated = await HomepageSettings.findOneAndUpdate(
    { key: 'homepage' },
    {
      $set: {
        hero: DEFAULT_HOMEPAGE_SETTINGS.hero,
        featuredServices: DEFAULT_HOMEPAGE_SETTINGS.featuredServices,
        services: DEFAULT_HOMEPAGE_SETTINGS.services,
        blogs: DEFAULT_HOMEPAGE_SETTINGS.blogs,
        testimonials: DEFAULT_HOMEPAGE_SETTINGS.testimonials,
        whyChooseUs: DEFAULT_HOMEPAGE_SETTINGS.whyChooseUs,
        howItWorks: DEFAULT_HOMEPAGE_SETTINGS.howItWorks,
        seo: DEFAULT_HOMEPAGE_SETTINGS.seo,
        updatedBy: adminId || null,
      },
    },
    { upsert: true, new: true, runValidators: true }
  ).lean();

  return mergeHomepageSettings(updated);
}

function buildFeaturedServiceCards({ config, pujas, kundli, travel }) {
  const maxItems = config.featuredServices.maxItems;
  const result = [];
  const seenKeys = new Set();

  const resolveKey = (key) => {
    if (seenKeys.has(key)) return null;
    if (key === 'service:kundli' && kundli && kundli.enabled && config.services.showKundli) {
      return {
        key,
        kind: 'KUNDLI',
        title: kundli.title,
        description: kundli.shortDescription,
        image: kundli.image,
        imageAlt: kundli.imageAlt,
        priceInr: kundli.priceInr,
        route: '/kundli-making',
        ctaText: kundli.ctaText || 'Explore Kundli',
      };
    }
    if (key === 'service:taxi' && config.services.showLocalTaxi) {
      return {
        key,
        kind: 'LOCAL_TAXI',
        title: travel.localTaxi.title,
        description: travel.localTaxi.shortDescription,
        image: travel.localTaxi.image,
        imageAlt: travel.localTaxi.imageAlt,
        priceInr: null,
        route: travel.localTaxi.route,
        ctaText: travel.localTaxi.ctaText,
      };
    }
    if (key === 'service:cab' && config.services.showLongDistanceCab) {
      return {
        key,
        kind: 'LONG_DISTANCE_CAB',
        title: travel.longDistanceCab.title,
        description: travel.longDistanceCab.shortDescription,
        image: travel.longDistanceCab.image,
        imageAlt: travel.longDistanceCab.imageAlt,
        priceInr: null,
        route: travel.longDistanceCab.route,
        ctaText: travel.longDistanceCab.ctaText,
      };
    }
    if (key.startsWith('puja:')) {
      const slug = key.slice('puja:'.length);
      const puja = pujas.find((p) => p.slug === slug);
      if (puja) {
        return {
          key,
          kind: 'PUJA',
          title: puja.name,
          description: puja.shortDescription,
          image: puja.image,
          imageAlt: puja.imageAlt,
          priceInr: puja.startingPrice,
          route: `/pujas/${encodeURIComponent(puja.slug)}`,
          ctaText: 'View Details',
        };
      }
    }
    return null;
  };

  for (const key of config.featuredServices.selectedItems) {
    const card = resolveKey(key);
    if (card) {
      seenKeys.add(key);
      result.push(card);
    }
    if (result.length >= maxItems) return result;
  }

  // Fallback across active services without fabricating anything
  if (result.length === 0) {
    const fallbackKeys = [
      ...pujas.filter((p) => p.featured).slice(0, 2).map((p) => `puja:${p.slug}`),
      'service:kundli',
      'service:taxi',
      'service:cab',
      ...pujas.slice(0, 2).map((p) => `puja:${p.slug}`),
    ];
    for (const key of fallbackKeys) {
      const card = resolveKey(key);
      if (card) {
        seenKeys.add(key);
        result.push(card);
      }
      if (result.length >= maxItems) break;
    }
  }

  return result;
}

export async function getPublicHomepagePayload() {
  const settingsDoc = await HomepageSettings.findOne({ key: 'homepage' }).lean();
  const config = mergeHomepageSettings(settingsDoc || DEFAULT_HOMEPAGE_SETTINGS);

  const selectedPujaSlugs = config.featuredServices.selectedItems
    .filter((k) => k.startsWith('puja:'))
    .map((k) => k.slice('puja:'.length));

  const [pujaDocs, featuredExtraPujas, kundliDoc, blogDocs, testimonialDocs] = await Promise.all([
    config.services.enabled
      ? Puja.find({ isActive: true })
          .select('slug name sanskritName category shortDescription image imageAlt startingPrice duration featured popularity')
          .sort({ featured: -1, popularity: -1, createdAt: -1 })
          .limit(config.services.pujaLimit)
          .lean()
      : Promise.resolve([]),
    selectedPujaSlugs.length > 0
      ? Puja.find({ isActive: true, slug: { $in: selectedPujaSlugs } })
          .select('slug name sanskritName category shortDescription image imageAlt startingPrice duration featured popularity')
          .lean()
      : Promise.resolve([]),
    KundliServiceSetting.findOne({ key: 'kundli_service' })
      .select('enabled priceInr currency heroHeading heroDescription serviceDescription ctaText')
      .lean(),
    config.blogs.enabled
      ? Blog.find({
          status: 'PUBLISHED',
          ...(config.blogs.mode === 'FEATURED' ? { isFeatured: true } : {}),
        })
          .select('slug title excerpt featuredImage featuredImageAltText category tags isFeatured publishedAt')
          .sort({ isFeatured: -1, publishedAt: -1, createdAt: -1 })
          .limit(config.blogs.count)
          .lean()
      : Promise.resolve([]),
    config.testimonials.enabled
      ? Testimonial.find({ status: 'APPROVED' })
          .select('name city state serviceUsed rating content profileImageUrl isFeatured publishedAt createdAt')
          .sort({ isFeatured: -1, displayOrder: 1, publishedAt: -1, createdAt: -1 })
          .limit(config.testimonials.count)
          .lean()
      : Promise.resolve([]),
  ]);

  // If Featured blog mode yielded 0 published featured posts, fall back to latest published posts
  let resolvedBlogDocs = blogDocs;
  if (config.blogs.enabled && config.blogs.mode === 'FEATURED' && blogDocs.length === 0) {
    resolvedBlogDocs = await Blog.find({ status: 'PUBLISHED' })
      .select('slug title excerpt featuredImage featuredImageAltText category tags isFeatured publishedAt')
      .sort({ publishedAt: -1, createdAt: -1 })
      .limit(config.blogs.count)
      .lean();
  }

  const pujas = pujaDocs.map(formatPublicPujaSummary).filter(Boolean);
  const pujaMap = new Map(pujas.map((p) => [p.slug, p]));
  for (const extra of featuredExtraPujas) {
    const formatted = formatPublicPujaSummary(extra);
    if (formatted && !pujaMap.has(formatted.slug)) {
      pujaMap.set(formatted.slug, formatted);
    }
  }

  const kundliSource = kundliDoc || DEFAULT_KUNDLI_SETTINGS;
  const kundli = {
    enabled: Boolean(kundliSource.enabled),
    title: 'Janam Kundli Making',
    shortDescription:
      kundliSource.serviceDescription || DEFAULT_KUNDLI_SETTINGS.serviceDescription,
    priceInr: Number.isFinite(Number(kundliSource.priceInr))
      ? Number(kundliSource.priceInr)
      : DEFAULT_KUNDLI_SETTINGS.priceInr,
    currency: 'INR',
    ctaText: kundliSource.ctaText || DEFAULT_KUNDLI_SETTINGS.ctaText,
    image: '/assets/kundli/kundli-hero-banner.jpg',
    imageAlt: 'Traditional Vedic Janam Kundli chart and astrology preparation desk',
    route: '/kundli-making',
  };

  const travel = buildPublicTravelServicesMeta();
  const featuredServices = config.featuredServices.enabled
    ? buildFeaturedServiceCards({
        config,
        pujas: Array.from(pujaMap.values()),
        kundli,
        travel,
      })
    : [];

  return {
    config,
    seo: settingsDoc?.seo || {},
    featuredServices,
    services: {
      pujas,
      kundli: config.services.showKundli && kundli.enabled ? kundli : null,
      localTaxi: config.services.showLocalTaxi ? travel.localTaxi : null,
      longDistanceCab: config.services.showLongDistanceCab ? travel.longDistanceCab : null,
    },
    blogs: resolvedBlogDocs.map(formatPublicBlogSummary).filter(Boolean),
    testimonials: testimonialDocs.map(formatPublicTestimonial).filter(Boolean),
  };
}

// ---------- Testimonials (Public + Admin) ----------

export async function listApprovedTestimonials({ page = 1, limit = 12 } = {}) {
  const safePage = clampInt(page, 1, 1000, 1);
  const safeLimit = clampInt(limit, 1, 50, 12);
  const skip = (safePage - 1) * safeLimit;

  const [items, total] = await Promise.all([
    Testimonial.find({ status: 'APPROVED' })
      .select('name city state serviceUsed rating content profileImageUrl isFeatured publishedAt createdAt')
      .sort({ isFeatured: -1, displayOrder: 1, publishedAt: -1, createdAt: -1 })
      .skip(skip)
      .limit(safeLimit)
      .lean(),
    Testimonial.countDocuments({ status: 'APPROVED' }),
  ]);

  return {
    data: items.map(formatPublicTestimonial).filter(Boolean),
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

export async function submitPublicTestimonial(payload, userId = null) {
  const profileImageUrl = isSafeUrl(payload?.profileImageUrl)
    ? String(payload?.profileImageUrl || '').trim()
    : '';

  // Always force PENDING status — public submissions never auto-publish
  const doc = await Testimonial.create({
    name: sanitizeString(payload.name, 100),
    city: sanitizeString(payload.city, 80),
    state: sanitizeString(payload.state, 80),
    serviceUsed: sanitizeString(payload.serviceUsed, 120),
    rating: clampInt(payload.rating, 1, 5, 5),
    content: sanitizeString(payload.content, 1000),
    profileImageUrl,
    email: sanitizeString(payload.email, 160).toLowerCase(),
    userId: userId || null,
    status: 'PENDING',
    isFeatured: false,
    publishedAt: null,
  });

  return {
    id: doc._id.toString(),
    status: doc.status,
    message: 'Thank you for sharing your feedback. It will appear publicly once reviewed by our team.',
  };
}

export async function listAdminTestimonials({ status = 'ALL', search = '', page = 1, limit = 20 } = {}) {
  const filter = {};
  const upperStatus = String(status || 'ALL').toUpperCase();
  if (upperStatus !== 'ALL' && TESTIMONIAL_STATUSES.includes(upperStatus)) {
    filter.status = upperStatus;
  }
  const cleanSearch = sanitizeString(search, 100);
  if (cleanSearch) {
    const escaped = cleanSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, 'i');
    filter.$or = [{ name: regex }, { city: regex }, { serviceUsed: regex }, { content: regex }];
  }

  const safePage = clampInt(page, 1, 1000, 1);
  const safeLimit = clampInt(limit, 1, 100, 20);
  const skip = (safePage - 1) * safeLimit;

  const [items, total, counts] = await Promise.all([
    Testimonial.find(filter)
      .select('+email +adminNote')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(safeLimit)
      .lean(),
    Testimonial.countDocuments(filter),
    Testimonial.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
  ]);

  const summary = { total: 0, pending: 0, approved: 0, rejected: 0 };
  for (const row of counts) {
    summary.total += row.count;
    if (row._id === 'PENDING') summary.pending = row.count;
    if (row._id === 'APPROVED') summary.approved = row.count;
    if (row._id === 'REJECTED') summary.rejected = row.count;
  }

  return {
    data: items.map(formatAdminTestimonial).filter(Boolean),
    summary,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

export async function createAdminTestimonial(payload, adminId) {
  const status = TESTIMONIAL_STATUSES.includes(String(payload?.status || '').toUpperCase())
    ? String(payload.status).toUpperCase()
    : 'APPROVED';
  if (payload?.profileImageUrl && !isSafeUrl(payload.profileImageUrl)) {
    throw badRequest('Profile image URL must be a valid http(s) URL or relative path.', 'INVALID_URL');
  }
  const doc = await Testimonial.create({
    name: sanitizeString(payload.name, 100),
    city: sanitizeString(payload.city, 80),
    state: sanitizeString(payload.state, 80),
    serviceUsed: sanitizeString(payload.serviceUsed, 120),
    rating: clampInt(payload.rating, 1, 5, 5),
    content: sanitizeString(payload.content, 1000),
    profileImageUrl: String(payload?.profileImageUrl || '').trim(),
    email: sanitizeString(payload.email, 160).toLowerCase(),
    adminNote: sanitizeString(payload.adminNote, 500),
    status,
    isFeatured: Boolean(payload.isFeatured),
    displayOrder: clampInt(payload.displayOrder, 0, 999, 0),
    publishedAt: status === 'APPROVED' ? new Date() : null,
    moderatedBy: adminId || null,
  });

  return formatAdminTestimonial(doc);
}

export async function updateAdminTestimonial(id, payload, adminId) {
  const doc = await Testimonial.findById(id).select('+email +adminNote');
  if (!doc) throw notFound('Testimonial not found.', 'TESTIMONIAL_NOT_FOUND');

  if (payload.name !== undefined) doc.name = sanitizeString(payload.name, 100);
  if (payload.city !== undefined) doc.city = sanitizeString(payload.city, 80);
  if (payload.state !== undefined) doc.state = sanitizeString(payload.state, 80);
  if (payload.serviceUsed !== undefined) doc.serviceUsed = sanitizeString(payload.serviceUsed, 120);
  if (payload.rating !== undefined) doc.rating = clampInt(payload.rating, 1, 5, doc.rating);
  if (payload.content !== undefined) doc.content = sanitizeString(payload.content, 1000);
  if (payload.profileImageUrl !== undefined) {
    if (!isSafeUrl(payload.profileImageUrl)) {
      throw badRequest('Profile image URL must be a valid http(s) URL or relative path.', 'INVALID_URL');
    }
    doc.profileImageUrl = String(payload.profileImageUrl || '').trim();
  }
  if (payload.isFeatured !== undefined) doc.isFeatured = Boolean(payload.isFeatured);
  if (payload.displayOrder !== undefined) doc.displayOrder = clampInt(payload.displayOrder, 0, 999, 0);
  if (payload.adminNote !== undefined) doc.adminNote = sanitizeString(payload.adminNote, 500);
  if (payload.status !== undefined) {
    const nextStatus = String(payload.status).toUpperCase();
    if (!TESTIMONIAL_STATUSES.includes(nextStatus)) {
      throw badRequest('Invalid testimonial status.', 'INVALID_STATUS');
    }
    doc.status = nextStatus;
    if (nextStatus === 'APPROVED' && !doc.publishedAt) {
      doc.publishedAt = new Date();
    } else if (nextStatus !== 'APPROVED') {
      doc.publishedAt = null;
    }
    doc.moderatedBy = adminId || null;
  }

  await doc.save();
  return formatAdminTestimonial(doc);
}

export async function deleteAdminTestimonial(id) {
  const deleted = await Testimonial.findByIdAndDelete(id).lean();
  if (!deleted) throw notFound('Testimonial not found.', 'TESTIMONIAL_NOT_FOUND');
  return { deletedId: id };
}
