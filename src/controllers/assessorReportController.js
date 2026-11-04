const pool = require('../config/db');

const EDITABLE = ['draft', 'returned'];

// GET /api/assessor/reports — all my jobs that need / have a report, plus stats
async function listMyReports(req, res, next) {
  try {
    const assessorId = req.user.id;

    const result = await pool.query(
      `SELECT a.id AS appointment_id,
              to_char(a.appointment_date, 'YYYY-MM-DD') AS appointment_date,
              a.property_address,
              s.name AS service_name, s.code AS service_code,
              r.id AS report_id,
              COALESCE(r.status, 'draft') AS report_status,
              r.updated_at
       FROM appointments a
       JOIN services s ON s.id = a.service_id
       LEFT JOIN job_reports r ON r.appointment_id = a.id
       WHERE a.assessor_id = $1 AND a.status IN ('in_progress', 'completed')
       ORDER BY a.appointment_date DESC, a.id DESC`,
      [assessorId]
    );

    const stats = { draft: 0, awaiting_review: 0, approved: 0, returned: 0 };
    result.rows.forEach((r) => { stats[r.report_status] = (stats[r.report_status] || 0) + 1; });

    res.json({ success: true, reports: result.rows, stats });
  } catch (err) {
    next(err);
  }
}

// GET /api/assessor/reports/:appointmentId — job info + existing report (if any)
async function getMyReport(req, res, next) {
  try {
    const assessorId = req.user.id;
    const { appointmentId } = req.params;

    const jobResult = await pool.query(
      `SELECT a.id AS appointment_id,
              to_char(a.appointment_date, 'YYYY-MM-DD') AS appointment_date,
              a.time_slot, a.property_address, s.name AS service_name, s.code AS service_code
       FROM appointments a
       JOIN services s ON s.id = a.service_id
       WHERE a.id = $1 AND a.assessor_id = $2`,
      [appointmentId, assessorId]
    );
    if (!jobResult.rows[0]) {
      return res.status(404).json({ success: false, message: 'Job not found or not assigned to you.' });
    }

    const reportResult = await pool.query(
      'SELECT * FROM job_reports WHERE appointment_id = $1 AND assessor_id = $2',
      [appointmentId, assessorId]
    );

    res.json({ success: true, job: jobResult.rows[0], report: reportResult.rows[0] || null });
  } catch (err) {
    next(err);
  }
}

// PUT /api/assessor/reports/:appointmentId — save draft or submit (multipart: notes, file, submit)
async function saveMyReport(req, res, next) {
  try {
    const assessorId = req.user.id;
    const { appointmentId } = req.params;
    const notes = (req.body.notes || '').trim();
    const submit = req.body.submit === 'true';

    const jobResult = await pool.query(
      `SELECT id FROM appointments
       WHERE id = $1 AND assessor_id = $2 AND status IN ('in_progress', 'completed')`,
      [appointmentId, assessorId]
    );
    if (!jobResult.rows[0]) {
      return res.status(404).json({ success: false, message: 'Job not found, not assigned to you, or not started yet.' });
    }

    const existingResult = await pool.query(
      'SELECT * FROM job_reports WHERE appointment_id = $1',
      [appointmentId]
    );
    const existing = existingResult.rows[0];

    if (existing && !EDITABLE.includes(existing.status)) {
      return res.status(409).json({
        success: false,
        message: existing.status === 'approved'
          ? 'This report has already been approved.'
          : 'This report is awaiting review and cannot be edited.',
      });
    }

    const filePath = req.file ? `/uploads/job-reports/${req.file.filename}` : (existing?.file_path || null);

    if (submit && !notes && !filePath) {
      return res.status(400).json({ success: false, message: 'Add report notes or upload a report file before submitting.' });
    }

    const status = submit ? 'awaiting_review' : (existing?.status === 'returned' ? 'returned' : 'draft');

    const result = await pool.query(
      `INSERT INTO job_reports (appointment_id, assessor_id, status, notes, file_path, submitted_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (appointment_id) DO UPDATE
         SET status = EXCLUDED.status,
             notes = EXCLUDED.notes,
             file_path = EXCLUDED.file_path,
             submitted_at = COALESCE(EXCLUDED.submitted_at, job_reports.submitted_at),
             updated_at = NOW()
       RETURNING *`,
      [appointmentId, assessorId, status, notes || null, filePath, submit ? new Date() : null]
    );

    res.json({ success: true, report: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

module.exports = { listMyReports, getMyReport, saveMyReport };