require('dotenv').config({ quiet: true });
const app = require('./app');
const { connect } = require('./db');

const PORT = process.env.PORT || 5050;

const fail = (err) => {
  console.error('Failed to start:', err.message);
  process.exit(1);
};

connect(process.env.MONGO_URI)
  .then(() => app.listen(PORT, (err) => {
    if (err) return fail(err); // e.g. port already in use
    console.log(`GetMySlot API listening on :${PORT}`);
  }))
  .catch(fail);
