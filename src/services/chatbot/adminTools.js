import { Booking } from '../../models/Booking.js';
import { User } from '../../models/User.js';
import { Puja } from '../../models/Puja.js';
import { Pandit } from '../../models/Pandit.js';
import { CustomerQuery } from '../../models/CustomerQuery.js';
import { ChatbotSettings } from '../../models/ChatbotSettings.js';
import { ChatKnowledge } from '../../models/ChatKnowledge.js';
import { getKnowledgeStatus, runIncrementalFullSync } from '../rag/knowledgeSyncService.js';

/**
 * Admin tools for the AI chatbot.
 * These tools provide secure access to admin statistics, knowledge sync status,
 * and customer query management only when the user has ADMIN role.
 */

export const ADMIN_TOOLS = [
  {
    name: 'get_platform_stats',
    description: 'Get overall platform statistics: total users, bookings, pujas, pandits, revenue',
    parameters: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
  {
    name: 'get_booking_stats',
    description: 'Get detailed booking statistics by status, mode, and time period',
    parameters: {
      type: 'object',
      properties: {
        days: { type: 'integer', description: 'Number of days to look back', default: 30, minimum: 1, maximum: 365 },
      },
      required: [],
    },
  },
  {
    name: 'get_knowledge_sync_status',
    description: 'Get current knowledge base synchronization status and document counts',
    parameters: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
  {
    name: 'trigger_knowledge_sync',
    description: 'Trigger a full knowledge base re-sync (re-indexes all content)',
    parameters: {
      type: 'object',
      properties: {
        forceReindex: { type: 'boolean', description: 'Force re-index even unchanged documents', default: false },
      },
      required: [],
    },
  },
  {
    name: 'get_customer_queries',
    description: 'List recent customer queries submitted via chatbot fallback form',
    parameters: {
      type: 'object',
      properties: {
        status: { type: 'string', description: 'Filter by query status', enum: ['PENDING', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] },
        limit: { type: 'integer', description: 'Maximum number of queries to return', default: 20, minimum: 1, maximum: 100 },
      },
      required: [],
    },
  },
  {
    name: 'update_customer_query_status',
    description: 'Update the status of a customer query',
    parameters: {
      type: 'object',
      properties: {
        queryId: { type: 'string', description: 'The customer query ID (MongoDB ObjectId)' },
        status: { type: 'string', description: 'New status', enum: ['PENDING', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'] },
        internalRemarks: { type: 'string', description: 'Internal admin notes', default: '' },
      },
      required: ['queryId', 'status'],
    },
  },
  {
    name: 'get_chatbot_settings',
    description: 'Get current chatbot configuration settings',
    parameters: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
  {
    name: 'get_user_stats',
    description: 'Get user registration and activity statistics',
    parameters: {
      type: 'object',
      properties: {
        days: { type: 'integer', description: 'Number of days to look back', default: 30, minimum: 1, maximum: 365 },
      },
      required: [],
    },
  },
];

/**
 * Execute an admin tool with proper authorization checks.
 * @param {string} toolName - Name of the tool to execute
 * @param {object} args - Tool arguments
 * @param {object} session - The chat session (must have ownerUserId with ADMIN role)
 * @param {object} authUser - The authenticated admin user object
 * @returns {Promise<object>} Tool result
 */
export async function executeAdminTool(toolName, args, session, authUser) {
  // Verify session is bound to an authenticated admin
  if (!session.ownerUserId || !authUser || authUser.role !== 'ADMIN') {
    throw new Error('This feature requires administrator access. Please sign in as an admin.');
  }

  switch (toolName) {
    case 'get_platform_stats': {
      const [totalUsers, totalBookings, totalPujas, totalPandits, totalQueries] = await Promise.all([
        User.countDocuments({ role: 'USER', deletedAt: { $exists: false } }),
        Booking.countDocuments(),
        Puja.countDocuments({ isActive: { $ne: false } }),
        Pandit.countDocuments({ status: 'ACTIVE' }),
        CustomerQuery.countDocuments(),
      ]);

      // Calculate revenue from paid bookings
      const paidBookings = await Booking.aggregate([
        { $match: { paymentStatus: 'PAID' } },
        { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } },
      ]);

      const revenue = paidBookings[0] || { total: 0, count: 0 };

      return {
        success: true,
        data: {
          users: totalUsers,
          bookings: totalBookings,
          pujas: totalPujas,
          activePandits: totalPandits,
          customerQueries: totalQueries,
          revenue: {
            totalAmount: revenue.total,
            paidBookingsCount: revenue.count,
          },
        },
      };
    }

    case 'get_booking_stats': {
      const { days = 30 } = args || {};
      const since = new Date();
      since.setDate(since.getDate() - days);

      const [byStatus, byMode, recentBookings, revenueByMode] = await Promise.all([
        Booking.aggregate([
          { $match: { createdAt: { $gte: since } } },
          { $group: { _id: '$status', count: { $sum: 1 } } },
          { $sort: { count: -1 } },
        ]),
        Booking.aggregate([
          { $match: { createdAt: { $gte: since } } },
          { $group: { _id: '$pujaMode', count: { $sum: 1 } } },
        ]),
        Booking.find({ createdAt: { $gte: since } })
          .sort({ createdAt: -1 })
          .limit(10)
          .select('bookingId pujaName pujaMode status amount paymentStatus createdAt')
          .lean(),
        Booking.aggregate([
          { $match: { paymentStatus: 'PAID', createdAt: { $gte: since } } },
          { $group: { _id: '$pujaMode', total: { $sum: '$amount' }, count: { $sum: 1 } } },
        ]),
      ]);

      return {
        success: true,
        data: {
          periodDays: days,
          byStatus: byStatus.reduce((acc, s) => ({ ...acc, [s._id]: s.count }), {}),
          byMode: byMode.reduce((acc, m) => ({ ...acc, [m._id]: m.count }), {}),
          recentBookings,
          revenueByMode: revenueByMode.reduce((acc, r) => ({ ...acc, [r._id]: { total: r.total, count: r.count } }), {}),
        },
      };
    }

    case 'get_knowledge_sync_status': {
      const status = await getKnowledgeStatus();
      return {
        success: true,
        data: status,
      };
    }

    case 'trigger_knowledge_sync': {
      const { forceReindex = false } = args || {};
      const result = await runIncrementalFullSync({ forceReindex });
      return {
        success: true,
        message: result.summaryText,
        data: result,
      };
    }

    case 'get_customer_queries': {
      const { status, limit = 20 } = args || {};
      const filter = {};
      if (status) filter.status = status;

      const queries = await CustomerQuery.find(filter)
        .sort({ createdAt: -1 })
        .limit(Math.min(limit, 100))
        .select('referenceId fullName email mobile query status createdAt sessionId')
        .lean();

      const statusCounts = await CustomerQuery.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]);

      return {
        success: true,
        data: {
          queries,
          statusCounts: statusCounts.reduce((acc, s) => ({ ...acc, [s._id]: s.count }), {}),
        },
      };
    }

    case 'update_customer_query_status': {
      const { queryId, status, internalRemarks = '' } = args;
      if (!queryId || !status) {
        throw new Error('Query ID and status are required.');
      }

      const query = await CustomerQuery.findById(queryId);
      if (!query) {
        throw new Error('Customer query not found.');
      }

      query.status = status;
      if (internalRemarks) query.internalRemarks = internalRemarks;
      await query.save();

      return {
        success: true,
        message: `Query ${query.referenceId} status updated to ${status}.`,
        data: query.toJSON(),
      };
    }

    case 'get_chatbot_settings': {
      const settings = await ChatbotSettings.findOne({ key: 'default' }).lean();
      if (!settings) {
        return { success: true, message: 'No chatbot settings found.', data: null };
      }
      return {
        success: true,
        data: {
          enabled: settings.enabled,
          assistantName: settings.assistantName,
          welcomeMessage: settings.welcomeMessage,
          fallbackMessage: settings.fallbackMessage,
          contactNumber: settings.contactNumber,
          whatsappNumber: settings.whatsappNumber,
          supportEmail: settings.supportEmail,
          suggestedQuestions: settings.suggestedQuestions,
          businessInfo: settings.businessInfo,
          publicFaqsCount: settings.publicFaqs?.length || 0,
          allowGeneralKnowledge: settings.allowGeneralKnowledge,
          minRelevanceScore: settings.minRelevanceScore,
          maxContextDocs: settings.maxContextDocs,
          maxHistoryMessages: settings.maxHistoryMessages,
          syncMeta: settings.syncMeta,
        },
      };
    }

    case 'get_user_stats': {
      const { days = 30 } = args || {};
      const since = new Date();
      since.setDate(since.getDate() - days);

      const [totalUsers, newUsers, verifiedUsers, activeUsers] = await Promise.all([
        User.countDocuments({ role: 'USER', deletedAt: { $exists: false } }),
        User.countDocuments({ role: 'USER', deletedAt: { $exists: false }, createdAt: { $gte: since } }),
        User.countDocuments({ role: 'USER', deletedAt: { $exists: false }, isEmailVerified: true }),
        User.countDocuments({ role: 'USER', deletedAt: { $exists: false }, status: 'ACTIVE' }),
      ]);

      return {
        success: true,
        data: {
          totalUsers,
          newUsersInPeriod: newUsers,
          verifiedUsers,
          activeUsers,
          periodDays: days,
        },
      };
    }

    default:
      throw new Error(`Unknown admin tool: ${toolName}`);
  }
}

/**
 * Build system instruction addition for admin capabilities.
 * @param {boolean} isAdmin - Whether the user is an admin
 * @returns {string} Additional system instruction
 */
export function buildAdminSystemInstruction(isAdmin) {
  if (!isAdmin) {
    return '';
  }

  return `
ADMINISTRATOR CAPABILITIES (only available when logged in as admin):
- You can access platform statistics, booking analytics, knowledge sync status, and customer query management through function calls.
- When an admin asks about "platform stats", "booking statistics", "knowledge base status", "customer queries", or "chatbot settings", use the appropriate tool.
- Always verify the user is an admin - these tools are restricted to administrators only.
- If the user is not an admin and asks for admin data, politely explain this requires administrator access.
- Never expose sensitive user data beyond what the tools return.
- Knowledge sync can be triggered to re-index all content (pujas, categories, pandits, FAQs, settings).
- Customer queries can be filtered by status (PENDING, IN_PROGRESS, RESOLVED, CLOSED) and updated with internal remarks.
`;
}