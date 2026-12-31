import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import multer from 'multer';
import { env } from '../config/env.js';
import { badRequest } from '../utils/ApiError.js';

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const EXT_BY_MIME = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const UPLOAD_ROOT = path.resolve(process.cwd(), env.uploadDir);

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

export function createImageUploader(subfolder = 'general') {
  const safeFolder = String(subfolder).replace(/[^a-z0-9_-]/gi, '');
  const destDir = path.join(UPLOAD_ROOT, safeFolder);

  const storage = multer.diskStorage({
    destination(_req, _file, cb) {
      ensureDir(destDir);
      cb(null, destDir);
    },
    filename(_req, file, cb) {
      const ext = EXT_BY_MIME[file.mimetype.toLowerCase()] || '.jpg';
      const unique = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`;
      cb(null, unique);
    },
  });

  return multer({
    storage,
    limits: { fileSize: env.maxUploadSizeBytes, files: 1 },
    fileFilter(_req, file, cb) {
      if (!ALLOWED_MIME_TYPES.has(file.mimetype.toLowerCase())) {
        return cb(badRequest('Only JPG, JPEG, PNG, and WEBP images are allowed.', 'INVALID_IMAGE_TYPE'));
      }
      cb(null, true);
    },
  });
}

export function buildPublicUploadPath(subfolder, filename) {
  return `/${env.uploadDir}/${subfolder}/${filename}`;
}

export function safeDeleteUpload(relativeUrl) {
  if (!relativeUrl || !relativeUrl.startsWith(`/${env.uploadDir}/`)) return;
  try {
    const resolved = path.resolve(process.cwd(), relativeUrl.replace(/^\/+/, ''));
    if (resolved.startsWith(UPLOAD_ROOT) && fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch {
    // Non-fatal cleanup error
  }
}
