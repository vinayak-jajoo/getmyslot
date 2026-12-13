const Resource = require('../models/Resource');

exports.list = async (req, res) => {
  res.json(await Resource.find().sort({ name: 1 }));
};

// Validation is the schema's job: a ValidationError becomes 400 in middleware/errors.js.
exports.create = async (req, res) => {
  const { name, type, capacity, openMinute, closeMinute } = req.body ?? {};
  res.status(201).json(await Resource.create({ name, type, capacity, openMinute, closeMinute }));
};
