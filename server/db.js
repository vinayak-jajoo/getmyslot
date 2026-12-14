const mongoose = require('mongoose');
const Resource = require('./models/Resource');
const DaySchedule = require('./models/DaySchedule');

// The double-booking guarantee relies on the unique (date, resourceId) index,
// so indexes are built before anything is allowed to write.
// Resource uses syncIndexes so an older index on the same key (the case-sensitive
// name_1) is dropped and rebuilt as the case-insensitive one; init() would keep the old one.
async function connect(uri) {
  await mongoose.connect(uri);
  await Promise.all([Resource.syncIndexes(), DaySchedule.init()]);
}

module.exports = { connect };
