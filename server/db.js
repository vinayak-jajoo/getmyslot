const mongoose = require('mongoose');
const Resource = require('./models/Resource');
const DaySchedule = require('./models/DaySchedule');

// The double-booking guarantee relies on the unique (date, resourceId) index,
// so indexes are built before anything is allowed to write.
async function connect(uri) {
  await mongoose.connect(uri);
  await Promise.all([Resource.init(), DaySchedule.init()]);
}

module.exports = { connect };
