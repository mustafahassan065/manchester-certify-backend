const pool = require('../config/db');

// GET /api/admin/services — services (fixed) with nested sub-services and pricing
async function listServicesAdmin(req, res, next) {
  try {
    const servicesResult = await pool.query(
      `SELECT id, name, code, description, is_active, display_order FROM services ORDER BY display_order ASC`
    );
    const services = servicesResult.rows;

    for (const service of services) {
      const subResult = await pool.query(
        `SELECT id, name, description, is_active, display_order FROM sub_services WHERE service_id = $1 ORDER BY display_order ASC`,
        [service.id]
      );
      service.subServices = subResult.rows;

      for (const sub of service.subServices) {
        const pricingResult = await pool.query(
          `SELECT id, label, price, is_active, display_order FROM service_pricing WHERE sub_service_id = $1 ORDER BY display_order ASC`,
          [sub.id]
        );
        sub.pricing = pricingResult.rows;
      }
    }

    res.json({ success: true, services });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/admin/services/:id/toggle-active — enable/disable a top-level service
async function toggleServiceActive(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query(
      `UPDATE services SET is_active = NOT is_active, updated_at = NOW() WHERE id = $1 RETURNING id, name, is_active`,
      [id]
    );
    if (!result.rows[0]) return res.status(404).json({ success: false, message: 'Service not found.' });
    res.json({ success: true, service: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// ===== SUB-SERVICES =====

// POST /api/admin/services/:serviceId/sub-services
async function createSubService(req, res, next) {
  try {
    const { serviceId } = req.params;
    const { name, description, displayOrder = 0 } = req.body;

    if (!name) return res.status(400).json({ success: false, message: 'Name is required.' });

    const serviceCheck = await pool.query('SELECT id FROM services WHERE id = $1', [serviceId]);
    if (!serviceCheck.rows[0]) return res.status(404).json({ success: false, message: 'Service not found.' });

    const result = await pool.query(
      `INSERT INTO sub_services (service_id, name, description, display_order) VALUES ($1,$2,$3,$4) RETURNING *`,
      [serviceId, name, description || null, displayOrder]
    );

    res.status(201).json({ success: true, subService: { ...result.rows[0], pricing: [] } });
  } catch (err) {
    next(err);
  }
}

// PUT /api/admin/services/sub-services/:id
async function updateSubService(req, res, next) {
  try {
    const { id } = req.params;
    const { name, description, displayOrder } = req.body;

    const result = await pool.query(
      `UPDATE sub_services SET name = $1, description = $2, display_order = $3, updated_at = NOW() WHERE id = $4 RETURNING *`,
      [name, description, displayOrder, id]
    );

    if (!result.rows[0]) return res.status(404).json({ success: false, message: 'Sub-service not found.' });
    res.json({ success: true, subService: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/admin/services/sub-services/:id/toggle-active
async function toggleSubServiceActive(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query(
      `UPDATE sub_services SET is_active = NOT is_active, updated_at = NOW() WHERE id = $1 RETURNING id, name, is_active`,
      [id]
    );
    if (!result.rows[0]) return res.status(404).json({ success: false, message: 'Sub-service not found.' });
    res.json({ success: true, subService: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/admin/services/sub-services/:id
async function deleteSubService(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query('DELETE FROM sub_services WHERE id = $1 RETURNING id', [id]);
    if (!result.rows[0]) return res.status(404).json({ success: false, message: 'Sub-service not found.' });
    res.json({ success: true, message: 'Sub-service deleted.' });
  } catch (err) {
    next(err);
  }
}

// ===== PRICING TIERS (now attached to sub_service) =====

// POST /api/admin/services/sub-services/:subServiceId/pricing
async function addPricingTier(req, res, next) {
  try {
    const { subServiceId } = req.params;
    const { label, price, displayOrder = 0 } = req.body;

    if (!label || price === undefined) {
      return res.status(400).json({ success: false, message: 'Label and price are required.' });
    }

    const subCheck = await pool.query('SELECT id FROM sub_services WHERE id = $1', [subServiceId]);
    if (!subCheck.rows[0]) return res.status(404).json({ success: false, message: 'Sub-service not found.' });

    const result = await pool.query(
      `INSERT INTO service_pricing (sub_service_id, label, price, display_order) VALUES ($1,$2,$3,$4) RETURNING *`,
      [subServiceId, label, price, displayOrder]
    );

    res.status(201).json({ success: true, pricing: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

async function updatePricingTier(req, res, next) {
  try {
    const { pricingId } = req.params;
    const { label, price, displayOrder } = req.body;

    const result = await pool.query(
      `UPDATE service_pricing SET label = $1, price = $2, display_order = $3, updated_at = NOW() WHERE id = $4 RETURNING *`,
      [label, price, displayOrder, pricingId]
    );

    if (!result.rows[0]) return res.status(404).json({ success: false, message: 'Pricing tier not found.' });
    res.json({ success: true, pricing: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

async function togglePricingActive(req, res, next) {
  try {
    const { pricingId } = req.params;
    const result = await pool.query(
      `UPDATE service_pricing SET is_active = NOT is_active, updated_at = NOW() WHERE id = $1 RETURNING id, label, is_active`,
      [pricingId]
    );
    if (!result.rows[0]) return res.status(404).json({ success: false, message: 'Pricing tier not found.' });
    res.json({ success: true, pricing: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

async function deletePricingTier(req, res, next) {
  try {
    const { pricingId } = req.params;
    const result = await pool.query('DELETE FROM service_pricing WHERE id = $1 RETURNING id', [pricingId]);
    if (!result.rows[0]) return res.status(404).json({ success: false, message: 'Pricing tier not found.' });
    res.json({ success: true, message: 'Pricing tier deleted.' });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listServicesAdmin, toggleServiceActive,
  createSubService, updateSubService, toggleSubServiceActive, deleteSubService,
  addPricingTier, updatePricingTier, togglePricingActive, deletePricingTier,
};