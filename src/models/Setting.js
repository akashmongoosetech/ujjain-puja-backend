import mongoose from 'mongoose';

const settingSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      default: 'platform',
    },
    // Official Business Identity
    platformName: { type: String, default: 'Ujjayini Puja' },
    sanskritTag: { type: String, default: 'उज्जयिनी पूजा' },

    // Official Contact Details
    supportPhone: { type: String, default: '+91-9685533878' },
    supportPhoneRaw: { type: String, default: '9685533878' },
    supportPhoneInternational: { type: String, default: '+919685533878' },
    supportEmail: { type: String, default: 'admin@sosapient.in' },
    supportEmailReplyTo: { type: String, default: 'admin@sosapient.in' },

    // WhatsApp
    whatsappNumber: { type: String, default: '9685533878' },
    whatsappNumberDisplay: { type: String, default: '+91-9685533878' },
    whatsappNumberRaw: { type: String, default: '919685533878' },

    // Address
    addressLine1: { type: String, default: 'Anand Nagar, Vasant Vihar' },
    addressLine2: { type: String, default: 'Ujjain, Madhya Pradesh 456010' },
    addressCountry: { type: String, default: 'India' },
    addressFull: { type: String, default: 'Anand Nagar, Vasant Vihar, Ujjain, Madhya Pradesh 456010, India' },
    addressGoogleMapsQuery: { type: String, default: 'Anand Nagar, Vasant Vihar, Ujjain, Madhya Pradesh 456010' },
    addressGoogleMapsUrl: { type: String, default: 'https://www.google.com/maps/search/?api=1&query=Anand+Nagar%2C+Vasant+Vihar%2C+Ujjain%2C+Madhya+Pradesh+456010' },
    addressCoordinates: {
      lat: { type: Number, default: 23.1765 },
      lng: { type: Number, default: 75.7885 },
    },

    // Business Hours
    hoursWeekdays: { type: String, default: '9:00 AM - 7:00 PM IST' },
    hoursSaturday: { type: String, default: '9:00 AM - 7:00 PM IST' },
    hoursSunday: { type: String, default: '9:00 AM - 5:00 PM IST' },
    hoursTimezone: { type: String, default: 'Asia/Kolkata' },

    // Existing settings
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
