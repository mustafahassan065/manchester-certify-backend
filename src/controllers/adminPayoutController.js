const pool = require('../config/db');

// GET /api/admin/payouts?status=unpaid|paid&assessorId=
async function listPayouts(req, res, next) {
  try {
    const { status, assessorId } = req.query;
    const conditions = [`a.status = 'completed'`, `a.assessor_id IS NOT NULL`];
    const params = [];
    let idx = 1;

    if (status === 'paid') conditions.push(`a.assessor_paid_at IS NOT NULL`);
    if (status === 'unpaid') conditions.push(`a.assessor_paid_at IS NULL`);
    if (assessorId) {
      conditions.push(`a.assessor_id = $${idx++}`);
      params.push(assessorId);
    }
    const where = conditions.join(' AND ');

    const result = await pool.query(
      `SELECT a.id, to_char(a.appointment_date, 'YYYY-MM-DD') AS appointment_date,
              s.name AS service_name,
              ass.id AS assessor_id, ass.name AS assessor_name,
              c.full_name AS customer_name,
              COALESCE(a.assessor_fee, a.price) AS fee,
              a.assessor_paid_at,
              r.status AS report_status
       FROM appointments a
       JOIN services s ON s.id = a.service_id
       JOIN assessors ass ON ass.id = a.assessor_id
       JOIN customers c ON c.id = a.customer_id
       LEFT JOIN job_reports r ON r.appointment_id = a.id
       WHERE ${where}
       ORDER BY a.appointment_date DESC, a.id DESC`,
      params
    );

    const totals = await pool.query(
      `SELECT
         COALESCE(SUM(COALESCE(assessor_fee, price)) FILTER (WHERE assessor_paid_at IS NULL), 0) AS unpaid,
         COALESCE(SUM(COALESCE(assessor_fee, price)) FILTER (WHERE assessor_paid_at IS NOT NULL), 0) AS paid
       FROM appointments
       WHERE status = 'completed' AND assessor_id IS NOT NULL`
    );

    res.json({
      success: true,
      payouts: result.rows,
      totals: { unpaid: Number(totals.rows[0].unpaid), paid: Number(totals.rows[0].paid) },
    });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/admin/payouts/:id/mark-paid
async function markPaid(req, res, next) {
  try {
    const { id } = req.params;
    // An assessor is only paid once the office has approved their report.
    const result = await pool.query(
      `UPDATE appointments a SET assessor_paid_at = NOW(), updated_at = NOW()
       WHERE a.id = $1 AND a.status = 'completed' AND a.assessor_id IS NOT NULL
         AND EXISTS (SELECT 1 FROM job_reports r WHERE r.appointment_id = a.id AND r.status = 'approved')
       RETURNING a.id`,
      [id]
    );
    if (!result.rows[0]) {
      return res.status(409).json({ success: false, message: 'This job cannot be marked as paid yet — its report must be approved first.' });
    }
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/admin/payouts/:id/mark-unpaid
async function markUnpaid(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query(
      `UPDATE appointments SET assessor_paid_at = NULL, updated_at = NOW() WHERE id = $1 RETURNING id`,
      [id]
    );
    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Job not found.' });
    }
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
}

module.exports = { listPayouts, markPaid, markUnpaid };