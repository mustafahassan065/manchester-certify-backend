const path = require('path');
const fs = require('fs');
const pool = require('../config/db');

// GET /api/admin/job-reports?status=awaiting_review
async function listJobReports(req, res, next) {
  try {
    const { status } = req.query;
    const params = [];
    let where = '';
    if (status) {
      where = 'WHERE r.status = $1';
      params.push(status);
    }

    const result = await pool.query(
      `SELECT r.id, r.status, r.submitted_at, r.reviewed_at, r.updated_at,
              a.id AS appointment_id,
              to_char(a.appointment_date, 'YYYY-MM-DD') AS appointment_date,
              a.property_address,
              s.name AS service_name, s.code AS service_code,
              ass.name AS assessor_name,
              c.full_name AS customer_name
       FROM job_reports r
       JOIN appointments a ON a.id = r.appointment_id
       JOIN services s ON s.id = a.service_id
       JOIN assessors ass ON ass.id = r.assessor_id
       JOIN customers c ON c.id = a.customer_id
       ${where}
       ORDER BY
         CASE r.status WHEN 'awaiting_review' THEN 0 ELSE 1 END,
         r.updated_at DESC`,
      params
    );

    const counts = await pool.query('SELECT status, COUNT(*) AS count FROM job_reports GROUP BY status');
    const stats = { draft: 0, awaiting_review: 0, approved: 0, returned: 0 };
    counts.rows.forEach((row) => { stats[row.status] = Number(row.count); });

    res.json({ success: true, reports: result.rows, stats });
  } catch (err) {
    next(err);
  }
}

// GET /api/admin/job-reports/:id
async function getJobReport(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query(
      `SELECT r.*,
              to_char(a.appointment_date, 'YYYY-MM-DD') AS appointment_date, a.time_slot, a.property_address,
              s.name AS service_name,
              ass.name AS assessor_name, ass.email AS assessor_email,
              c.full_name AS customer_name, c.email AS customer_email
       FROM job_reports r
       JOIN appointments a ON a.id = r.appointment_id
       JOIN services s ON s.id = a.service_id
       JOIN assessors ass ON ass.id = r.assessor_id
       JOIN customers c ON c.id = a.customer_id
       WHERE r.id = $1`,
      [id]
    );
    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Report not found.' });
    }
    res.json({ success: true, report: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/admin/job-reports/:id/approve
async function approveJobReport(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query(
      `UPDATE job_reports
       SET status = 'approved', reviewed_at = NOW(), updated_at = NOW()
       WHERE id = $1 AND status = 'awaiting_review'
       RETURNING *`,
      [id]
    );
    if (!result.rows[0]) {
      return res.status(409).json({ success: false, message: 'Only reports awaiting review can be approved.' });
    }
    res.json({ success: true, report: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/admin/job-reports/:id/return  { feedback }
async function returnJobReport(req, res, next) {
  try {
    const { id } = req.params;
    const feedback = (req.body.feedback || '').trim();
    if (!feedback) {
      return res.status(400).json({ success: false, message: 'Please explain what needs to be corrected.' });
    }

    const result = await pool.query(
      `UPDATE job_reports
       SET status = 'returned', admin_feedback = $1, reviewed_at = NOW(), updated_at = NOW()
       WHERE id = $2 AND status = 'awaiting_review'
       RETURNING *`,
      [feedback, id]
    );
    if (!result.rows[0]) {
      return res.status(409).json({ success: false, message: 'Only reports awaiting review can be returned.' });
    }
    res.json({ success: true, report: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// GET /api/admin/job-reports/:id/file?token=... — streams the report PDF inline so it can be viewed without downloading
async function viewJobReportFile(req, res, next) {
  try {
    const result = await pool.query('SELECT file_path, appointment_id FROM job_reports WHERE id = $1', [req.params.id]);
    const row = result.rows[0];
    if (!row || !row.file_path) {
      return res.status(404).json({ success: false, message: 'No report file found.' });
    }
    const full = path.join(__dirname, '../..', row.file_path);
    if (!fs.existsSync(full)) {
      return res.status(404).json({ success: false, message: 'Report file is missing on the server.' });
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="job-${row.appointment_id}-report.pdf"`);
    fs.createReadStream(full).pipe(res);
  } catch (err) {
    next(err);
  }
}

module.exports = { listJobReports, getJobReport, approveJobReport, returnJobReport, viewJobReportFile };