const pool = require('../config/db');

// GET /api/assessor/job-offers/:offerId — detail of a job offered to this assessor
// Customer contact details stay hidden until the assessor accepts.
async function getOfferDetail(req, res, next) {
  try {
    const assessorId = req.user.id;
    const { offerId } = req.params;

    const result = await pool.query(
      `SELECT jo.id AS offer_id, jo.status AS offer_status, jo.offered_at,
              a.id AS appointment_id, a.appointment_date, a.time_slot, a.property_address,
              a.additional_notes, a.price, a.assessor_id,
              s.name AS service_name, s.code AS service_code,
              ss.name AS sub_service_name,
              c.property_postcode
       FROM job_offers jo
       JOIN appointments a ON a.id = jo.appointment_id
       JOIN services s ON s.id = a.service_id
       LEFT JOIN service_pricing sp ON sp.id = a.pricing_id
       LEFT JOIN sub_services ss ON ss.id = sp.sub_service_id
       JOIN customers c ON c.id = a.customer_id
       WHERE jo.id = $1 AND jo.assessor_id = $2`,
      [offerId, assessorId]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Job offer not found.' });
    }

    res.json({ success: true, offer: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

module.exports = { getOfferDetail };