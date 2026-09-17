const pool = require('../config/db');
const PDFDocument = require('pdfkit');
const { generateInvoiceNumber } = require('../utils/invoiceNumber');

// GET /api/admin/invoices — list with filters + stats
async function listInvoices(req, res, next) {
  try {
    const { status, search, page = 1, limit = 20 } = req.query;
    const conditions = [];
    const params = [];
    let idx = 1;

    if (status) {
      conditions.push(`i.status = $${idx++}`);
      params.push(status);
    }
    if (search) {
      conditions.push(`(i.invoice_number ILIKE $${idx} OR c.full_name ILIKE $${idx})`);
      params.push(`%${search}%`);
      idx++;
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const offset = (page - 1) * limit;

    const countResult = await pool.query(
      `SELECT COUNT(*) FROM invoices i JOIN customers c ON c.id = i.customer_id ${whereClause}`,
      params
    );

    const dataResult = await pool.query(
      `SELECT i.id, i.invoice_number, i.total, i.status, i.issue_date, i.due_date,
              c.full_name AS customer_name, c.email AS customer_email,
              s.name AS service_name, s.code AS service_code
       FROM invoices i
       JOIN customers c ON c.id = i.customer_id
       JOIN appointments a ON a.id = i.appointment_id
       JOIN services s ON s.id = a.service_id
       ${whereClause}
       ORDER BY i.created_at DESC
       LIMIT $${idx} OFFSET $${idx + 1}`,
      [...params, limit, offset]
    );

    // Stats — overall counts regardless of filters
    const statsResult = await pool.query(
      `SELECT status, COUNT(*) AS count, COALESCE(SUM(total),0) AS total FROM invoices GROUP BY status`
    );
    const stats = { total: 0, paid: 0, unpaid: 0, overdue: 0, paidAmount: 0, unpaidAmount: 0, overdueAmount: 0 };
    statsResult.rows.forEach((row) => {
      stats.total += Number(row.count);
      if (row.status === 'paid') { stats.paid = Number(row.count); stats.paidAmount = Number(row.total); }
      if (row.status === 'pending') { stats.unpaid = Number(row.count); stats.unpaidAmount = Number(row.total); }
      if (row.status === 'overdue') { stats.overdue = Number(row.count); stats.overdueAmount = Number(row.total); }
    });

    res.json({
      success: true,
      invoices: dataResult.rows,
      stats,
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

// GET /api/admin/invoices/:id — full detail for the invoice preview panel
async function getInvoiceById(req, res, next) {
  try {
    const { id } = req.params;

    const result = await pool.query(
      `SELECT i.*, c.full_name AS customer_name, c.email AS customer_email,
              c.phone AS customer_phone, c.property_address, c.property_postcode,
              a.appointment_date, a.time_slot, a.property_address AS appointment_address,
              s.name AS service_name,
              p.method AS payment_method, p.status AS payment_status
       FROM invoices i
       JOIN customers c ON c.id = i.customer_id
       JOIN appointments a ON a.id = i.appointment_id
       JOIN services s ON s.id = a.service_id
       LEFT JOIN payments p ON p.invoice_id = i.id
       WHERE i.id = $1`,
      [id]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Invoice not found.' });
    }

    res.json({ success: true, invoice: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// POST /api/admin/invoices — generate an invoice from a completed/confirmed appointment
async function createInvoice(req, res, next) {
  try {
    const { appointmentId, dueInDays = 7, notes } = req.body;

    if (!appointmentId) {
      return res.status(400).json({ success: false, message: 'appointmentId is required.' });
    }

    const existing = await pool.query('SELECT id FROM invoices WHERE appointment_id = $1', [appointmentId]);
    if (existing.rows[0]) {
      return res.status(409).json({ success: false, message: 'An invoice already exists for this appointment.' });
    }

    const appointmentResult = await pool.query(
      `SELECT a.customer_id, a.price FROM appointments a WHERE a.id = $1`,
      [appointmentId]
    );
    if (!appointmentResult.rows[0]) {
      return res.status(404).json({ success: false, message: 'Appointment not found.' });
    }
    const { customer_id: customerId, price } = appointmentResult.rows[0];

    const invoiceNumber = await generateInvoiceNumber();
    const subtotal = Number(price);
    const vatAmount = 0;
    const total = subtotal + vatAmount;

    const dueDate = new Date();
    dueDate.setDate(dueDate.getDate() + Number(dueInDays));

    const result = await pool.query(
      `INSERT INTO invoices (invoice_number, appointment_id, customer_id, subtotal, vat_amount, total, due_date, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING *`,
      [invoiceNumber, appointmentId, customerId, subtotal, vatAmount, total, dueDate.toISOString().split('T')[0], notes || null]
    );

    res.status(201).json({ success: true, invoice: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/admin/invoices/:id/status
async function updateInvoiceStatus(req, res, next) {
  try {
    const { id } = req.params;
    const { status } = req.body;
    const valid = ['pending', 'paid', 'overdue', 'cancelled'];

    if (!valid.includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status.' });
    }

    const result = await pool.query(
      `UPDATE invoices SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [status, id]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Invoice not found.' });
    }

    res.json({ success: true, invoice: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

// DELETE /api/admin/invoices/:id
async function deleteInvoice(req, res, next) {
  try {
    const { id } = req.params;
    const result = await pool.query('DELETE FROM invoices WHERE id = $1 RETURNING id', [id]);
    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Invoice not found.' });
    }
    res.json({ success: true, message: 'Invoice deleted.' });
  } catch (err) {
    next(err);
  }
}

// GET /api/admin/invoices/:id/pdf — streams a PDF download
async function downloadInvoicePDF(req, res, next) {
  try {
    const { id } = req.params;

    const result = await pool.query(
      `SELECT i.*, c.full_name AS customer_name, c.email AS customer_email, c.phone AS customer_phone,
              a.appointment_date, a.time_slot, a.property_address,
              s.name AS service_name
       FROM invoices i
       JOIN customers c ON c.id = i.customer_id
       JOIN appointments a ON a.id = i.appointment_id
       JOIN services s ON s.id = a.service_id
       WHERE i.id = $1`,
      [id]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Invoice not found.' });
    }
    const inv = result.rows[0];

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=${inv.invoice_number}.pdf`);

    const doc = new PDFDocument({ margin: 50 });
    doc.pipe(res);

    // Header
    doc.rect(0, 0, doc.page.width, 90).fill('#032046');
    doc.fillColor('#D69C4D').fontSize(20).font('Helvetica-Bold').text('MANCHESTER CERTIFY', 50, 35);
    doc.fillColor('#FFFFFF').fontSize(10).text('Professional Property Compliance Services', 50, 60);

    doc.fillColor('#032046').fontSize(22).font('Helvetica-Bold').text('INVOICE', 400, 35, { align: 'right' });
    doc.fontSize(10).font('Helvetica').text(`#${inv.invoice_number}`, 400, 62, { align: 'right' });

    doc.moveDown(4);

    // Billing info
    const startY = 130;
    doc.fillColor('#032046').fontSize(11).font('Helvetica-Bold').text('Bill To:', 50, startY);
    doc.font('Helvetica').fontSize(10)
      .text(inv.customer_name, 50, startY + 16)
      .text(inv.customer_email, 50, startY + 32)
      .text(inv.customer_phone, 50, startY + 48)
      .text(inv.property_address, 50, startY + 64);

    doc.font('Helvetica-Bold').fontSize(11).text('Invoice Details:', 320, startY);
    doc.font('Helvetica').fontSize(10)
      .text(`Issue Date: ${new Date(inv.issue_date).toLocaleDateString('en-GB')}`, 320, startY + 16)
      .text(`Due Date: ${new Date(inv.due_date).toLocaleDateString('en-GB')}`, 320, startY + 32)
      .text(`Status: ${inv.status.toUpperCase()}`, 320, startY + 48)
      .text(`Appointment: ${new Date(inv.appointment_date).toLocaleDateString('en-GB')} · ${inv.time_slot}`, 320, startY + 64);

    // Table
    const tableTop = startY + 110;
    doc.rect(50, tableTop, 500, 25).fill('#032046');
    doc.fillColor('#FFFFFF').fontSize(10).font('Helvetica-Bold')
      .text('Description', 60, tableTop + 7)
      .text('Amount', 480, tableTop + 7, { width: 60, align: 'right' });

    doc.fillColor('#032046').font('Helvetica').fontSize(10)
      .text(inv.service_name, 60, tableTop + 35)
      .text(`£${Number(inv.subtotal).toFixed(2)}`, 480, tableTop + 35, { width: 60, align: 'right' });

    doc.moveTo(50, tableTop + 55).lineTo(550, tableTop + 55).strokeColor('#E0E0E0').stroke();

    doc.font('Helvetica').fontSize(10)
      .text('Subtotal', 400, tableTop + 65, { width: 80, align: 'right' })
      .text(`£${Number(inv.subtotal).toFixed(2)}`, 480, tableTop + 65, { width: 60, align: 'right' })
      .text('VAT (0%)', 400, tableTop + 82, { width: 80, align: 'right' })
      .text(`£${Number(inv.vat_amount).toFixed(2)}`, 480, tableTop + 82, { width: 60, align: 'right' });

    doc.rect(400, tableTop + 100, 150, 30).fill('#032046');
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(12)
      .text('Total', 410, tableTop + 109)
      .text(`£${Number(inv.total).toFixed(2)}`, 480, tableTop + 109, { width: 60, align: 'right' });

    doc.fillColor('#666666').font('Helvetica').fontSize(9)
      .text('Thank you for choosing Manchester Certify.', 50, tableTop + 170)
      .text('This is a computer-generated invoice and does not require a signature.', 50, tableTop + 185);

    doc.end();
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listInvoices, getInvoiceById, createInvoice, updateInvoiceStatus, deleteInvoice, downloadInvoicePDF,
};