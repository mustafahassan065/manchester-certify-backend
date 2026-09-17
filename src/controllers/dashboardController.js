const pool = require('../config/db');

// GET /api/admin/dashboard — overview stats + charts + recent data
async function getDashboardStats(req, res, next) {
  try {
    const { from, to } = req.query;
    const dateFilter = from && to ? 'AND appointment_date BETWEEN $1 AND $2' : '';
    const params = from && to ? [from, to] : [];

    // Totals
    const totalAppointments = await pool.query(
      `SELECT COUNT(*) FROM appointments WHERE status != 'cancelled' ${dateFilter}`,
      params
    );

    const upcomingAppointments = await pool.query(
      `SELECT COUNT(*) FROM appointments
       WHERE appointment_date >= CURRENT_DATE AND status IN ('confirmed','assigned') ${dateFilter}`,
      params
    );

    const completedAppointments = await pool.query(
      `SELECT COUNT(*) FROM appointments WHERE status = 'completed' ${dateFilter}`,
      params
    );

    const invoiceStats = await pool.query(
      `SELECT status, COUNT(*) AS count, COALESCE(SUM(total),0) AS total
       FROM invoices GROUP BY status`
    );

    const totalRevenue = await pool.query(
      `SELECT COALESCE(SUM(amount),0) AS total FROM payments WHERE status = 'completed'`
    );

    // Revenue overview — daily totals for the last 30 days
    const revenueOverview = await pool.query(
      `SELECT DATE(paid_at) AS date, COALESCE(SUM(amount),0) AS amount
       FROM payments
       WHERE status = 'completed' AND paid_at >= CURRENT_DATE - INTERVAL '30 days'
       GROUP BY DATE(paid_at)
       ORDER BY date ASC`
    );

    // Appointments by service
    const byService = await pool.query(
      `SELECT s.name, s.code, COUNT(a.id) AS count
       FROM appointments a
       JOIN services s ON s.id = a.service_id
       WHERE a.status != 'cancelled' ${dateFilter}
       GROUP BY s.name, s.code
       ORDER BY count DESC`,
      params
    );

    // Recent appointments
    const recentAppointments = await pool.query(
      `SELECT a.id, c.full_name AS customer_name, c.email AS customer_email,
              s.name AS service_name, a.property_address, a.appointment_date,
              a.time_slot, a.status, a.price
       FROM appointments a
       JOIN customers c ON c.id = a.customer_id
       JOIN services s ON s.id = a.service_id
       ORDER BY a.created_at DESC
       LIMIT 5`
    );

    // Invoice summary breakdown
    const invoiceSummary = {
      total: 0,
      paid: { count: 0, total: 0 },
      pending: { count: 0, total: 0 },
      overdue: { count: 0, total: 0 },
    };
    invoiceStats.rows.forEach((row) => {
      invoiceSummary.total += Number(row.count);
      if (invoiceSummary[row.status]) {
        invoiceSummary[row.status] = { count: Number(row.count), total: Number(row.total) };
      }
    });

    res.json({
      success: true,
      stats: {
        totalAppointments: Number(totalAppointments.rows[0].count),
        upcomingAppointments: Number(upcomingAppointments.rows[0].count),
        completedAppointments: Number(completedAppointments.rows[0].count),
        totalRevenue: Number(totalRevenue.rows[0].total),
        invoiceSummary,
      },
      revenueOverview: revenueOverview.rows,
      appointmentsByService: byService.rows,
      recentAppointments: recentAppointments.rows,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { getDashboardStats };