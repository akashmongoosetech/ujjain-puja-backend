import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema(
  {
    recipientRole: {
      type: String,
      enum: ['USER', 'ADMIN'],
      required: true,
      index: true,
    },
    recipientId: {
      type: String, // User ObjectId string or 'ALL_ADMINS'
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    message: {
      type: String,
      required: true,
      trim: true,
    },
    category: {
      type: String,
      enum: [
        'PUJA_BOOKING',
        'TAXI_BOOKING',
        'LONG_DISTANCE_CAB',
        'KUNDLI_REQUEST',
        'BOOKING_STATUS_UPDATE',
        'PAYMENT_SUCCESS',
        'PAYMENT_FAILED',
        'PAYMENT_PENDING',
        'DONATION',
        'GENERAL',
      ],
      default: 'GENERAL',
      index: true,
    },
    type: {
      type: String,
      enum: ['INFO', 'SUCCESS', 'WARNING', 'ERROR'],
      default: 'INFO',
    },
    bookingId: {
      type: String,
      default: '',
    },
    entityType: {
      type: String,
      default: '',
    },
    entityId: {
      type: String,
      default: '',
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    read: {
      type: Boolean,
      default: false,
      index: true,
    },
    readAt: {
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
        delete ret.__v;
        return ret;
      },
    },
  }
);

notificationSchema.index({ recipientRole: 1, recipientId: 1, createdAt: -1 });
notificationSchema.index({ recipientRole: 1, recipientId: 1, read: 1, createdAt: -1 });

export const Notification = mongoose.model('Notification', notificationSchema);
