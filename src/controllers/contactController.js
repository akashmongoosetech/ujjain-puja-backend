import { ContactEnquiry } from '../models/ContactEnquiry.js';
import { Notification } from '../models/Notification.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const submitContactEnquiry = asyncHandler(async (req, res) => {
  const enquiry = await ContactEnquiry.create({
    name: req.body.name,
    email: req.body.email,
    phone: req.body.phone,
    subject: req.body.subject,
    message: req.body.message,
  });

  await Notification.create({
    recipientRole: 'ADMIN',
    recipientId: 'ALL_ADMINS',
    title: 'New Contact Enquiry',
    message: `${enquiry.name} submitted an enquiry: ${enquiry.subject}`,
  });

  res.status(201).json({ success: true, data: enquiry.toJSON() });
});

export const listEnquiriesAdmin = asyncHandler(async (_req, res) => {
  const enquiries = await ContactEnquiry.find().sort({ createdAt: -1 });
  res.json({ success: true, data: enquiries.map((e) => e.toJSON()) });
});
