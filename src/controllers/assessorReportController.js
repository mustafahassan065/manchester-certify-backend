const path = require('path');
const fs = require('fs');
const pool = require('../config/db');
const { sendAdminReportSubmitted } = require('../utils/email');

const EDITABLE = ['draft', 'returned'];
const WORKABLE_JOB = ['assigned', 'in_progress', 'completed'];

function cleanLink(value) {
  const link = String(value || '').trim();
  if (!link) return null;
  if (!/^https?:\/\/\S+$/i.test(link)) return 'INVALID';
  return link.slice(0, 500);
}

function removeFile(filePath) {
  if (!filePath) return;
  const full = path.join(__dirname, '../..', filePath);
  fs.unlink(full, () => {});
}

// GET /api/assessor/reports — all my jobs that need / have a report, plus stats
async function listMyReports(req, res, next) {
  try {
    const assessorId = req.user.id;

    const result = await pool.query(
      `SELECT a.id AS appointment_id,
              to_char(a.appointment_date, 'YYYY-MM-DD') AS appointment_date,
              a.property_address, a.status AS job_status,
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
      `SELECT a.id AS appointment_id, a.status AS job_status,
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

// Marks the report as submitted and the job as completed — in one transaction.
async function submitReportAndJob(client, { appointmentId, assessorId }) {
  await client.query(
    `UPDATE job_reports
     SET status = 'awaiting_review', submitted_at = NOW(), updated_at = NOW()
     WHERE appointment_id = $1 AND assessor_id = $2`,
    [appointmentId, assessorId]
  );
  await client.query(
    `UPDATE appointments SET status = 'completed', updated_at = NOW()
     WHERE id = $1 AND assessor_id = $2 AND status IN ('assigned', 'in_progress', 'completed')`,
    [appointmentId, assessorId]
  );
}

async function notifyAdmin(appointmentId) {
  try {
    const info = await pool.query(
      `SELECT a.id, to_char(a.appointment_date, 'YYYY-MM-DD') AS appointment_date, a.property_address,
              s.name AS service_name, ass.name AS assessor_name, c.full_name AS customer_name
       FROM appointments a
       JOIN services s ON s.id = a.service_id
       JOIN assessors ass ON ass.id = a.assessor_id
       JOIN customers c ON c.id = a.customer_id
       WHERE a.id = $1`,
      [appointmentId]
    );
    if (info.rows[0]) {
      const r = info.rows[0];
      await sendAdminReportSubmitted({
        appointmentId: r.id, assessorName: r.assessor_name, customerName: r.customer_name,
        serviceName: r.service_name, date: r.appointment_date, address: r.property_address,
      });
    }
  } catch (err) {
    console.error('Report submitted alert failed:', err.message);
  }
}

// PUT /api/assessor/reports/:appointmentId — save draft or submit job (multipart: notes, link, file (PDF), submit)
async function saveMyReport(req, res, next) {
  const client = await pool.connect();
  try {
    const assessorId = req.user.id;
    const { appointmentId } = req.params;
    const notes = (req.body.notes || '').trim();
    const link = cleanLink(req.body.link);
    const submit = req.body.submit === 'true';

    if (link === 'INVALID') {
      removeFile(req.file ? `/uploads/job-reports/${req.file.filename}` : null);
      return res.status(400).json({ success: false, message: 'The link must start with http:// or https://' });
    }

    const jobResult = await client.query(
      `SELECT id, status FROM appointments WHERE id = $1 AND assessor_id = $2 AND status = ANY($3)`,
      [appointmentId, assessorId, WORKABLE_JOB]
    );
    if (!jobResult.rows[0]) {
      removeFile(req.file ? `/uploads/job-reports/${req.file.filename}` : null);
      return res.status(404).json({ success: false, message: 'Job not found or not assigned to you.' });
    }

    const existingResult = await client.query('SELECT * FROM job_reports WHERE appointment_id = $1', [appointmentId]);
    const existing = existingResult.rows[0];

    if (existing && !EDITABLE.includes(existing.status)) {
      removeFile(req.file ? `/uploads/job-reports/${req.file.filename}` : null);
      return res.status(409).json({
        success: false,
        message: existing.status === 'approved'
          ? 'This report has already been approved.'
          : 'This report is awaiting review and cannot be edited.',
      });
    }

    const newPath = req.file ? `/uploads/job-reports/${req.file.filename}` : null;
    const filePath = newPath || existing?.file_path || null;

    if (submit && !filePath) {
      return res.status(400).json({ success: false, message: 'Upload your report as a PDF before submitting the job.' });
    }

    const keepStatus = existing?.status === 'returned' ? 'returned' : 'draft';

    await client.query('BEGIN');
    const result = await client.query(
      `INSERT INTO job_reports (appointment_id, assessor_id, status, notes, report_link, file_path)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (appointment_id) DO UPDATE
         SET notes = EXCLUDED.notes,
             report_link = EXCLUDED.report_link,
             file_path = EXCLUDED.file_path,
             updated_at = NOW()
       RETURNING *`,
      [appointmentId, assessorId, keepStatus, notes || null, link, filePath]
    );

    if (submit) {
      await submitReportAndJob(client, { appointmentId, assessorId });
    }
    await client.query('COMMIT');

    if (newPath && existing?.file_path && existing.file_path !== newPath) removeFile(existing.file_path);

    const fresh = await pool.query('SELECT * FROM job_reports WHERE id = $1', [result.rows[0].id]);
    if (submit) notifyAdmin(appointmentId);

    res.json({ success: true, report: fresh.rows[0], jobSubmitted: submit });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

// POST /api/assessor/reports/:appointmentId/submit — "Submit Job" for a report that is already saved
async function submitMyJob(req, res, next) {
  const client = await pool.connect();
  try {
    const assessorId = req.user.id;
    const { appointmentId } = req.params;

    const jobResult = await client.query(
      `SELECT id FROM appointments WHERE id = $1 AND assessor_id = $2 AND status = ANY($3)`,
      [appointmentId, assessorId, WORKABLE_JOB]
    );
    if (!jobResult.rows[0]) {
      return res.status(404).json({ success: false, message: 'Job not found or not assigned to you.' });
    }

    const reportResult = await client.query('SELECT * FROM job_reports WHERE appointment_id = $1', [appointmentId]);
    const report = reportResult.rows[0];

    if (!report || !report.file_path) {
      return res.status(400).json({ success: false, message: 'You cannot submit this job without a report. Add your PDF report first.' });
    }
    if (!EDITABLE.includes(report.status)) {
      return res.status(409).json({ success: false, message: 'This job has already been submitted.' });
    }

    await client.query('BEGIN');
    await submitReportAndJob(client, { appointmentId, assessorId });
    await client.query('COMMIT');

    notifyAdmin(appointmentId);
    res.json({ success: true, message: 'Job submitted. Your report is now with the office for review.' });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
}

// GET /api/assessor/reports/:appointmentId/file?token=... — view my own report PDF inline
async function viewMyReportFile(req, res, next) {
  try {
    const result = await pool.query(
      'SELECT file_path FROM job_reports WHERE appointment_id = $1 AND assessor_id = $2',
      [req.params.appointmentId, req.user.id]
    );
    const filePath = result.rows[0]?.file_path;
    if (!filePath) return res.status(404).json({ success: false, message: 'No report file found.' });

    const full = path.join(__dirname, '../..', filePath);
    if (!fs.existsSync(full)) return res.status(404).json({ success: false, message: 'Report file is missing on the server.' });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="job-${req.params.appointmentId}-report.pdf"`);
    fs.createReadStream(full).pipe(res);
  } catch (err) {
    next(err);
  }
}

module.exports = { listMyReports, getMyReport, saveMyReport, submitMyJob, viewMyReportFile };