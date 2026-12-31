import mongoose from 'mongoose';

const slugRedirectSchema = new mongoose.Schema(
  {
    entityType: {
      type: String,
      enum: ['PUJA', 'BLOG', 'PAGE'],
      required: true,
    },
    oldSlug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 260,
    },
    newSlug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 260,
    },
    targetPath: {
      type: String,
      required: true,
      trim: true,
      maxlength: 300,
    },
    statusCode: {
      type: Number,
      enum: [301, 302],
      default: 301,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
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

slugRedirectSchema.index({ entityType: 1, oldSlug: 1 }, { unique: true });

export const SlugRedirect = mongoose.model('SlugRedirect', slugRedirectSchema);
