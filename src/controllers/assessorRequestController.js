const pool = require('../config/db');
const { hashPassword } = require('../utils/password');
const { sendAssessorCredentials } = require('../utils/email');

// POST /api/assessor-requests — public, anyone can apply
async function submitApplication(req, res, next) {
  try {
    const { fullName, email, phone, specialization, experienceYears, qualifications, message } = req.body;

    if (!fullName || !email || !phone) {
      return res.status(400).json({ success: false, message: 'Full name, email and phone are required.' });
    }

    const cvFilePath = req.file ? `/uploads/assessor-cvs/${req.file.filename}` : null;

    const result = await pool.query(
      `INSERT INTO assessor_requests
       (full_name, email, phone, specialization, experience_years, qualifications, message, cv_file_path)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id`,
      [fullName, email, phone, specialization || null, experienceYears || null, qualifications || null, message || null, cvFilePath]
    );

    res.status(201).json({ success: true, requestId: result.rows[0].id });
  } catch (err) {
    next(err);
  }
}

// GET /api/admin/assessor-requests — list all requests
async function listRequests(req, res, next) {
  try {
    const { status } = req.query;
    const conditions = [];
    const params = [];

    if (status) {
      conditions.push(`status = $1`);
      params.push(status);
    }
    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const result = await pool.query(
      `SELECT * FROM assessor_requests ${whereClause} ORDER BY created_at DESC`,
      params
    );

    res.json({ success: true, requests: result.rows });
  } catch (err) {
    next(err);
  }
}

// GET /api/admin/assessor-requests/:id
async function getRequestById(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query('SELECT * FROM assessor_requests WHERE id = $1', [id]);
    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Request not found.' });
    }
    res.json({ success: true, request: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/admin/assessor-requests/:id/reject
async function rejectRequest(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query(
      `UPDATE assessor_requests SET status = 'rejected', updated_at = NOW() WHERE id = $1 RETURNING *`,
      [id]
    );
    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Request not found.' });
    }
    res.json({ success: true, request: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// POST /api/admin/assessor-requests/:id/approve — creates the actual assessor account
async function approveRequest(req, res, next) {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    const { password } = req.body;

    if (!password || password.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });
    }

    await client.query('BEGIN');

    const requestResult = await client.query('SELECT * FROM assessor_requests WHERE id = $1', [id]);
    if (!requestResult.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Request not found.' });
    }
    const reqData = requestResult.rows[0];

    if (reqData.status === 'approved') {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'This request has already been approved.' });
    }

    const existingAssessor = await client.query('SELECT id FROM assessors WHERE email = $1', [reqData.email]);
    if (existingAssessor.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'An assessor with this email already exists.' });
    }

    const passwordHash = await hashPassword(password);
    const assessorResult = await client.query(
      `INSERT INTO assessors (name, email, password_hash, phone, specialization)
       VALUES ($1,$2,$3,$4,$5) RETURNING id, name, email`,
      [reqData.full_name, reqData.email, passwordHash, reqData.phone, reqData.specialization]
    );

    await client.query(
      `UPDATE assessor_requests SET status = 'approved', updated_at = NOW() WHERE id = $1`,
      [id]
    );

    await client.query('COMMIT');

    await sendAssessorCredentials({
      to: reqData.email,
      name: reqData.full_name,
      email: reqData.email,
      password,
    });

    res.json({ success: true, assessor: assessorResult.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

module.exports = { submitApplication, listRequests, getRequestById, rejectRequest, approveRequest };