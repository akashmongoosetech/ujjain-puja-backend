import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { connectDatabase, disconnectDatabase } from '../config/db.js';
import { Category } from '../models/Category.js';
import { Puja } from '../models/Puja.js';

/**
 * Idempotent catalogue seed: upserts categories + pujas from
 * seedContentData.json (generated Phase 2 from the frontend static
 * catalogue) by slug. Safe to re-run; admin edits in MongoDB are
 * overwritten for seeded slugs, so run only before go-live migration.
 *
 * Usage: npm run seed:content   (requires MONGODB_URI)
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const data = JSON.parse(fs.readFileSync(path.join(here, 'seedContentData.json'), 'utf8'));

async function main() {
  await connectDatabase();

  const categoryIdBySlug = new Map();
  for (const cat of data.categories) {
    const saved = await Category.findOneAndUpdate(
      { slug: cat.slug },
      { $set: cat },
      { upsert: true, new: true, runValidators: true }
    );
    categoryIdBySlug.set(cat.slug, saved._id);
  }
  console.log(`[SEED-CONTENT] categories upserted: ${categoryIdBySlug.size}`);

  let seeded = 0;
  const skipped = [];
  for (const puja of data.pujas) {
    const categoryId = categoryIdBySlug.get(puja.category);
    if (!categoryId) {
      skipped.push(`${puja.slug} (unknown category ${puja.category})`);
      continue;
    }
    await Puja.findOneAndUpdate(
      { slug: puja.slug },
      { $set: { ...puja, categoryId } },
      { upsert: true, new: true, runValidators: true }
    );
    seeded += 1;
  }
  console.log(`[SEED-CONTENT] pujas upserted: ${seeded}`);
  if (skipped.length) console.log('[SEED-CONTENT] skipped:', skipped.join('; '));

  await disconnectDatabase();
}

main()
  .then(() => process.exit(0))
  .catch(async (err) => {
    console.error('[SEED-CONTENT] failed:', err.message);
    try {
      await disconnectDatabase();
    } catch {
      // ignore shutdown errors after failure
    }
    process.exit(1);
  });
