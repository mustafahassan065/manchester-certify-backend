const { verifyToken } = require('../utils/jwt');

function extractToken(req) {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    return header.split(' ')[1];
  }
  if (req.query.token) {
    return req.query.token;
  }
  return null;
}

function authenticate(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ success: false, message: 'No token provided.' });
  }
  try {
    const decoded = verifyToken(token);
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ success: false, message: 'Invalid or expired token.' });
  }
}

function requireAdmin(req, res, next) {
  authenticate(req, res, () => {
    if (req.user.userType !== 'admin') {
      return res.status(403).json({ success: false, message: 'Admin access required.' });
    }
    next();
  });
}

function requireAssessor(req, res, next) {
  authenticate(req, res, () => {
    if (req.user.userType !== 'assessor') {
      return res.status(403).json({ success: false, message: 'Assessor access required.' });
    }
    next();
  });
}

module.exports = { authenticate, requireAdmin, requireAssessor };