import mongoose from 'mongoose';

const blogCommentSchema = new mongoose.Schema(
  {
    blogId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Blog',
      required: [true, 'Blog reference is required.'],
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User reference is required.'],
      index: true,
    },
    comment: {
      type: String,
      required: [true, 'Comment text is required.'],
      trim: true,
      minlength: [2, 'Comment must be at least 2 characters long.'],
      maxlength: [2000, 'Comment cannot exceed 2000 characters.'],
    },
    status: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED'],
      default: 'PENDING',
      index: true,
    },
    approvedAt: {
      type: Date,
      default: null,
    },
    approvedBy: {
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

blogCommentSchema.index({ blogId: 1, status: 1, createdAt: -1 });
blogCommentSchema.index({ status: 1, createdAt: -1 });
blogCommentSchema.index({ userId: 1, createdAt: -1 });

export const BlogComment = mongoose.model('BlogComment', blogCommentSchema);
