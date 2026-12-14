const { createHash, timingSafeEqual } = require('node:crypto');

const digest = (s) => createHash('sha256').update(String(s)).digest();

// Admin-only routes: the x-admin-key header must equal ADMIN_KEY. With no ADMIN_KEY set,
// nobody is admin. Hashing first gives equal-length buffers, so the compare is constant-time.
function requireAdmin(req, res, next) {
  const expected = process.env.ADMIN_KEY;
  const given = req.get('x-admin-key');
  if (expected && given && timingSafeEqual(digest(given), digest(expected))) return next();
  res.status(401).json({ error: 'Admin key required' });
}

module.exports = requireAdmin;
