// Pure helpers. Dates are "YYYY-MM-DD" local dates; times are minutes from midnight,
// the same units the server uses. The rules mirror server/services/availability.js.

export const SLOT = 30;
export const DURATIONS = [30, 60, 90, 120]; // the server allows at most 120 minutes
export const durationLabel = (m) => (m < 60 ? `${m}m` : `${m / 60}h`); // 30m, 1h, 1.5h, 2h
export const people = (n) => `${n} ${n === 1 ? 'person' : 'people'}`;

const pad = (n) => String(n).padStart(2, '0');
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAYS = WEEKDAYS.map((d) => d.slice(0, 3));
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September',
  'October', 'November', 'December'];
const MONTHS = MONTHS_LONG.map((m) => m.slice(0, 3));

export const toISODate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = (now = new Date()) => toISODate(now);
export const minuteOfDay = (d) => d.getHours() * 60 + d.getMinutes();
const parseDate = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s ?? '') && toISODate(parseDate(s)) === s;
export const addDays = (s, n) => {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return toISODate(d);
};

export const fmtTime = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
export const fmtRange = (start, end) => `${fmtTime(start)}–${fmtTime(end)}`;
export const fmtDate = (s) => {
  const d = parseDate(s);
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};
export const fmtWeekday = (s) => WEEKDAYS[parseDate(s).getDay()]; // "Monday"
export const fmtDayMonth = (s) => {
  const d = parseDate(s);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`; // "14 Dec"
};
export const fmtLongDate = (s) => {
  const d = parseDate(s);
  return `${d.getDate()} ${MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`; // "14 December 2026"
};

// The 7 dates, Monday to Sunday, of the week `date` falls in.
export function weekDays(date) {
  const monday = addDays(date, -((parseDate(date).getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

const overlaps = (a, b) => a.start < b.end && b.start < a.end;

// Grid columns: earliest opening to latest closing across all rooms, on the 30-minute grid.
export function gridRange(rooms) {
  return {
    start: Math.floor(Math.min(...rooms.map((r) => r.openMinute)) / SLOT) * SLOT,
    end: Math.ceil(Math.max(...rooms.map((r) => r.closeMinute)) / SLOT) * SLOT,
  };
}

// One room's row: { kind: free | booked | past | closed, start, span, booking? }.
// "past" matches the server: today and start < the current minute, or an earlier date.
export function rowCells(room, range, date, now) {
  const todayStr = today(now);
  const nowMin = minuteOfDay(now);
  const cells = [];
  for (let m = range.start; m < range.end;) {
    const booking = room.bookings.find((b) => b.start <= m && m < b.end);
    if (booking) {
      const end = Math.min(booking.end, range.end);
      cells.push({ kind: 'booked', start: m, span: (end - m) / SLOT, booking });
      m = end;
      continue;
    }
    let kind = 'free';
    if (m < room.openMinute || m + SLOT > room.closeMinute) kind = 'closed';
    else if (date < todayStr || (date === todayStr && m < nowMin)) kind = 'past';
    cells.push({ kind, start: m, span: 1 });
    m += SLOT;
  }
  return cells;
}

// Duration chips for a booking starting at `start`; `reason` is set when it can't be booked.
export function durationOptions(room, start) {
  return DURATIONS.map((minutes) => {
    const end = start + minutes;
    const clash = room.bookings.find((b) => overlaps(b, { start, end }));
    let reason = null;
    if (clash) reason = `Overlaps ${clash.title} ${fmtRange(clash.start, clash.end)}`;
    else if (end > room.closeMinute) reason = `Past closing ${fmtTime(room.closeMinute)}`;
    return { minutes, end, label: durationLabel(minutes), reason };
  });
}

// What the drawer starts with at `start` (and what the hover preview shows):
// `preferred` if it fits there, else 1h if it fits, else 30m (a free cell always fits 30m).
export function defaultMinutes(room, start, preferred) {
  const options = durationOptions(room, start);
  const fits = (m) => options.some((o) => o.minutes === m && !o.reason);
  if (preferred && fits(preferred)) return preferred;
  return fits(60) ? 60 : 30;
}

// Right now, for today's row header. `freeAt: null` means in use until closing.
export function roomStatus(room, nowMin) {
  if (nowMin < room.openMinute || nowMin >= room.closeMinute) return { kind: 'closed' };
  const sorted = [...room.bookings].sort((a, b) => a.start - b.start);
  const current = sorted.find((b) => b.start <= nowMin && nowMin < b.end);
  if (!current) {
    const next = sorted.find((b) => b.start > nowMin);
    return { kind: 'free', until: next ? next.start : room.closeMinute };
  }
  let freeAt = current.end; // follow back-to-back bookings
  for (const b of sorted) if (b.start === freeAt) freeAt = b.end;
  return { kind: 'busy', freeAt: freeAt >= room.closeMinute ? null : freeAt };
}

// Every free start where `minutes` fits, in rooms that seat `attendees` (any room when empty),
// earliest first, then by room name.
export function findSlots(rooms, date, now, minutes, attendees) {
  if (!rooms.length) return [];
  const range = gridRange(rooms);
  const slots = [];
  for (const room of rooms) {
    if (attendees && room.capacity < attendees) continue;
    for (const cell of rowCells(room, range, date, now)) {
      if (cell.kind !== 'free') continue;
      const option = durationOptions(room, cell.start).find((o) => o.minutes === minutes);
      if (option && !option.reason) slots.push({ room, start: cell.start });
    }
  }
  return slots.sort((a, b) => a.start - b.start || a.room.name.localeCompare(b.room.name));
}

// "4 rooms · 5 bookings · 28 free hours". Free = bookable: open, not booked, not past.
export function daySummary(rooms, date, now) {
  if (!rooms.length) return { rooms: 0, bookings: 0, freeHours: 0 };
  const range = gridRange(rooms);
  let freeCells = 0;
  for (const room of rooms) freeCells += rowCells(room, range, date, now).filter((c) => c.kind === 'free').length;
  return {
    rooms: rooms.length,
    bookings: rooms.reduce((n, r) => n + r.bookings.length, 0),
    freeHours: (freeCells * SLOT) / 60,
  };
}

// Same messages as the server's validators. Values are the raw input strings.
// The server (validator's isEmail) needs a top-level domain of 2+ letters, so "a@b.c" fails.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@.\d]{2,}$/;
// Count characters the way the server does (an emoji is one), not UTF-16 units.
const text = (v) => {
  const t = v.trim();
  if (!t) return 'Required';
  return [...t].length > 100 ? 'At most 100 characters' : null;
};
export function validateBooking({ title, name, email, attendees }, room) {
  const errors = {
    title: text(title),
    name: text(name),
    email: EMAIL.test(email.trim()) ? null : 'Must be a valid email',
    attendees: null,
  };
  const n = Number(attendees);
  if (!/^\d+$/.test(attendees.trim()) || n < 1) errors.attendees = 'Must be a whole number of at least 1';
  else if (n > room.capacity) errors.attendees = `${room.name} seats at most ${people(room.capacity)}`;
  return errors;
}

// Name and email are remembered between visits.
const KEY = 'getmyslot.me';
export function remembered() {
  try {
    return { name: '', email: '', ...JSON.parse(localStorage.getItem(KEY)) };
  } catch {
    return { name: '', email: '' };
  }
}
export function remember(patch) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...remembered(), ...patch }));
  } catch {
    // storage disabled: nothing is remembered
  }
}
