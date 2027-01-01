import mongoose from 'mongoose';

const donationCategorySchema = new mongoose.Schema(
  {
    nameHindi: {
      type: String,
      required: [true, 'Hindi category name is required.'],
      trim: true,
      maxlength: 100,
    },
    nameEnglish: {
      type: String,
      required: [true, 'English category name is required.'],
      trim: true,
      maxlength: 100,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      index: true,
    },
    descriptionHindi: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    descriptionEnglish: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    image: {
      type: String,
      default: '',
      trim: true,
    },
    purpose: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: '',
    },
    suggestedAmounts: {
      type: [Number],
      default: [],
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    displayOrder: {
      type: Number,
      default: 0,
      index: true,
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

donationCategorySchema.index({ isActive: 1, displayOrder: 1 });

export const DonationCategory = mongoose.model('DonationCategory', donationCategorySchema);
