// node --test client/src/util.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays, daySummary, defaultMinutes, durationOptions, findSlots, fmtDate, fmtDayMonth, fmtLongDate, fmtWeekday,
  gridRange, isDate, people, roomStatus, rowCells, validateBooking, weekDays,
} from './util.js';

const room = (extra) => ({ name: 'Room A', capacity: 4, openMinute: 540, closeMinute: 660, bookings: [], ...extra });
const kinds = (cells) => cells.map((c) => `${c.start}:${c.kind}${c.span > 1 ? `x${c.span}` : ''}`);

test('dates', () => {
  assert.equal(fmtDate('2026-12-14'), 'Mon 14 Dec 2026');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(isDate('2026-12-14'), true);
  for (const bad of ['0002-12-14', '2026-02-30', '2026-1-5', '', null]) assert.equal(isDate(bad), false, String(bad));
});

test('people', () => {
  assert.equal(people(1), '1 person');
  assert.equal(people(0), '0 people');
  assert.equal(people(12), '12 people');
});

test('gridRange spans earliest opening to latest closing', () => {
  assert.deepEqual(gridRange([room(), room({ openMinute: 480, closeMinute: 1260 })]), { start: 480, end: 1260 });
});

test('rowCells: closed outside hours, one cell per booking', () => {
  const r = room({ bookings: [{ id: 'b', title: 'Standup', start: 570, end: 630 }] });
  const cells = rowCells(r, { start: 480, end: 720 }, '2099-01-05', new Date(2026, 11, 14, 12));
  assert.deepEqual(kinds(cells), ['480:closed', '510:closed', '540:free', '570:bookedx2', '630:free', '660:closed', '690:closed']);
});

test('rowCells: past matches the server (start < current minute)', () => {
  const at = (h, m) => kinds(rowCells(room(), { start: 540, end: 660 }, '2026-12-14', new Date(2026, 11, 14, h, m)));
  assert.deepEqual(at(10, 0), ['540:past', '570:past', '600:free', '630:free']);
  assert.deepEqual(at(10, 1), ['540:past', '570:past', '600:past', '630:free']);
  assert.deepEqual(kinds(rowCells(room(), { start: 540, end: 660 }, '2026-12-13', new Date(2026, 11, 14, 8))),
    ['540:past', '570:past', '600:past', '630:past']);
});

test('durationOptions: touching is fine, overlap and closing are not', () => {
  const r = room({ bookings: [{ title: 'Standup', start: 630, end: 660 }] });
  assert.deepEqual(durationOptions(r, 540).map((o) => [o.label, o.reason]), [
    ['30m', null], ['1h', null], ['1.5h', null], ['2h', 'Overlaps Standup 10:30–11:00'],
  ]);
  assert.deepEqual(durationOptions(room(), 600).map((o) => o.reason), [null, null, 'Past closing 11:00', 'Past closing 11:00']);
});

test('validateBooking uses the server messages', () => {
  const ok = { title: 'Sync', name: 'Ann', email: 'ann@example.com', attendees: '4' };
  assert.deepEqual(validateBooking(ok, room()), { title: null, name: null, email: null, attendees: null });
  assert.deepEqual(validateBooking({ title: ' ', name: 'x'.repeat(101), email: 'ann@x', attendees: '1.5' }, room()), {
    title: 'Required',
    name: 'At most 100 characters',
    email: 'Must be a valid email',
    attendees: 'Must be a whole number of at least 1',
  });
  assert.equal(validateBooking({ ...ok, attendees: '5' }, room()).attendees, 'Room A seats at most 4 people');
  assert.equal(validateBooking({ ...ok, attendees: '2' }, room({ capacity: 1 })).attendees, 'Room A seats at most 1 person');
  assert.equal(validateBooking({ ...ok, attendees: '0' }, room()).attendees, 'Must be a whole number of at least 1');
  // Like the server: a 1-letter TLD fails; an emoji counts as one character.
  assert.equal(validateBooking({ ...ok, email: 'ann@example.c' }, room()).email, 'Must be a valid email');
  assert.equal(validateBooking({ ...ok, title: '🙂'.repeat(100) }, room()).title, null);
  assert.equal(validateBooking({ ...ok, title: '🙂'.repeat(101) }, room()).title, 'At most 100 characters');
});

test('week and long date formats', () => {
  assert.equal(fmtWeekday('2026-12-14'), 'Monday');
  assert.equal(fmtLongDate('2026-12-14'), '14 December 2026');
  assert.equal(fmtDayMonth('2026-12-14'), '14 Dec');
  const week = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'];
  assert.deepEqual(weekDays('2026-12-14'), week); // Monday
  assert.deepEqual(weekDays('2026-12-20'), week); // Sunday stays in the same week
  assert.deepEqual(weekDays('2027-01-01'), // Friday, across the year end
    ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
});

test('roomStatus: free until, back-to-back in use, closed', () => {
  const r = room({
    openMinute: 540,
    closeMinute: 1080,
    // out of order on purpose
    bookings: [{ start: 840, end: 900 }, { start: 660, end: 720 }, { start: 600, end: 660 }],
  });
  assert.deepEqual(roomStatus(r, 500), { kind: 'closed' });
  assert.deepEqual(roomStatus(r, 540), { kind: 'free', until: 600 });
  assert.deepEqual(roomStatus(r, 600), { kind: 'busy', freeAt: 720 }); // 600–660 then 660–720
  assert.deepEqual(roomStatus(r, 659), { kind: 'busy', freeAt: 720 });
  assert.deepEqual(roomStatus(r, 720), { kind: 'free', until: 840 }); // end is exclusive
  assert.deepEqual(roomStatus(r, 900), { kind: 'free', until: 1080 });
  assert.deepEqual(roomStatus(r, 1080), { kind: 'closed' });
  assert.deepEqual(roomStatus(room({ closeMinute: 1080, bookings: [{ start: 1020, end: 1080 }] }), 1030),
    { kind: 'busy', freeAt: null }); // in use until closing
  const chain = room({ closeMinute: 1080, bookings: [{ start: 1020, end: 1080 }, { start: 960, end: 1020 }] });
  assert.deepEqual(roomStatus(chain, 970), { kind: 'busy', freeAt: null }); // back-to-back up to closing
  assert.deepEqual(roomStatus(room({ bookings: [{ start: 540, end: 600 }] }), 540), { kind: 'busy', freeAt: 600 });
  assert.deepEqual(roomStatus(room({ closeMinute: 1075 }), 1070), { kind: 'free', until: 1075 }); // off-grid closing
});

test('defaultMinutes: preferred if it fits, else 1h, else 30m', () => {
  const r = room({ bookings: [{ title: 'Standup', start: 630, end: 660 }] });
  assert.equal(defaultMinutes(r, 540, 90), 90); // 540–630 touches the booking
  assert.equal(defaultMinutes(r, 540, 120), 60); // 540–660 overlaps
  assert.equal(defaultMinutes(r, 540), 60);
  assert.equal(defaultMinutes(r, 600), 30); // 600–660 overlaps
  assert.equal(defaultMinutes(room(), 630, 60), 30); // 30 minutes before closing
});

test('findSlots: capacity, overlap, closing and past', () => {
  const a = room({ bookings: [{ start: 570, end: 600 }] }); // Room A, seats 4
  const b = room({ name: 'Room B', capacity: 10 });
  const fmt = (slots) => slots.map((s) => `${s.room.name}@${s.start}`);
  const future = new Date(2026, 11, 14, 8);
  assert.deepEqual(fmt(findSlots([a, b], '2099-01-05', future, 60, 6)), ['Room B@540', 'Room B@570', 'Room B@600']);
  assert.deepEqual(fmt(findSlots([a, b], '2099-01-05', future, 60, null)),
    ['Room B@540', 'Room B@570', 'Room A@600', 'Room B@600']);
  const at1001 = new Date(2026, 11, 14, 10, 1);
  assert.deepEqual(fmt(findSlots([a, b], '2026-12-14', at1001, 60, null)), []);
  assert.deepEqual(fmt(findSlots([a, b], '2026-12-14', at1001, 30, null)), ['Room A@630', 'Room B@630']);
  assert.deepEqual(findSlots([], '2099-01-05', future, 60, null), []);
  // Capacity equal to attendees fits; 2h only fits where it ends by closing; different hours share a grid.
  assert.deepEqual(fmt(findSlots([a], '2099-01-05', future, 30, 4)), ['Room A@540', 'Room A@600', 'Room A@630']);
  assert.deepEqual(fmt(findSlots([b], '2099-01-05', future, 120, null)), ['Room B@540']);
  const late = room({ name: 'Late', openMinute: 600, closeMinute: 720 });
  assert.deepEqual(fmt(findSlots([b, late], '2099-01-05', future, 120, null)), ['Room B@540', 'Late@600']);
  // "now" exactly on a slot start: that slot is still bookable.
  assert.deepEqual(fmt(findSlots([b], '2026-12-14', new Date(2026, 11, 14, 10, 0), 30, null)), ['Room B@600', 'Room B@630']);
});

test('daySummary counts bookable time only', () => {
  const a = room({ bookings: [{ start: 570, end: 600 }] });
  const b = room({ name: 'Room B' });
  assert.deepEqual(daySummary([a, b], '2099-01-05', new Date(2026, 11, 14, 8)), { rooms: 2, bookings: 1, freeHours: 3.5 });
  assert.deepEqual(daySummary([a, b], '2026-12-14', new Date(2026, 11, 14, 10, 1)), { rooms: 2, bookings: 1, freeHours: 1 });
  assert.deepEqual(daySummary([a, b], '2026-12-13', new Date(2026, 11, 14, 8)), { rooms: 2, bookings: 1, freeHours: 0 });
  assert.deepEqual(daySummary([], '2099-01-05', new Date()), { rooms: 0, bookings: 0, freeHours: 0 });
});
