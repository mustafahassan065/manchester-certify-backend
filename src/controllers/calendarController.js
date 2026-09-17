const pool = require('../config/db');

// GET /api/admin/calendar/month?year=2026&month=9 — returns appointment counts per day
async function getMonthOverview(req, res, next) {
  try {
    const { year, month } = req.query;
    if (!year || !month) {
      return res.status(400).json({ success: false, message: 'year and month are required.' });
    }

    const result = await pool.query(
      `SELECT appointment_date, COUNT(*) AS count,
              COUNT(*) FILTER (WHERE status = 'completed') AS completed_count,
              COUNT(*) FILTER (WHERE status = 'cancelled') AS cancelled_count
       FROM appointments
       WHERE EXTRACT(YEAR FROM appointment_date) = $1
         AND EXTRACT(MONTH FROM appointment_date) = $2
         AND status != 'cancelled'
       GROUP BY appointment_date
       ORDER BY appointment_date ASC`,
      [year, month]
    );

    res.json({ success: true, days: result.rows });
  } catch (err) {
    next(err);
  }
}

// GET /api/admin/calendar/day?date=2026-09-15 — full appointment list for one day
async function getDayDetail(req, res, next) {
  try {
    const { date } = req.query;
    if (!date) {
      return res.status(400).json({ success: false, message: 'date is required.' });
    }

    const result = await pool.query(
      `SELECT a.id, a.time_slot, a.status, a.property_address, a.price,
              c.full_name AS customer_name, c.phone AS customer_phone,
              s.name AS service_name,
              ass.id AS assessor_id, ass.name AS assessor_name
       FROM appointments a
       JOIN customers c ON c.id = a.customer_id
       JOIN services s ON s.id = a.service_id
       LEFT JOIN assessors ass ON ass.id = a.assessor_id
       WHERE a.appointment_date = $1 AND a.status != 'cancelled'
       ORDER BY a.time_slot ASC`,
      [date]
    );

    res.json({ success: true, date, appointments: result.rows });
  } catch (err) {
    next(err);
  }
}

module.exports = { getMonthOverview, getDayDetail };