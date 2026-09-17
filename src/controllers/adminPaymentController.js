const pool = require('../config/db');

// GET /api/admin/payments — list all payments with filters
async function listPayments(req, res, next) {
  try {
    const { status, method, search, page = 1, limit = 20 } = req.query;
    const conditions = [];
    const params = [];
    let idx = 1;

    if (status) { conditions.push(`p.status = $${idx++}`); params.push(status); }
    if (method) { conditions.push(`p.method = $${idx++}`); params.push(method); }
    if (search) {
      conditions.push(`(i.invoice_number ILIKE $${idx} OR c.full_name ILIKE $${idx})`);
      params.push(`%${search}%`); idx++;
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (page - 1) * limit;

    const countResult = await pool.query(
      `SELECT COUNT(*) FROM payments p
       JOIN invoices i ON i.id = p.invoice_id
       JOIN customers c ON c.id = i.customer_id
       ${whereClause}`,
      params
    );

    const dataResult = await pool.query(
      `SELECT p.id, p.amount, p.method, p.status, p.transaction_reference, p.paid_at, p.created_at,
              i.id AS invoice_id, i.invoice_number,
              c.full_name AS customer_name
       FROM payments p
       JOIN invoices i ON i.id = p.invoice_id
       JOIN customers c ON c.id = i.customer_id
       ${whereClause}
       ORDER BY p.created_at DESC
       LIMIT $${idx} OFFSET $${idx + 1}`,
      [...params, limit, offset]
    );

    const totalsResult = await pool.query(
      `SELECT COALESCE(SUM(amount),0) AS total FROM payments WHERE status = 'completed'`
    );

    res.json({
      success: true,
      payments: dataResult.rows,
      totalCollected: Number(totalsResult.rows[0].total),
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

// POST /api/admin/payments — manually record a payment (cash / bank transfer received)
async function recordPayment(req, res, next) {
  const client = await pool.connect();
  try {
    const { invoiceId, amount, method, transactionReference } = req.body;

    if (!invoiceId || !amount || !method) {
      return res.status(400).json({ success: false, message: 'invoiceId, amount and method are required.' });
    }

    await client.query('BEGIN');

    const invoiceResult = await client.query('SELECT total FROM invoices WHERE id = $1', [invoiceId]);
    if (!invoiceResult.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Invoice not found.' });
    }

    const paymentResult = await client.query(
      `INSERT INTO payments (invoice_id, amount, method, status, transaction_reference, paid_at)
       VALUES ($1,$2,$3,'completed',$4,NOW())
       RETURNING *`,
      [invoiceId, amount, method, transactionReference || null]
    );

    // If the paid amount covers the invoice total, mark invoice as paid
    const paidResult = await client.query(
      `SELECT COALESCE(SUM(amount),0) AS paid FROM payments WHERE invoice_id = $1 AND status = 'completed'`,
      [invoiceId]
    );
    const totalPaid = Number(paidResult.rows[0].paid);
    const invoiceTotal = Number(invoiceResult.rows[0].total);

    if (totalPaid >= invoiceTotal) {
      await client.query(`UPDATE invoices SET status = 'paid', updated_at = NOW() WHERE id = $1`, [invoiceId]);
    }

    await client.query('COMMIT');
    res.status(201).json({ success: true, payment: paymentResult.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

// PATCH /api/admin/payments/:id/status
async function updatePaymentStatus(req, res, next) {
  try {
    const { id } = req.params;
    const { status } = req.body;
    const valid = ['pending', 'completed', 'failed', 'refunded'];

    if (!valid.includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status.' });
    }

    const result = await pool.query(
      `UPDATE payments SET status = $1, paid_at = CASE WHEN $1 = 'completed' THEN NOW() ELSE paid_at END
       WHERE id = $2 RETURNING *`,
      [status, id]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Payment not found.' });
    }

    res.json({ success: true, payment: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

module.exports = { listPayments, recordPayment, updatePaymentStatus };