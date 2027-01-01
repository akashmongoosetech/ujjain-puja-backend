import mongoose from 'mongoose';

const auditEventSchema = new mongoose.Schema(
  {
    event: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    timestamp: {
      type: Date,
      default: Date.now,
    },
    source: {
      type: String,
      trim: true,
      default: 'system',
      maxlength: 50,
    },
    details: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  { _id: false }
);

const donationSchema = new mongoose.Schema(
  {
    donationReference: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    donor: {
      firstName: { type: String, required: true, trim: true, maxlength: 60 },
      lastName: { type: String, required: true, trim: true, maxlength: 60 },
      email: { type: String, required: true, trim: true, lowercase: true, maxlength: 180 },
      mobile: { type: String, required: true, trim: true, maxlength: 15 },
      address: { type: String, trim: true, maxlength: 500, default: '' },
      city: { type: String, trim: true, maxlength: 100, default: '' },
      state: { type: String, trim: true, maxlength: 100, default: '' },
      pincode: { type: String, trim: true, maxlength: 10, default: '' },
    },
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'DonationCategory',
      index: true,
    },
    categorySnapshot: {
      nameHindi: { type: String, default: '' },
      nameEnglish: { type: String, default: '' },
    },
    message: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    amountInPaise: {
      type: Number,
      required: true,
      min: 0,
    },
    currency: {
      type: String,
      default: 'INR',
      trim: true,
    },
    paymentStatus: {
      type: String,
      enum: ['PENDING', 'SUCCESS', 'FAILED', 'USER_DROPPED'],
      default: 'PENDING',
      index: true,
    },
    receiptStatus: {
      type: String,
      enum: ['PENDING', 'GENERATED', 'FAILED', 'REVOKED'],
      default: 'PENDING',
      index: true,
    },
    emailStatus: {
      type: String,
      enum: ['PENDING', 'SENT', 'FAILED'],
      default: 'PENDING',
      index: true,
    },
    // Merchant order_id sent to Cashfree (used for verify/webhook lookups).
    cashfreeOrderId: {
      type: String,
      default: '',
      index: true,
    },
    // Cashfree's internal cf_order_id returned by the create-order API.
    cfOrderId: {
      type: String,
      default: '',
      index: true,
    },
    failureReason: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    cashfreePaymentId: {
      type: String,
      default: undefined,
      sparse: true,
      index: true,
    },
    paymentCompletedAt: {
      type: Date,
      default: null,
    },
    receiptNumber: {
      type: String,
      default: undefined,
      unique: true,
      sparse: true,
      index: true,
    },
    receiptGeneratedAt: {
      type: Date,
      default: null,
    },
    receiptAccessTokenHash: {
      type: String,
      default: '',
    },
    receiptAccessTokenRevoked: {
      type: Boolean,
      default: false,
    },
    receiptAccessTokenRevokedAt: {
      type: Date,
      default: null,
    },
    totalAttempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    lastPaymentAttemptAt: {
      type: Date,
      default: null,
    },
    refundAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    refundTransactionId: {
      type: String,
      default: '',
      trim: true,
    },
    auditEvents: {
      type: [auditEventSchema],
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
        delete ret.receiptAccessTokenHash;
        return ret;
      },
    },
  }
);

donationSchema.index({ paymentStatus: 1, createdAt: -1 });
donationSchema.index({ receiptStatus: 1 });
donationSchema.index({ emailStatus: 1 });
donationSchema.index({ category: 1, createdAt: -1 });
donationSchema.index({ 'donor.email': 1, createdAt: -1 });
donationSchema.index({ cashfreeOrderId: 1 });
donationSchema.index({ cashfreePaymentId: 1 });

export const Donation = mongoose.model('Donation', donationSchema);
