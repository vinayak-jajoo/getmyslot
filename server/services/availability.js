// Pure booking rules. Times are minutes from midnight; dates are "YYYY-MM-DD" in the
// server's time zone (the app has a single one). `now` is always passed in.

const SLOT_MINUTES = 30;
const MAX_MINUTES = 120;

// Half-open ranges [start, end): back-to-back bookings (10:00 end / 10:00 start) do not overlap.
const overlaps = (a, b) => a.start < b.end && b.start < a.end;

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const minuteOfDay = (d) => d.getHours() * 60 + d.getMinutes();

// Returns { field: message } for every rule broken; {} when the slot is valid.
function validateSlot(resource, date, start, end, now) {
  const errors = {};
  if (start % SLOT_MINUTES) errors.start = `Must be a multiple of ${SLOT_MINUTES} minutes`;
  if (end % SLOT_MINUTES) errors.end = `Must be a multiple of ${SLOT_MINUTES} minutes`;
  if (start >= end) errors.end ??= 'Must be after start';
  else if (end - start > MAX_MINUTES) errors.end ??= `Cannot be longer than ${MAX_MINUTES} minutes`;
  if (start < resource.openMinute) errors.start ??= 'Before opening time';
  if (end > resource.closeMinute) errors.end ??= 'After closing time';

  const today = localDate(now);
  if (date < today) errors.date = 'Date is in the past';
  else if (date === today && start < minuteOfDay(now)) errors.start ??= 'Start time is in the past';
  return errors;
}

// Earliest start (on the 30-minute grid, >= fromMinute) where `durationMinutes` fits
// before closing without overlapping a booking; null if nothing fits that day.
function nextAvailable(resource, bookings, durationMinutes, fromMinute) {
  const first = Math.ceil(Math.max(fromMinute, resource.openMinute) / SLOT_MINUTES) * SLOT_MINUTES;
  for (let start = first; start + durationMinutes <= resource.closeMinute; start += SLOT_MINUTES) {
    const slot = { start, end: start + durationMinutes };
    if (!bookings.some((b) => overlaps(slot, b))) return start;
  }
  return null;
}

module.exports = { overlaps, validateSlot, nextAvailable, localDate, minuteOfDay };
