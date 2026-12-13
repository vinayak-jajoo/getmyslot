// npm run seed : upserts the sample rooms/labs by name. Safe to re-run; never touches bookings.
require('dotenv').config({ quiet: true });
const mongoose = require('mongoose');
const { connect } = require('../db');
const Resource = require('../models/Resource');

const resources = [
  { name: 'Huddle Room', type: 'room', capacity: 4, openMinute: 540, closeMinute: 1080 },
  { name: 'Conference Room', type: 'room', capacity: 12, openMinute: 540, closeMinute: 1080 },
  { name: 'Chemistry Lab', type: 'lab', capacity: 20, openMinute: 480, closeMinute: 1020 },
  { name: 'Computer Lab', type: 'lab', capacity: 30, openMinute: 480, closeMinute: 1260 },
];

async function seed() {
  await connect(process.env.MONGO_URI);
  const result = await Resource.bulkWrite(resources.map((r) => ({
    updateOne: { filter: { name: r.name }, update: { $set: r }, upsert: true },
  })));
  console.log(`Seeded ${resources.length} resources: ${result.upsertedCount} created, ${result.modifiedCount} updated.`);
}

seed()
  .catch((err) => {
    console.error('Seed failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
