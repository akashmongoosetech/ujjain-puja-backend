import mongoose from 'mongoose';

const statusHistorySchema = new mongoose.Schema(
  {
    oldStatus: { type: String, required: true },
    newStatus: { type: String, required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, default: null },
    updatedByRole: { type: String, enum: ['USER', 'ADMIN', 'SYSTEM'], default: 'SYSTEM' },
    updatedByName: { type: String, default: '' },
    updatedAt: { type: Date, default: Date.now },
    note: { type: String, default: '', maxlength: 500 },
  },
  { _id: false }
);

const paymentAttemptSchema = new mongoose.Schema(
  {
    orderId: { type: String, required: true },
    cfOrderId: { type: String, default: '' },
    cfPaymentId: { type: String, default: '' },
    paymentSessionId: { type: String, default: '', select: false },
    amount: { type: Number, required: true },
    currency: { type: String, default: 'INR' },
    status: {
      type: String,
      enum: ['PENDING', 'PAID', 'FAILED', 'CANCELLED', 'REFUNDED'],
      default: 'PENDING',
    },
    attemptNumber: { type: Number, default: 1, min: 1 },
    paymentChannel: { type: String, default: '' },
    bankReference: { type: String, default: '' },
    gatewayStatus: { type: String, default: '' },
    failureReason: { type: String, default: '' },
    safeMetadata: { type: mongoose.Schema.Types.Mixed, default: null },
    paidAt: { type: Date, default: null },
    verifiedAt: { type: Date, default: null },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const webhookEventSchema = new mongoose.Schema(
  {
    eventKey: { type: String, required: true },
    eventType: { type: String, required: true },
    orderId: { type: String, required: true },
    signatureVerified: { type: Boolean, default: false },
    receivedAt: { type: Date, default: Date.now },
    eventTime: { type: String, default: '' },
    statusObserved: { type: String, default: '' },
  },
  { _id: false }
);

const kundliRequestSchema = new mongoose.Schema(
  {
    requestId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    firstName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    lastName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    // Stored as literal YYYY-MM-DD so timezone conversions never alter the submitted birth date
    dateOfBirth: {
      type: String,
      required: true,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },
    // UTC midnight date strictly for sorting/range queries on admin filters
    dateOfBirthSort: {
      type: Date,
      required: true,
      index: true,
    },
    // Stored as literal 12-hour HH:MM + AM/PM to preserve user's exact submitted local birth time
    birthTime: {
      type: String,
      required: true,
      match: /^(0[1-9]|1[0-2]):[0-5]\d$/,
    },
    birthTimePeriod: {
      type: String,
      enum: ['AM', 'PM'],
      required: true,
    },
    placeOfBirth: {
      type: String,
      required: true,
      trim: true,
      maxlength: 180,
    },
    additionalQuestion: {
      type: String,
      trim: true,
      maxlength: 1500,
      default: '',
    },
    // Immutable pricing snapshot calculated server-side from KundliServiceSetting
    amount: {
      type: Number,
      required: true,
      min: 1,
    },
    currency: {
      type: String,
      default: 'INR',
      enum: ['INR'],
    },
    paymentStatus: {
      type: String,
      enum: ['PENDING', 'PAID', 'FAILED', 'CANCELLED', 'REFUNDED'],
      default: 'PENDING',
      index: true,
    },
    requestStatus: {
      type: String,
      enum: ['PENDING_PAYMENT', 'NEW', 'PROCESSING', 'COMPLETED', 'DELIVERED', 'CANCELLED'],
      default: 'PENDING_PAYMENT',
      index: true,
    },
    paymentOrderId: {
      type: String,
      default: '',
      index: true,
    },
    cfOrderId: {
      type: String,
      default: '',
    },
    cfPaymentId: {
      type: String,
      default: '',
    },
    paymentReference: {
      type: String,
      default: '',
      index: true,
    },
    paymentMethod: {
      type: String,
      default: 'CASHFREE',
    },
    paymentChannel: {
      type: String,
      default: '',
    },
    bankReference: {
      type: String,
      default: '',
    },
    gatewayEnvironment: {
      type: String,
      enum: ['SANDBOX', 'PRODUCTION'],
      default: 'SANDBOX',
    },
    lastFailureReason: {
      type: String,
      default: '',
    },
    paidAt: {
      type: Date,
      default: null,
    },
    paymentVerifiedAt: {
      type: Date,
      default: null,
    },
    // Idempotency tracking for payment outcome emails
    paymentSuccessEmailSent: {
      type: Boolean,
      default: false,
    },
    paymentSuccessEmailSentAt: {
      type: Date,
      default: null,
    },
    paymentFailedEmailSent: {
      type: Boolean,
      default: false,
    },
    paymentFailedEmailSentAt: {
      type: Date,
      default: null,
    },
    paymentAttempts: {
      type: [paymentAttemptSchema],
      default: [],
    },
    webhookEvents: {
      type: [webhookEventSchema],
      default: [],
      select: false,
    },
    // Internal admin-only notes — hidden by default and stripped from user endpoints
    adminNotes: {
      type: String,
      default: '',
      maxlength: 3000,
      select: false,
    },
    assignedAdmin: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
      default: null,
    },
    assignedAdminName: {
      type: String,
      default: '',
    },
    deliveryMessage: {
      type: String,
      default: '',
      maxlength: 1200,
    },
    deliveryUrl: {
      type: String,
      default: '',
      maxlength: 1000,
    },
    processingAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    deliveredAt: {
      type: Date,
      default: null,
    },
    statusHistory: {
      type: [statusHistorySchema],
      default: [],
    },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform(_doc, ret) {
        ret.id = ret._id.toString();
        delete ret.__v;
        delete ret.webhookEvents;
        delete ret.dateOfBirthSort;
        if (Array.isArray(ret.paymentAttempts)) {
          ret.paymentAttempts = ret.paymentAttempts.map((a) => {
            const copy = { ...a };
            delete copy.paymentSessionId;
            return copy;
          });
        }
        return ret;
      },
    },
  }
);

kundliRequestSchema.index({ userId: 1, createdAt: -1 });
kundliRequestSchema.index({ requestStatus: 1, paymentStatus: 1, createdAt: -1 });
kundliRequestSchema.index({ 'paymentAttempts.orderId': 1 });

export const KundliRequest = mongoose.model('KundliRequest', kundliRequestSchema);
