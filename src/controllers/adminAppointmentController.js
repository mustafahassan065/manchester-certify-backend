const pool = require('../config/db');
const { getAvailableSlotsForDate } = require('../utils/slots');

const VALID_STATUSES = ['pending', 'pending_payment', 'confirmed', 'assigned', 'in_progress', 'completed', 'cancelled'];

// GET /api/admin/appointments — list with filters + pagination
async function listAppointments(req, res, next) {
  try {
    const { status, date, assessorId, search, page = 1, limit = 20 } = req.query;
    const conditions = [];
    const params = [];
    let idx = 1;

    if (status) {
      conditions.push(`a.status = $${idx++}`);
      params.push(status);
    }
    if (date) {
      conditions.push(`a.appointment_date = $${idx++}`);
      params.push(date);
    }
    if (assessorId) {
      conditions.push(`a.assessor_id = $${idx++}`);
      params.push(assessorId);
    }
    if (search) {
      conditions.push(`(c.full_name ILIKE $${idx} OR c.email ILIKE $${idx} OR a.property_address ILIKE $${idx})`);
      params.push(`%${search}%`);
      idx++;
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (page - 1) * limit;

    const countResult = await pool.query(
      `SELECT COUNT(*) FROM appointments a JOIN customers c ON c.id = a.customer_id ${whereClause}`,
      params
    );

    const dataResult = await pool.query(
      `SELECT a.id, to_char(a.appointment_date, 'YYYY-MM-DD') AS appointment_date, a.time_slot, a.status, a.price, a.payment_method,
              a.property_address, a.additional_notes, a.created_at,
              c.id AS customer_id, c.full_name AS customer_name, c.email AS customer_email, c.phone AS customer_phone,
              s.id AS service_id, s.name AS service_name, s.code AS service_code,
              ass.id AS assessor_id, ass.name AS assessor_name,
              r.id AS report_id, r.status AS report_status, (r.file_path IS NOT NULL) AS has_report_file
       FROM appointments a
       JOIN customers c ON c.id = a.customer_id
       JOIN services s ON s.id = a.service_id
       LEFT JOIN assessors ass ON ass.id = a.assessor_id
       LEFT JOIN job_reports r ON r.appointment_id = a.id
       ${whereClause}
       ORDER BY a.appointment_date DESC, a.time_slot ASC
       LIMIT $${idx} OFFSET $${idx + 1}`,
      [...params, limit, offset]
    );

    res.json({
      success: true,
      appointments: dataResult.rows,
      pagination: {
        total: Number(countResult.rows[0].count),
        page: Number(page),
        limit: Number(limit),
        totalPages: Math.ceil(countResult.rows[0].count / limit),
      },
    });
  } catch (err) {
    next(err);
  }
}

// GET /api/admin/appointments/:id — single appointment full detail
async function getAppointmentById(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query(
      `SELECT a.*, c.full_name AS customer_name, c.email AS customer_email, c.phone AS customer_phone,
              s.name AS service_name, s.code AS service_code,
              sp.label AS pricing_label,
              ass.id AS assessor_id, ass.name AS assessor_name, ass.phone AS assessor_phone
       FROM appointments a
       JOIN customers c ON c.id = a.customer_id
       JOIN services s ON s.id = a.service_id
       LEFT JOIN service_pricing sp ON sp.id = a.pricing_id
       LEFT JOIN assessors ass ON ass.id = a.assessor_id
       WHERE a.id = $1`,
      [id]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Appointment not found.' });
    }

    res.json({ success: true, appointment: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/admin/appointments/:id/status — update status
async function updateAppointmentStatus(req, res, next) {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status value.' });
    }

    const result = await pool.query(
      `UPDATE appointments SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [status, id]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Appointment not found.' });
    }

    res.json({ success: true, appointment: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/admin/appointments/:id/assign — assign an assessor
async function assignAssessor(req, res, next) {
  try {
    const { id } = req.params;
    const { assessorId } = req.body;

    if (!assessorId) {
      return res.status(400).json({ success: false, message: 'assessorId is required.' });
    }

    const assessorCheck = await pool.query('SELECT id FROM assessors WHERE id = $1 AND is_active = true', [assessorId]);
    if (!assessorCheck.rows[0]) {
      return res.status(404).json({ success: false, message: 'Assessor not found or inactive.' });
    }

    const result = await pool.query(
      `UPDATE appointments
       SET assessor_id = $1, status = CASE WHEN status = 'confirmed' THEN 'assigned' ELSE status END, updated_at = NOW()
       WHERE id = $2 RETURNING *`,
      [assessorId, id]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Appointment not found.' });
    }

    res.json({ success: true, appointment: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/admin/appointments/:id — cancel (soft delete via status)
async function cancelAppointment(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query(
      `UPDATE appointments SET status = 'cancelled', updated_at = NOW() WHERE id = $1 RETURNING *`,
      [id]
    );
    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Appointment not found.' });
    }
    res.json({ success: true, appointment: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// GET /api/admin/appointments/calendar?date=2026-09-15 — reuse slot logic for admin view
async function getCalendarSlotsForAdmin(req, res, next) {
  try {
    const { date } = req.query;
    if (!date) return res.status(400).json({ success: false, message: 'Date is required.' });
    const result = await getAvailableSlotsForDate(date);
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listAppointments,
  getAppointmentById,
  updateAppointmentStatus,
  assignAssessor,
  cancelAppointment,
  getCalendarSlotsForAdmin,
};