const pool = require('../config/db');

// GET /api/admin/reports/revenue?from=2026-01-01&to=2026-12-31
async function getRevenueReport(req, res, next) {
  try {
    const { from, to } = req.query;
    if (!from || !to) {
      return res.status(400).json({ success: false, message: 'from and to dates are required.' });
    }

    const daily = await pool.query(
      `SELECT DATE(paid_at) AS date, COALESCE(SUM(amount),0) AS amount, COUNT(*) AS count
       FROM payments
       WHERE status = 'completed' AND paid_at BETWEEN $1 AND $2
       GROUP BY DATE(paid_at) ORDER BY date ASC`,
      [from, to]
    );

    const byMethod = await pool.query(
      `SELECT method, COUNT(*) AS count, COALESCE(SUM(amount),0) AS total
       FROM payments
       WHERE status = 'completed' AND paid_at BETWEEN $1 AND $2
       GROUP BY method`,
      [from, to]
    );

    const totals = await pool.query(
      `SELECT COALESCE(SUM(amount),0) AS total, COUNT(*) AS count
       FROM payments WHERE status = 'completed' AND paid_at BETWEEN $1 AND $2`,
      [from, to]
    );

    res.json({
      success: true,
      daily: daily.rows,
      byMethod: byMethod.rows,
      totalRevenue: Number(totals.rows[0].total),
      totalTransactions: Number(totals.rows[0].count),
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/admin/reports/appointments?from=&to=
async function getAppointmentReport(req, res, next) {
  try {
    const { from, to } = req.query;
    if (!from || !to) {
      return res.status(400).json({ success: false, message: 'from and to dates are required.' });
    }

    const byStatus = await pool.query(
      `SELECT status, COUNT(*) AS count
       FROM appointments WHERE appointment_date BETWEEN $1 AND $2
       GROUP BY status`,
      [from, to]
    );

    const byService = await pool.query(
      `SELECT s.name, s.code, COUNT(a.id) AS count, COALESCE(SUM(a.price),0) AS revenue
       FROM appointments a JOIN services s ON s.id = a.service_id
       WHERE a.appointment_date BETWEEN $1 AND $2 AND a.status != 'cancelled'
       GROUP BY s.name, s.code ORDER BY count DESC`,
      [from, to]
    );

    const daily = await pool.query(
      `SELECT appointment_date AS date, COUNT(*) AS count
       FROM appointments WHERE appointment_date BETWEEN $1 AND $2 AND status != 'cancelled'
       GROUP BY appointment_date ORDER BY date ASC`,
      [from, to]
    );

    const completionRate = await pool.query(
      `SELECT
        COUNT(*) FILTER (WHERE status = 'completed') AS completed,
        COUNT(*) FILTER (WHERE status != 'cancelled') AS total
       FROM appointments WHERE appointment_date BETWEEN $1 AND $2`,
      [from, to]
    );

    res.json({
      success: true,
      byStatus: byStatus.rows,
      byService: byService.rows,
      daily: daily.rows,
      completionRate: completionRate.rows[0],
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/admin/reports/invoices?from=&to=
async function getInvoiceReport(req, res, next) {
  try {
    const { from, to } = req.query;
    if (!from || !to) {
      return res.status(400).json({ success: false, message: 'from and to dates are required.' });
    }

    const byStatus = await pool.query(
      `SELECT status, COUNT(*) AS count, COALESCE(SUM(total),0) AS total
       FROM invoices WHERE issue_date BETWEEN $1 AND $2
       GROUP BY status`,
      [from, to]
    );

    const overdueList = await pool.query(
      `SELECT i.invoice_number, c.full_name AS customer_name, i.total, i.due_date
       FROM invoices i JOIN customers c ON c.id = i.customer_id
       WHERE i.status = 'overdue' AND i.issue_date BETWEEN $1 AND $2
       ORDER BY i.due_date ASC`,
      [from, to]
    );

    res.json({ success: true, byStatus: byStatus.rows, overdueList: overdueList.rows });
  } catch (err) {
    next(err);
  }
}

// GET /api/admin/reports/export?type=revenue&from=&to= — CSV export
async function exportReport(req, res, next) {
  try {
    const { type, from, to } = req.query;
    if (!type || !from || !to) {
      return res.status(400).json({ success: false, message: 'type, from and to are required.' });
    }

    let rows = [];
    let headers = [];

    if (type === 'revenue') {
      headers = ['Date', 'Amount', 'Transactions'];
      const result = await pool.query(
        `SELECT DATE(paid_at) AS date, COALESCE(SUM(amount),0) AS amount, COUNT(*) AS count
         FROM payments WHERE status = 'completed' AND paid_at BETWEEN $1 AND $2
         GROUP BY DATE(paid_at) ORDER BY date ASC`,
        [from, to]
      );
      rows = result.rows.map((r) => [r.date, r.amount, r.count]);
    } else if (type === 'appointments') {
      headers = ['Date', 'Customer', 'Service', 'Status', 'Price'];
      const result = await pool.query(
        `SELECT a.appointment_date, c.full_name, s.name AS service_name, a.status, a.price
         FROM appointments a
         JOIN customers c ON c.id = a.customer_id
         JOIN services s ON s.id = a.service_id
         WHERE a.appointment_date BETWEEN $1 AND $2
         ORDER BY a.appointment_date ASC`,
        [from, to]
      );
      rows = result.rows.map((r) => [r.appointment_date, r.full_name, r.service_name, r.status, r.price]);
    } else if (type === 'invoices') {
      headers = ['Invoice #', 'Customer', 'Total', 'Status', 'Issue Date', 'Due Date'];
      const result = await pool.query(
        `SELECT i.invoice_number, c.full_name, i.total, i.status, i.issue_date, i.due_date
         FROM invoices i JOIN customers c ON c.id = i.customer_id
         WHERE i.issue_date BETWEEN $1 AND $2
         ORDER BY i.issue_date ASC`,
        [from, to]
      );
      rows = result.rows.map((r) => [r.invoice_number, r.full_name, r.total, r.status, r.issue_date, r.due_date]);
    } else {
      return res.status(400).json({ success: false, message: 'Invalid report type.' });
    }

    const csv = [headers.join(','), ...rows.map((r) => r.map((v) => `"${v}"`).join(','))].join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename=${type}-report-${from}-to-${to}.csv`);
    res.send(csv);
  } catch (err) {
    next(err);
  }
}

module.exports = { getRevenueReport, getAppointmentReport, getInvoiceReport, exportReport };