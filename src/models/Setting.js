import mongoose from 'mongoose';

const settingSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: 'platform',
    },
    platformName: { type: String, default: 'Ujjain Puja' },
    supportPhone: { type: String, default: '' },
    supportEmail: { type: String, default: 'support@ujjayini-pooja.sosapient.in' },
    taxRatePercent: { type: Number, default: 5, min: 0, max: 28 },
    arrangementFeeInr: { type: Number, default: 199, min: 0 },
    maintenanceMode: { type: Boolean, default: false },
    allowNewRegistrations: { type: Boolean, default: true },
    announcementBanner: { type: String, default: '' },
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

export const Setting = mongoose.model('Setting', settingSchema);
