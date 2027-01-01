import mongoose from 'mongoose';

const webhookEventSchema = new mongoose.Schema(
  {
    eventKey: { type: String, required: true },
    eventType: { type: String, required: true },
    signatureVerified: { type: Boolean, default: false },
    receivedAt: { type: Date, default: Date.now },
    eventTime: { type: String, default: '' },
    statusObserved: { type: String, default: '' },
  },
  { _id: false }
);

const paymentSchema = new mongoose.Schema(
  {
    booking: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Booking',
      required: true,
      index: true,
    },
    bookingCode: {
      type: String,
      required: true,
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    pujaMode: {
      type: String,
      enum: ['ONLINE', 'OFFLINE'],
      required: true,
      index: true,
    },
    gateway: {
      type: String,
      enum: ['cashfree', 'cash', 'manual'],
      default: 'cashfree',
      index: true,
    },
    orderId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    cfOrderId: {
      type: String,
      default: '',
      index: true,
    },
    cfPaymentId: {
      type: String,
      default: undefined,
      sparse: true,
      index: true,
    },
    paymentSessionId: {
      type: String,
      default: '',
      select: false,
    },
    transactionReference: {
      type: String,
      default: '',
      index: true,
    },
    bankReference: {
      type: String,
      default: '',
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    currency: {
      type: String,
      default: 'INR',
    },
    paymentMethod: {
      type: String,
      enum: ['CASHFREE', 'CASH', 'UPI', 'CARD', 'NET_BANKING', 'CASH_AT_TEMPLE', 'UNSPECIFIED'],
      default: 'CASHFREE',
      index: true,
    },
    paymentChannel: {
      type: String,
      default: '',
    },
    status: {
      type: String,
      enum: ['PENDING', 'PAID', 'FAILED', 'CANCELLED', 'REFUNDED', 'PAYMENT_DUE'],
      default: 'PENDING',
      index: true,
    },
    attemptNumber: {
      type: Number,
      default: 1,
      min: 1,
    },
    failureReason: {
      type: String,
      default: '',
    },
    gatewayEnvironment: {
      type: String,
      enum: ['SANDBOX', 'PRODUCTION', 'OFFLINE'],
      default: 'SANDBOX',
    },
    gatewayStatus: {
      type: String,
      default: '',
    },
    safeMetadata: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    paidAt: {
      type: Date,
      default: null,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    lastReconciledAt: {
      type: Date,
      default: null,
    },
    webhookVerified: {
      type: Boolean,
      default: false,
    },
    webhookEvents: {
      type: [webhookEventSchema],
      default: [],
      select: false,
    },
    cashReceivedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
      default: null,
    },
    cashReceivedByName: {
      type: String,
      default: '',
    },
    cashReceivedAt: {
      type: Date,
      default: null,
    },
    cashReceiptNote: {
      type: String,
      default: '',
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
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform(_doc, ret) {
        ret.id = ret._id.toString();
        if (ret.booking && ret.booking._id) {
          ret.bookingId = ret.booking.bookingId || ret.bookingCode;
          ret.bookingRef = ret.booking._id.toString();
        } else {
          ret.bookingId = ret.bookingCode;
        }
        delete ret.__v;
        delete ret.paymentSessionId;
        delete ret.webhookEvents;
        return ret;
      },
    },
  }
);

paymentSchema.index({ booking: 1, createdAt: -1 });
paymentSchema.index({ user: 1, createdAt: -1 });
paymentSchema.index({ gateway: 1, status: 1, createdAt: -1 });
paymentSchema.index(
  { booking: 1, status: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'PAID' },
    name: 'unique_paid_payment_per_booking',
  }
);

// Prevent duplicate PAID payments for the same Cashfree order (CRIT-003)
paymentSchema.index(
  { cfOrderId: 1, status: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'PAID' },
    name: 'unique_paid_payment_per_cforder',
  }
);

export const Payment = mongoose.model('Payment', paymentSchema);
