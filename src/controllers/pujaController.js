import { Puja } from '../models/Puja.js';
import { Category } from '../models/Category.js';
import { buildPublicUploadPath, safeDeleteUpload } from '../middleware/upload.js';
import { badRequest, conflict, notFound } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { isValidSlug, slugifyText } from '../utils/slug.js';
import {
  deleteKnowledgeDocument,
  scheduleBackgroundSync,
  syncPujaById,
} from '../services/rag/knowledgeSyncService.js';
import { recordSlugRedirect } from '../services/seoService.js';
import { emitContentChange } from '../services/seoAutomationService.js';

function parseJsonField(val, fallback) {
  if (val === undefined || val === null || val === '') return fallback;
  if (typeof val === 'object') return val;
  try {
    return JSON.parse(val);
  } catch {
    return fallback;
  }
}

export const listPujas = asyncHandler(async (req, res) => {
  const { query = '', category = 'all', featuredOnly, sort = 'popular', minPrice, maxPrice, includeInactive } = req.query;
  const filter = { isActive: true };

  if (includeInactive === 'true') delete filter.isActive;

  if (category && category !== 'all') filter.category = String(category).toLowerCase();
  if (featuredOnly === 'true') filter.featured = true;
  if (minPrice !== undefined || maxPrice !== undefined) {
    filter.startingPrice = {};
    if (minPrice !== undefined) filter.startingPrice.$gte = Number(minPrice);
    if (maxPrice !== undefined) filter.startingPrice.$lte = Number(maxPrice);
  }
  if (String(query).trim()) {
    const safe = String(query).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const rx = new RegExp(safe, 'i');
    filter.$or = [{ name: rx }, { sanskritName: rx }, { shortDescription: rx }];
  }

  let sortSpec = { popularity: -1 };
  if (sort === 'price-asc') sortSpec = { startingPrice: 1 };
  else if (sort === 'price-desc') sortSpec = { startingPrice: -1 };
  else if (sort === 'name-asc') sortSpec = { name: 1 };

  const pujas = await Puja.find(filter).populate('categoryId', 'name slug').sort(sortSpec);
  res.json({ success: true, data: pujas.map((p) => p.toJSON()) });
});

export const getPujaBySlug = asyncHandler(async (req, res) => {
  const filter = { slug: req.params.slug, isActive: true };
  if (req.query.includeInactive === 'true') delete filter.isActive;
  const puja = await Puja.findOne(filter).populate('categoryId', 'name slug');
  if (!puja) throw notFound('Puja not found.');
  res.json({ success: true, data: puja.toJSON() });
});

export const getPujaById = asyncHandler(async (req, res) => {
  const filter = { _id: req.params.id, isActive: true };
  if (req.query.includeInactive === 'true') delete filter.isActive;
  const puja = await Puja.findOne(filter).populate('categoryId', 'name slug');
  if (!puja) throw notFound('Puja not found.');
  res.json({ success: true, data: puja.toJSON() });
});

export const createPuja = asyncHandler(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const slug = slugifyText(req.body.slug || name);
  if (!isValidSlug(slug)) throw badRequest('Slug must use lowercase letters, numbers, and hyphens only.');

  const dupSlug = await Puja.findOne({ slug });
  if (dupSlug) throw conflict(`The slug "${slug}" is already in use by another puja.`);

  const category = req.body.categoryId
    ? await Category.findById(req.body.categoryId)
    : await Category.findOne({ slug: String(req.body.category || '').toLowerCase() });
  if (!category) throw badRequest('Please select a valid category.');

  const basePrice = Math.max(500, Number(req.body.startingPrice) || 2100);
  const modeConfig = parseJsonField(req.body.modeConfig, {
    onlineEnabled: true,
    offlineEnabled: true,
    onlinePrice: Math.round(basePrice * 0.8),
    offlinePrice: basePrice,
    onlineCapacity: 15,
    offlineCapacity: 6,
    offlineLocation: req.body.location || 'Ujjain Temple Pavilion',
    onlineInstructions: 'Join the video link 10 minutes before Muhurat with clean attire and sankalp details.',
    availableTimeSlots: ['Morning', 'Afternoon', 'Evening'],
  });

  const image = req.file ? buildPublicUploadPath('pujas', req.file.filename) : String(req.body.image || '');

  const puja = await Puja.create({
    slug,
    name,
    sanskritName: String(req.body.sanskritName || name).trim(),
    categoryId: category._id,
    category: category.slug,
    shortDescription: String(req.body.shortDescription || '').trim(),
    intro: String(req.body.intro || req.body.shortDescription || '').trim(),
    image,
    imageAlt: String(req.body.imageAlt || `${name} ritual arrangement in Ujjain`).trim(),
    startingPrice: basePrice,
    duration: String(req.body.duration || '2–3 Hours').trim(),
    popularity: Math.min(100, Math.max(0, Number(req.body.popularity) || 75)),
    featured: req.body.featured === true || req.body.featured === 'true' || req.body.featured === '1',
    location: String(req.body.location || 'Ujjain Temple Pavilion').trim(),
    recommendedDays: String(req.body.recommendedDays || 'All auspicious days').trim(),
    muhuratNote: String(req.body.muhuratNote || '').trim(),
    significance: String(req.body.significance || req.body.shortDescription || '').trim(),
    about: parseJsonField(req.body.about, [String(req.body.shortDescription || '').trim()]),
    whyPerformed: parseJsonField(req.body.whyPerformed, []),
    whoShouldConsider: parseJsonField(req.body.whoShouldConsider, []),
    traditionalBenefits: parseJsonField(req.body.traditionalBenefits, []),
    vidhiSteps: parseJsonField(req.body.vidhiSteps, []),
    samagri: parseJsonField(req.body.samagri, []),
    includedInBooking: parseJsonField(req.body.includedInBooking, []),
    packages: parseJsonField(req.body.packages, []),
    faqs: parseJsonField(req.body.faqs, []),
    reviews: parseJsonField(req.body.reviews, []),
    relatedSlugs: parseJsonField(req.body.relatedSlugs, []),
    modeConfig,
    seo: parseJsonField(req.body.seo, {}),
  });

  scheduleBackgroundSync(`puja:create:${puja._id}`, () => syncPujaById(puja._id));
  emitContentChange({
    entityType: 'PUJA',
    entityId: String(puja._id),
    eventType: 'CREATED',
    affectedPath: `/pujas/${puja.slug}`,
    summary: `Puja created: ${puja.name}`,
    adminId: req.auth?.id || null,
  });
  res.status(201).json({ success: true, data: puja.toJSON() });
});

export const updatePuja = asyncHandler(async (req, res) => {
  const puja = await Puja.findById(req.params.id);
  if (!puja) throw notFound('Puja not found.');

  const previousSlug = puja.slug;
  if (req.body.slug !== undefined) {
    const nextSlug = slugifyText(req.body.slug);
    if (!isValidSlug(nextSlug)) throw badRequest('Slug must use lowercase letters, numbers, and hyphens only.');
    const dup = await Puja.findOne({ _id: { $ne: puja._id }, slug: nextSlug });
    if (dup) throw conflict(`The slug "${nextSlug}" is already in use by another puja.`);
    puja.slug = nextSlug;
  }

  if (req.body.categoryId) {
    const cat = await Category.findById(req.body.categoryId);
    if (!cat) throw badRequest('Selected category does not exist.');
    puja.categoryId = cat._id;
    puja.category = cat.slug;
  }

  const scalarFields = ['name', 'sanskritName', 'shortDescription', 'intro', 'duration', 'location', 'significance', 'imageAlt', 'recommendedDays', 'muhuratNote'];
  for (const field of scalarFields) {
    if (req.body[field] !== undefined) puja[field] = String(req.body[field]).trim();
  }
  if (req.body.isActive !== undefined) {
    puja.isActive = req.body.isActive === true || req.body.isActive === 'true' || req.body.isActive === '1';
  }
  if (req.body.startingPrice !== undefined) {
    puja.startingPrice = Math.max(500, Number(req.body.startingPrice));
  }
  if (req.body.popularity !== undefined) {
    puja.popularity = Math.min(100, Math.max(0, Number(req.body.popularity) || 0));
  }
  if (req.body.featured !== undefined) {
    puja.featured = req.body.featured === true || req.body.featured === 'true' || req.body.featured === '1';
  }
  const arrayFields = ['about', 'whyPerformed', 'whoShouldConsider', 'traditionalBenefits', 'vidhiSteps', 'samagri', 'includedInBooking', 'faqs', 'reviews', 'relatedSlugs'];
  for (const field of arrayFields) {
    if (req.body[field] !== undefined) puja[field] = parseJsonField(req.body[field], puja[field]);
  }
  if (req.body.image !== undefined && !req.file) {
    puja.image = String(req.body.image).trim();
  }
  if (req.body.modeConfig !== undefined) {
    puja.modeConfig = parseJsonField(req.body.modeConfig, puja.modeConfig);
  }
  if (req.body.packages !== undefined) {
    puja.packages = parseJsonField(req.body.packages, puja.packages);
  }
  if (req.body.seo !== undefined) {
    puja.seo = { ...(puja.seo?.toObject?.() || puja.seo || {}), ...parseJsonField(req.body.seo, {}) };
  }
  if (req.file) {
    const prev = puja.image;
    puja.image = buildPublicUploadPath('pujas', req.file.filename);
    safeDeleteUpload(prev);
  }

  await puja.save();
  if (previousSlug && puja.slug && previousSlug !== puja.slug) {
    await recordSlugRedirect({
      entityType: 'PUJA',
      oldSlug: previousSlug,
      newSlug: puja.slug,
      targetPath: `/pujas/${puja.slug}`,
      adminId: req.auth?.id || null,
    });
  }
  scheduleBackgroundSync(`puja:update:${puja._id}`, () => syncPujaById(puja._id));
  emitContentChange({
    entityType: 'PUJA',
    entityId: String(puja._id),
    eventType: previousSlug && puja.slug && previousSlug !== puja.slug ? 'SLUG_CHANGED' : 'UPDATED',
    affectedPath: `/pujas/${puja.slug}`,
    summary: `Puja updated: ${puja.name}`,
    adminId: req.auth?.id || null,
  });
  res.json({ success: true, data: puja.toJSON() });
});

export const deletePuja = asyncHandler(async (req, res) => {
  const puja = await Puja.findById(req.params.id);
  if (!puja) throw notFound('Puja not found.');
  const pujaId = puja._id.toString();
  const pujaSlug = puja.slug;
  const pujaName = puja.name;
  safeDeleteUpload(puja.image);
  await puja.deleteOne();
  scheduleBackgroundSync(`puja:delete:${pujaId}`, () => deleteKnowledgeDocument('PUJA', pujaId));
  emitContentChange({
    entityType: 'PUJA',
    entityId: pujaId,
    eventType: 'DELETED',
    affectedPath: `/pujas/${pujaSlug}`,
    summary: `Puja deleted: ${pujaName}`,
    adminId: req.auth?.id || null,
  });
  res.json({ success: true, message: 'Puja removed from catalog.' });
});
