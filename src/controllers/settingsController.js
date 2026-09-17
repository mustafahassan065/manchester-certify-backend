const pool = require('../config/db');

// GET /api/admin/settings — business settings + blocked dates
async function getSettings(req, res, next) {
  try {
    const settingsResult = await pool.query('SELECT * FROM business_settings WHERE id = 1');
    const blockedResult = await pool.query('SELECT * FROM blocked_dates ORDER BY blocked_date ASC');

    res.json({
      success: true,
      settings: settingsResult.rows[0],
      blockedDates: blockedResult.rows,
    });
  } catch (err) {
    next(err);
  }
}

// PUT /api/admin/settings — update business settings (drives auto slot generation)
async function updateSettings(req, res, next) {
  try {
    const {
      workingDays, startTime, endTime, slotDurationMinutes,
      businessName, businessEmail, businessPhone,
    } = req.body;

    const result = await pool.query(
      `UPDATE business_settings
       SET working_days = $1, start_time = $2, end_time = $3, slot_duration_minutes = $4,
           business_name = $5, business_email = $6, business_phone = $7, updated_at = NOW()
       WHERE id = 1 RETURNING *`,
      [workingDays, startTime, endTime, slotDurationMinutes, businessName, businessEmail, businessPhone]
    );

    res.json({ success: true, settings: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// POST /api/admin/settings/blocked-dates — block a date (holiday/leave)
async function addBlockedDate(req, res, next) {
  try {
    const { date, reason } = req.body;
    if (!date) {
      return res.status(400).json({ success: false, message: 'date is required.' });
    }

    const result = await pool.query(
      `INSERT INTO blocked_dates (blocked_date, reason) VALUES ($1,$2)
       ON CONFLICT (blocked_date) DO UPDATE SET reason = EXCLUDED.reason
       RETURNING *`,
      [date, reason || null]
    );

    res.status(201).json({ success: true, blockedDate: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/admin/settings/blocked-dates/:id — unblock
async function removeBlockedDate(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query('DELETE FROM blocked_dates WHERE id = $1 RETURNING id', [id]);
    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Blocked date not found.' });
    }
    res.json({ success: true, message: 'Date unblocked.' });
  } catch (err) {
    next(err);
  }
}

module.exports = { getSettings, updateSettings, addBlockedDate, removeBlockedDate };