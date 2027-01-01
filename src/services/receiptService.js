import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { env } from '../config/env.js';
import { badRequest, notFound, serviceUnavailable } from '../utils/ApiError.js';
import { nextSequence } from '../models/Counter.js';
import { Donation } from '../models/Donation.js';

// This package is ESM ("type": "module"), so a bare `require` is undefined.
// Load the CJS pdfkit build through createRequire instead of failing silently.
const requireCjs = createRequire(import.meta.url);
let PDFKit;
try {
  PDFKit = requireCjs('pdfkit');
} catch {
  PDFKit = null;
}

/** Atomically claim the next donation receipt sequence number (race-free). */
export async function nextReceiptSequence() {
  return nextSequence('donationReceipt');
}

// Bundled OFL fonts covering Latin + Devanagari + ₹ (U+20B9). PDFKit's
// built-in Helvetica is WinAnsi-only and mangles every codepoint above U+00FF.
const FONT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'fonts');
const FONT_REGULAR_PATH = path.join(FONT_DIR, 'NotoSansDevanagari-Regular.ttf');
const FONT_BOLD_PATH = path.join(FONT_DIR, 'NotoSansDevanagari-Bold.ttf');
const FONT_FAMILY = 'ReceiptFont';
const FONT_FAMILY_BOLD = 'ReceiptFont-Bold';
const FONTS_AVAILABLE = fs.existsSync(FONT_REGULAR_PATH) && fs.existsSync(FONT_BOLD_PATH);

function formatINR(amount) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(Number(amount) || 0);
}

function formatPaymentStatus(status) {
  switch (String(status || '').toUpperCase()) {
    case 'SUCCESS':
      return 'SUCCESS / PAID';
    case 'USER_DROPPED':
      return 'USER DROPPED';
    default:
      return String(status || '').replace(/_/g, ' ');
  }
}

function cleanText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

const RECEIPT_DIR = path.resolve(process.cwd(), env.uploadDir, 'receipts');

function ensureReceiptDir() {
  if (!fs.existsSync(RECEIPT_DIR)) {
    fs.mkdirSync(RECEIPT_DIR, { recursive: true });
  }
}

export function isReceiptServiceAvailable() {
  return Boolean(PDFKit) && FONTS_AVAILABLE;
}

export function generateReceiptAccessToken() {
  return crypto.randomBytes(32).toString('hex');
}

// Receipt token expiry: 90 days (HIGH-002)
export const RECEIPT_TOKEN_EXPIRY_DAYS = 90;

export function getReceiptTokenExpiryDate() {
  const date = new Date();
  date.setDate(date.getDate() + RECEIPT_TOKEN_EXPIRY_DAYS);
  return date;
}

export function isReceiptTokenExpired(tokenIssuedAt) {
  if (!tokenIssuedAt) return true;
  const issued = new Date(tokenIssuedAt);
  const now = new Date();
  const expiry = new Date(issued);
  expiry.setDate(expiry.getDate() + RECEIPT_TOKEN_EXPIRY_DAYS);
  return now > expiry;
}

export function hashReceiptToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateReceiptNumber({ year, sequence }) {
  const prefix = env.donationReceiptPrefix || 'UJP-DON';
  const yr = env.donationReceiptYear !== 'false' ? new Date().getFullYear() : '';
  const seq = String(sequence || 0).padStart(6, '0');
  const parts = [prefix];
  if (yr) parts.push(yr);
  parts.push(seq);
  return parts.join('-');
}

export async function generateDonationReceiptBuffer(donation) {
  if (!PDFKit || !FONTS_AVAILABLE) {
    throw serviceUnavailable('Receipt generation is not available: pdfkit or bundled receipt fonts are missing.');
  }

  ensureReceiptDir();

  const doc = new PDFKit({ size: 'A4', margin: 50 });
  const chunks = [];
  doc.on('data', (chunk) => chunks.push(chunk));

  // Embedded Unicode fonts (Latin + Devanagari + ₹). PDFKit subsets and
  // shapes via fontkit automatically, and writes a ToUnicode CMap, so both
  // rendering and text extraction stay correct.
  doc.registerFont(FONT_FAMILY, FONT_REGULAR_PATH);
  doc.registerFont(FONT_FAMILY_BOLD, FONT_BOLD_PATH);

  const brandColor = '#701F27';

  // Header band
  doc.rect(0, 0, doc.page.width, 90).fill(brandColor);
  doc.fillColor('#FFFFFF').fontSize(22).font(FONT_FAMILY_BOLD).text('UJJAYINI PUJA', 50, 30);
  doc.fillColor('#D4A64A').fontSize(10).font(FONT_FAMILY).text('Spiritual Services · Ujjain, Madhya Pradesh, India', 50, 62);

  // Receipt title
  doc.fillColor(brandColor).fontSize(16).font(FONT_FAMILY_BOLD).text('Donation Receipt', 50, 115);
  doc.fillColor('#665045').fontSize(10).font(FONT_FAMILY).text('Official donation acknowledgement', 50, 135);

  // Receipt details grid — every value comes from the donation record;
  // rows are rendered only when a real value exists (never placeholders).
  const nameEnglish = cleanText(donation.categorySnapshot?.nameEnglish);
  const nameHindi = cleanText(donation.categorySnapshot?.nameHindi);
  const categoryLabel = nameEnglish && nameHindi && nameHindi !== nameEnglish
    ? `${nameEnglish} (${nameHindi})`
    : nameEnglish || nameHindi;
  const paymentDate = donation.paymentCompletedAt
    ? new Date(donation.paymentCompletedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    : '';

  const rows = [
    ['Receipt Number:', cleanText(donation.receiptNumber)],
    ['Donation Reference:', cleanText(donation.donationReference)],
    ['Donor Name:', cleanText(`${donation.donor?.firstName || ''} ${donation.donor?.lastName || ''}`)],
    ['Email:', cleanText(donation.donor?.email)],
    ['Mobile:', cleanText(donation.donor?.mobile)],
    ['Donation Category:', categoryLabel],
    ['Amount:', formatINR(donation.amount)],
    ['Payment Status:', donation.paymentStatus ? formatPaymentStatus(donation.paymentStatus) : ''],
    ['Payment Date:', paymentDate],
    ['Cashfree Order ID:', cleanText(donation.cashfreeOrderId)],
    ['Transaction ID:', cleanText(donation.cashfreePaymentId)],
    ['Donor Message:', cleanText(donation.message)],
  ].filter(([, value]) => value !== '');

  const VALUE_X = 190;
  const VALUE_WIDTH = 355;
  let y = 155;

  function labelValue(label, value, yPos, { highlight = false } = {}) {
    doc.fontSize(9).font(FONT_FAMILY_BOLD).fillColor('#665045').text(label, 50, yPos, { width: 140, align: 'left' });
    doc.fontSize(highlight ? 12 : 9).font(highlight ? FONT_FAMILY_BOLD : FONT_FAMILY)
      .fillColor(highlight ? brandColor : '#35251D')
      .text(value, VALUE_X, yPos, { width: VALUE_WIDTH, align: 'left' });
    const height = doc.font(FONT_FAMILY).fontSize(highlight ? 12 : 9).heightOfString(value, { width: VALUE_WIDTH });
    return yPos + Math.max(20, height + 6);
  }

  for (const [label, value] of rows) {
    y = labelValue(label, value, y, { highlight: label === 'Amount:' });
  }

  y += 10;

  // Thank you section
  doc.fillColor(brandColor).fontSize(12).font(FONT_FAMILY_BOLD).text('Thank You for Your Generous Contribution.', 50, y);
  y += 22;
  doc.fillColor('#35251D').fontSize(11).font(FONT_FAMILY).text('आपके सहयोग एवं दान के लिए हृदय से धन्यवाद।', 50, y);

  y += 42;

  // Footer (acknowledgement disclaimer + sign-off), sized to wrapped text.
  const disclaimer = 'This receipt is an acknowledgement of your donation. It does not constitute a tax exemption certificate unless the organization has the required legal registration and authorization.';
  doc.fillColor('#665045').fontSize(8).font(FONT_FAMILY).text(disclaimer, 50, y, { width: 495, align: 'left' });
  y += doc.font(FONT_FAMILY).fontSize(8).heightOfString(disclaimer, { width: 495 }) + 12;

  doc.fillColor('#665045').fontSize(8).font(FONT_FAMILY).text(
    'Jai Shri Mahakal · Generated by Ujjain Puja',
    50, y, { width: 495, align: 'left' }
  );

  doc.end();

  return new Promise((resolve, reject) => {
    let bufferComplete = false;
    doc.on('end', () => {
      if (!bufferComplete) {
        bufferComplete = true;
        resolve(Buffer.concat(chunks));
      }
    });
    doc.on('error', reject);
  });
}

export async function saveReceiptPDF(buffer, receiptNumber) {
  ensureReceiptDir();
  const safeReceiptNumber = String(receiptNumber).replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `${safeReceiptNumber}.pdf`;
  const filePath = path.join(RECEIPT_DIR, fileName);
  fs.writeFileSync(filePath, buffer);
  return {
    filePath,
    fileName,
    publicUrl: `/${env.uploadDir}/receipts/${fileName}`,
  };
}

export function getReceiptFilePath(receiptNumber) {
  const safeReceiptNumber = String(receiptNumber).replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(RECEIPT_DIR, `${safeReceiptNumber}.pdf`);
}

export function receiptFileExists(receiptNumber) {
  const filePath = getReceiptFilePath(receiptNumber);
  return fs.existsSync(filePath);
}
