import mongoose from 'mongoose';

const customerQuerySchema = new mongoose.Schema(
  {
    referenceId: {
      type: String,
      required: true,
      unique: true,
      index: true,
      trim: true,
    },
    fullName: {
      type: String,
      required: [true, 'Full name is required.'],
      trim: true,
      maxlength: 120,
    },
    email: {
      type: String,
      required: [true, 'Valid email address is required.'],
      trim: true,
      lowercase: true,
      maxlength: 160,
    },
    mobile: {
      type: String,
      required: [true, 'Mobile number is required.'],
      trim: true,
      maxlength: 20,
    },
    query: {
      type: String,
      required: [true, 'Query text is required.'],
      trim: true,
      maxlength: 2000,
    },
    additionalDetails: {
      type: String,
      default: '',
      trim: true,
      maxlength: 2000,
    },
    status: {
      type: String,
      enum: ['PENDING', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'],
      default: 'PENDING',
      index: true,
    },
    internalRemarks: {
      type: String,
      default: '',
      trim: true,
      maxlength: 2000,
      select: false,
    },
    sessionId: {
      type: String,
      default: '',
      index: true,
    },
    ownerUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    source: {
      type: String,
      enum: ['CHATBOT_FALLBACK', 'CONTACT_FORM'],
      default: 'CHATBOT_FALLBACK',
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

customerQuerySchema.index({ createdAt: -1 });

export const CustomerQuery = mongoose.model('CustomerQuery', customerQuerySchema);
