const pool = require('../config/db');
const { comparePassword } = require('../utils/password');
const { signToken } = require('../utils/jwt');

async function adminLogin(req, res, next) {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required.' });
    }

    const result = await pool.query(
      'SELECT * FROM admin_users WHERE email = $1 AND is_active = true',
      [email]
    );
    const admin = result.rows[0];
    if (!admin) return res.status(401).json({ success: false, message: 'Invalid credentials.' });

    const isMatch = await comparePassword(password, admin.password_hash);
    if (!isMatch) return res.status(401).json({ success: false, message: 'Invalid credentials.' });

    const token = signToken({ id: admin.id, email: admin.email, role: admin.role, userType: 'admin' });

    res.json({
      success: true,
      token,
      user: { id: admin.id, name: admin.name, email: admin.email, role: admin.role },
    });
  } catch (err) {
    next(err);
  }
}

async function assessorLogin(req, res, next) {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required.' });
    }

    const result = await pool.query(
      'SELECT * FROM assessors WHERE email = $1 AND is_active = true',
      [email]
    );
    const assessor = result.rows[0];
    if (!assessor) return res.status(401).json({ success: false, message: 'Invalid credentials.' });

    const isMatch = await comparePassword(password, assessor.password_hash);
    if (!isMatch) return res.status(401).json({ success: false, message: 'Invalid credentials.' });

    const token = signToken({ id: assessor.id, email: assessor.email, userType: 'assessor' });

    res.json({
      success: true,
      token,
      user: { id: assessor.id, name: assessor.name, email: assessor.email, specialization: assessor.specialization },
    });
  } catch (err) {
    next(err);
  }
}

async function getMe(req, res, next) {
  try {
    const { userType, id } = req.user;
    const table = userType === 'admin' ? 'admin_users' : 'assessors';
    const extraCols = userType === 'admin' ? 'role' : 'specialization, phone';
    const result = await pool.query(
      `SELECT id, name, email, ${extraCols}, created_at FROM ${table} WHERE id = $1`,
      [id]
    );
    if (!result.rows[0]) return res.status(404).json({ success: false, message: 'User not found.' });
    res.json({ success: true, userType, user: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

module.exports = { adminLogin, assessorLogin, getMe };