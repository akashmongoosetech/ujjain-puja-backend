import mongoose from 'mongoose';
import { GalleryCategory } from '../models/GalleryCategory.js';
import { GalleryItem } from '../models/GalleryItem.js';
import { badRequest, conflict, notFound } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { sanitizePlainText } from '../utils/htmlSanitizer.js';
import { isValidSlug, slugifyText } from '../utils/slug.js';
import {
  parseVideoUrl,
  validateImageUrl,
  validateOptionalThumbnailUrl,
} from '../utils/mediaUrl.js';
import { emitContentChange } from '../services/seoAutomationService.js';

function escapeRegex(value = '') {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parsePagination(query, defaultLimit = 12, maxLimit = 100) {
  const page = Math.max(1, Number.parseInt(String(query.page || '1'), 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, Number.parseInt(String(query.limit || String(defaultLimit)), 10) || defaultLimit));
  return { page, limit, skip: (page - 1) * limit };
}

function prepareGalleryMediaFields(body) {
  const mediaType = String(body.mediaType || '').toUpperCase();
  if (mediaType !== 'IMAGE' && mediaType !== 'VIDEO') {
    throw badRequest('Media type must be IMAGE or VIDEO.');
  }

  const title = sanitizePlainText(body.title ?? '', 180);
  if (!title) {
    throw badRequest('Title is required.');
  }

  const description = sanitizePlainText(body.description ?? '', 1200);
  const altText = sanitizePlainText(body.altText ?? '', 260) || title;
  const rawUrl = String(body.url ?? '').trim();

  if (mediaType === 'IMAGE') {
    const imgCheck = validateImageUrl(rawUrl);
    if (!imgCheck.valid) {
      throw badRequest(imgCheck.reason, 'INVALID_MEDIA_URL');
    }
    return {
      mediaType,
      title,
      url: imgCheck.url,
      description,
      altText,
      thumbnailUrl: '',
      videoProvider: null,
      embedUrl: '',
    };
  }

  // VIDEO
  const videoCheck = parseVideoUrl(rawUrl);
  if (!videoCheck.supported) {
    throw badRequest(videoCheck.reason, 'INVALID_VIDEO_URL');
  }

  const thumbCheck = validateOptionalThumbnailUrl(body.thumbnailUrl ?? '');
  if (!thumbCheck.valid) {
    throw badRequest(`Video Thumbnail URL invalid: ${thumbCheck.reason}`, 'INVALID_THUMBNAIL_URL');
  }

  return {
    mediaType,
    title,
    url: videoCheck.normalizedUrl || rawUrl,
    description,
    altText,
    thumbnailUrl: thumbCheck.url || videoCheck.autoThumbnailUrl || '',
    videoProvider: videoCheck.provider,
    embedUrl: videoCheck.embedUrl,
  };
}

// ---------------------------------------------------------------------------
// PUBLIC GALLERY APIS (Strictly Active Items & Active Categories Only)
// ---------------------------------------------------------------------------

export const listPublicGalleryCategories = asyncHandler(async (_req, res) => {
  const categories = await GalleryCategory.find({ isActive: true }).sort({ displayOrder: 1, name: 1 });
  const activeIds = categories.map((c) => c._id);

  const countsAgg = await GalleryItem.aggregate([
    { $match: { isActive: true, category: { $in: activeIds } } },
    { $group: { _id: '$category', count: { $sum: 1 } } },
  ]);
  const countsMap = new Map(countsAgg.map((r) => [String(r._id), r.count]));

  res.json({
    success: true,
    data: categories.map((c) => ({
      ...c.toJSON(),
      itemCount: countsMap.get(c._id.toString()) || 0,
    })),
  });
});

export const listPublicGallery = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query, 12, 60);

  // Ensure only items inside ACTIVE categories appear publicly
  const activeCategories = await GalleryCategory.find({ isActive: true }).select('_id slug');
  const activeCategoryIds = activeCategories.map((c) => c._id);

  const filter = {
    isActive: true,
    category: { $in: activeCategoryIds },
  };

  const mediaType = String(req.query.mediaType || '').toUpperCase();
  if (mediaType === 'IMAGE' || mediaType === 'VIDEO') {
    filter.mediaType = mediaType;
  }

  if (req.query.featured === 'true') {
    filter.isFeatured = true;
  }

  const categoryParam = String(req.query.category || '').trim();
  if (categoryParam && categoryParam.toLowerCase() !== 'all') {
    if (mongoose.isValidObjectId(categoryParam)) {
      const allowed = activeCategoryIds.some((id) => id.toString() === categoryParam);
      filter.category = allowed ? new mongoose.Types.ObjectId(categoryParam) : new mongoose.Types.ObjectId('000000000000000000000000');
    } else {
      const matched = activeCategories.find((c) => c.slug === categoryParam.toLowerCase());
      filter.category = matched ? matched._id : new mongoose.Types.ObjectId('000000000000000000000000');
    }
  }

  const search = String(req.query.search || '').trim();
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ title: rx }, { description: rx }];
  }

  const [items, total] = await Promise.all([
    GalleryItem.find(filter)
      .populate('category', 'name slug isActive')
      .sort({ displayOrder: 1, createdAt: -1 })
      .skip(skip)
      .limit(limit),
    GalleryItem.countDocuments(filter),
  ]);

  res.json({
    success: true,
    data: items.map((item) => item.toJSON()),
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  });
});

export const listPublicGalleryFeatured = asyncHandler(async (req, res) => {
  const limit = Math.min(20, Math.max(1, Number.parseInt(String(req.query.limit || '6'), 10) || 6));
  const activeCategories = await GalleryCategory.find({ isActive: true }).select('_id');
  const items = await GalleryItem.find({
    isActive: true,
    isFeatured: true,
    category: { $in: activeCategories.map((c) => c._id) },
  })
    .populate('category', 'name slug isActive')
    .sort({ displayOrder: 1, createdAt: -1 })
    .limit(limit);

  res.json({
    success: true,
    data: items.map((item) => item.toJSON()),
  });
});

export const getPublicGalleryItemById = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw badRequest('Invalid gallery ID.');
  }

  const item = await GalleryItem.findOne({ _id: id, isActive: true }).populate(
    'category',
    'name slug isActive'
  );
  if (!item || !item.category || !item.category.isActive) {
    throw notFound('Gallery item not found.');
  }

  res.json({ success: true, data: item.toJSON() });
});

// ---------------------------------------------------------------------------
// ADMIN GALLERY CATEGORY APIS
// ---------------------------------------------------------------------------

export const listAdminGalleryCategories = asyncHandler(async (_req, res) => {
  const [categories, countsAgg] = await Promise.all([
    GalleryCategory.find().sort({ displayOrder: 1, name: 1 }),
    GalleryItem.aggregate([
      { $group: { _id: '$category', count: { $sum: 1 } } },
    ]),
  ]);

  const countsMap = new Map(countsAgg.map((r) => [String(r._id), r.count]));
  res.json({
    success: true,
    data: categories.map((c) => ({
      ...c.toJSON(),
      itemCount: countsMap.get(c._id.toString()) || 0,
    })),
  });
});

export const getAdminGalleryCategoryById = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const cat = await GalleryCategory.findById(id);
  if (!cat) throw notFound('Gallery category not found.');
  const itemCount = await GalleryItem.countDocuments({ category: cat._id });
  res.json({
    success: true,
    data: { ...cat.toJSON(), itemCount },
  });
});

export const createGalleryCategory = asyncHandler(async (req, res) => {
  const name = sanitizePlainText(req.body.name ?? '', 100);
  if (!name) throw badRequest('Category name is required.');

  const slug = req.body.slug ? slugifyText(req.body.slug) : slugifyText(name);
  if (!slug || !isValidSlug(slug)) {
    throw badRequest('Please enter a valid slug using lowercase letters, numbers, and hyphens.');
  }

  const existing = await GalleryCategory.findOne({
    $or: [{ name: new RegExp(`^${escapeRegex(name)}$`, 'i') }, { slug }],
  }).select('_id name slug');

  if (existing) {
    throw conflict(
      existing.slug === slug
        ? `A category with slug "${slug}" already exists.`
        : `A category named "${name}" already exists.`
    );
  }

  const created = await GalleryCategory.create({
    name,
    slug,
    description: sanitizePlainText(req.body.description ?? '', 400),
    isActive: req.body.isActive !== undefined ? Boolean(req.body.isActive) : true,
    displayOrder: Number.isFinite(Number(req.body.displayOrder)) ? Math.max(0, Number(req.body.displayOrder)) : 0,
  });

  res.status(201).json({
    success: true,
    message: 'Gallery category created successfully.',
    data: { ...created.toJSON(), itemCount: 0 },
  });
});

export const updateGalleryCategory = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const cat = await GalleryCategory.findById(id);
  if (!cat) throw notFound('Gallery category not found.');

  const name = sanitizePlainText(req.body.name ?? '', 100);
  if (!name) throw badRequest('Category name is required.');

  const slug = req.body.slug ? slugifyText(req.body.slug) : slugifyText(name);
  if (!slug || !isValidSlug(slug)) {
    throw badRequest('Please enter a valid slug.');
  }

  const dup = await GalleryCategory.findOne({
    _id: { $ne: cat._id },
    $or: [{ name: new RegExp(`^${escapeRegex(name)}$`, 'i') }, { slug }],
  }).select('_id slug');

  if (dup) {
    throw conflict(
      dup.slug === slug
        ? `A category with slug "${slug}" already exists.`
        : `A category named "${name}" already exists.`
    );
  }

  cat.name = name;
  cat.slug = slug;
  cat.description = sanitizePlainText(req.body.description ?? '', 400);
  if (req.body.isActive !== undefined) cat.isActive = Boolean(req.body.isActive);
  if (req.body.displayOrder !== undefined) {
    cat.displayOrder = Math.max(0, Number(req.body.displayOrder) || 0);
  }
  await cat.save();

  const itemCount = await GalleryItem.countDocuments({ category: cat._id });
  res.json({
    success: true,
    message: 'Gallery category updated successfully.',
    data: { ...cat.toJSON(), itemCount },
  });
});

export const updateGalleryCategoryStatus = asyncHandler(async (req, res) => {
  const cat = await GalleryCategory.findById(req.params.id);
  if (!cat) throw notFound('Gallery category not found.');
  cat.isActive = Boolean(req.body.isActive);
  await cat.save();
  res.json({
    success: true,
    message: cat.isActive ? 'Category activated.' : 'Category deactivated.',
    data: cat.toJSON(),
  });
});

export const deleteGalleryCategory = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const cat = await GalleryCategory.findById(id);
  if (!cat) throw notFound('Gallery category not found.');

  const itemCount = await GalleryItem.countDocuments({ category: cat._id });
  const reassignTo = String(req.query.reassignTo || req.body?.reassignTo || '').trim();

  if (itemCount > 0) {
    if (!reassignTo) {
      throw conflict(
        `Cannot delete "${cat.name}" because ${itemCount} gallery item(s) belong to it. Please reassign them to another category first.`,
        'CATEGORY_IN_USE'
      );
    }
    if (!mongoose.isValidObjectId(reassignTo) || reassignTo === id) {
      throw badRequest('Please choose a valid different target category for reassignment.');
    }
    const targetCat = await GalleryCategory.findById(reassignTo);
    if (!targetCat) {
      throw notFound('Target reassignment category not found.');
    }
    await GalleryItem.updateMany({ category: cat._id }, { $set: { category: targetCat._id } });
  }

  await cat.deleteOne();
  res.json({
    success: true,
    message: itemCount > 0
      ? `Reassigned ${itemCount} item(s) and deleted "${cat.name}".`
      : `Deleted category "${cat.name}".`,
    data: { deletedCategoryId: id, reassignedCount: itemCount },
  });
});

// ---------------------------------------------------------------------------
// ADMIN GALLERY ITEM APIS
// ---------------------------------------------------------------------------

export const listAdminGallery = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query, 12, 100);
  const filter = {};

  const mediaType = String(req.query.mediaType || '').toUpperCase();
  if (mediaType === 'IMAGE' || mediaType === 'VIDEO') {
    filter.mediaType = mediaType;
  }

  const isActiveParam = String(req.query.isActive || '').toLowerCase();
  if (isActiveParam === 'true') filter.isActive = true;
  if (isActiveParam === 'false') filter.isActive = false;

  const isFeaturedParam = String(req.query.isFeatured || '').toLowerCase();
  if (isFeaturedParam === 'true') filter.isFeatured = true;
  if (isFeaturedParam === 'false') filter.isFeatured = false;

  const categoryParam = String(req.query.category || '').trim();
  if (categoryParam && categoryParam !== 'ALL' && mongoose.isValidObjectId(categoryParam)) {
    filter.category = new mongoose.Types.ObjectId(categoryParam);
  }

  const search = String(req.query.search || '').trim();
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    const matchingCats = await GalleryCategory.find({ name: rx }).select('_id');
    filter.$or = [
      { title: rx },
      { description: rx },
      ...(matchingCats.length > 0 ? [{ category: { $in: matchingCats.map((c) => c._id) } }] : []),
    ];
  }

  const sortParam = String(req.query.sort || 'order');
  const sort =
    sortParam === 'newest'
      ? { createdAt: -1 }
      : sortParam === 'oldest'
        ? { createdAt: 1 }
        : { displayOrder: 1, createdAt: -1 };

  const [items, total, summaryAgg] = await Promise.all([
    GalleryItem.find(filter)
      .populate('category', 'name slug isActive')
      .sort(sort)
      .skip(skip)
      .limit(limit),
    GalleryItem.countDocuments(filter),
    GalleryItem.aggregate([
      {
        $group: {
          _id: null,
          totalItems: { $sum: 1 },
          images: { $sum: { $cond: [{ $eq: ['$mediaType', 'IMAGE'] }, 1, 0] } },
          videos: { $sum: { $cond: [{ $eq: ['$mediaType', 'VIDEO'] }, 1, 0] } },
          active: { $sum: { $cond: ['$isActive', 1, 0] } },
          inactive: { $sum: { $cond: ['$isActive', 0, 1] } },
          featured: { $sum: { $cond: ['$isFeatured', 1, 0] } },
        },
      },
    ]),
  ]);

  res.json({
    success: true,
    data: items.map((item) => item.toJSON()),
    meta: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      summary: summaryAgg[0] || {
        totalItems: 0,
        images: 0,
        videos: 0,
        active: 0,
        inactive: 0,
        featured: 0,
      },
    },
  });
});

export const getAdminGalleryById = asyncHandler(async (req, res) => {
  const item = await GalleryItem.findById(req.params.id).populate(
    'category',
    'name slug isActive'
  );
  if (!item) throw notFound('Gallery item not found.');
  res.json({ success: true, data: item.toJSON() });
});

export const createGalleryItem = asyncHandler(async (req, res) => {
  const categoryDoc = await GalleryCategory.findById(req.body.category);
  if (!categoryDoc) {
    throw badRequest('Selected gallery category does not exist.');
  }

  const mediaFields = prepareGalleryMediaFields(req.body);
  const created = await GalleryItem.create({
    ...mediaFields,
    category: categoryDoc._id,
    isActive: req.body.isActive !== undefined ? Boolean(req.body.isActive) : true,
    isFeatured: Boolean(req.body.isFeatured),
    displayOrder: Number.isFinite(Number(req.body.displayOrder)) ? Math.max(0, Number(req.body.displayOrder)) : 0,
    createdBy: req.auth.id,
    updatedBy: req.auth.id,
  });

  await created.populate('category', 'name slug isActive');
  emitContentChange({
    entityType: 'GALLERY',
    entityId: String(created._id),
    eventType: 'CREATED',
    affectedPath: '/gallery',
    summary: `Gallery ${mediaFields.mediaType.toLowerCase()} added.`,
    adminId: req.auth?.id || null,
  });
  res.status(201).json({
    success: true,
    message: `${mediaFields.mediaType === 'IMAGE' ? 'Image' : 'Video'} added to gallery.`,
    data: created.toJSON(),
  });
});

export const updateGalleryItem = asyncHandler(async (req, res) => {
  const item = await GalleryItem.findById(req.params.id);
  if (!item) throw notFound('Gallery item not found.');

  const categoryDoc = await GalleryCategory.findById(req.body.category);
  if (!categoryDoc) {
    throw badRequest('Selected gallery category does not exist.');
  }

  const mediaFields = prepareGalleryMediaFields(req.body);
  Object.assign(item, {
    ...mediaFields,
    category: categoryDoc._id,
    isActive: req.body.isActive !== undefined ? Boolean(req.body.isActive) : item.isActive,
    isFeatured: req.body.isFeatured !== undefined ? Boolean(req.body.isFeatured) : item.isFeatured,
    displayOrder: req.body.displayOrder !== undefined ? Math.max(0, Number(req.body.displayOrder) || 0) : item.displayOrder,
    updatedBy: req.auth.id,
  });

  await item.save();
  await item.populate('category', 'name slug isActive');

  emitContentChange({
    entityType: 'GALLERY',
    entityId: String(item._id),
    eventType: 'UPDATED',
    affectedPath: '/gallery',
    summary: 'Gallery item updated.',
    adminId: req.auth?.id || null,
  });

  res.json({
    success: true,
    message: 'Gallery item updated successfully.',
    data: item.toJSON(),
  });
});

export const updateGalleryItemStatus = asyncHandler(async (req, res) => {
  const item = await GalleryItem.findById(req.params.id);
  if (!item) throw notFound('Gallery item not found.');
  item.isActive = Boolean(req.body.isActive);
  item.updatedBy = req.auth.id;
  await item.save();
  await item.populate('category', 'name slug isActive');

  emitContentChange({
    entityType: 'GALLERY',
    entityId: String(item._id),
    eventType: item.isActive ? 'PUBLISHED' : 'UNPUBLISHED',
    affectedPath: '/gallery',
    summary: `Gallery item ${item.isActive ? 'activated' : 'deactivated'}.`,
    adminId: req.auth?.id || null,
  });

  res.json({
    success: true,
    message: item.isActive ? 'Gallery item activated.' : 'Gallery item deactivated.',
    data: item.toJSON(),
  });
});

export const updateGalleryItemFeatured = asyncHandler(async (req, res) => {
  const item = await GalleryItem.findById(req.params.id);
  if (!item) throw notFound('Gallery item not found.');
  item.isFeatured = Boolean(req.body.isFeatured);
  item.updatedBy = req.auth.id;
  await item.save();
  await item.populate('category', 'name slug isActive');

  res.json({
    success: true,
    message: item.isFeatured ? 'Marked as featured.' : 'Removed from featured.',
    data: item.toJSON(),
  });
});

export const updateGalleryItemOrder = asyncHandler(async (req, res) => {
  const item = await GalleryItem.findById(req.params.id);
  if (!item) throw notFound('Gallery item not found.');
  item.displayOrder = Math.max(0, Number(req.body.displayOrder) || 0);
  item.updatedBy = req.auth.id;
  await item.save();
  await item.populate('category', 'name slug isActive');

  res.json({
    success: true,
    message: 'Display order updated.',
    data: item.toJSON(),
  });
});

export const deleteGalleryItem = asyncHandler(async (req, res) => {
  const item = await GalleryItem.findByIdAndDelete(req.params.id);
  if (!item) throw notFound('Gallery item not found.');
  emitContentChange({
    entityType: 'GALLERY',
    entityId: String(req.params.id),
    eventType: 'DELETED',
    affectedPath: '/gallery',
    summary: 'Gallery item deleted.',
    adminId: req.auth?.id || null,
  });
  res.json({
    success: true,
    message: 'Gallery item deleted permanently.',
    data: { deletedItemId: req.params.id },
  });
});
