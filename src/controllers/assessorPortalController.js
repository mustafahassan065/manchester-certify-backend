const pool = require('../config/db');

// Jobs are completed only through "Submit Job" (which requires a PDF report) — see assessorReportController.
const ASSESSOR_ALLOWED_STATUSES = ['in_progress'];

// GET /api/assessor/appointments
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
      `SELECT a.id, a.appointment_date, a.time_slot, a.status, a.property_address, a.additional_notes, a.price,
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

// GET /api/assessor/appointments/:id
async function getMyJobById(req, res, next) {
  try {
    const assessorId = req.user.id;
    const { id } = req.params;

    const result = await pool.query(
      `SELECT a.*, s.name AS service_name, c.full_name AS customer_name,
              c.phone AS customer_phone, c.email AS customer_email,
              r.status AS report_status, (r.file_path IS NOT NULL) AS has_report_file
       FROM appointments a
       JOIN services s ON s.id = a.service_id
       JOIN customers c ON c.id = a.customer_id
       LEFT JOIN job_reports r ON r.appointment_id = a.id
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

// PATCH /api/assessor/appointments/:id/status
async function updateMyJobStatus(req, res, next) {
  try {
    const assessorId = req.user.id;
    const { id } = req.params;
    const { status } = req.body;

    if (!ASSESSOR_ALLOWED_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: status === 'completed'
          ? 'Use "Submit Job" and attach your PDF report to complete a job.'
          : `Assessors can only set status to: ${ASSESSOR_ALLOWED_STATUSES.join(', ')}`,
      });
    }

    const result = await pool.query(
      `UPDATE appointments SET status = $1, updated_at = NOW()
       WHERE id = $2 AND assessor_id = $3 AND status IN ('assigned', 'in_progress') RETURNING *`,
      [status, id, assessorId]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Job not found, not assigned to you, or already submitted.' });
    }

    res.json({ success: true, appointment: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// GET /api/assessor/dashboard
async function getMyDashboard(req, res, next) {
  try {
    const assessorId = req.user.id;

    const today = await pool.query(
      `SELECT COUNT(*) FROM appointments
       WHERE assessor_id = $1 AND appointment_date = CURRENT_DATE AND status != 'cancelled'`,
      [assessorId]
    );

    const week = await pool.query(
      `SELECT COUNT(*) FROM appointments
       WHERE assessor_id = $1 AND status != 'cancelled'
         AND appointment_date >= date_trunc('week', CURRENT_DATE)::date
         AND appointment_date < (date_trunc('week', CURRENT_DATE) + INTERVAL '7 days')::date`,
      [assessorId]
    );

    const pendingReports = await pool.query(
      `SELECT COUNT(*) FROM appointments a
       LEFT JOIN job_reports r ON r.appointment_id = a.id
       WHERE a.assessor_id = $1
         AND a.status IN ('in_progress', 'completed')
         AND (r.id IS NULL OR r.status IN ('draft', 'returned'))`,
      [assessorId]
    );

    const earnings = await pool.query(
      `SELECT COALESCE(SUM(price), 0) AS total FROM appointments
       WHERE assessor_id = $1 AND status = 'completed'
         AND date_trunc('month', appointment_date) = date_trunc('month', CURRENT_DATE)`,
      [assessorId]
    );

    const todayAppointments = await pool.query(
      `SELECT a.id, a.time_slot, a.status, a.property_address, a.price,
              s.name AS service_name, s.code AS service_code
       FROM appointments a
       JOIN services s ON s.id = a.service_id
       WHERE a.assessor_id = $1 AND a.appointment_date = CURRENT_DATE AND a.status != 'cancelled'
       ORDER BY a.time_slot ASC`,
      [assessorId]
    );

    const availableOffers = await pool.query(
      `SELECT jo.id AS offer_id, a.appointment_date, a.time_slot, a.property_address, a.price,
              s.name AS service_name, s.code AS service_code
       FROM job_offers jo
       JOIN appointments a ON a.id = jo.appointment_id
       JOIN services s ON s.id = a.service_id
       WHERE jo.assessor_id = $1 AND jo.status = 'offered' AND a.assessor_id IS NULL
       ORDER BY a.appointment_date ASC
       LIMIT 3`,
      [assessorId]
    );

    res.json({
      success: true,
      stats: {
        todayCount: Number(today.rows[0].count),
        weekCount: Number(week.rows[0].count),
        pendingReports: Number(pendingReports.rows[0].count),
        earningsThisMonth: Number(earnings.rows[0].total),
      },
      todayAppointments: todayAppointments.rows,
      availableOffers: availableOffers.rows,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { getMyJobs, getMyJobById, updateMyJobStatus, getMyDashboard };