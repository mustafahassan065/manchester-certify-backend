const pool = require('../config/db');

async function getPublicServices(req, res, next) {
  try {
    const servicesResult = await pool.query(
      `SELECT id, name, code, description
       FROM services
       WHERE is_active = true
       ORDER BY display_order ASC`
    );

    const services = servicesResult.rows;

    for (const service of services) {
      const pricingResult = await pool.query(
        `SELECT id, label, price
         FROM service_pricing
         WHERE service_id = $1 AND is_active = true
         ORDER BY display_order ASC`,
        [service.id]
      );
      service.pricing = pricingResult.rows;
    }

    res.json({ success: true, services });
  } catch (err) {
    next(err);
  }
}

module.exports = { getPublicServices };