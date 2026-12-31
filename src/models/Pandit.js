import mongoose from 'mongoose';

const panditSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Pandit full name is required.'],
      trim: true,
      maxlength: 120,
    },
    avatarUrl: {
      type: String,
      required: [true, 'Pandit profile picture is required.'],
    },
    experienceYears: {
      type: Number,
      required: [true, 'Years of experience is required.'],
      min: 1,
      max: 80,
    },
    specialization: {
      type: [String],
      required: true,
      validate: [(arr) => Array.isArray(arr) && arr.length > 0, 'At least one specialization is required.'],
    },
    languages: {
      type: [String],
      required: true,
      validate: [(arr) => Array.isArray(arr) && arr.length > 0, 'At least one language is required.'],
    },
    mobile: {
      type: String,
      required: [true, 'Mobile number is required.'],
      trim: true,
    },
    address: {
      type: String,
      required: [true, 'Address is required.'],
      trim: true,
    },
    availability: {
      type: String,
      enum: ['AVAILABLE', 'BUSY', 'ON_LEAVE'],
      default: 'AVAILABLE',
      index: true,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'INACTIVE'],
      default: 'ACTIVE',
      index: true,
    },
    bio: {
      type: String,
      required: [true, 'Short bio is required.'],
      trim: true,
      maxlength: 1000,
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

export const Pandit = mongoose.model('Pandit', panditSchema);
