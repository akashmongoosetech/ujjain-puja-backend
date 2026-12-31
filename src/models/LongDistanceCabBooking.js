import mongoose from 'mongoose';
import {
  CAB_PREFERENCES,
  PREFERRED_CONTACT_METHODS,
  TRAVEL_BOOKING_STATUSES,
} from '../services/travelBookingRules.js';

const cabStatusHistoryEntrySchema = new mongoose.Schema(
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

const longDistanceCabBookingSchema = new mongoose.Schema(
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
    pickupCity: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
      index: true,
    },
    dropCity: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
      index: true,
    },
    pickupAddress: {
      type: String,
      required: true,
      trim: true,
      maxlength: 300,
    },
    dropAddress: {
      type: String,
      required: true,
      trim: true,
      maxlength: 300,
    },
    journeyDate: {
      type: String,
      required: true,
      trim: true,
      match: /^\d{4}-\d{2}-\d{2}$/,
    },
    journeyDateSort: {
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
    returnJourneyRequired: {
      type: Boolean,
      default: false,
    },
    returnDate: {
      type: String,
      default: '',
      trim: true,
    },
    returnDateSort: {
      type: Date,
      default: null,
    },
    passengerCount: {
      type: Number,
      required: true,
      min: 1,
      max: 25,
    },
    luggageDetails: {
      type: String,
      default: '',
      trim: true,
      maxlength: 500,
    },
    cabPreference: {
      type: String,
      enum: CAB_PREFERENCES,
      default: 'ANY',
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
      type: [cabStatusHistoryEntrySchema],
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

longDistanceCabBookingSchema.index({ userId: 1, createdAt: -1 });
longDistanceCabBookingSchema.index({ bookingStatus: 1, journeyDateSort: 1, createdAt: -1 });
longDistanceCabBookingSchema.index({ pickupCity: 1, dropCity: 1, bookingStatus: 1 });

export const LongDistanceCabBooking = mongoose.model(
  'LongDistanceCabBooking',
  longDistanceCabBookingSchema
);
