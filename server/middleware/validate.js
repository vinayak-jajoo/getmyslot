const { validationResult } = require('express-validator');

// Ends an express-validator chain: 400 with the first message for each failing field.
function validate(req, res, next) {
  const result = validationResult(req);
  if (result.isEmpty()) return next();
  const details = Object.fromEntries(Object.entries(result.mapped()).map(([field, e]) => [field, e.msg]));
  res.status(400).json({ error: 'Validation failed', details });
}

module.exports = validate;
