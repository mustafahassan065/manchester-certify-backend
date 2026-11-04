const pool = require('../config/db');
const { sendJobOfferNotification } = require('../utils/email');

// ===== ADMIN SIDE =====

// POST /api/admin/job-offers — offer an appointment to multiple assessors
async function createOffers(req, res, next) {
  try {
    const { appointmentId, assessorIds } = req.body;

    if (!appointmentId || !Array.isArray(assessorIds) || assessorIds.length === 0) {
      return res.status(400).json({ success: false, message: 'appointmentId and at least one assessorId are required.' });
    }

    const appointmentResult = await pool.query(
      `SELECT a.*, c.full_name AS customer_name, s.name AS service_name
       FROM appointments a
       JOIN customers c ON c.id = a.customer_id
       JOIN services s ON s.id = a.service_id
       WHERE a.id = $1`,
      [appointmentId]
    );
    if (!appointmentResult.rows[0]) {
      return res.status(404).json({ success: false, message: 'Appointment not found.' });
    }
    const appointment = appointmentResult.rows[0];

    if (appointment.assessor_id) {
      return res.status(409).json({ success: false, message: 'This appointment is already assigned to an assessor.' });
    }

    const created = [];
    for (const assessorId of assessorIds) {
      const result = await pool.query(
        `INSERT INTO job_offers (appointment_id, assessor_id, status)
         VALUES ($1, $2, 'offered')
         ON CONFLICT (appointment_id, assessor_id) DO UPDATE SET status = 'offered', offered_at = NOW(), responded_at = NULL
         RETURNING *`,
        [appointmentId, assessorId]
      );
      created.push(result.rows[0]);

      const assessorResult = await pool.query('SELECT name, email FROM assessors WHERE id = $1', [assessorId]);
      const assessor = assessorResult.rows[0];
      if (assessor) {
        sendJobOfferNotification({
          to: assessor.email,
          name: assessor.name,
          serviceName: appointment.service_name,
          date: appointment.appointment_date,
          timeSlot: appointment.time_slot,
          address: appointment.property_address,
          price: appointment.price,
        });
      }
    }

    await pool.query(
      `UPDATE appointments SET status = 'confirmed', updated_at = NOW() WHERE id = $1 AND status = 'pending'`,
      [appointmentId]
    );

    res.status(201).json({ success: true, offers: created });
  } catch (err) {
    next(err);
  }
}

// GET /api/admin/job-offers/appointment/:appointmentId — see who's been offered this job
async function listOffersForAppointment(req, res, next) {
  try {
    const { appointmentId } = req.params;
    const result = await pool.query(
      `SELECT jo.*, ass.name AS assessor_name, ass.email AS assessor_email
       FROM job_offers jo
       JOIN assessors ass ON ass.id = jo.assessor_id
       WHERE jo.appointment_id = $1
       ORDER BY jo.offered_at DESC`,
      [appointmentId]
    );
    res.json({ success: true, offers: result.rows });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/admin/job-offers/appointment/:appointmentId — cancel all pending offers
async function cancelOffers(req, res, next) {
  try {
    const { appointmentId } = req.params;
    await pool.query(
      `UPDATE job_offers SET status = 'expired', responded_at = NOW()
       WHERE appointment_id = $1 AND status = 'offered'`,
      [appointmentId]
    );
    res.json({ success: true, message: 'Pending offers cancelled.' });
  } catch (err) {
    next(err);
  }
}

// ===== ASSESSOR SIDE =====

// GET /api/assessor/job-offers — jobs currently offered to the logged-in assessor
async function listMyOffers(req, res, next) {
  try {
    const assessorId = req.user.id;
    const result = await pool.query(
      `SELECT jo.id AS offer_id, jo.offered_at,
              a.id AS appointment_id, a.appointment_date, a.time_slot, a.property_address, a.price, a.additional_notes,
              s.name AS service_name, s.code AS service_code,
              c.full_name AS customer_name
       FROM job_offers jo
       JOIN appointments a ON a.id = jo.appointment_id
       JOIN services s ON s.id = a.service_id
       JOIN customers c ON c.id = a.customer_id
       WHERE jo.assessor_id = $1 AND jo.status = 'offered' AND a.assessor_id IS NULL
       ORDER BY a.appointment_date ASC, a.time_slot ASC`,
      [assessorId]
    );
    res.json({ success: true, offers: result.rows });
  } catch (err) {
    next(err);
  }
}

// POST /api/assessor/job-offers/:offerId/accept — first to accept wins the job
async function acceptOffer(req, res, next) {
  const client = await pool.connect();
  try {
    const assessorId = req.user.id;
    const { offerId } = req.params;

    await client.query('BEGIN');

    const offerResult = await client.query(
      `SELECT * FROM job_offers WHERE id = $1 AND assessor_id = $2 FOR UPDATE`,
      [offerId, assessorId]
    );
    const offer = offerResult.rows[0];
    if (!offer) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Offer not found.' });
    }
    if (offer.status !== 'offered') {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'This offer is no longer available.' });
    }

    const appointmentResult = await client.query(
      `SELECT assessor_id FROM appointments WHERE id = $1 FOR UPDATE`,
      [offer.appointment_id]
    );
    if (appointmentResult.rows[0]?.assessor_id) {
      // Someone else already took it — mark this offer expired
      await client.query(
        `UPDATE job_offers SET status = 'expired', responded_at = NOW() WHERE id = $1`,
        [offerId]
      );
      await client.query('COMMIT');
      return res.status(409).json({ success: false, message: 'This job has already been accepted by another assessor.' });
    }

    // Assign the job to this assessor
    await client.query(
      `UPDATE appointments SET assessor_id = $1, status = 'assigned', updated_at = NOW() WHERE id = $2`,
      [assessorId, offer.appointment_id]
    );

    await client.query(
      `UPDATE job_offers SET status = 'accepted', responded_at = NOW() WHERE id = $1`,
      [offerId]
    );

    // Every other pending offer for this appointment is now expired
    await client.query(
      `UPDATE job_offers SET status = 'expired', responded_at = NOW()
       WHERE appointment_id = $1 AND status = 'offered' AND id != $2`,
      [offer.appointment_id, offerId]
    );

    await client.query('COMMIT');
    res.json({ success: true, message: 'Job accepted.' });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

// POST /api/assessor/job-offers/:offerId/decline
async function declineOffer(req, res, next) {
  try {
    const assessorId = req.user.id;
    const { offerId } = req.params;

    const result = await pool.query(
      `UPDATE job_offers SET status = 'declined', responded_at = NOW()
       WHERE id = $1 AND assessor_id = $2 AND status = 'offered'
       RETURNING *`,
      [offerId, assessorId]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Offer not found or already responded to.' });
    }

    res.json({ success: true, message: 'Offer declined.' });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  createOffers, listOffersForAppointment, cancelOffers,
  listMyOffers, acceptOffer, declineOffer,
};