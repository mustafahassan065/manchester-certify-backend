const pool = require('../config/db');
const { hashPassword } = require('../utils/password');
const { sendAssessorCredentials } = require('../utils/email');

// GET /api/admin/assessors — list all assessors with workload count
async function listAssessors(req, res, next) {
  try {
    const { search, page = 1, limit = 20 } = req.query;
    const conditions = [];
    const params = [];
    let idx = 1;

    if (search) {
      conditions.push(`(name ILIKE $${idx} OR email ILIKE $${idx} OR specialization ILIKE $${idx})`);
      params.push(`%${search}%`);
      idx++;
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (page - 1) * limit;

    const countResult = await pool.query(`SELECT COUNT(*) FROM assessors ${whereClause}`, params);

    const dataResult = await pool.query(
      `SELECT ass.id, ass.name, ass.email, ass.phone, ass.specialization, ass.is_active, ass.created_at,
              COUNT(a.id) FILTER (WHERE a.status IN ('assigned','in_progress')) AS active_jobs,
              COUNT(a.id) FILTER (WHERE a.status = 'completed') AS completed_jobs
       FROM assessors ass
       LEFT JOIN appointments a ON a.assessor_id = ass.id
       ${whereClause}
       GROUP BY ass.id
       ORDER BY ass.created_at DESC
       LIMIT $${idx} OFFSET $${idx + 1}`,
      [...params, limit, offset]
    );

    res.json({
      success: true,
      assessors: dataResult.rows,
      pagination: {
        total: Number(countResult.rows[0].count),
        page: Number(page),
        limit: Number(limit),
        totalPages: Math.ceil(countResult.rows[0].count / limit),
      },
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/admin/assessors/:id — profile + documents + assigned jobs
async function getAssessorById(req, res, next) {
  try {
    const { id } = req.params;

    const assessorResult = await pool.query(
      `SELECT id, name, email, phone, specialization, postcode_areas, standard_rate,
              max_distance_miles, is_active, created_at
       FROM assessors WHERE id = $1`,
      [id]
    );
    if (!assessorResult.rows[0]) {
      return res.status(404).json({ success: false, message: 'Assessor not found.' });
    }

    const documentsResult = await pool.query(
      `SELECT id, category, document_type, reference_number, file_path,
              to_char(expiry_date, 'YYYY-MM-DD') AS expiry_date,
              CASE
                WHEN expiry_date IS NULL THEN 'valid'
                WHEN expiry_date < CURRENT_DATE THEN 'expired'
                WHEN expiry_date <= CURRENT_DATE + 60 THEN 'expiring_soon'
                ELSE 'valid'
              END AS status
       FROM assessor_documents WHERE assessor_id = $1 ORDER BY category, created_at DESC`,
      [id]
    );

    const jobsResult = await pool.query(
      `SELECT a.id, a.appointment_date, a.time_slot, a.status, a.property_address,
              s.name AS service_name, c.full_name AS customer_name
       FROM appointments a
       JOIN services s ON s.id = a.service_id
       JOIN customers c ON c.id = a.customer_id
       WHERE a.assessor_id = $1
       ORDER BY a.appointment_date DESC`,
      [id]
    );

    res.json({
      success: true,
      assessor: assessorResult.rows[0],
      documents: documentsResult.rows,
      jobs: jobsResult.rows,
    });
  } catch (err) {
    next(err);
  }
}

// POST /api/admin/assessors — admin creates assessor, sets password directly, email sent
async function createAssessor(req, res, next) {
  try {
    const { name, email, password, phone, specialization } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ success: false, message: 'Name, email and password are required.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });
    }

    const existing = await pool.query('SELECT id FROM assessors WHERE email = $1', [email]);
    if (existing.rows[0]) {
      return res.status(409).json({ success: false, message: 'An assessor with this email already exists.' });
    }

    const passwordHash = await hashPassword(password);

    const result = await pool.query(
      `INSERT INTO assessors (name, email, password_hash, phone, specialization)
       VALUES ($1,$2,$3,$4,$5)
       RETURNING id, name, email, phone, specialization, is_active, created_at`,
      [name, email, passwordHash, phone || null, specialization || null]
    );

    const assessor = result.rows[0];

    // Send login credentials to the assessor's email (plain password, as entered by admin)
    await sendAssessorCredentials({ to: email, name, email, password });

    res.status(201).json({ success: true, assessor });
  } catch (err) {
    next(err);
  }
}

// PUT /api/admin/assessors/:id — edit profile fields (not password)
async function updateAssessor(req, res, next) {
  try {
    const { id } = req.params;
    const { name, email, phone, specialization } = req.body;

    const result = await pool.query(
      `UPDATE assessors
       SET name = $1, email = $2, phone = $3, specialization = $4, updated_at = NOW()
       WHERE id = $5
       RETURNING id, name, email, phone, specialization, is_active, created_at`,
      [name, email, phone, specialization, id]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Assessor not found.' });
    }

    res.json({ success: true, assessor: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/admin/assessors/:id/password — admin resets password, re-sends email
async function resetAssessorPassword(req, res, next) {
  try {
    const { id } = req.params;
    const { password } = req.body;

    if (!password || password.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });
    }

    const assessorResult = await pool.query('SELECT name, email FROM assessors WHERE id = $1', [id]);
    if (!assessorResult.rows[0]) {
      return res.status(404).json({ success: false, message: 'Assessor not found.' });
    }
    const { name, email } = assessorResult.rows[0];

    const passwordHash = await hashPassword(password);
    await pool.query('UPDATE assessors SET password_hash = $1, updated_at = NOW() WHERE id = $2', [passwordHash, id]);

    await sendAssessorCredentials({ to: email, name, email, password });

    res.json({ success: true, message: 'Password updated and emailed to the assessor.' });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/admin/assessors/:id/toggle-active — activate/deactivate (blocks their login)
async function toggleAssessorActive(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query(
      `UPDATE assessors SET is_active = NOT is_active, updated_at = NOW() WHERE id = $1
       RETURNING id, name, is_active`,
      [id]
    );
    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Assessor not found.' });
    }
    res.json({ success: true, assessor: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/admin/assessors/:id
async function deleteAssessor(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query('DELETE FROM assessors WHERE id = $1 RETURNING id', [id]);
    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Assessor not found.' });
    }
    res.json({ success: true, message: 'Assessor deleted.' });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listAssessors,
  getAssessorById,
  createAssessor,
  updateAssessor,
  resetAssessorPassword,
  toggleAssessorActive,
  deleteAssessor,
};