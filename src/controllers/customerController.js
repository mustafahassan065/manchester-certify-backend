const pool = require('../config/db');

// GET /api/admin/customers — list with search + pagination
async function listCustomers(req, res, next) {
  try {
    const { search, page = 1, limit = 20 } = req.query;
    const conditions = [];
    const params = [];
    let idx = 1;

    if (search) {
      conditions.push(`(full_name ILIKE $${idx} OR email ILIKE $${idx} OR phone ILIKE $${idx})`);
      params.push(`%${search}%`);
      idx++;
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (page - 1) * limit;

    const countResult = await pool.query(`SELECT COUNT(*) FROM customers ${whereClause}`, params);

    const dataResult = await pool.query(
      `SELECT c.*,
              COUNT(a.id) AS appointment_count,
              MAX(a.appointment_date) AS last_appointment_date
       FROM customers c
       LEFT JOIN appointments a ON a.customer_id = c.id
       ${whereClause}
       GROUP BY c.id
       ORDER BY c.created_at DESC
       LIMIT $${idx} OFFSET $${idx + 1}`,
      [...params, limit, offset]
    );

    res.json({
      success: true,
      customers: dataResult.rows,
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

// GET /api/admin/customers/:id — profile + full history
async function getCustomerById(req, res, next) {
  try {
    const { id } = req.params;

    const customerResult = await pool.query('SELECT * FROM customers WHERE id = $1', [id]);
    if (!customerResult.rows[0]) {
      return res.status(404).json({ success: false, message: 'Customer not found.' });
    }

    const appointmentsResult = await pool.query(
      `SELECT a.id, a.appointment_date, a.time_slot, a.status, a.price,
              s.name AS service_name
       FROM appointments a
       JOIN services s ON s.id = a.service_id
       WHERE a.customer_id = $1
       ORDER BY a.appointment_date DESC`,
      [id]
    );

    const invoicesResult = await pool.query(
      `SELECT id, invoice_number, total, status, issue_date, due_date
       FROM invoices WHERE customer_id = $1 ORDER BY issue_date DESC`,
      [id]
    );

    res.json({
      success: true,
      customer: customerResult.rows[0],
      appointments: appointmentsResult.rows,
      invoices: invoicesResult.rows,
    });
  } catch (err) {
    next(err);
  }
}

// POST /api/admin/customers — manually create a customer
async function createCustomer(req, res, next) {
  try {
    const { fullName, email, phone, propertyAddress, propertyPostcode } = req.body;

    if (!fullName || !email || !phone) {
      return res.status(400).json({ success: false, message: 'Full name, email and phone are required.' });
    }

    const existing = await pool.query('SELECT id FROM customers WHERE email = $1', [email]);
    if (existing.rows[0]) {
      return res.status(409).json({ success: false, message: 'A customer with this email already exists.' });
    }

    const result = await pool.query(
      `INSERT INTO customers (full_name, email, phone, property_address, property_postcode)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [fullName, email, phone, propertyAddress || null, propertyPostcode || null]
    );

    res.status(201).json({ success: true, customer: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// PUT /api/admin/customers/:id — edit
async function updateCustomer(req, res, next) {
  try {
    const { id } = req.params;
    const { fullName, email, phone, propertyAddress, propertyPostcode } = req.body;

    const result = await pool.query(
      `UPDATE customers
       SET full_name = $1, email = $2, phone = $3, property_address = $4, property_postcode = $5, updated_at = NOW()
       WHERE id = $6 RETURNING *`,
      [fullName, email, phone, propertyAddress, propertyPostcode, id]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Customer not found.' });
    }

    res.json({ success: true, customer: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/admin/customers/:id
async function deleteCustomer(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query('DELETE FROM customers WHERE id = $1 RETURNING id', [id]);
    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Customer not found.' });
    }
    res.json({ success: true, message: 'Customer deleted.' });
  } catch (err) {
    next(err);
  }
}

module.exports = { listCustomers, getCustomerById, createCustomer, updateCustomer, deleteCustomer };