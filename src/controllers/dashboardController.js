const pool = require('../config/db');


function pctChange(current, previous) {
  const c = Number(current);
  const p = Number(previous);
  if (p === 0) return c === 0 ? 0 : null; // null = "new" (no previous month to compare with)
  return Math.round(((c - p) / p) * 1000) / 10;
}

// All the numbers behind the revenue graphs on the admin dashboard
async function getRevenueAnalytics() {
  // This month / last month / this year / last year in one pass
  const periods = await pool.query(
    `SELECT
       COALESCE(SUM(price) FILTER (WHERE date_trunc('month', appointment_date) = date_trunc('month', CURRENT_DATE)), 0) AS rev_this_month,
       COALESCE(SUM(price) FILTER (WHERE date_trunc('month', appointment_date) = date_trunc('month', CURRENT_DATE - INTERVAL '1 month')), 0) AS rev_last_month,
       COALESCE(SUM(price) FILTER (WHERE date_trunc('year', appointment_date) = date_trunc('year', CURRENT_DATE)), 0) AS rev_this_year,
       COALESCE(SUM(price) FILTER (WHERE date_trunc('year', appointment_date) = date_trunc('year', CURRENT_DATE - INTERVAL '1 year')), 0) AS rev_last_year,
       COUNT(*) FILTER (WHERE date_trunc('month', appointment_date) = date_trunc('month', CURRENT_DATE)) AS jobs_this_month,
       COUNT(*) FILTER (WHERE date_trunc('month', appointment_date) = date_trunc('month', CURRENT_DATE - INTERVAL '1 month')) AS jobs_last_month,
       COUNT(*) FILTER (WHERE date_trunc('year', appointment_date) = date_trunc('year', CURRENT_DATE)) AS jobs_this_year,
       COALESCE(SUM(COALESCE(assessor_fee, 0)) FILTER (WHERE date_trunc('month', appointment_date) = date_trunc('month', CURRENT_DATE)), 0) AS cost_this_month,
       COALESCE(SUM(COALESCE(assessor_fee, 0)) FILTER (WHERE date_trunc('month', appointment_date) = date_trunc('month', CURRENT_DATE - INTERVAL '1 month')), 0) AS cost_last_month,
       COALESCE(SUM(COALESCE(assessor_fee, 0)) FILTER (WHERE date_trunc('year', appointment_date) = date_trunc('year', CURRENT_DATE)), 0) AS cost_this_year
     FROM appointments
     WHERE status = 'completed'`
  );
  const p = periods.rows[0];

  const booked = await pool.query(
    `SELECT
       COUNT(*) FILTER (WHERE date_trunc('month', appointment_date) = date_trunc('month', CURRENT_DATE)) AS booked_this_month,
       COUNT(*) FILTER (WHERE date_trunc('month', appointment_date) = date_trunc('month', CURRENT_DATE - INTERVAL '1 month')) AS booked_last_month,
       COALESCE(SUM(price) FILTER (WHERE status IN ('confirmed','assigned','in_progress')), 0) AS pipeline_value
     FROM appointments
     WHERE status != 'cancelled'`
  );
  const b = booked.rows[0];

  // Day-by-day cumulative revenue: this month vs last month
  const daily = await pool.query(
    `WITH days AS (
       SELECT gs::date AS d FROM generate_series(
         date_trunc('month', CURRENT_DATE - INTERVAL '1 month')::date,
         (date_trunc('month', CURRENT_DATE) + INTERVAL '1 month - 1 day')::date,
         INTERVAL '1 day') gs
     ),
     rev AS (
       SELECT appointment_date AS d, SUM(price) AS amount
       FROM appointments WHERE status = 'completed' GROUP BY appointment_date
     )
     SELECT to_char(days.d, 'YYYY-MM-DD') AS date, COALESCE(rev.amount, 0) AS amount
     FROM days LEFT JOIN rev ON rev.d = days.d
     ORDER BY days.d`
  );
  const thisPrefix = new Date().toISOString().slice(0, 7);
  const lastDate = new Date();
  lastDate.setDate(1);
  lastDate.setMonth(lastDate.getMonth() - 1);
  const lastPrefix = lastDate.toISOString().slice(0, 7);
  const todayDay = new Date().getDate();

  const thisDaily = {};
  const lastDaily = {};
  daily.rows.forEach((r) => {
    const day = Number(r.date.slice(8, 10));
    if (r.date.startsWith(thisPrefix)) thisDaily[day] = Number(r.amount);
    if (r.date.startsWith(lastPrefix)) lastDaily[day] = Number(r.amount);
  });
  const maxDay = Math.max(...Object.keys(thisDaily).map(Number), ...Object.keys(lastDaily).map(Number), 28);
  const monthCompare = [];
  let cumThis = 0;
  let cumLast = 0;
  for (let day = 1; day <= maxDay; day += 1) {
    cumLast += lastDaily[day] || 0;
    const row = { day, lastMonth: Math.round(cumLast * 100) / 100 };
    if (thisDaily[day] !== undefined) {
      cumThis += thisDaily[day];
      // do not draw the this-month line into the future
      if (day <= todayDay) row.thisMonth = Math.round(cumThis * 100) / 100;
    }
    monthCompare.push(row);
  }

  // Last 6 months (including this one)
  const six = await pool.query(
    `WITH months AS (
       SELECT date_trunc('month', CURRENT_DATE - (n || ' month')::interval)::date AS m
       FROM generate_series(5, 0, -1) n
     )
     SELECT to_char(months.m, 'YYYY-MM') AS month, to_char(months.m, 'Mon') AS label,
            COALESCE(SUM(a.price), 0) AS revenue,
            COALESCE(SUM(COALESCE(a.assessor_fee, 0)), 0) AS cost,
            COUNT(a.id) AS jobs
     FROM months
     LEFT JOIN appointments a
       ON a.status = 'completed' AND date_trunc('month', a.appointment_date) = months.m
     GROUP BY months.m
     ORDER BY months.m`
  );

  // This year, month by month (Jan..Dec)
  const year = await pool.query(
    `WITH months AS (
       SELECT (date_trunc('year', CURRENT_DATE) + (n || ' month')::interval)::date AS m
       FROM generate_series(0, 11) n
     )
     SELECT to_char(months.m, 'Mon') AS label, COALESCE(SUM(a.price), 0) AS revenue
     FROM months
     LEFT JOIN appointments a
       ON a.status = 'completed' AND date_trunc('month', a.appointment_date) = months.m
     GROUP BY months.m
     ORDER BY months.m`
  );

  // Service-wise revenue for this year and this month
  const byService = await pool.query(
    `SELECT s.name, s.code,
            COALESCE(SUM(a.price) FILTER (WHERE date_trunc('year', a.appointment_date) = date_trunc('year', CURRENT_DATE)), 0) AS revenue_year,
            COALESCE(SUM(a.price) FILTER (WHERE date_trunc('month', a.appointment_date) = date_trunc('month', CURRENT_DATE)), 0) AS revenue_month,
            COUNT(a.id) FILTER (WHERE date_trunc('year', a.appointment_date) = date_trunc('year', CURRENT_DATE)) AS jobs_year
     FROM services s
     LEFT JOIN appointments a ON a.service_id = s.id AND a.status = 'completed'
     GROUP BY s.id, s.name, s.code
     ORDER BY revenue_year DESC, s.name ASC`
  );

  const revThisMonth = Number(p.rev_this_month);
  const revLastMonth = Number(p.rev_last_month);
  const revThisYear = Number(p.rev_this_year);
  const revLastYear = Number(p.rev_last_year);
  const netThisMonth = revThisMonth - Number(p.cost_this_month);
  const netLastMonth = revLastMonth - Number(p.cost_last_month);

  return {
    stats: {
      revenueThisMonth: revThisMonth,
      revenueLastMonth: revLastMonth,
      revenueChangePct: pctChange(revThisMonth, revLastMonth),
      revenueThisYear: revThisYear,
      revenueLastYear: revLastYear,
      yearChangePct: pctChange(revThisYear, revLastYear),
      jobsThisYear: Number(p.jobs_this_year),
      completedThisMonth: Number(p.jobs_this_month),
      completedLastMonth: Number(p.jobs_last_month),
      completedChangePct: pctChange(p.jobs_this_month, p.jobs_last_month),
      bookedThisMonth: Number(b.booked_this_month),
      bookedLastMonth: Number(b.booked_last_month),
      bookedChangePct: pctChange(b.booked_this_month, b.booked_last_month),
      netThisMonth,
      netLastMonth,
      netChangePct: pctChange(netThisMonth, netLastMonth),
      netThisYear: revThisYear - Number(p.cost_this_year),
      pipelineValue: Number(b.pipeline_value),
      avgJobValueThisMonth: Number(p.jobs_this_month) ? Math.round((revThisMonth / Number(p.jobs_this_month)) * 100) / 100 : 0,
    },
    monthCompare,
    monthlyRevenue: six.rows.map((r) => ({
      month: r.month, label: r.label, revenue: Number(r.revenue), net: Number(r.revenue) - Number(r.cost), jobs: Number(r.jobs),
    })),
    yearMonthly: year.rows.map((r) => ({ label: r.label, revenue: Number(r.revenue) })),
    revenueByService: byService.rows.map((r) => ({
      name: r.name, code: r.code,
      revenueYear: Number(r.revenue_year), revenueMonth: Number(r.revenue_month), jobsYear: Number(r.jobs_year),
    })),
  };
}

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

    // Revenue = price of completed jobs (counted on the job date). Cancelled jobs never count.
    const totalRevenue = await pool.query(
      `SELECT COALESCE(SUM(price),0) AS total FROM appointments WHERE status = 'completed'`
    );

    // Revenue overview — daily totals for the last 30 days (kept for backwards compatibility)
    const revenueOverview = await pool.query(
      `SELECT to_char(appointment_date, 'YYYY-MM-DD') AS date, COALESCE(SUM(price),0) AS amount
       FROM appointments
       WHERE status = 'completed' AND appointment_date >= CURRENT_DATE - INTERVAL '30 days'
       GROUP BY appointment_date
       ORDER BY appointment_date ASC`
    );

    const analytics = await getRevenueAnalytics();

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
              s.name AS service_name, a.property_address, to_char(a.appointment_date, 'YYYY-MM-DD') AS appointment_date,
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
        ...analytics.stats,
      },
      monthCompare: analytics.monthCompare,
      monthlyRevenue: analytics.monthlyRevenue,
      yearMonthly: analytics.yearMonthly,
      revenueByService: analytics.revenueByService,
      revenueOverview: revenueOverview.rows,
      appointmentsByService: byService.rows,
      recentAppointments: recentAppointments.rows,
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { getDashboardStats };