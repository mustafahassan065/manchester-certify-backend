const pool = require('../config/db');

// GET /api/admin/services — full list including inactive
async function listServicesAdmin(req, res, next) {
  try {
    const servicesResult = await pool.query(
      `SELECT id, name, code, description, is_active, display_order
       FROM services ORDER BY display_order ASC`
    );
    const services = servicesResult.rows;

    for (const service of services) {
      const pricingResult = await pool.query(
        `SELECT id, label, price, is_active, display_order
         FROM service_pricing WHERE service_id = $1 ORDER BY display_order ASC`,
        [service.id]
      );
      service.pricing = pricingResult.rows;
    }

    res.json({ success: true, services });
  } catch (err) {
    next(err);
  }
}

// POST /api/admin/services — create a new service
async function createService(req, res, next) {
  try {
    const { name, code, description, displayOrder = 0 } = req.body;

    if (!name || !code) {
      return res.status(400).json({ success: false, message: 'Name and code are required.' });
    }

    const existing = await pool.query('SELECT id FROM services WHERE code = $1', [code.toUpperCase()]);
    if (existing.rows[0]) {
      return res.status(409).json({ success: false, message: 'A service with this code already exists.' });
    }

    const result = await pool.query(
      `INSERT INTO services (name, code, description, display_order)
       VALUES ($1,$2,$3,$4) RETURNING *`,
      [name, code.toUpperCase(), description || null, displayOrder]
    );

    res.status(201).json({ success: true, service: { ...result.rows[0], pricing: [] } });
  } catch (err) {
    next(err);
  }
}

// PUT /api/admin/services/:id
async function updateService(req, res, next) {
  try {
    const { id } = req.params;
    const { name, description, displayOrder } = req.body;

    const result = await pool.query(
      `UPDATE services SET name = $1, description = $2, display_order = $3, updated_at = NOW()
       WHERE id = $4 RETURNING *`,
      [name, description, displayOrder, id]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Service not found.' });
    }

    res.json({ success: true, service: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/admin/services/:id/toggle-active — enable/disable in booking form
async function toggleServiceActive(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query(
      `UPDATE services SET is_active = NOT is_active, updated_at = NOW() WHERE id = $1
       RETURNING id, name, is_active`,
      [id]
    );
    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Service not found.' });
    }
    res.json({ success: true, service: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/admin/services/:id
async function deleteService(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query('DELETE FROM services WHERE id = $1 RETURNING id', [id]);
    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Service not found.' });
    }
    res.json({ success: true, message: 'Service deleted.' });
  } catch (err) {
    next(err);
  }
}

// POST /api/admin/services/:id/pricing — add a pricing tier
async function addPricingTier(req, res, next) {
  try {
    const { id } = req.params;
    const { label, price, displayOrder = 0 } = req.body;

    if (!label || price === undefined) {
      return res.status(400).json({ success: false, message: 'Label and price are required.' });
    }

    const serviceCheck = await pool.query('SELECT id FROM services WHERE id = $1', [id]);
    if (!serviceCheck.rows[0]) {
      return res.status(404).json({ success: false, message: 'Service not found.' });
    }

    const result = await pool.query(
      `INSERT INTO service_pricing (service_id, label, price, display_order)
       VALUES ($1,$2,$3,$4) RETURNING *`,
      [id, label, price, displayOrder]
    );

    res.status(201).json({ success: true, pricing: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// PUT /api/admin/services/pricing/:pricingId — edit a pricing tier
async function updatePricingTier(req, res, next) {
  try {
    const { pricingId } = req.params;
    const { label, price, displayOrder } = req.body;

    const result = await pool.query(
      `UPDATE service_pricing SET label = $1, price = $2, display_order = $3, updated_at = NOW()
       WHERE id = $4 RETURNING *`,
      [label, price, displayOrder, pricingId]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Pricing tier not found.' });
    }

    res.json({ success: true, pricing: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/admin/services/pricing/:pricingId/toggle-active
async function togglePricingActive(req, res, next) {
  try {
    const { pricingId } = req.params;
    const result = await pool.query(
      `UPDATE service_pricing SET is_active = NOT is_active, updated_at = NOW() WHERE id = $1
       RETURNING id, label, is_active`,
      [pricingId]
    );
    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Pricing tier not found.' });
    }
    res.json({ success: true, pricing: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/admin/services/pricing/:pricingId
async function deletePricingTier(req, res, next) {
  try {
    const { pricingId } = req.params;
    const result = await pool.query('DELETE FROM service_pricing WHERE id = $1 RETURNING id', [pricingId]);
    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Pricing tier not found.' });
    }
    res.json({ success: true, message: 'Pricing tier deleted.' });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listServicesAdmin, createService, updateService, toggleServiceActive, deleteService,
  addPricingTier, updatePricingTier, togglePricingActive, deletePricingTier,
};