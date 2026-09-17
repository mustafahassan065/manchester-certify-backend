const pool = require('../config/db');
const { hashPassword } = require('../utils/password');

// GET /api/admin/users — list all admin accounts
async function listAdminUsers(req, res, next) {
  try {
    const result = await pool.query(
      `SELECT id, name, email, role, is_active, created_at FROM admin_users ORDER BY created_at DESC`
    );
    res.json({ success: true, users: result.rows });
  } catch (err) {
    next(err);
  }
}

// POST /api/admin/users — create a new admin account (only super_admin should do this — enforced in frontend + can be hardened later)
async function createAdminUser(req, res, next) {
  try {
    const { name, email, password, role = 'admin' } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ success: false, message: 'Name, email and password are required.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });
    }
    if (!['admin', 'super_admin'].includes(role)) {
      return res.status(400).json({ success: false, message: 'Invalid role.' });
    }

    const existing = await pool.query('SELECT id FROM admin_users WHERE email = $1', [email]);
    if (existing.rows[0]) {
      return res.status(409).json({ success: false, message: 'An admin with this email already exists.' });
    }

    const passwordHash = await hashPassword(password);
    const result = await pool.query(
      `INSERT INTO admin_users (name, email, password_hash, role)
       VALUES ($1,$2,$3,$4)
       RETURNING id, name, email, role, is_active, created_at`,
      [name, email, passwordHash, role]
    );

    res.status(201).json({ success: true, user: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/admin/users/:id/toggle-active
async function toggleAdminActive(req, res, next) {
  try {
    const { id } = req.params;

    if (Number(id) === req.user.id) {
      return res.status(400).json({ success: false, message: 'You cannot deactivate your own account.' });
    }

    const result = await pool.query(
      `UPDATE admin_users SET is_active = NOT is_active, updated_at = NOW() WHERE id = $1
       RETURNING id, name, is_active`,
      [id]
    );
    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Admin user not found.' });
    }
    res.json({ success: true, user: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/admin/users/:id/password — reset another admin's password
async function resetAdminPassword(req, res, next) {
  try {
    const { id } = req.params;
    const { password } = req.body;

    if (!password || password.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });
    }

    const passwordHash = await hashPassword(password);
    const result = await pool.query(
      `UPDATE admin_users SET password_hash = $1, updated_at = NOW() WHERE id = $2 RETURNING id, name`,
      [passwordHash, id]
    );
    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Admin user not found.' });
    }
    res.json({ success: true, message: 'Password updated.' });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/admin/users/:id
async function deleteAdminUser(req, res, next) {
  try {
    const { id } = req.params;

    if (Number(id) === req.user.id) {
      return res.status(400).json({ success: false, message: 'You cannot delete your own account.' });
    }

    const result = await pool.query('DELETE FROM admin_users WHERE id = $1 RETURNING id', [id]);
    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Admin user not found.' });
    }
    res.json({ success: true, message: 'Admin user deleted.' });
  } catch (err) {
    next(err);
  }
}

module.exports = { listAdminUsers, createAdminUser, toggleAdminActive, resetAdminPassword, deleteAdminUser };