import { Booking } from '../../models/Booking.js';
import { Payment } from '../../models/Payment.js';
import { Puja } from '../../models/Puja.js';

/**
 * Authenticated user tools for the AI chatbot.
 * These tools provide secure access to user-specific data (bookings, payments, receipts)
 * only when the user is authenticated and the session is bound to their user ID.
 */

export const AUTHENTICATED_USER_TOOLS = [
  {
    name: 'get_user_bookings',
    description: 'Retrieve the authenticated user\'s recent puja bookings with status, dates, and details',
    parameters: {
      type: 'object',
      properties: {
        limit: { type: 'integer', description: 'Maximum number of bookings to return', default: 10, minimum: 1, maximum: 50 },
        status: { type: 'string', description: 'Filter by booking status', enum: ['PENDING_PAYMENT', 'PENDING', 'UNDER_REVIEW', 'CONFIRMED', 'PANDIT_ASSIGNED', 'SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'REJECTED', 'CANCELLED'] },
      },
      required: [],
    },
  },
  {
    name: 'get_booking_details',
    description: 'Get detailed information about a specific booking by booking ID',
    parameters: {
      type: 'object',
      properties: {
        bookingId: { type: 'string', description: 'The booking ID (e.g., "BK-20240115-ABC123")' },
      },
      required: ['bookingId'],
    },
  },
  {
    name: 'get_booking_payment_status',
    description: 'Check payment status and details for a specific booking',
    parameters: {
      type: 'object',
      properties: {
        bookingId: { type: 'string', description: 'The booking ID' },
      },
      required: ['bookingId'],
    },
  },
  {
    name: 'get_user_payment_history',
    description: 'Retrieve the authenticated user\'s payment history across all bookings',
    parameters: {
      type: 'object',
      properties: {
        limit: { type: 'integer', description: 'Maximum number of payments to return', default: 10, minimum: 1, maximum: 50 },
      },
      required: [],
    },
  },
  {
    name: 'get_upcoming_pujas',
    description: 'Get upcoming scheduled pujas for the authenticated user',
    parameters: {
      type: 'object',
      properties: {
        limit: { type: 'integer', description: 'Maximum number of upcoming pujas', default: 5, minimum: 1, maximum: 20 },
      },
      required: [],
    },
  },
];

/**
 * Execute an authenticated user tool with proper authorization checks.
 * @param {string} toolName - Name of the tool to execute
 * @param {object} args - Tool arguments
 * @param {object} session - The chat session (must have ownerUserId set)
 * @returns {Promise<object>} Tool result
 */
export async function executeAuthenticatedUserTool(toolName, args, session) {
  // Verify session is bound to an authenticated user
  if (!session.ownerUserId) {
    throw new Error('This feature requires you to be logged in. Please sign in to access your booking and payment information.');
  }

  const userId = session.ownerUserId.toString();

  switch (toolName) {
    case 'get_user_bookings': {
      const { limit = 10, status } = args || {};
      const filter = { userId };
      if (status) filter.status = status;

      const bookings = await Booking.find(filter)
        .sort({ createdAt: -1 })
        .limit(Math.min(limit, 50))
        .populate('pujaId', 'name slug startingPrice duration location')
        .populate('assignedPanditId', 'name')
        .lean();

      if (bookings.length === 0) {
        return {
          success: true,
          message: 'You don\'t have any bookings yet.',
          data: [],
        };
      }

      const formatted = bookings.map((b) => ({
        bookingId: b.bookingId,
        pujaName: b.pujaName,
        pujaSlug: b.pujaSlug,
        packageName: b.packageName,
        mode: b.pujaMode,
        preferredDate: b.preferredDate,
        preferredTime: b.preferredTime,
        status: b.status,
        amount: b.amount,
        paymentStatus: b.paymentStatus,
        confirmedDate: b.confirmedDate,
        confirmedTime: b.confirmedTime,
        assignedPandit: b.assignedPanditId?.name || null,
        createdAt: b.createdAt,
      }));

      return {
        success: true,
        message: `Found ${formatted.length} booking(s).`,
        data: formatted,
      };
    }

    case 'get_booking_details': {
      const { bookingId } = args;
      if (!bookingId) {
        throw new Error('Booking ID is required.');
      }

      const booking = await Booking.findOne({ bookingId, userId })
        .populate('pujaId', 'name slug startingPrice duration location shortDescription')
        .populate('assignedPanditId', 'name experienceYears languages specialization availability')
        .lean();

      if (!booking) {
        throw new Error('Booking not found or you don\'t have access to it.');
      }

      return {
        success: true,
        data: {
          bookingId: booking.bookingId,
          puja: booking.pujaId,
          packageName: booking.packageName,
          mode: booking.pujaMode,
          modeLabel: booking.pujaModeLabel,
          preferredDate: booking.preferredDate,
          preferredTime: booking.preferredTime,
          status: booking.status,
          amount: booking.amount,
          paymentStatus: booking.paymentStatus,
          paymentMethod: booking.paymentMethod,
          confirmedDate: booking.confirmedDate,
          confirmedTime: booking.confirmedTime,
          assignedPandit: booking.assignedPanditId,
          onlineDetails: booking.onlineDetails,
          offlineDetails: booking.offlineDetails,
          devoteeDetails: {
            fullName: booking.devoteeDetails.fullName,
            mobile: booking.devoteeDetails.mobile,
            email: booking.devoteeDetails.email,
            gotra: booking.devoteeDetails.gotra,
            city: booking.devoteeDetails.city,
            state: booking.devoteeDetails.state,
            country: booking.devoteeDetails.country,
            devoteeCount: booking.devoteeDetails.devoteeCount,
            specialRequirements: booking.devoteeDetails.specialRequirements,
          },
          timeline: booking.timeline,
          createdAt: booking.createdAt,
          updatedAt: booking.updatedAt,
        },
      };
    }

    case 'get_booking_payment_status': {
      const { bookingId } = args;
      if (!bookingId) {
        throw new Error('Booking ID is required.');
      }

      const booking = await Booking.findOne({ bookingId, userId }).lean();
      if (!booking) {
        throw new Error('Booking not found or you don\'t have access to it.');
      }

      const payment = await Payment.findOne({ bookingCode: bookingId, user: userId })
        .sort({ createdAt: -1 })
        .lean();

      return {
        success: true,
        data: {
          bookingId: booking.bookingId,
          amount: booking.amount,
          paymentStatus: booking.paymentStatus,
          paymentMethod: booking.paymentMethod,
          latestOrderId: booking.latestOrderId,
          latestPaymentRef: booking.latestPaymentRef,
          paymentVerifiedAt: booking.paymentVerifiedAt,
          paymentDetails: payment ? {
            orderId: payment.orderId,
            cfOrderId: payment.cfOrderId,
            status: payment.status,
            gateway: payment.gateway,
            paidAt: payment.paidAt,
            verifiedAt: payment.verifiedAt,
            failureReason: payment.failureReason,
          } : null,
        },
      };
    }

    case 'get_user_payment_history': {
      const { limit = 10 } = args || {};
      const payments = await Payment.find({ user: userId })
        .sort({ createdAt: -1 })
        .limit(Math.min(limit, 50))
        .populate('booking', 'bookingId pujaName pujaSlug pujaMode')
        .lean();

      if (payments.length === 0) {
        return {
          success: true,
          message: 'No payment history found.',
          data: [],
        };
      }

      const formatted = payments.map((p) => ({
        orderId: p.orderId,
        bookingId: p.bookingCode,
        pujaName: p.booking?.pujaName,
        pujaSlug: p.booking?.pujaSlug,
        mode: p.booking?.pujaMode,
        amount: p.amount,
        status: p.status,
        gateway: p.gateway,
        paymentMethod: p.paymentMethod,
        paidAt: p.paidAt,
        createdAt: p.createdAt,
      }));

      return {
        success: true,
        message: `Found ${formatted.length} payment record(s).`,
        data: formatted,
      };
    }

    case 'get_upcoming_pujas': {
      const { limit = 5 } = args || {};
      const today = new Date();
      const todayStr = today.toISOString().split('T')[0];

      const bookings = await Booking.find({
        userId,
        status: { $in: ['CONFIRMED', 'PANDIT_ASSIGNED', 'SCHEDULED', 'IN_PROGRESS'] },
        $or: [
          { confirmedDate: { $gte: todayStr } },
          { confirmedDate: '', preferredDate: { $gte: todayStr } },
        ],
      })
        .sort({ confirmedDate: 1, preferredDate: 1 })
        .limit(Math.min(limit, 20))
        .populate('pujaId', 'name slug startingPrice duration location')
        .populate('assignedPanditId', 'name')
        .lean();

      if (bookings.length === 0) {
        return {
          success: true,
          message: 'You don\'t have any upcoming pujas scheduled.',
          data: [],
        };
      }

      const formatted = bookings.map((b) => ({
        bookingId: b.bookingId,
        pujaName: b.pujaName,
        pujaSlug: b.pujaSlug,
        packageName: b.packageName,
        mode: b.pujaMode,
        date: b.confirmedDate || b.preferredDate,
        time: b.confirmedTime || b.preferredTime,
        status: b.status,
        assignedPandit: b.assignedPanditId?.name || null,
        onlineDetails: b.onlineDetails,
        offlineDetails: b.offlineDetails,
      }));

      return {
        success: true,
        message: `Found ${formatted.length} upcoming puja(s).`,
        data: formatted,
      };
    }

    default:
      throw new Error(`Unknown authenticated user tool: ${toolName}`);
  }
}

/**
 * Build system instruction addition for authenticated user capabilities.
 * @param {boolean} isAuthenticated - Whether the user is authenticated
 * @returns {string} Additional system instruction
 */
export function buildAuthenticatedUserSystemInstruction(isAuthenticated) {
  if (!isAuthenticated) {
    return '';
  }

  return `
AUTHENTICATED USER CAPABILITIES (only available when user is logged in):
- You can access the user's booking history, payment status, and upcoming pujas through function calls.
- When a user asks about "my bookings", "my payments", "my upcoming pujas", or specific booking details, use the appropriate tool.
- Always verify the user is asking about THEIR data - never offer to look up another user's information.
- If the user is not logged in and asks for personal data, politely explain they need to sign in first.
- Booking IDs follow format like "BK-YYYYMMDD-XXXXXX".
- Never invent or guess booking/payment details - always use the tools.
- If a tool returns an error (e.g., "not logged in"), relay that message naturally to the user.
`;
}