const mongoose = require('mongoose');

function notFound(req, res) {
  res.status(404).json({ error: 'Not found' });
}

// Every error leaves as { error, details? }.
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err instanceof mongoose.Error.ValidationError) {
    const details = Object.fromEntries(Object.entries(err.errors).map(([path, e]) => [path, e.message]));
    return res.status(400).json({ error: 'Validation failed', details });
  }
  if (err instanceof mongoose.Error.CastError) {
    return res.status(400).json({ error: `Invalid ${err.path}`, details: { [err.path]: err.message } });
  }
  if (err.code === 11000) {
    return res.status(409).json({ error: 'Already exists', details: err.keyValue });
  }
  // body-parser errors (malformed JSON, payload too large, ...) carry a 4xx status.
  if (err.status >= 400 && err.status < 500) {
    const error = err.type === 'entity.parse.failed' ? 'Malformed JSON body' : err.message;
    return res.status(err.status).json({ error });
  }

  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
}

module.exports = { notFound, errorHandler };
