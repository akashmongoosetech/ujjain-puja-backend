import { Donation } from '../models/Donation.js';
import { DonationCategory } from '../models/DonationCategory.js';
import { badRequest, notFound, conflict } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { slugifyText } from '../utils/slug.js';

function sanitizeSuggestedAmounts(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const amounts = [];
  for (const entry of value) {
    const num = Number(entry);
    if (Number.isFinite(num) && num > 0 && !seen.has(num)) {
      seen.add(num);
      amounts.push(num);
    }
  }
  return amounts;
}

function trimOrEmpty(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export const listDonationCategoriesAdmin = asyncHandler(async (_req, res) => {
  const { includeInactive } = _req.query;
  const filter = includeInactive === 'true' ? {} : { isActive: true };
  const categories = await DonationCategory.find(filter).sort({ displayOrder: 1, createdAt: 1 }).lean();
  // .lean() bypasses the toJSON transform that adds `id`; add it explicitly.
  res.json({ success: true, data: categories.map((c) => ({ ...c, id: c._id.toString() })) });
});

export const getDonationCategoryAdmin = asyncHandler(async (req, res) => {
  const category = await DonationCategory.findById(req.params.id);
  if (!category) throw notFound('Donation category not found.');
  res.json({ success: true, data: category.toJSON() });
});

export const createDonationCategory = asyncHandler(async (req, res) => {
  const { nameHindi, nameEnglish, slug, descriptionHindi, descriptionEnglish, image, purpose, suggestedAmounts, isActive, displayOrder } = req.body;

  const resolvedSlug = trimOrEmpty(slug) || slugifyText(trimOrEmpty(nameEnglish));
  const duplicateFilter = [{ slug: resolvedSlug }];
  if (trimOrEmpty(nameEnglish)) duplicateFilter.push({ nameEnglish: trimOrEmpty(nameEnglish) });
  const existing = await DonationCategory.findOne({ $or: duplicateFilter });
  if (existing) throw conflict('A category with this slug or English name already exists.');

  const category = await DonationCategory.create({
    nameHindi: trimOrEmpty(nameHindi),
    nameEnglish: trimOrEmpty(nameEnglish),
    slug: resolvedSlug,
    descriptionHindi: trimOrEmpty(descriptionHindi),
    descriptionEnglish: trimOrEmpty(descriptionEnglish),
    image: typeof image === 'string' ? image.trim() : '',
    purpose: trimOrEmpty(purpose),
    suggestedAmounts: sanitizeSuggestedAmounts(suggestedAmounts),
    isActive: isActive !== false && isActive !== 'false',
    displayOrder: Number(displayOrder) || 0,
  });

  res.status(201).json({ success: true, data: category.toJSON() });
});

export const updateDonationCategory = asyncHandler(async (req, res) => {
  const category = await DonationCategory.findById(req.params.id);
  if (!category) throw notFound('Donation category not found.');

  const { nameHindi, nameEnglish, slug, descriptionHindi, descriptionEnglish, image, purpose, suggestedAmounts, isActive, displayOrder } = req.body;

  if (slug && slug !== category.slug) {
    const existing = await DonationCategory.findOne({ slug });
    if (existing) throw conflict('A category with this slug already exists.');
  }

  if (nameEnglish !== undefined && trimOrEmpty(nameEnglish) !== category.nameEnglish) {
    const existing = await DonationCategory.findOne({ nameEnglish: trimOrEmpty(nameEnglish), _id: { $ne: category._id } });
    if (existing) throw conflict('A category with this English name already exists.');
  }

  if (nameHindi !== undefined) category.nameHindi = trimOrEmpty(nameHindi);
  if (nameEnglish !== undefined) category.nameEnglish = trimOrEmpty(nameEnglish);
  if (slug !== undefined && trimOrEmpty(slug)) category.slug = trimOrEmpty(slug);
  if (descriptionHindi !== undefined) category.descriptionHindi = trimOrEmpty(descriptionHindi);
  if (descriptionEnglish !== undefined) category.descriptionEnglish = trimOrEmpty(descriptionEnglish);
  if (image !== undefined) category.image = typeof image === 'string' ? image.trim() : '';
  if (purpose !== undefined) category.purpose = trimOrEmpty(purpose);
  if (suggestedAmounts !== undefined) category.suggestedAmounts = sanitizeSuggestedAmounts(suggestedAmounts);
  if (isActive !== undefined) category.isActive = isActive === true || isActive === 'true';
  if (displayOrder !== undefined) category.displayOrder = Number(displayOrder) || 0;

  await category.save();
  res.json({ success: true, data: category.toJSON() });
});

export const updateDonationCategoryStatus = asyncHandler(async (req, res) => {
  const category = await DonationCategory.findById(req.params.id);
  if (!category) throw notFound('Donation category not found.');

  const { isActive } = req.body;
  category.isActive = isActive === true || isActive === 'true';
  await category.save();

  res.json({ success: true, data: category.toJSON() });
});

export const deleteDonationCategory = asyncHandler(async (req, res) => {
  const category = await DonationCategory.findById(req.params.id);
  if (!category) throw notFound('Donation category not found.');

  const donationCount = await Donation.countDocuments({ category: category._id });
  if (donationCount > 0) {
    throw badRequest('Cannot delete category referenced by existing donations. Deactivate it instead.', 'CATEGORY_REFERENCED');
  }

  await DonationCategory.findByIdAndDelete(category._id);
  res.json({ success: true, message: 'Category deleted.' });
});
