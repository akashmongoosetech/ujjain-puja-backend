import mongoose from 'mongoose';

const timelineEntrySchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    status: {
      type: String,
      enum: [
        'PENDING_PAYMENT',
        'PENDING',
        'UNDER_REVIEW',
        'CONFIRMED',
        'PANDIT_ASSIGNED',
        'SCHEDULED',
        'IN_PROGRESS',
        'COMPLETED',
        'REJECTED',
        'CANCELLED',
      ],
      required: true,
    },
    timestamp: { type: Date, default: Date.now },
    actor: { type: String, required: true },
    remark: { type: String, default: '' },
  },
  { _id: false }
);

const bookingSchema = new mongoose.Schema(
  {
    bookingId: {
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
    userName: { type: String, required: true },
    pujaId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Puja',
      required: true,
      index: true,
    },
    pujaSlug: { type: String, required: true },
    pujaName: { type: String, required: true },
    packageId: { type: String, required: true },
    packageName: { type: String, required: true },
    pujaMode: {
      type: String,
      enum: ['ONLINE', 'OFFLINE'],
      required: true,
      index: true,
    },
    pujaModeLabel: {
      type: String,
      enum: ['Online Puja', 'Offline Puja'],
      required: true,
    },
    preferredDate: { type: String, required: true, index: true }, // YYYY-MM-DD
    preferredTime: {
      type: String,
      enum: ['Morning', 'Afternoon', 'Evening'],
      required: true,
    },
    devoteeDetails: {
      fullName: { type: String, required: true },
      mobile: { type: String, required: true },
      whatsapp: { type: String, required: true },
      email: { type: String, required: true },
      gotra: { type: String, default: '' },
      city: { type: String, required: true },
      state: { type: String, required: true },
      country: { type: String, required: true },
      devoteeCount: { type: Number, default: 1, min: 1 },
      locationPreference: { type: String, default: '' },
      priestPreference: { type: String, default: '' },
      specialRequirements: { type: String, default: '' },
    },
    onlineDetails: {
      meetingLink: { type: String, default: '' },
      streamingPlatform: { type: String, default: 'Google Meet' },
      instructions: { type: String, default: '' },
      onlineStatus: {
        type: String,
        enum: ['NOT_STARTED', 'LINK_SHARED', 'LIVE', 'COMPLETED'],
        default: 'NOT_STARTED',
      },
    },
    offlineDetails: {
      locationDetails: { type: String, default: '' },
      attendanceStatus: {
        type: String,
        enum: ['EXPECTED', 'CHECKED_IN', 'ABSENT', 'COMPLETED'],
        default: 'EXPECTED',
      },
      physicalInstructions: { type: String, default: '' },
    },
    status: {
      type: String,
      enum: [
        'PENDING_PAYMENT',
        'PENDING',
        'UNDER_REVIEW',
        'CONFIRMED',
        'PANDIT_ASSIGNED',
        'SCHEDULED',
        'IN_PROGRESS',
        'COMPLETED',
        'REJECTED',
        'CANCELLED',
      ],
      default: 'PENDING',
      index: true,
    },
    assignedPanditId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Pandit',
      default: null,
      index: true,
    },
    confirmedDate: { type: String, default: '' },
    confirmedTime: { type: String, default: '' },
    baseAmount: { type: Number, required: true, min: 0 },
    arrangementFee: { type: Number, default: 0, min: 0 },
    taxAmount: { type: Number, default: 0, min: 0 },
    amount: { type: Number, required: true, min: 0 },
    paymentStatus: {
      type: String,
      enum: ['PENDING', 'PAID', 'FAILED', 'CANCELLED', 'REFUNDED', 'PAYMENT_DUE'],
      default: 'PENDING',
      index: true,
    },
    paymentMethod: {
      type: String,
      enum: ['CASHFREE', 'CASH', 'UPI', 'CARD', 'NET_BANKING', 'CASH_AT_TEMPLE', 'UNSPECIFIED'],
      default: 'CASHFREE',
    },
    latestOrderId: { type: String, default: '', index: true },
    latestPaymentRef: { type: String, default: '' },
    paymentVerifiedAt: { type: Date, default: null },
    customerRemarks: { type: String, default: '' },
    internalNotes: { type: String, default: '', select: false },
    timeline: { type: [timelineEntrySchema], default: [] },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform(_doc, ret) {
        ret.id = ret._id.toString();
        if (ret.userId) ret.userId = ret.userId._id ? ret.userId._id.toString() : ret.userId.toString();
        if (ret.pujaId) ret.pujaId = ret.pujaId._id ? ret.pujaId._id.toString() : ret.pujaId.toString();
        if (ret.assignedPanditId) {
          // When populated, also expose the pandit object for user views.
          if (ret.assignedPanditId._id && typeof ret.assignedPanditId.toJSON === 'function') {
            ret.assignedPandit = ret.assignedPanditId.toJSON();
          }
          ret.assignedPanditId = ret.assignedPanditId._id
            ? ret.assignedPanditId._id.toString()
            : ret.assignedPanditId.toString();
        }
        delete ret.__v;
        return ret;
      },
    },
  }
);

bookingSchema.index({ pujaId: 1, pujaMode: 1, preferredDate: 1, status: 1 });
bookingSchema.index({ assignedPanditId: 1, confirmedDate: 1, confirmedTime: 1 });

export const Booking = mongoose.model('Booking', bookingSchema);
