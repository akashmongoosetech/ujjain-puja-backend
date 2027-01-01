import { Notification } from '../models/Notification.js';
import { KundliRequest } from '../models/KundliRequest.js';
import { Donation } from '../models/Donation.js';
import {
  sendPujaBookingConfirmationEmail,
  sendAdminPujaBookingAlertEmail,
  sendPujaStatusUpdateEmail,
  sendTaxiBookingConfirmationEmail,
  sendAdminTaxiBookingAlertEmail,
  sendTaxiStatusUpdateEmail,
  sendLongDistanceCabBookingConfirmationEmail,
  sendAdminLongDistanceCabBookingAlertEmail,
  sendLongDistanceCabStatusUpdateEmail,
  sendKundliConfirmationEmail,
  sendAdminKundliRequestAlertEmail,
  sendKundliStatusUpdateEmail,
  sendPujaPaymentSuccessEmail,
  sendPujaPaymentFailedEmail,
  sendKundliPaymentSuccessEmail,
  sendKundliPaymentFailedEmail,
  sendDonationSuccessEmail,
  sendDonationFailedEmail,
  sendAdminDonationAlertEmail,
  sendAdminDonationPaymentSuccessEmail,
} from './emailService.js';

let io = null;

/**
 * Set the Socket.IO instance (called from server.js at startup).
 * This avoids global.io dependency for better testability and serverless compatibility.
 */
export function setSocketIO(socketIOInstance) {
  io = socketIOInstance;
}

const ADMIN_EMAIL = process.env.ADMIN_NOTIFICATION_EMAIL || 'admin@ujjayini-pooja.sosapient.in';

function toRoom(role, id) {
  return role === 'ADMIN' ? 'user:ALL_ADMINS' : `user:${id}`;
}

/**
 * Creates a notification, emits it via Socket.IO to the correct room, and
 * optionally sends an email. Persistence is independent of online status.
 */
async function createNotification({
  recipientRole,
  recipientId,
  title,
  message,
  category = 'GENERAL',
  type = 'INFO',
  bookingId = '',
  entityType = '',
  entityId = '',
  metadata = {},
  sendEmailFn = null,
  emailTo = null,
  emailSubject = null,
  emailHtml = null,
  emailText = null,
}) {
  const notification = await Notification.create({
    recipientRole,
    recipientId,
    title,
    message,
    category,
    type,
    bookingId,
    entityType,
    entityId,
    metadata,
    read: false,
  });

  const payload = notification.toJSON();

  // Emit via Socket.IO to the recipient room (real-time delivery)
  if (io) {
    try {
      const room = toRoom(recipientRole, recipientId);
      io.to(room).emit('notification:new', payload);
      // Also emit unread count update
      const unreadCount = await Notification.countDocuments({
        recipientRole,
        recipientId,
        read: false,
      });
      io.to(room).emit('notification:unread-count', { count: unreadCount });
    } catch (err) {
      console.error('[NOTIFICATION] Socket emit failed:', err.message);
    }
  }

  // Send email if a sender function and recipient are provided
  if (sendEmailFn && emailTo) {
    try {
      await sendEmailFn({
        to: emailTo,
        subject: emailSubject,
        html: emailHtml,
        text: emailText,
      });
    } catch (err) {
      // Email failure must not fail the notification flow
      console.error('[NOTIFICATION] Email send failed:', err.message);
    }
  }

  return payload;
}

/**
 * Get unread notification count for a recipient.
 */
async function getUnreadCount(recipientRole, recipientId) {
  return Notification.countDocuments({ recipientRole, recipientId, read: false });
}

/**
 * Mark a notification as read.
 */
async function markRead(notificationId, recipientRole, recipientId) {
  const notification = await Notification.findOneAndUpdate(
    { _id: notificationId, recipientRole, recipientId },
    { $set: { read: true, readAt: new Date() } },
    { new: true }
  );

  if (notification && io) {
    try {
      const room = toRoom(recipientRole, recipientId);
      const unreadCount = await Notification.countDocuments({
        recipientRole,
        recipientId,
        read: false,
      });
      io.to(room).emit('notification:read', { id: notificationId });
      io.to(room).emit('notification:unread-count', { count: unreadCount });
    } catch (err) {
      console.error('[NOTIFICATION] Socket emit failed:', err.message);
    }
  }

  return notification;
}

/**
 * Mark all notifications as read for a recipient.
 */
async function markAllRead(recipientRole, recipientId) {
  await Notification.updateMany(
    { recipientRole, recipientId, read: false },
    { $set: { read: true, readAt: new Date() } }
  );

  if (io) {
    try {
      const room = toRoom(recipientRole, recipientId);
      io.to(room).emit('notification:all-read');
      io.to(room).emit('notification:unread-count', { count: 0 });
    } catch (err) {
      console.error('[NOTIFICATION] Socket emit failed:', err.message);
    }
  }
}

/**
 * Get notifications for a recipient (paginated, newest first).
 */
async function listNotifications(recipientRole, recipientId, page = 1, limit = 50) {
  const skip = (page - 1) * limit;
  const [notifications, total] = await Promise.all([
    Notification.find({ recipientRole, recipientId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Notification.countDocuments({ recipientRole, recipientId }),
  ]);
  return {
    notifications: notifications.map((n) => n.toJSON()),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}

/* ══════════════════════════════════════════════════════════════════════
   EVENT-DRIVEN NOTIFICATION HANDLERS
   ══════════════════════════════════════════════════════════════════════ */

/**
 * New Puja booking: notify admin + user via Socket.IO ONLY.
 * NO emails are sent at booking creation time. Payment-aware confirmation
 * emails are sent later in onPaymentVerified / onPaymentFailed after
 * Cashfree payment outcome is verified.
 */
async function onPujaBookingCreated({ booking, userAccount, userEmail }) {
  const adminPayload = {
    recipientRole: 'ADMIN',
    recipientId: 'ALL_ADMINS',
    title: `New Puja Booking: ${booking.bookingId}`,
    message: `${booking.userName} requested ${booking.pujaName} (${booking.packageName}) for ${booking.preferredDate} [${booking.paymentMethod}].`,
    category: 'PUJA_BOOKING',
    type: 'INFO',
    bookingId: booking.bookingId,
    entityType: 'puja-booking',
    entityId: booking._id ? booking._id.toString() : '',
    metadata: {
      pujaName: booking.pujaName,
      packageName: booking.packageName,
      pujaMode: booking.pujaMode,
      paymentMethod: booking.paymentMethod,
      paymentStatus: booking.paymentStatus,
      amount: booking.amount,
      customerName: booking.userName,
      customerEmail: userEmail,
      customerMobile: booking.devoteeDetails?.mobile || '',
    },
  };

  const userPayload = {
    recipientRole: 'USER',
    recipientId: booking.userId ? booking.userId.toString() : '',
    title: `Puja Booking Received: ${booking.bookingId}`,
    message: `Your puja booking for ${booking.pujaName} has been received. Awaiting payment confirmation.`,
    category: 'PUJA_BOOKING',
    type: 'INFO',
    bookingId: booking.bookingId,
    entityType: 'puja-booking',
    entityId: booking._id ? booking._id.toString() : '',
    metadata: {
      pujaName: booking.pujaName,
      packageName: booking.packageName,
      status: booking.status,
      paymentStatus: booking.paymentStatus,
      amount: booking.amount,
    },
  };

  await Notification.insertMany([adminPayload, userPayload]);

  // Emit real-time events (notifications only, no emails)
  if (io) {
    try {
      io.to('user:ALL_ADMINS').emit('notification:new', { ...adminPayload, id: 'pending' });
      io.to('user:ALL_ADMINS').emit('notification:unread-count', {
        count: await getUnreadCount('ADMIN', 'ALL_ADMINS'),
      });

      if (booking.userId) {
        const userRoom = `user:${booking.userId.toString()}`;
        io.to(userRoom).emit('notification:new', { ...userPayload, id: 'pending' });
        io.to(userRoom).emit('notification:unread-count', {
          count: await getUnreadCount('USER', booking.userId.toString()),
        });
      }
    } catch (err) {
      console.error('[NOTIFICATION] Socket emit failed:', err.message);
    }
  }
}

/**
 * Puja booking status update: notify user + send email.
 */
async function onPujaBookingStatusChanged({ booking, oldStatus, newStatus, note, adminName }) {
  const userPayload = {
    recipientRole: 'USER',
    recipientId: booking.userId ? booking.userId.toString() : '',
    title: `Puja Booking Updated: ${booking.bookingId}`,
    message: `Your ${booking.pujaName} booking (${booking.bookingId}) is now ${newStatus}.`,
    category: 'BOOKING_STATUS_UPDATE',
    type: newStatus === 'CANCELLED' || newStatus === 'REJECTED' ? 'ERROR' : 'INFO',
    bookingId: booking.bookingId,
    entityType: 'puja-booking',
    entityId: booking._id ? booking._id.toString() : '',
    metadata: {
      oldStatus,
      newStatus,
      pujaName: booking.pujaName,
      bookingId: booking.bookingId,
      note: note || '',
      changedBy: adminName,
    },
  };

  await Notification.create(userPayload);

  if (io) {
    try {
      const userRoom = `user:${booking.userId.toString()}`;
      io.to(userRoom).emit('notification:new', { ...userPayload, id: 'pending' });
      io.to(userRoom).emit('notification:unread-count', {
        count: await getUnreadCount('USER', booking.userId.toString()),
      });
    } catch (err) {
      console.error('[NOTIFICATION] Socket emit failed:', err.message);
    }
  }

  // Send status update email
  if (booking.devoteeDetails?.email) {
    sendPujaStatusUpdateEmail({
      to: booking.devoteeDetails.email,
      booking,
      oldStatus,
      newStatus,
      note,
    }).catch((err) => console.error('[NOTIFICATION] Status update email failed:', err.message));
  }
}

/**
 * New Taxi booking: notify admin, send admin email.
 */
async function onTaxiBookingCreated({ booking }) {
  const adminPayload = {
    recipientRole: 'ADMIN',
    recipientId: 'ALL_ADMINS',
    title: `New Taxi Booking: ${booking.bookingReference}`,
    message: `${booking.fullName} requested ${booking.serviceType} for ${booking.travelDate}.`,
    category: 'TAXI_BOOKING',
    type: 'INFO',
    bookingId: booking.bookingReference,
    entityType: 'taxi-booking',
    entityId: booking._id ? booking._id.toString() : '',
    metadata: {
      serviceType: booking.serviceType,
      pickupLocation: booking.pickupLocation,
      destination: booking.destination,
      travelDate: booking.travelDate,
      pickupTime: booking.pickupTime,
      passengerCount: booking.passengerCount,
      customerName: booking.fullName,
      customerEmail: booking.email,
      customerMobile: booking.mobileNumber,
      status: booking.bookingStatus,
    },
  };

  await Notification.create(adminPayload);

  if (io) {
    try {
      io.to('user:ALL_ADMINS').emit('notification:new', { ...adminPayload, id: 'pending' });
      io.to('user:ALL_ADMINS').emit('notification:unread-count', {
        count: await getUnreadCount('ADMIN', 'ALL_ADMINS'),
      });
    } catch (err) {
      console.error('[NOTIFICATION] Socket emit failed:', err.message);
    }
  }

  sendAdminTaxiBookingAlertEmail({ to: ADMIN_EMAIL, booking }).catch((err) =>
    console.error('[NOTIFICATION] Admin taxi email failed:', err.message)
  );

  if (booking.email) {
    sendTaxiBookingConfirmationEmail({ to: booking.email, booking }).catch((err) =>
      console.error('[NOTIFICATION] User taxi email failed:', err.message)
    );
  }
}

/**
 * Taxi booking status update: notify user + send email.
 */
async function onTaxiBookingStatusChanged({ booking, oldStatus, newStatus, note }) {
  const userPayload = {
    recipientRole: 'USER',
    recipientId: booking.userId ? booking.userId.toString() : '',
    title: `Taxi Booking Updated: ${booking.bookingReference}`,
    message: `Your taxi request for ${booking.travelDate} is now marked ${newStatus}.`,
    category: 'BOOKING_STATUS_UPDATE',
    type: newStatus === 'CANCELLED' ? 'ERROR' : 'INFO',
    bookingId: booking.bookingReference,
    entityType: 'taxi-booking',
    entityId: booking._id ? booking._id.toString() : '',
    metadata: { oldStatus, newStatus, note: note || '' },
  };

  await Notification.create(userPayload);

  if (io) {
    try {
      const userRoom = `user:${booking.userId.toString()}`;
      io.to(userRoom).emit('notification:new', { ...userPayload, id: 'pending' });
      io.to(userRoom).emit('notification:unread-count', {
        count: await getUnreadCount('USER', booking.userId.toString()),
      });
    } catch (err) {
      console.error('[NOTIFICATION] Socket emit failed:', err.message);
    }
  }

  if (booking.email) {
    sendTaxiStatusUpdateEmail({ to: booking.email, booking, oldStatus, newStatus, note }).catch(
      (err) => console.error('[NOTIFICATION] Taxi status email failed:', err.message)
    );
  }
}

/**
 * New Long-Distance Cab booking: notify admin, send admin email.
 */
async function onLongDistanceCabBookingCreated({ booking }) {
  const adminPayload = {
    recipientRole: 'ADMIN',
    recipientId: 'ALL_ADMINS',
    title: `New Cab Booking: ${booking.bookingReference}`,
    message: `${booking.fullName} requested ${booking.pickupCity} → ${booking.dropCity} on ${booking.journeyDate}.`,
    category: 'LONG_DISTANCE_CAB',
    type: 'INFO',
    bookingId: booking.bookingReference,
    entityType: 'cab-booking',
    entityId: booking._id ? booking._id.toString() : '',
    metadata: {
      pickupCity: booking.pickupCity,
      dropCity: booking.dropCity,
      pickupAddress: booking.pickupAddress,
      dropAddress: booking.dropAddress,
      journeyDate: booking.journeyDate,
      pickupTime: booking.pickupTime,
      passengerCount: booking.passengerCount,
      cabPreference: booking.cabPreference,
      customerName: booking.fullName,
      customerEmail: booking.email,
      customerMobile: booking.mobileNumber,
      status: booking.bookingStatus,
    },
  };

  await Notification.create(adminPayload);

  if (io) {
    try {
      io.to('user:ALL_ADMINS').emit('notification:new', { ...adminPayload, id: 'pending' });
      io.to('user:ALL_ADMINS').emit('notification:unread-count', {
        count: await getUnreadCount('ADMIN', 'ALL_ADMINS'),
      });
    } catch (err) {
      console.error('[NOTIFICATION] Socket emit failed:', err.message);
    }
  }

  sendAdminLongDistanceCabBookingAlertEmail({ to: ADMIN_EMAIL, booking }).catch((err) =>
    console.error('[NOTIFICATION] Admin cab email failed:', err.message)
  );

  if (booking.email) {
    sendLongDistanceCabBookingConfirmationEmail({ to: booking.email, booking }).catch((err) =>
      console.error('[NOTIFICATION] User cab email failed:', err.message)
    );
  }
}

/**
 * Long-Distance Cab booking status update: notify user + send email.
 */
async function onLongDistanceCabBookingStatusChanged({ booking, oldStatus, newStatus, note }) {
  const userPayload = {
    recipientRole: 'USER',
    recipientId: booking.userId ? booking.userId.toString() : '',
    title: `Cab Booking Updated: ${booking.bookingReference}`,
    message: `Your cab request (${booking.pickupCity} → ${booking.dropCity}) on ${booking.journeyDate} is now marked ${newStatus}.`,
    category: 'BOOKING_STATUS_UPDATE',
    type: newStatus === 'CANCELLED' ? 'ERROR' : 'INFO',
    bookingId: booking.bookingReference,
    entityType: 'cab-booking',
    entityId: booking._id ? booking._id.toString() : '',
    metadata: { oldStatus, newStatus, note: note || '' },
  };

  await Notification.create(userPayload);

  if (io) {
    try {
      const userRoom = `user:${booking.userId.toString()}`;
      io.to(userRoom).emit('notification:new', { ...userPayload, id: 'pending' });
      io.to(userRoom).emit('notification:unread-count', {
        count: await getUnreadCount('USER', booking.userId.toString()),
      });
    } catch (err) {
      console.error('[NOTIFICATION] Socket emit failed:', err.message);
    }
  }

  if (booking.email) {
    sendLongDistanceCabStatusUpdateEmail({
      to: booking.email,
      booking,
      oldStatus,
      newStatus,
      note,
    }).catch((err) => console.error('[NOTIFICATION] Cab status email failed:', err.message));
  }
}

/**
 * New Kundli request: notify admin + user via Socket.IO ONLY.
 * NO emails are sent at request creation time. Payment-aware confirmation
 * emails are sent later when Cashfree payment outcome is verified.
 */
async function onKundliRequestCreated({ request, userAccount }) {
  const adminPayload = {
    recipientRole: 'ADMIN',
    recipientId: 'ALL_ADMINS',
    title: `New Kundli Request: ${request.requestId}`,
    message: `A new Kundli making request has been submitted by ${request.firstName} ${request.lastName}.`,
    category: 'KUNDLI_REQUEST',
    type: 'INFO',
    bookingId: request.requestId,
    entityType: 'kundli-request',
    entityId: request._id ? request._id.toString() : '',
    metadata: {
      requestId: request.requestId,
      customerName: `${request.firstName} ${request.lastName}`,
      customerEmail: userAccount?.email || '',
      amount: request.amount,
      paymentStatus: request.paymentStatus,
      requestStatus: request.requestStatus,
    },
  };

  const userPayload = {
    recipientRole: 'USER',
    recipientId: request.userId ? request.userId.toString() : '',
    title: `Kundli Request Received: ${request.requestId}`,
    message: `Your Janam Kundli request ${request.requestId} has been received. Awaiting payment.`,
    category: 'KUNDLI_REQUEST',
    type: 'INFO',
    bookingId: request.requestId,
    entityType: 'kundli-request',
    entityId: request._id ? request._id.toString() : '',
    metadata: {
      requestId: request.requestId,
      amount: request.amount,
      paymentStatus: request.paymentStatus,
      requestStatus: request.requestStatus,
    },
  };

  await Notification.insertMany([adminPayload, userPayload]);

  if (io) {
    try {
      io.to('user:ALL_ADMINS').emit('notification:new', { ...adminPayload, id: 'pending' });
      io.to('user:ALL_ADMINS').emit('notification:unread-count', {
        count: await getUnreadCount('ADMIN', 'ALL_ADMINS'),
      });
      if (request.userId) {
        const userRoom = `user:${request.userId.toString()}`;
        io.to(userRoom).emit('notification:new', { ...userPayload, id: 'pending' });
        io.to(userRoom).emit('notification:unread-count', {
          count: await getUnreadCount('USER', request.userId.toString()),
        });
      }
    } catch (err) {
      console.error('[NOTIFICATION] Socket emit failed:', err.message);
    }
  }
}

/**
 * Kundli request status update: notify user + send email.
 */
async function onKundliRequestStatusChanged({ request, oldStatus, newStatus, note, adminName, supportEmail }) {
  const userPayload = {
    recipientRole: 'USER',
    recipientId: request.userId ? request.userId.toString() : '',
    title: `Kundli Request Updated: ${request.requestId}`,
    message: `Your Janam Kundli request status is now ${newStatus}.`,
    category: 'BOOKING_STATUS_UPDATE',
    type: newStatus === 'CANCELLED' ? 'ERROR' : 'INFO',
    bookingId: request.requestId,
    entityType: 'kundli-request',
    entityId: request._id ? request._id.toString() : '',
    metadata: { oldStatus, newStatus, note: note || '' },
  };

  await Notification.create(userPayload);

  if (io) {
    try {
      const userRoom = `user:${request.userId.toString()}`;
      io.to(userRoom).emit('notification:new', { ...userPayload, id: 'pending' });
      io.to(userRoom).emit('notification:unread-count', {
        count: await getUnreadCount('USER', request.userId.toString()),
      });
    } catch (err) {
      console.error('[NOTIFICATION] Socket emit failed:', err.message);
    }
  }

  if (request.userId?.email) {
    sendKundliStatusUpdateEmail({
      to: request.userId.email,
      request,
      note,
      supportEmail,
    }).catch((err) => console.error('[NOTIFICATION] Kundli status email failed:', err.message));
  }
}

/**
 * Payment verified: notify user + admin, and send payment-success email
 * (idempotent — only once per payment record).
 */
async function onPaymentVerified({ booking, payment }) {
  const userPayload = {
    recipientRole: 'USER',
    recipientId: booking.userId ? booking.userId.toString() : '',
    title: `Payment Verified: ${booking.bookingId}`,
    message: `Your payment of ₹${payment.amount} for ${booking.pujaName} is confirmed.`,
    category: 'PAYMENT_SUCCESS',
    type: 'SUCCESS',
    bookingId: booking.bookingId,
    entityType: 'payment',
    entityId: payment._id ? payment._id.toString() : '',
    metadata: {
      amount: payment.amount,
      orderId: payment.orderId,
      transactionReference: payment.transactionReference,
    },
  };

  const adminPayload = {
    recipientRole: 'ADMIN',
    recipientId: 'ALL_ADMINS',
    title: `Payment Received: ${booking.bookingId}`,
    message: `₹${payment.amount} verified via Cashfree (${payment.orderId}) for ${booking.pujaName}.`,
    category: 'PAYMENT_SUCCESS',
    type: 'SUCCESS',
    bookingId: booking.bookingId,
    entityType: 'payment',
    entityId: payment._id ? payment._id.toString() : '',
    metadata: {
      amount: payment.amount,
      orderId: payment.orderId,
      customerName: booking.userName,
    },
  };

  await Notification.insertMany([userPayload, adminPayload]);

  if (io) {
    try {
      io.to('user:ALL_ADMINS').emit('notification:new', { ...adminPayload, id: 'pending' });
      io.to('user:ALL_ADMINS').emit('notification:unread-count', {
        count: await getUnreadCount('ADMIN', 'ALL_ADMINS'),
      });
      if (booking.userId) {
        const userRoom = `user:${booking.userId.toString()}`;
        io.to(userRoom).emit('notification:new', { ...userPayload, id: 'pending' });
        io.to(userRoom).emit('notification:unread-count', {
          count: await getUnreadCount('USER', booking.userId.toString()),
        });
      }
    } catch (err) {
      console.error('[NOTIFICATION] Socket emit failed:', err.message);
    }
  }

  // Idempotent payment-success email: send only once per payment record
  if (!payment.paymentSuccessEmailSent) {
    const emailTo = booking.devoteeDetails?.email || '';
    if (emailTo) {
      try {
        const result = await sendPujaPaymentSuccessEmail({
          to: emailTo,
          booking,
          payment,
        });
        // Atomically mark email as sent only if provider accepted it
        if (result.delivered) {
          await Payment.findByIdAndUpdate(payment._id, {
            $set: {
              paymentSuccessEmailSent: true,
              paymentSuccessEmailSentAt: new Date(),
            },
          });
        }
      } catch (err) {
        console.error('[NOTIFICATION] Payment success email failed:', err.message);
      }
    }
  }
}

/**
 * Payment failed: notify user, and send payment-failed email
 * (idempotent — only once per payment record).
 */
async function onPaymentFailed({ booking, payment, reason }) {
  const userPayload = {
    recipientRole: 'USER',
    recipientId: booking.userId ? booking.userId.toString() : '',
    title: `Payment Failed: ${booking.bookingId}`,
    message: `Your payment for ${booking.pujaName} failed: ${reason || 'Unknown reason'}.`,
    category: 'PAYMENT_FAILED',
    type: 'ERROR',
    bookingId: booking.bookingId,
    entityType: 'payment',
    entityId: payment._id ? payment._id.toString() : '',
    metadata: {
      amount: payment.amount,
      orderId: payment.orderId,
      failureReason: reason,
    },
  };

  await Notification.create(userPayload);

  if (io) {
    try {
      const userRoom = `user:${booking.userId.toString()}`;
      io.to(userRoom).emit('notification:new', { ...userPayload, id: 'pending' });
      io.to(userRoom).emit('notification:unread-count', {
        count: await getUnreadCount('USER', booking.userId.toString()),
      });
    } catch (err) {
      console.error('[NOTIFICATION] Socket emit failed:', err.message);
    }
  }

  // Idempotent payment-failed email: send only once per payment record
  if (!payment.paymentFailedEmailSent) {
    const emailTo = booking.devoteeDetails?.email || '';
    if (emailTo) {
      try {
        const result = await sendPujaPaymentFailedEmail({
          to: emailTo,
          booking,
          payment,
          reason,
        });
        if (result.delivered) {
          await Payment.findByIdAndUpdate(payment._id, {
            $set: {
              paymentFailedEmailSent: true,
              paymentFailedEmailSentAt: new Date(),
            },
          });
        }
      } catch (err) {
        console.error('[NOTIFICATION] Payment failed email failed:', err.message);
      }
    }
  }
}

/**
 * Kundli payment verified: send payment-success email (idempotent).
 */
async function onKundliPaymentVerified({ request, payment }) {
  const emailTo = request.userId?.email || '';
  if (!emailTo) return;

  // Idempotent: send only once per request
  if (request.paymentSuccessEmailSent) return;

  try {
    const result = await sendKundliPaymentSuccessEmail({
      to: emailTo,
      request,
      payment,
    });
    if (result.delivered) {
      await KundliRequest.findByIdAndUpdate(request._id, {
        $set: {
          paymentSuccessEmailSent: true,
          paymentSuccessEmailSentAt: new Date(),
        },
      });
    }
  } catch (err) {
    console.error('[NOTIFICATION] Kundli payment success email failed:', err.message);
  }
}

/**
 * Kundli payment failed: send payment-failed email (idempotent).
 */
async function onKundliPaymentFailed({ request, payment, reason }) {
  const emailTo = request.userId?.email || '';
  if (!emailTo) return;

  // Idempotent: send only once per request
  if (request.paymentFailedEmailSent) return;

  try {
    const result = await sendKundliPaymentFailedEmail({
      to: emailTo,
      request,
      payment,
      reason,
    });
    if (result.delivered) {
      await KundliRequest.findByIdAndUpdate(request._id, {
        $set: {
          paymentFailedEmailSent: true,
          paymentFailedEmailSentAt: new Date(),
        },
      });
    }
  } catch (err) {
    console.error('[NOTIFICATION] Kundli payment failed email failed:', err.message);
  }
}

async function createNotificationSafely(payload, context) {
  try {
    return await Notification.create(payload);
  } catch (err) {
    console.error(`[NOTIFICATION] ${context} create failed:`, err.message);
    return null;
  }
}

/**
 * New donation created: notify admin via Socket.IO and email.
 * Notification persistence, socket emit, and email are isolated steps:
 * a failure in one must never block the others.
 */
async function onDonationCreated({ donation }) {
  const adminPayload = {
    recipientRole: 'ADMIN',
    recipientId: 'ALL_ADMINS',
    title: `New Donation: ${donation.donationReference}`,
    message: `${donation.donor.firstName} ${donation.donor.lastName} donated ₹${donation.amount} for ${donation.categorySnapshot?.nameEnglish || donation.categorySnapshot?.nameHindi}.`,
    category: 'DONATION',
    type: 'INFO',
    bookingId: donation.donationReference,
    entityType: 'donation',
    entityId: donation._id ? donation._id.toString() : '',
    metadata: {
      donationReference: donation.donationReference,
      customerName: `${donation.donor.firstName} ${donation.donor.lastName}`,
      customerEmail: donation.donor.email,
      customerMobile: donation.donor.mobile,
      category: donation.categorySnapshot?.nameEnglish || donation.categorySnapshot?.nameHindi,
      amount: donation.amount,
      paymentStatus: donation.paymentStatus,
    },
  };

  await createNotificationSafely(adminPayload, 'Donation created admin alert');

  if (io) {
    try {
      io.to('user:ALL_ADMINS').emit('notification:new', { ...adminPayload, id: 'pending' });
      io.to('user:ALL_ADMINS').emit('notification:unread-count', {
        count: await getUnreadCount('ADMIN', 'ALL_ADMINS'),
      });
    } catch (err) {
      console.error('[NOTIFICATION] Socket emit failed:', err.message);
    }
  }

  const adminEmail = process.env.ADMIN_NOTIFICATION_EMAIL || 'admin@ujjayini-pooja.sosapient.in';
  sendAdminDonationAlertEmail({ to: adminEmail, donation }).catch((err) =>
    console.error('[NOTIFICATION] Admin donation email failed:', err.message)
  );
}

/**
 * Donation payment verified: notify admin + donor, send success email (idempotent).
 */
async function onDonationPaymentVerified({ donation }) {
  const adminPayload = {
    recipientRole: 'ADMIN',
    recipientId: 'ALL_ADMINS',
    title: `Donation Payment Verified: ${donation.donationReference}`,
    message: `₹${donation.amount} verified via Cashfree for ${donation.categorySnapshot?.nameEnglish || donation.categorySnapshot?.nameHindi}.`,
    category: 'PAYMENT_SUCCESS',
    type: 'SUCCESS',
    bookingId: donation.donationReference,
    entityType: 'donation',
    entityId: donation._id ? donation._id.toString() : '',
    metadata: {
      donationReference: donation.donationReference,
      customerName: `${donation.donor.firstName} ${donation.donor.lastName}`,
      amount: donation.amount,
      orderId: donation.cashfreeOrderId,
      transactionReference: donation.cashfreePaymentId,
    },
  };

  // Donations are guest checkouts (no user account), so there is no USER
  // notification recipient; the donor is notified by email below / controller.
  await createNotificationSafely(adminPayload, 'Donation payment verified admin alert');

  if (io) {
    try {
      io.to('user:ALL_ADMINS').emit('notification:new', { ...adminPayload, id: 'pending' });
      io.to('user:ALL_ADMINS').emit('notification:unread-count', {
        count: await getUnreadCount('ADMIN', 'ALL_ADMINS'),
      });
    } catch (err) {
      console.error('[NOTIFICATION] Socket emit failed:', err.message);
    }
  }

  // Idempotent donation success email: send only if emailStatus is PENDING
  if (donation.emailStatus === 'PENDING' && donation.donor.email) {
    try {
      const result = await sendDonationSuccessEmail({
        to: donation.donor.email,
        donation,
        receipt: donation.receiptNumber ? { receiptNumber: donation.receiptNumber, token: '' } : null,
      });
      if (result.delivered) {
        await Donation.findByIdAndUpdate(donation._id, {
          $set: { emailStatus: 'SENT' },
          $push: {
            auditEvents: {
              event: 'email_sent',
              timestamp: new Date(),
              source: 'brevo',
              details: { to: donation.donor.email, delivered: true },
            },
          },
        });
      }
    } catch (err) {
      console.error('[NOTIFICATION] Donation payment success email failed:', err.message);
    }
  }

  const adminEmail = process.env.ADMIN_NOTIFICATION_EMAIL || 'admin@ujjayini-pooja.sosapient.in';
  sendAdminDonationPaymentSuccessEmail({ to: adminEmail, donation }).catch((err) =>
    console.error('[NOTIFICATION] Admin donation success email failed:', err.message)
  );
}

/**
 * Donation payment failed: notify donor, send failed email (idempotent).
 */
async function onDonationPaymentFailed({ donation, reason }) {
  const adminPayload = {
    recipientRole: 'ADMIN',
    recipientId: 'ALL_ADMINS',
    title: `Donation Payment Failed: ${donation.donationReference}`,
    message: `Donation of ₹${donation.amount} for ${donation.categorySnapshot?.nameEnglish || donation.categorySnapshot?.nameHindi} failed: ${reason || 'Unknown reason'}.`,
    category: 'PAYMENT_FAILED',
    type: 'ERROR',
    bookingId: donation.donationReference,
    entityType: 'donation',
    entityId: donation._id ? donation._id.toString() : '',
    metadata: {
      donationReference: donation.donationReference,
      amount: donation.amount,
      failureReason: reason,
    },
  };

  await createNotificationSafely(adminPayload, 'Donation payment failed admin alert');

  if (io) {
    try {
      io.to('user:ALL_ADMINS').emit('notification:new', { ...adminPayload, id: 'pending' });
    } catch (err) {
      console.error('[NOTIFICATION] Socket emit failed:', err.message);
    }
  }

  // Idempotent donation failed email
  if (donation.emailStatus === 'PENDING' && donation.donor.email) {
    try {
      const result = await sendDonationFailedEmail({
        to: donation.donor.email,
        donation,
        reason: reason || 'Payment was not completed.',
      });
      if (result.delivered) {
        await Donation.findByIdAndUpdate(donation._id, {
          $set: { emailStatus: 'SENT' },
          $push: {
            auditEvents: {
              event: 'email_sent',
              timestamp: new Date(),
              source: 'brevo',
              details: { to: donation.donor.email, delivered: true },
            },
          },
        });
      }
    } catch (err) {
      console.error('[NOTIFICATION] Donation payment failed email failed:', err.message);
    }
  }
}

export {
  createNotification,
  getUnreadCount,
  markRead,
  markAllRead,
  listNotifications,
  onPujaBookingCreated,
  onPujaBookingStatusChanged,
  onTaxiBookingCreated,
  onTaxiBookingStatusChanged,
  onLongDistanceCabBookingCreated,
  onLongDistanceCabBookingStatusChanged,
  onKundliRequestCreated,
  onKundliRequestStatusChanged,
  onKundliPaymentVerified,
  onKundliPaymentFailed,
  onPaymentVerified,
  onPaymentFailed,
  onDonationCreated,
  onDonationPaymentVerified,
  onDonationPaymentFailed,
};
