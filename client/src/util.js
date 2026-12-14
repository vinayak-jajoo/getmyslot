// Pure helpers. Dates are "YYYY-MM-DD" local dates; times are minutes from midnight,
// the same units the server uses. The rules mirror server/services/availability.js.

export const SLOT = 30;
const DURATIONS = [30, 60, 90, 120]; // the server allows at most 120 minutes

const pad = (n) => String(n).padStart(2, '0');
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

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
    return { minutes, end, label: minutes < 60 ? `${minutes}m` : `${minutes / 60}h`, reason };
  });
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
  else if (n > room.capacity) errors.attendees = `At most ${room.capacity} people fit in ${room.name}`;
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
