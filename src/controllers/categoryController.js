import { Category } from '../models/Category.js';
import { Puja } from '../models/Puja.js';
import { buildPublicUploadPath, safeDeleteUpload } from '../middleware/upload.js';
import { badRequest, conflict, notFound } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { isValidSlug, slugifyText } from '../utils/slug.js';
import {
  deleteKnowledgeDocument,
  runIncrementalFullSync,
  scheduleBackgroundSync,
  syncCategoryById,
} from '../services/rag/knowledgeSyncService.js';
import { emitContentChange } from '../services/seoAutomationService.js';

export const listCategories = asyncHandler(async (req, res) => {
  const { includeInactive } = req.query;
  const filter = { isActive: true };
  if (includeInactive === 'true') delete filter.isActive;

  const categories = await Category.find(filter).sort({ name: 1 });
  const counts = await Puja.aggregate([
    { $group: { _id: '$categoryId', count: { $sum: 1 } } },
  ]);
  const countMap = new Map(counts.map((c) => [c._id.toString(), c.count]));

  res.json({
    success: true,
    data: categories.map((c) => ({
      ...c.toJSON(),
      pujaCount: countMap.get(c._id.toString()) || 0,
    })),
  });
});

export const getCategoryBySlug = asyncHandler(async (req, res) => {
  const category = await Category.findOne({ slug: req.params.slug });
  if (!category) throw notFound('Category not found.');
  const pujas = await Puja.find({ categoryId: category._id, isActive: true }).sort({ popularity: -1 });
  res.json({
    success: true,
    data: {
      category: category.toJSON(),
      pujas: pujas.map((p) => p.toJSON()),
    },
  });
});

export const createCategory = asyncHandler(async (req, res) => {
  const name = String(req.body.name || '').trim();
  const slug = slugifyText(req.body.slug || name);
  if (!isValidSlug(slug)) throw badRequest('Slug must use lowercase letters, numbers, and hyphens only.');

  const existing = await Category.findOne({ $or: [{ slug }, { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }] });
  if (existing) throw conflict('A category with this name or slug already exists.');

  const image = req.file ? buildPublicUploadPath('categories', req.file.filename) : String(req.body.image || '');

  const category = await Category.create({
    name,
    slug,
    sanskritName: String(req.body.sanskritName || name).trim(),
    shortDescription: String(req.body.shortDescription || '').trim(),
    overview: String(req.body.overview || req.body.shortDescription || '').trim(),
    keyDeities: String(req.body.keyDeities || 'Lord Mahakaleshwar').trim(),
    iconKey: String(req.body.iconKey || 'flame').trim(),
    image,
    imageAlt: `${name} rituals in Ujjain`,
  });

  scheduleBackgroundSync(`category:create:${category._id}`, () => syncCategoryById(category._id));
  emitContentChange({
    entityType: 'CATEGORY',
    entityId: String(category._id),
    eventType: 'CREATED',
    affectedPath: `/puja-categories/${category.slug}`,
    summary: `Category created: ${category.name}`,
    adminId: req.auth?.id || null,
  });
  res.status(201).json({ success: true, data: category.toJSON() });
});

export const updateCategory = asyncHandler(async (req, res) => {
  const category = await Category.findById(req.params.id);
  if (!category) throw notFound('Category not found.');

  const prevSlug = category.slug;

  if (req.body.name !== undefined) {
    const cleanName = String(req.body.name).trim();
    const dup = await Category.findOne({
      _id: { $ne: category._id },
      name: new RegExp(`^${cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
    });
    if (dup) throw conflict('Another category already uses this name.');
    category.name = cleanName;
  }

  if (req.body.slug !== undefined) {
    const nextSlug = slugifyText(req.body.slug);
    if (!isValidSlug(nextSlug)) throw badRequest('Slug must use lowercase letters, numbers, and hyphens only.');
    const dup = await Category.findOne({ _id: { $ne: category._id }, slug: nextSlug });
    if (dup) throw conflict('Another category already uses this slug.');
    category.slug = nextSlug;
  }

  if (req.body.sanskritName !== undefined) category.sanskritName = String(req.body.sanskritName).trim();
  if (req.body.shortDescription !== undefined) {
    category.shortDescription = String(req.body.shortDescription).trim();
    category.overview = String(req.body.overview || req.body.shortDescription).trim();
  }
  if (req.body.keyDeities !== undefined) category.keyDeities = String(req.body.keyDeities).trim();
  if (req.body.iconKey !== undefined) category.iconKey = String(req.body.iconKey).trim();
  if (req.body.imageAlt !== undefined) category.imageAlt = String(req.body.imageAlt).trim();
  if (req.body.image !== undefined && !req.file) category.image = String(req.body.image).trim();
  if (req.file) {
    const prev = category.image;
    category.image = buildPublicUploadPath('categories', req.file.filename);
    safeDeleteUpload(prev);
  }

  await category.save();

  // Keep denormalized category slug synced on associated pujas
  if (prevSlug !== category.slug) {
    await Puja.updateMany({ categoryId: category._id }, { $set: { category: category.slug } });
    scheduleBackgroundSync(`category:slug-rename:${category._id}`, () => runIncrementalFullSync());
  } else {
    scheduleBackgroundSync(`category:update:${category._id}`, () => syncCategoryById(category._id));
  }

  emitContentChange({
    entityType: 'CATEGORY',
    entityId: String(category._id),
    eventType: prevSlug !== category.slug ? 'SLUG_CHANGED' : 'UPDATED',
    affectedPath: `/puja-categories/${category.slug}`,
    summary: `Category updated: ${category.name}`,
    adminId: req.auth?.id || null,
  });

  res.json({ success: true, data: category.toJSON() });
});

export const deleteCategory = asyncHandler(async (req, res) => {
  const category = await Category.findById(req.params.id);
  if (!category) throw notFound('Category not found.');

  const associatedCount = await Puja.countDocuments({ categoryId: category._id });
  const reassignToCategoryId = req.body?.reassignToCategoryId || req.query?.reassignToCategoryId;

  if (associatedCount > 0) {
    if (!reassignToCategoryId) {
      throw conflict(
        `This category has ${associatedCount} associated puja(s). Provide reassignToCategoryId to delete safely.`,
        'CATEGORY_HAS_PUJAS'
      );
    }
    if (String(reassignToCategoryId) === category._id.toString()) {
      throw badRequest('Reassignment target must be a different category.');
    }
    const target = await Category.findById(reassignToCategoryId);
    if (!target) throw notFound('Target reassignment category not found.');

    await Puja.updateMany(
      { categoryId: category._id },
      { $set: { categoryId: target._id, category: target.slug } }
    );
  }

  const catId = category._id.toString();
  safeDeleteUpload(category.image);
  await category.deleteOne();
  if (associatedCount > 0) {
    scheduleBackgroundSync(`category:delete-reassign:${catId}`, () => runIncrementalFullSync());
  } else {
    scheduleBackgroundSync(`category:delete:${catId}`, () => deleteKnowledgeDocument('CATEGORY', catId));
  }

  emitContentChange({
    entityType: 'CATEGORY',
    entityId: catId,
    eventType: 'DELETED',
    affectedPath: `/puja-categories/${category.slug}`,
    summary: `Category deleted: ${category.name}`,
    adminId: req.auth?.id || null,
  });

  res.json({
    success: true,
    message: associatedCount > 0
      ? `Category deleted and ${associatedCount} puja(s) reassigned safely.`
      : 'Category deleted successfully.',
  });
});
