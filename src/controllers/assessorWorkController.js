const pool = require('../config/db');

// GET /api/assessor/calendar?from=2026-09-01&to=2026-09-30
async function getCalendar(req, res, next) {
  try {
    const assessorId = req.user.id;
    const { from, to } = req.query;

    if (!from || !to) {
      return res.status(400).json({ success: false, message: 'from and to dates are required.' });
    }

    const result = await pool.query(
      `SELECT a.id, to_char(a.appointment_date, 'YYYY-MM-DD') AS appointment_date,
              a.time_slot, a.status, a.property_address, a.price,
              s.name AS service_name, s.code AS service_code,
              c.full_name AS customer_name
       FROM appointments a
       JOIN services s ON s.id = a.service_id
       JOIN customers c ON c.id = a.customer_id
       WHERE a.assessor_id = $1
         AND a.status != 'cancelled'
         AND a.appointment_date BETWEEN $2 AND $3
       ORDER BY a.appointment_date ASC, to_timestamp(a.time_slot, 'HH12:MI AM')::time ASC`,
      [assessorId, from, to]
    );

    res.json({ success: true, jobs: result.rows });
  } catch (err) {
    next(err);
  }
}

// GET /api/assessor/earnings?month=2026-09   (month=all for everything)
async function getEarnings(req, res, next) {
  try {
    const assessorId = req.user.id;
    const month = req.query.month || new Date().toISOString().slice(0, 7);

    const conditions = [`a.assessor_id = $1`, `a.status = 'completed'`];
    const params = [assessorId];
    if (month !== 'all') {
      conditions.push(`to_char(a.appointment_date, 'YYYY-MM') = $2`);
      params.push(month);
    }
    const where = conditions.join(' AND ');

    const summary = await pool.query(
      `SELECT
         COUNT(*) AS completed_jobs,
         COALESCE(SUM(COALESCE(a.assessor_fee, a.price)), 0) AS total_earned,
         COALESCE(SUM(COALESCE(a.assessor_fee, a.price)) FILTER (WHERE a.assessor_paid_at IS NOT NULL), 0) AS paid,
         COALESCE(SUM(COALESCE(a.assessor_fee, a.price)) FILTER (WHERE a.assessor_paid_at IS NULL), 0) AS pending
       FROM appointments a
       WHERE ${where}`,
      params
    );

    const transactions = await pool.query(
      `SELECT a.id, to_char(a.appointment_date, 'YYYY-MM-DD') AS appointment_date,
              s.name AS service_name, s.code AS service_code,
              COALESCE(a.assessor_fee, a.price) AS amount,
              a.assessor_paid_at,
              CASE WHEN a.assessor_paid_at IS NULL THEN 'pending' ELSE 'paid' END AS payment_status
       FROM appointments a
       JOIN services s ON s.id = a.service_id
       WHERE ${where}
       ORDER BY a.appointment_date DESC, a.id DESC`,
      params
    );

    const s = summary.rows[0];
    res.json({
      success: true,
      month,
      summary: {
        completedJobs: Number(s.completed_jobs),
        totalEarned: Number(s.total_earned),
        paid: Number(s.paid),
        pending: Number(s.pending),
      },
      transactions: transactions.rows,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { getCalendar, getEarnings };