const mongoose = require('mongoose');
const { matchedData } = require('express-validator');
const Resource = require('../models/Resource');
const DaySchedule = require('../models/DaySchedule');
const { overlaps, validateSlot, nextAvailable, localDate, minuteOfDay } = require('../services/availability');

// What anyone may see of a booking. The email is left out on purpose: it is what
// authorizes a cancel, so it must not be readable from the public schedule or a 409.
const publicBooking = ({ _id, title, name, attendees, start, end }) => ({ id: _id, title, name, attendees, start, end });
// What the owner sees.
const fullBooking = (resourceId, date, { _id, title, name, email, attendees, start, end, createdAt }) =>
  ({ id: _id, resourceId, date, title, name, email, attendees, start, end, createdAt });
const byStart = (a, b) => a.start - b.start;

// GET /api/schedule?date= : every resource with that day's bookings, for a day grid.
exports.schedule = async (req, res) => {
  const { date } = matchedData(req);
  const [resources, days] = await Promise.all([
    Resource.find().sort({ name: 1 }).lean(),
    DaySchedule.find({ date }).lean(),
  ]);
  const bookingsOf = new Map(days.map((d) => [String(d.resourceId), d.bookings]));
  res.json(resources.map((r) => ({
    ...r,
    bookings: (bookingsOf.get(String(r._id)) ?? []).sort(byStart).map(publicBooking),
  })));
};

// POST /api/bookings
exports.create = async (req, res) => {
  const { resourceId, date, start, end, attendees, email, title, name } = matchedData(req);

  const resource = await Resource.findById(resourceId).lean();
  if (!resource) return res.status(404).json({ error: 'Resource not found' });

  const details = validateSlot(resource, date, start, end, new Date());
  if (attendees > resource.capacity) details.attendees = `At most ${resource.capacity} people fit in ${resource.name}`;
  if (Object.keys(details).length) return res.status(400).json({ error: 'Validation failed', details });

  // 1) Make sure the day's document exists. When two first bookings of a day race here,
  //    the loser hits the unique (date, resourceId) index; the document exists either way.
  try {
    await DaySchedule.updateOne({ resourceId, date }, { $setOnInsert: { bookings: [] } }, { upsert: true });
  } catch (err) {
    if (err.code !== 11000) throw err;
  }

  // 2) Push only if no booking overlaps [start, end). This is one atomic write to one
  //    document, so concurrent requests are serialized and at most one wins a slot.
  //    Touching bookings (end === start) don't match the filter, so back-to-back is allowed.
  const booking = { _id: new mongoose.Types.ObjectId(), title, name, email, attendees, start, end, createdAt: new Date() };
  const booked = await DaySchedule.findOneAndUpdate(
    { resourceId, date, bookings: { $not: { $elemMatch: { start: { $lt: end }, end: { $gt: start } } } } },
    { $push: { bookings: booking } },
    { returnDocument: 'after', projection: { _id: 1 } },
  ).lean();
  if (booked) return res.status(201).json(fullBooking(resourceId, date, booking));

  const { bookings } = await DaySchedule.findOne({ resourceId, date }).lean();
  // ponytail: null if the clashing booking was cancelled after our push failed; the client can retry.
  const conflict = bookings.find((b) => overlaps(b, { start, end }));
  res.status(409).json({
    error: 'That slot is already booked',
    conflict: conflict ? publicBooking(conflict) : null,
    nextAvailable: nextAvailable(resource, bookings, end - start, start),
  });
};

// GET /api/bookings?email= : that person's bookings that have not ended yet.
exports.listByEmail = async (req, res) => {
  const { email } = matchedData(req);
  const now = new Date();
  const today = localDate(now);
  const nowMinute = minuteOfDay(now);

  // ponytail: no index on bookings.email, scans days from today on; add a multikey index when volume grows.
  const days = await DaySchedule.find({ date: { $gte: today }, 'bookings.email': email })
    .populate('resourceId', 'name')
    .lean();

  res.json(days
    .flatMap((day) => day.bookings
      .filter((b) => b.email === email && (day.date > today || b.end > nowMinute))
      .map((b) => ({ ...fullBooking(day.resourceId._id, day.date, b), resourceName: day.resourceId.name })))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start));
};

// DELETE /api/bookings/:id?email= : only the person who booked may cancel.
exports.cancel = async (req, res) => {
  const { id, email } = matchedData(req);

  // ponytail: no index on bookings._id, scans day documents; add a multikey index when volume grows.
  const pulled = await DaySchedule.findOneAndUpdate(
    { bookings: { $elemMatch: { _id: id, email } } },
    { $pull: { bookings: { _id: id } } },
    { projection: { _id: 1 } },
  ).lean();
  if (pulled) return res.status(204).end();

  const exists = await DaySchedule.exists({ 'bookings._id': id });
  if (exists) return res.status(403).json({ error: 'This booking belongs to someone else' });
  res.status(404).json({ error: 'Booking not found' });
};
