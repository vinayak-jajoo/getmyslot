// node --test client/src/util.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, durationOptions, fmtDate, gridRange, isDate, rowCells, validateBooking } from './util.js';

const room = (extra) => ({ name: 'Room A', capacity: 4, openMinute: 540, closeMinute: 660, bookings: [], ...extra });
const kinds = (cells) => cells.map((c) => `${c.start}:${c.kind}${c.span > 1 ? `x${c.span}` : ''}`);

test('dates', () => {
  assert.equal(fmtDate('2026-12-14'), 'Mon 14 Dec 2026');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(isDate('2026-12-14'), true);
  for (const bad of ['0002-12-14', '2026-02-30', '2026-1-5', '', null]) assert.equal(isDate(bad), false, String(bad));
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
  assert.equal(validateBooking({ ...ok, attendees: '5' }, room()).attendees, 'At most 4 people fit in Room A');
  assert.equal(validateBooking({ ...ok, attendees: '0' }, room()).attendees, 'Must be a whole number of at least 1');
  // Like the server: a 1-letter TLD fails; an emoji counts as one character.
  assert.equal(validateBooking({ ...ok, email: 'ann@example.c' }, room()).email, 'Must be a valid email');
  assert.equal(validateBooking({ ...ok, title: '🙂'.repeat(100) }, room()).title, null);
  assert.equal(validateBooking({ ...ok, title: '🙂'.repeat(101) }, room()).title, 'At most 100 characters');
});
