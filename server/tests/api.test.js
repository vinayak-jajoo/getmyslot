require('dotenv').config({ quiet: true }); // so MONGO_URI_TEST can come from .env
const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../app');
const { connect } = require('../db');
const Resource = require('../models/Resource');
const DaySchedule = require('../models/DaySchedule');

const MONGO_URI_TEST = process.env.MONGO_URI_TEST || 'mongodb://localhost:27017/getmyslot_test';

// This file drops the database it runs against, so refuse anything not named *_test
// (thrown at load time so no hook, including the drop in afterAll, ever runs).
const dbName = new URL(MONGO_URI_TEST).pathname.slice(1);
if (!dbName.endsWith('_test')) throw new Error(`Refusing to run API tests against database "${dbName}"`);

const DAY = '2099-01-05'; // far future: never "in the past", whatever the clock says

// The tests use their own key, whatever .env says; requireAdmin reads it per request.
process.env.ADMIN_KEY = 'test-admin-key';
const admin = (key = process.env.ADMIN_KEY) => request(app).post('/api/resources').set('x-admin-key', key);

beforeAll(async () => {
  await connect(MONGO_URI_TEST);
  // Start clean even if a previous run was killed before afterAll. deleteMany, not
  // dropDatabase: the unique indexes connect() just built must stay.
  await Promise.all([Resource.deleteMany(), DaySchedule.deleteMany()]);
}, 40000);

afterAll(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

describe('POST /api/resources admin key', () => {
  const room = { name: 'Key Room', type: 'room', capacity: 2 };

  test('201 with the admin key', async () => {
    expect((await admin().send(room)).status).toBe(201);
  });

  test('401 without the key, and nothing is created', async () => {
    const res = await request(app).post('/api/resources').send({ ...room, name: 'No Key Room' });
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'Admin key required' });
    expect(await Resource.exists({ name: 'No Key Room' })).toBeNull();
  });

  test('401 with a wrong key', async () => {
    const res = await admin('wrong-key').send({ ...room, name: 'Wrong Key Room' });
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'Admin key required' });
  });

  afterAll(() => Resource.deleteMany({ name: room.name }));
});

describe('resources', () => {
  test('POST creates a resource with default hours', async () => {
    const res = await admin().send({ name: 'Alpha Room', type: 'room', capacity: 6 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: 'Alpha Room', type: 'room', capacity: 6, openMinute: 540, closeMinute: 1080 });
    expect(res.body._id).toEqual(expect.any(String));
  });

  test('POST returns per-field errors', async () => {
    const res = await admin().send({ name: '', type: 'office', capacity: 0 });
    expect(res.status).toBe(400);
    expect(res.body.error).toEqual(expect.any(String));
    expect(Object.keys(res.body.details).sort()).toEqual(['capacity', 'name', 'type']);
  });

  test('POST rejects a fractional capacity', async () => {
    const res = await admin().send({ name: 'Frac', type: 'lab', capacity: 2.5 });
    expect(res.status).toBe(400);
    expect(res.body.details).toHaveProperty('capacity');
  });

  test('POST rejects closing at or before opening', async () => {
    const res = await admin().send({ name: 'Backwards', type: 'room', capacity: 4, openMinute: 1000, closeMinute: 600 });
    expect(res.status).toBe(400);
    expect(res.body.details).toHaveProperty('closeMinute');
  });

  test('POST with a duplicate name is 409', async () => {
    const res = await admin().send({ name: 'Alpha Room', type: 'lab', capacity: 3 });
    expect(res.status).toBe(409);
    expect(res.body.error).toEqual(expect.any(String));
  });

  test('POST with a name differing only in case is 409', async () => {
    try {
      expect((await admin().send({ name: 'Huddle Room', type: 'room', capacity: 4 })).status).toBe(201);
      const res = await admin().send({ name: 'huddle room', type: 'room', capacity: 4 });
      expect(res.status).toBe(409);
      expect(res.body.error).toEqual(expect.any(String));
    } finally {
      await Resource.deleteMany({ name: /^huddle room$/i }); // later tests expect only their own rooms
    }
  });

  test('POST with malformed JSON is 400', async () => {
    const res = await admin().set('Content-Type', 'application/json').send('{"name":');
    expect(res.status).toBe(400);
    expect(res.body.error).toEqual(expect.any(String));
  });

  test('GET lists resources sorted by name', async () => {
    await Resource.create({ name: 'Aardvark Lab', type: 'lab', capacity: 10 });
    const res = await request(app).get('/api/resources');
    expect(res.status).toBe(200);
    expect(res.body.map((r) => r.name)).toEqual(['Aardvark Lab', 'Alpha Room']);
  });
});

describe('GET /api/schedule', () => {
  test('returns every resource with its bookings that day, sorted, without emails', async () => {
    const alpha = await Resource.findOne({ name: 'Alpha Room' });
    const booking = (title, start, end) => ({ title, name: 'Ann', email: 'ann@example.com', attendees: 2, start, end });
    await DaySchedule.create({ resourceId: alpha._id, date: DAY, bookings: [booking('Later', 660, 720), booking('Earlier', 540, 600)] });
    await DaySchedule.create({ resourceId: alpha._id, date: '2099-01-06', bookings: [booking('Other day', 540, 600)] });

    const res = await request(app).get(`/api/schedule?date=${DAY}`);
    expect(res.status).toBe(200);
    expect(res.body.map((r) => r.name)).toEqual(['Aardvark Lab', 'Alpha Room']);
    expect(res.body[0].bookings).toEqual([]);
    expect(res.body[1].bookings.map((b) => b.title)).toEqual(['Earlier', 'Later']);
    expect(res.body[1].bookings[0]).toEqual({ id: expect.any(String), title: 'Earlier', name: 'Ann', attendees: 2, start: 540, end: 600 });
    expect(JSON.stringify(res.body)).not.toContain('ann@example.com');
  });

  test.each([
    ['missing', ''],
    ['malformed', '?date=05-01-2099'],
    ['not a real day', '?date=2099-02-30'],
    ['repeated', `?date=${DAY}&date=${DAY}`],
  ])('400 when date is %s', async (_, qs) => {
    const res = await request(app).get(`/api/schedule${qs}`);
    expect(res.status).toBe(400);
    expect(res.body.details).toHaveProperty('date');
  });
});

describe('bookings', () => {
  let room; // capacity 4, open 09:00-18:00
  const valid = { date: '2099-03-01', start: 600, end: 660, attendees: 2, email: ' Bob@Example.com ', title: 'Standup', name: 'Bob' };
  const book = (overrides) => request(app).post('/api/bookings').send({ resourceId: room._id, ...valid, ...overrides });

  beforeAll(async () => {
    room = (await admin().send({ name: 'Booking Room', type: 'room', capacity: 4 })).body;
  });

  describe('POST /api/bookings', () => {
    test('201 returns the booking, email normalized', async () => {
      const res = await book();
      expect(res.status).toBe(201);
      expect(res.body).toEqual({
        id: expect.any(String), resourceId: room._id, date: '2099-03-01', title: 'Standup', name: 'Bob',
        email: 'bob@example.com', attendees: 2, start: 600, end: 660, createdAt: expect.any(String),
      });
    });

    test('409 for the same slot, with the conflict and next available start', async () => {
      const res = await book({ title: 'Clash' });
      expect(res.status).toBe(409);
      expect(res.body).toEqual({
        error: expect.any(String),
        conflict: { id: expect.any(String), title: 'Standup', name: 'Bob', attendees: 2, start: 600, end: 660 },
        nextAvailable: 660,
      });
      expect(JSON.stringify(res.body)).not.toContain('bob@example.com');
    });

    test('409 for a partial overlap', async () => {
      const res = await book({ start: 630, end: 690 });
      expect(res.status).toBe(409);
      expect(res.body.nextAvailable).toBe(660);
    });

    test('back-to-back bookings on both sides are allowed', async () => {
      expect((await book({ start: 540, end: 600 })).status).toBe(201);
      expect((await book({ start: 660, end: 720 })).status).toBe(201);
    });

    test('nextAvailable is null when nothing fits later that day', async () => {
      expect((await book({ date: '2099-03-02', start: 960, end: 1080 })).status).toBe(201);
      const res = await book({ date: '2099-03-02', start: 1020, end: 1080 });
      expect(res.status).toBe(409);
      expect(res.body.nextAvailable).toBeNull();
    });

    test.each([
      ['start', { start: 545 }],
      ['start', { start: [600, 630] }],
      ['end', { end: 610 }],
      ['end', { start: 660, end: 600 }],
      ['end', { start: 540, end: 690 }],
      ['start', { start: 480, end: 540 }],
      ['end', { start: 1050, end: 1110 }],
      ['date', { date: '2000-01-01' }],
      ['date', { date: '2099-02-30' }],
      ['attendees', { attendees: 5 }],
      ['attendees', { attendees: 0 }],
      ['email', { email: 'not-an-email' }],
      ['email', { email: { $ne: '' } }],
      ['title', { title: 'x'.repeat(101) }],
      ['title', { title: '   ' }],
      ['title', { title: ['a'] }],
      ['name', { name: undefined }],
      ['name', { name: 'x'.repeat(101) }],
    ])('400 with a %s error for %j', async (field, overrides) => {
      const res = await book({ date: '2099-03-03', ...overrides });
      expect(res.status).toBe(400);
      expect(res.body.error).toEqual(expect.any(String));
      expect(res.body.details).toHaveProperty(field);
    });

    test('a title of exactly 100 characters is accepted', async () => {
      expect((await book({ date: '2099-03-04', title: 'x'.repeat(100) })).status).toBe(201);
    });

    test('400 reports every failing field at once', async () => {
      const res = await book({ email: 'nope', title: '', attendees: 0 });
      expect(res.status).toBe(400);
      expect(Object.keys(res.body.details).sort()).toEqual(['attendees', 'email', 'title']);
    });

    test('400 for a malformed resource id', async () => {
      const res = await book({ resourceId: 'abc' });
      expect(res.status).toBe(400);
      expect(res.body.details).toHaveProperty('resourceId');
    });

    test('404 for an unknown resource', async () => {
      const res = await book({ resourceId: new mongoose.Types.ObjectId().toString() });
      expect(res.status).toBe(404);
      expect(res.body.error).toEqual(expect.any(String));
    });
  });

  describe('GET /api/bookings?email=', () => {
    test("returns only that person's upcoming bookings, sorted, with the resource name", async () => {
      const carol = { email: 'carol@example.com', name: 'Carol' };
      expect((await book({ ...carol, date: '2099-04-02', start: 600, end: 660 })).status).toBe(201);
      expect((await book({ ...carol, date: '2099-04-01', start: 540, end: 600 })).status).toBe(201);
      expect((await book({ email: 'dave@example.com', date: '2099-04-01', start: 600, end: 660 })).status).toBe(201);
      // A past booking can't be made through the API, so insert it directly.
      await DaySchedule.create({
        resourceId: room._id, date: '2000-01-01',
        bookings: [{ title: 'Old', name: 'Carol', email: 'carol@example.com', attendees: 1, start: 540, end: 600 }],
      });

      const res = await request(app).get('/api/bookings?email=CAROL@example.com');
      expect(res.status).toBe(200);
      expect(res.body.map((b) => [b.date, b.start])).toEqual([['2099-04-01', 540], ['2099-04-02', 600]]);
      expect(res.body[0]).toMatchObject({ email: 'carol@example.com', resourceId: room._id, resourceName: 'Booking Room' });
    });

    test('sorts by time across resources on the same day', async () => {
      const second = await Resource.create({ name: 'Second Room', type: 'room', capacity: 4 });
      const frank = { email: 'frank@example.com', date: '2099-04-10' };
      // Booking Room's day document is created first, so storage order would put 15:00 first.
      expect((await book({ ...frank, start: 900, end: 960 })).status).toBe(201);
      expect((await book({ ...frank, resourceId: second._id.toString(), start: 540, end: 600 })).status).toBe(201);

      const res = await request(app).get('/api/bookings?email=frank@example.com');
      expect(res.body.map((b) => [b.resourceName, b.start])).toEqual([['Second Room', 540], ['Booking Room', 900]]);
    });

    test.each(['', '?email=nope'])('400 for email query %j', async (qs) => {
      const res = await request(app).get(`/api/bookings${qs}`);
      expect(res.status).toBe(400);
      expect(res.body.details).toHaveProperty('email');
    });
  });

  describe('DELETE /api/bookings/:id?email=', () => {
    test('403 for someone else, 204 for the owner, then 404; the slot is free again', async () => {
      const slot = { date: '2099-05-01', start: 600, end: 660, email: 'erin@example.com' };
      const { body: booking } = await book(slot);

      const other = await request(app).delete(`/api/bookings/${booking.id}?email=mallory@example.com`);
      expect(other.status).toBe(403);
      expect(other.body.error).toEqual(expect.any(String));

      const own = await request(app).delete(`/api/bookings/${booking.id}?email=ERIN@example.com`);
      expect(own.status).toBe(204);

      const again = await request(app).delete(`/api/bookings/${booking.id}?email=erin@example.com`);
      expect(again.status).toBe(404);

      expect((await book(slot)).status).toBe(201);
    });

    test('400 for a malformed id', async () => {
      const res = await request(app).delete('/api/bookings/not-an-id?email=erin@example.com');
      expect(res.status).toBe(400);
      expect(res.body.details).toHaveProperty('id');
    });

    test('400 without an email', async () => {
      const res = await request(app).delete(`/api/bookings/${new mongoose.Types.ObjectId()}`);
      expect(res.status).toBe(400);
      expect(res.body.details).toHaveProperty('email');
    });
  });
});

describe('concurrency (no transactions, standalone MongoDB)', () => {
  let lab;
  const attempt = (i, slot) => request(app).post('/api/bookings').send({
    resourceId: lab._id, attendees: 1, title: `Attempt ${i}`, name: `User ${i}`, email: `user${i}@example.com`, ...slot,
  });

  beforeAll(async () => {
    lab = (await admin().send({ name: 'Race Lab', type: 'lab', capacity: 10 })).body;
  });

  test('10 parallel POSTs for the same slot: exactly one 201 and nine 409', async () => {
    // First booking of the day, so the day-document upsert races too.
    const slot = { date: '2099-06-01', start: 600, end: 660 };
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => attempt(i, slot)));
    const statuses = results.map((r) => r.status);

    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(9);
    const days = await DaySchedule.find({ resourceId: lab._id, date: slot.date }).lean();
    expect(days).toHaveLength(1);
    expect(days[0].bookings).toHaveLength(1);
  });

  test('parallel overlapping requests never store overlapping bookings', async () => {
    const date = '2099-06-02';
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => {
      const start = 540 + 30 * (i % 5); // 09:00..11:00, each 60 min, overlapping its neighbours
      return attempt(i, { date, start, end: start + 60 });
    }));
    const created = results.filter((r) => r.status === 201).length;
    expect(created + results.filter((r) => r.status === 409).length).toBe(10);

    const { bookings } = await DaySchedule.findOne({ resourceId: lab._id, date }).lean();
    expect(bookings).toHaveLength(created);
    const sorted = [...bookings].sort((a, b) => a.start - b.start);
    sorted.slice(1).forEach((b, i) => expect(b.start).toBeGreaterThanOrEqual(sorted[i].end));
  });
});

test('unknown route is 404 JSON', async () => {
  const res = await request(app).get('/api/nope');
  expect(res.status).toBe(404);
  expect(res.body).toEqual({ error: 'Not found' });
});
