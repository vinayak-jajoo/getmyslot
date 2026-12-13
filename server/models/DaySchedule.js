const mongoose = require('mongoose');

const bookingSchema = new mongoose.Schema({
  title: { type: String, required: true, maxlength: 100 },
  name: { type: String, required: true },
  email: { type: String, required: true, lowercase: true, trim: true },
  attendees: { type: Number, required: true, min: 1 },
  start: { type: Number, required: true }, // minutes from midnight
  end: { type: Number, required: true },
  createdAt: { type: Date, default: Date.now },
});

// One document per resource per day. All of that day's bookings live in it, so a booking
// is accepted or rejected by a single atomic write (see controllers/bookings.js).
const dayScheduleSchema = new mongoose.Schema(
  {
    resourceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Resource', required: true },
    date: { type: String, required: true }, // "YYYY-MM-DD"
    bookings: [bookingSchema],
  },
  { versionKey: false },
);

// Unique per (resourceId, date); date first so the day-grid query find({ date }) uses it too.
dayScheduleSchema.index({ date: 1, resourceId: 1 }, { unique: true });

module.exports = mongoose.model('DaySchedule', dayScheduleSchema);
