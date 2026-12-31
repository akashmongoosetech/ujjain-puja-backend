import mongoose from 'mongoose';
import {
  LOCAL_TAXI_SERVICE_TYPES,
  PREFERRED_CONTACT_METHODS,
  TRAVEL_BOOKING_STATUSES,
} from '../services/travelBookingRules.js';

const statusHistoryEntrySchema = new mongoose.Schema(
  {
    oldStatus: { type: String, default: '' },
    newStatus: { type: String, enum: TRAVEL_BOOKING_STATUSES, required: true },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
    changedByName: { type: String, default: 'System', trim: true, maxlength: 120 },
    updatedAt: { type: Date, default: Date.now },
    note: { type: String, default: '', trim: true, maxlength: 500 },
  },
  { _id: false }
);

const localTaxiBookingSchema = new mongoose.Schema(
  {
    bookingReference: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    serviceType: {
      type: String,
      enum: LOCAL_TAXI_SERVICE_TYPES,
      required: true,
      index: true,
    },
    fullName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    mobileNumber: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 180,
    },
    pickupLocation: {
      type: String,
      required: true,
      trim: true,
      maxlength: 240,
    },
    destination: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    // Literal YYYY-MM-DD calendar date prevents timezone shifts
    travelDate: {
      type: String,
      required: true,
      trim: true,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },
    travelDateSort: {
      type: Date,
      required: true,
      index: true,
    },
    pickupTime: {
      type: String,
      required: true,
      trim: true,
      match: /^([01]\d|2[0-3]):[0-5]\d$/,
    },
    passengerCount: {
      type: Number,
      required: true,
      min: 1,
      max: 25,
    },
    numberOfDays: {
      type: Number,
      default: 1,
      min: 1,
      max: 30,
    },
    additionalRequirements: {
      type: String,
      default: '',
      trim: true,
      maxlength: 1500,
    },
    preferredContactMethod: {
      type: String,
      enum: PREFERRED_CONTACT_METHODS,
      default: 'CALL',
    },
    bookingStatus: {
      type: String,
      enum: TRAVEL_BOOKING_STATUSES,
      default: 'PENDING',
      index: true,
    },
    // Admin-only private fields (never selected or returned in user-facing APIs)
    adminNotes: {
      type: String,
      default: '',
      trim: true,
      maxlength: 2000,
      select: false,
    },
    statusHistory: {
      type: [statusHistoryEntrySchema],
      default: [],
      select: false,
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

localTaxiBookingSchema.index({ userId: 1, createdAt: -1 });
localTaxiBookingSchema.index({ bookingStatus: 1, travelDateSort: 1, createdAt: -1 });
localTaxiBookingSchema.index({ serviceType: 1, bookingStatus: 1, createdAt: -1 });

export const LocalTaxiBooking = mongoose.model('LocalTaxiBooking', localTaxiBookingSchema);
