const pool = require('../config/db');

const ASSESSOR_ALLOWED_STATUSES = ['in_progress', 'completed'];

// GET /api/assessor/appointments — jobs assigned to the logged-in assessor
async function getMyJobs(req, res, next) {
  try {
    const assessorId = req.user.id;
    const { status, upcoming } = req.query;

    const conditions = ['a.assessor_id = $1'];
    const params = [assessorId];
    let idx = 2;

    if (status) {
      conditions.push(`a.status = $${idx++}`);
      params.push(status);
    }
    if (upcoming === 'true') {
      conditions.push(`a.appointment_date >= CURRENT_DATE`);
    }

    const result = await pool.query(
      `SELECT a.id, a.appointment_date, a.time_slot, a.status, a.property_address, a.additional_notes,
              s.name AS service_name, s.code AS service_code,
              c.full_name AS customer_name, c.phone AS customer_phone
       FROM appointments a
       JOIN services s ON s.id = a.service_id
       JOIN customers c ON c.id = a.customer_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY a.appointment_date ASC, a.time_slot ASC`,
      params
    );

    res.json({ success: true, jobs: result.rows });
  } catch (err) {
    next(err);
  }
}

// GET /api/assessor/appointments/:id — job detail (only if assigned to this assessor)
async function getMyJobById(req, res, next) {
  try {
    const assessorId = req.user.id;
    const { id } = req.params;

    const result = await pool.query(
      `SELECT a.*, s.name AS service_name, c.full_name AS customer_name,
              c.phone AS customer_phone, c.email AS customer_email
       FROM appointments a
       JOIN services s ON s.id = a.service_id
       JOIN customers c ON c.id = a.customer_id
       WHERE a.id = $1 AND a.assessor_id = $2`,
      [id, assessorId]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Job not found or not assigned to you.' });
    }

    res.json({ success: true, job: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/assessor/appointments/:id/status — assessor updates their own job status
async function updateMyJobStatus(req, res, next) {
  try {
    const assessorId = req.user.id;
    const { id } = req.params;
    const { status } = req.body;

    if (!ASSESSOR_ALLOWED_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Assessors can only set status to: ${ASSESSOR_ALLOWED_STATUSES.join(', ')}`,
      });
    }

    const result = await pool.query(
      `UPDATE appointments
       SET status = $1, updated_at = NOW()
       WHERE id = $2 AND assessor_id = $3
       RETURNING *`,
      [status, id, assessorId]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Job not found or not assigned to you.' });
    }

    res.json({ success: true, appointment: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// GET /api/assessor/dashboard — quick summary for the assessor's own landing page
async function getMyDashboard(req, res, next) {
  try {
    const assessorId = req.user.id;

    const todayJobs = await pool.query(
      `SELECT COUNT(*) FROM appointments
       WHERE assessor_id = $1 AND appointment_date = CURRENT_DATE AND status != 'cancelled'`,
      [assessorId]
    );

    const upcomingJobs = await pool.query(
      `SELECT COUNT(*) FROM appointments
       WHERE assessor_id = $1 AND appointment_date > CURRENT_DATE AND status IN ('assigned','in_progress')`,
      [assessorId]
    );

    const completedJobs = await pool.query(
      `SELECT COUNT(*) FROM appointments WHERE assessor_id = $1 AND status = 'completed'`,
      [assessorId]
    );

    const nextJob = await pool.query(
      `SELECT a.id, a.appointment_date, a.time_slot, a.property_address,
              s.name AS service_name, c.full_name AS customer_name
       FROM appointments a
       JOIN services s ON s.id = a.service_id
       JOIN customers c ON c.id = a.customer_id
       WHERE a.assessor_id = $1 AND a.appointment_date >= CURRENT_DATE AND a.status IN ('assigned','in_progress')
       ORDER BY a.appointment_date ASC, a.time_slot ASC
       LIMIT 1`,
      [assessorId]
    );

    res.json({
      success: true,
      stats: {
        todayJobs: Number(todayJobs.rows[0].count),
        upcomingJobs: Number(upcomingJobs.rows[0].count),
        completedJobs: Number(completedJobs.rows[0].count),
      },
      nextJob: nextJob.rows[0] || null,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { getMyJobs, getMyJobById, updateMyJobStatus, getMyDashboard };