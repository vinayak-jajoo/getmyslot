const mongoose = require('mongoose');

const integer = { validator: Number.isInteger, message: '{PATH} must be a whole number' };
const minuteOfDay = { type: Number, min: 0, max: 1440, validate: integer };

const resourceSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    type: { type: String, required: true, enum: ['room', 'lab'] },
    capacity: { type: Number, required: true, min: 1, validate: integer },
    openMinute: { ...minuteOfDay, default: 540 },
    closeMinute: {
      ...minuteOfDay,
      default: 1080,
      validate: [integer, { validator(v) { return v > this.openMinute; }, message: 'closeMinute must be after openMinute' }],
    },
  },
  { versionKey: false },
);

// Unique ignoring case: "seminar hall" clashes with "Seminar Hall" (strength 2 = case-insensitive).
resourceSchema.index({ name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });

module.exports = mongoose.model('Resource', resourceSchema);
