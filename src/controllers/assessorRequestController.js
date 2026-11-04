const fs = require('fs');
const path = require('path');
const pool = require('../config/db');
const { hashPassword } = require('../utils/password');
const { sendAssessorCredentials } = require('../utils/email');
const { normalizePostcodeAreas } = require('../utils/postcodes');

function discardUploads(req) {
  const files = [...(req.files?.accreditationCertificate || []), ...(req.files?.cv || [])];
  files.forEach((f) => fs.unlink(f.path, () => {}));
}

// "EPC, EICR, Floor Plan, Air Testing" -> fits the 100-char specialization column
function toSpecialization(servicesApplied) {
  if (!servicesApplied) return null;
  if (servicesApplied.length <= 100) return servicesApplied;
  const list = servicesApplied.split(',').map((s) => s.trim()).filter(Boolean);
  return `${list[0]} +${list.length - 1} more`;
}

// POST /api/assessor-requests — public application
async function submitApplication(req, res, next) {
  try {
    const {
      fullName, email, phone, experienceYears, qualifications, message,
      accreditationBody, accreditationNumber, postcodeAreas, standardRate, servicesApplied,
    } = req.body;

    const certificate = req.files?.accreditationCertificate?.[0];
    const cv = req.files?.cv?.[0];

    const fail = (status, msg) => {
      discardUploads(req);
      return res.status(status).json({ success: false, message: msg });
    };

    if (!fullName?.trim() || !email?.trim() || !phone?.trim()) {
      return fail(400, 'Full name, email and phone number are required.');
    }
    if (!servicesApplied?.trim()) return fail(400, 'Please select at least one service you can carry out.');
    if (!accreditationBody?.trim() || !accreditationNumber?.trim()) {
      return fail(400, 'Accreditation body and accreditation number are required.');
    }
    if (!certificate) return fail(400, 'Please upload your accreditation certificate.');

    const areas = normalizePostcodeAreas(postcodeAreas);
    if (!areas) return fail(400, 'Please enter the postcode areas you cover.');

    const rate = Number(standardRate);
    if (standardRate === undefined || standardRate === '' || Number.isNaN(rate) || rate < 0) {
      return fail(400, 'Please enter a valid standard rate.');
    }

    const cleanEmail = email.trim().toLowerCase();

    const existingAssessor = await pool.query('SELECT id FROM assessors WHERE LOWER(email) = $1', [cleanEmail]);
    if (existingAssessor.rows[0]) {
      return fail(409, 'An assessor account with this email already exists. Please log in instead.');
    }
    const pending = await pool.query(
      `SELECT id FROM assessor_requests WHERE LOWER(email) = $1 AND status = 'pending'`,
      [cleanEmail]
    );
    if (pending.rows[0]) {
      return fail(409, 'You already have an application under review. We will email you the outcome.');
    }

    const result = await pool.query(
      `INSERT INTO assessor_requests
       (full_name, email, phone, specialization, experience_years, qualifications, message, cv_file_path,
        accreditation_body, accreditation_number, accreditation_certificate_path,
        postcode_areas, standard_rate, services_applied)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       RETURNING id`,
      [
        fullName.trim(), cleanEmail, phone.trim(), toSpecialization(servicesApplied.trim()),
        experienceYears ? Number(experienceYears) : null, qualifications?.trim() || null, message?.trim() || null,
        cv ? `/uploads/assessor-cvs/${cv.filename}` : null,
        accreditationBody.trim(), accreditationNumber.trim(), `/uploads/assessor-cvs/${certificate.filename}`,
        areas, rate, servicesApplied.trim(),
      ]
    );

    res.status(201).json({ success: true, requestId: result.rows[0].id });
  } catch (err) {
    discardUploads(req);
    next(err);
  }
}

// GET /api/assessor-requests/admin/all
async function listRequests(req, res, next) {
  try {
    const { status } = req.query;
    const params = [];
    let where = '';
    if (status) {
      where = 'WHERE status = $1';
      params.push(status);
    }
    const result = await pool.query(
      `SELECT * FROM assessor_requests ${where} ORDER BY created_at DESC`,
      params
    );
    res.json({ success: true, requests: result.rows });
  } catch (err) {
    next(err);
  }
}

// GET /api/assessor-requests/admin/:id
async function getRequestById(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query('SELECT * FROM assessor_requests WHERE id = $1', [id]);
    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Request not found.' });
    }
    res.json({ success: true, request: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/assessor-requests/admin/:id/reject
async function rejectRequest(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query(
      `UPDATE assessor_requests SET status = 'rejected', updated_at = NOW() WHERE id = $1 RETURNING *`,
      [id]
    );
    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Request not found.' });
    }
    res.json({ success: true, request: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// POST /api/assessor-requests/admin/:id/approve — creates the real assessor account
async function approveRequest(req, res, next) {
  const client = await pool.connect();
  try {
    const { id } = req.params;
    const { password } = req.body;

    if (!password || password.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });
    }

    await client.query('BEGIN');

    const requestResult = await client.query('SELECT * FROM assessor_requests WHERE id = $1', [id]);
    if (!requestResult.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Request not found.' });
    }
    const reqData = requestResult.rows[0];

    if (reqData.status === 'approved') {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'This request has already been approved.' });
    }

    const existing = await client.query('SELECT id FROM assessors WHERE LOWER(email) = LOWER($1)', [reqData.email]);
    if (existing.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'An assessor with this email already exists.' });
    }

    const passwordHash = await hashPassword(password);
    const assessorResult = await client.query(
      `INSERT INTO assessors (name, email, password_hash, phone, specialization, postcode_areas, standard_rate)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING id, name, email`,
      [
        reqData.full_name, reqData.email, passwordHash, reqData.phone,
        toSpecialization(reqData.services_applied) || reqData.specialization,
        reqData.postcode_areas, reqData.standard_rate,
      ]
    );
    const assessor = assessorResult.rows[0];

    // Carry the accreditation certificate over into the assessor's profile
    if (reqData.accreditation_certificate_path) {
      await client.query(
        `INSERT INTO assessor_documents (assessor_id, category, document_type, reference_number, file_path)
         VALUES ($1,'qualification',$2,$3,$4)`,
        [
          assessor.id,
          `${reqData.accreditation_body || 'Accreditation'} accreditation`,
          reqData.accreditation_number,
          reqData.accreditation_certificate_path,
        ]
      );
    }

    await client.query(
      `UPDATE assessor_requests SET status = 'approved', updated_at = NOW() WHERE id = $1`,
      [id]
    );

    await client.query('COMMIT');

    await sendAssessorCredentials({
      to: reqData.email,
      name: reqData.full_name,
      email: reqData.email,
      password,
    });

    res.json({ success: true, assessor });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

module.exports = { submitApplication, listRequests, getRequestById, rejectRequest, approveRequest };