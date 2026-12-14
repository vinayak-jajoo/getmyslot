const router = require('express').Router();
const { body, query, param } = require('express-validator');
const validate = require('../middleware/validate');
const requireAdmin = require('../middleware/admin');
const resources = require('../controllers/resources');
const bookings = require('../controllers/bookings');

// express-validator runs standard validators on each element of an array value, so every
// field is first checked to be a single value (a string, or for integers: not an array).
const str = (chain, msg) => chain.isString().withMessage(msg).bail();
const int = (field, opts, msg) => body(field)
  .not().isArray().withMessage(msg).bail()
  .isInt(opts).withMessage(msg).toInt();
const date = (chain) => str(chain, 'Must be a date as YYYY-MM-DD')
  .isDate({ format: 'YYYY-MM-DD', strictMode: true }).withMessage('Must be a date as YYYY-MM-DD');
const email = (chain) => str(chain, 'Must be a valid email')
  .trim().isEmail().withMessage('Must be a valid email').toLowerCase();
const objectId = (chain, msg) => str(chain, msg).isMongoId().withMessage(msg);
const minute = 'Must be whole minutes from midnight (0-1440)';

router.get('/resources', resources.list);
router.post('/resources', requireAdmin, resources.create);

router.get('/schedule', date(query('date')), validate, bookings.schedule);

router.post(
  '/bookings',
  objectId(body('resourceId'), 'Invalid resource id'),
  date(body('date')),
  int('start', { min: 0, max: 1440 }, minute),
  int('end', { min: 0, max: 1440 }, minute),
  int('attendees', { min: 1 }, 'Must be a whole number of at least 1'),
  email(body('email')),
  str(body('title'), 'Required').trim().notEmpty().withMessage('Required')
    .isLength({ max: 100 }).withMessage('At most 100 characters'),
  str(body('name'), 'Required').trim().notEmpty().withMessage('Required')
    .isLength({ max: 100 }).withMessage('At most 100 characters'),
  validate,
  bookings.create,
);
router.get('/bookings', email(query('email')), validate, bookings.listByEmail);
router.delete('/bookings/:id', objectId(param('id'), 'Invalid booking id'), email(query('email')), validate, bookings.cancel);

module.exports = router;
