const jwt = require('jsonwebtoken');

function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ success: false, message: 'Authentication required' });
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    return next();
  } catch {
    return res.status(401).json({ success: false, message: 'Invalid or expired token' });
  }
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ success: false, message: 'Admin access required' });
  next();
}

function authenticateEtl(req, res, next) {
  const supplied = req.get('x-etl-token');
  const expected = process.env.ETL_API_TOKEN;
  if (!expected || !supplied || supplied.length !== expected.length) {
    return res.status(401).json({ success: false, message: 'Invalid ETL credentials' });
  }
  const crypto = require('crypto');
  if (!crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) {
    return res.status(401).json({ success: false, message: 'Invalid ETL credentials' });
  }
  next();
}

module.exports = { authenticate, requireAdmin, authenticateEtl };
