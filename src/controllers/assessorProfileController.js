const pool = require('../config/db');
const fs = require('fs');
const path = require('path');
const { hashPassword, comparePassword } = require('../utils/password');
const { normalizePostcodeAreas } = require('../utils/postcodes');

const CATEGORIES = ['qualification', 'document'];

const DOC_COLUMNS = `
  id, category, document_type, reference_number, file_path,
  to_char(expiry_date, 'YYYY-MM-DD') AS expiry_date,
  CASE
    WHEN expiry_date IS NULL THEN 'valid'
    WHEN expiry_date < CURRENT_DATE THEN 'expired'
    WHEN expiry_date <= CURRENT_DATE + 60 THEN 'expiring_soon'
    ELSE 'valid'
  END AS status,
  created_at
`;

function removeFile(filePath) {
  if (!filePath) return;
  fs.unlink(path.join(__dirname, '../..', filePath), () => {});
}

// GET /api/assessor/profile
async function getProfile(req, res, next) {
  try {
    const assessorId = req.user.id;

    const profile = await pool.query(
      `SELECT id, name, email, phone, specialization, postcode_areas, standard_rate,
              max_distance_miles, is_active, created_at
       FROM assessors WHERE id = $1`,
      [assessorId]
    );
    if (!profile.rows[0]) {
      return res.status(404).json({ success: false, message: 'Profile not found.' });
    }

    const documents = await pool.query(
      `SELECT ${DOC_COLUMNS} FROM assessor_documents WHERE assessor_id = $1 ORDER BY created_at DESC`,
      [assessorId]
    );

    res.json({ success: true, profile: profile.rows[0], documents: documents.rows });
  } catch (err) {
    next(err);
  }
}

// PUT /api/assessor/profile — phone, areas covered, max travel distance
async function updateProfile(req, res, next) {
  try {
    const assessorId = req.user.id;
    const { phone, postcodeAreas, maxDistanceMiles } = req.body;

    const distance = Number(maxDistanceMiles);
    if (!Number.isInteger(distance) || distance < 1 || distance > 500) {
      return res.status(400).json({ success: false, message: 'Max travel distance must be between 1 and 500 miles.' });
    }

    const result = await pool.query(
      `UPDATE assessors
       SET phone = $1, postcode_areas = $2, max_distance_miles = $3, updated_at = NOW()
       WHERE id = $4
       RETURNING id, name, email, phone, specialization, postcode_areas, standard_rate, max_distance_miles`,
      [phone || null, normalizePostcodeAreas(postcodeAreas) || null, distance, assessorId]
    );

    res.json({ success: true, profile: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/assessor/profile/password
async function changePassword(req, res, next) {
  try {
    const assessorId = req.user.id;
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, message: 'Current and new password are required.' });
    }
    if (newPassword.length < 6) {
      return res.status(400).json({ success: false, message: 'New password must be at least 6 characters.' });
    }

    const result = await pool.query('SELECT password_hash FROM assessors WHERE id = $1', [assessorId]);
    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Account not found.' });
    }

    const ok = await comparePassword(currentPassword, result.rows[0].password_hash);
    if (!ok) {
      return res.status(400).json({ success: false, message: 'Current password is incorrect.' });
    }

    const hash = await hashPassword(newPassword);
    await pool.query('UPDATE assessors SET password_hash = $1, updated_at = NOW() WHERE id = $2', [hash, assessorId]);

    res.json({ success: true, message: 'Password updated.' });
  } catch (err) {
    next(err);
  }
}

// POST /api/assessor/documents (multipart: file, documentType, category, expiryDate, referenceNumber)
async function addDocument(req, res, next) {
  try {
    const assessorId = req.user.id;
    const { documentType, category, expiryDate, referenceNumber } = req.body;

    const fail = (status, message) => {
      if (req.file) removeFile(`/uploads/assessor-documents/${req.file.filename}`);
      return res.status(status).json({ success: false, message });
    };

    if (!req.file) return fail(400, 'Please choose a file to upload.');
    if (!documentType || !documentType.trim()) return fail(400, 'Document name is required.');
    if (!CATEGORIES.includes(category)) return fail(400, 'Invalid document category.');
    if (expiryDate && !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) return fail(400, 'Invalid expiry date.');

    const result = await pool.query(
      `INSERT INTO assessor_documents (assessor_id, category, document_type, reference_number, file_path, expiry_date)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING ${DOC_COLUMNS}`,
      [
        assessorId, category, documentType.trim(), referenceNumber?.trim() || null,
        `/uploads/assessor-documents/${req.file.filename}`, expiryDate || null,
      ]
    );

    res.status(201).json({ success: true, document: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/assessor/documents/:id
async function deleteDocument(req, res, next) {
  try {
    const assessorId = req.user.id;
    const { id } = req.params;

    const result = await pool.query(
      'DELETE FROM assessor_documents WHERE id = $1 AND assessor_id = $2 RETURNING file_path',
      [id, assessorId]
    );
    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Document not found.' });
    }

    removeFile(result.rows[0].file_path);
    res.json({ success: true, message: 'Document deleted.' });
  } catch (err) {
    next(err);
  }
}

module.exports = { getProfile, updateProfile, changePassword, addDocument, deleteDocument };