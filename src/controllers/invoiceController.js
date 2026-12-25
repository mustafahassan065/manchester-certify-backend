const pool = require('../config/db');
const {
  calcTotals, toDateOnly, ensureInvoice, toInvoiceView, getInvoiceViewById,
} = require('../utils/invoiceService');
const { buildInvoicePdf } = require('../utils/invoicePdf');
const { sendInvoiceEmail } = require('../utils/email');

const VALID_STATUSES = ['pending', 'paid', 'overdue', 'cancelled'];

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
      `SELECT i.id, i.invoice_number, i.total, i.status, i.issue_date, i.due_date, i.sent_at, i.appointment_id,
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

// GET /api/admin/invoices/by-appointment/:appointmentId — opens (and auto-creates) the draft invoice
async function getInvoiceByAppointment(req, res, next) {
  try {
    const row = await ensureInvoice(req.params.appointmentId);
    if (!row) {
      return res.status(404).json({ success: false, message: 'Appointment not found.' });
    }
    res.json({ success: true, invoice: toInvoiceView(row) });
  } catch (err) {
    next(err);
  }
}

// GET /api/admin/invoices/:id — full invoice for the editor
async function getInvoiceById(req, res, next) {
  try {
    const invoice = await getInvoiceViewById(req.params.id);
    if (!invoice) {
      return res.status(404).json({ success: false, message: 'Invoice not found.' });
    }
    res.json({ success: true, invoice });
  } catch (err) {
    next(err);
  }
}

// POST /api/admin/invoices — generate (or open) the invoice for an appointment
async function createInvoice(req, res, next) {
  try {
    const { appointmentId } = req.body;
    if (!appointmentId) {
      return res.status(400).json({ success: false, message: 'appointmentId is required.' });
    }
    const row = await ensureInvoice(appointmentId);
    if (!row) {
      return res.status(404).json({ success: false, message: 'Appointment not found.' });
    }
    res.status(201).json({ success: true, invoice: toInvoiceView(row) });
  } catch (err) {
    next(err);
  }
}

function str(value, max = 2000) {
  return String(value ?? '').slice(0, max);
}

// PUT /api/admin/invoices/:id — save the edited invoice
async function updateInvoice(req, res, next) {
  try {
    const { id } = req.params;
    const body = req.body || {};

    const existing = await pool.query('SELECT * FROM invoices WHERE id = $1', [id]);
    if (!existing.rows[0]) {
      return res.status(404).json({ success: false, message: 'Invoice not found.' });
    }
    const row = existing.rows[0];

    const invoiceNumber = str(body.invoiceNumber || row.invoice_number, 30).trim();
    if (!invoiceNumber) {
      return res.status(400).json({ success: false, message: 'Invoice number cannot be empty.' });
    }
    if (invoiceNumber !== row.invoice_number) {
      const clash = await pool.query('SELECT id FROM invoices WHERE invoice_number = $1 AND id != $2', [invoiceNumber, id]);
      if (clash.rows[0]) {
        return res.status(409).json({ success: false, message: `Invoice number ${invoiceNumber} is already used by another invoice.` });
      }
    }

    const items = Array.isArray(body.items) ? body.items : [];
    if (items.length === 0 || items.every((it) => !String(it.description || '').trim())) {
      return res.status(400).json({ success: false, message: 'Add at least one line item with a description.' });
    }
    const totals = calcTotals(items.filter((it) => String(it.description || '').trim()), body.vatRate);

    const issueDate = toDateOnly(body.issueDate) || toDateOnly(row.issue_date);
    const dueDate = toDateOnly(body.dueDate) || toDateOnly(row.due_date);
    const status = VALID_STATUSES.includes(body.status) ? body.status : row.status;

    const b = body.business || {};
    const bt = body.billTo || {};
    const ap = body.appointment || {};

    const details = {
      business: {
        name: str(b.name, 150), address: str(b.address, 400), phone: str(b.phone, 40),
        email: str(b.email, 150), website: str(b.website, 150),
      },
      billTo: {
        name: str(bt.name, 150), address: str(bt.address, 400), email: str(bt.email, 150), phone: str(bt.phone, 40),
      },
      appointment: {
        serviceType: str(ap.serviceType, 150), date: toDateOnly(ap.date) || '', time: str(ap.time, 30),
        propertyAddress: str(ap.propertyAddress, 400),
      },
      items: totals.items,
      vatRate: totals.vatRate,
      paymentMethod: str(body.paymentMethod, 60),
    };

    const result = await pool.query(
      `UPDATE invoices
       SET invoice_number = $1, issue_date = $2, due_date = $3, status = $4, notes = $5,
           subtotal = $6, vat_amount = $7, total = $8, details = $9, updated_at = NOW()
       WHERE id = $10 RETURNING *`,
      [invoiceNumber, issueDate, dueDate, status, str(body.notes, 3000) || null,
        totals.subtotal, totals.vatAmount, totals.total, JSON.stringify(details), id]
    );

    res.json({ success: true, invoice: toInvoiceView(result.rows[0]) });
  } catch (err) {
    next(err);
  }
}

// PATCH /api/admin/invoices/:id/status
async function updateInvoiceStatus(req, res, next) {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!VALID_STATUSES.includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid status.' });
    }

    const result = await pool.query(
      `UPDATE invoices SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [status, id]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ success: false, message: 'Invoice not found.' });
    }

    res.json({ success: true, invoice: toInvoiceView(result.rows[0]) });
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

// GET /api/admin/invoices/:id/pdf?token=...&inline=1 — PDF download (or inline preview)
async function downloadInvoicePDF(req, res, next) {
  try {
    const invoice = await getInvoiceViewById(req.params.id);
    if (!invoice) {
      return res.status(404).json({ success: false, message: 'Invoice not found.' });
    }
    const pdf = await buildInvoicePdf(invoice);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.inline ? 'inline' : 'attachment'}; filename="${invoice.invoiceNumber}.pdf"`);
    res.setHeader('Content-Length', pdf.length);
    res.end(pdf);
  } catch (err) {
    next(err);
  }
}

// POST /api/admin/invoices/:id/send — emails the saved invoice (PDF attached) to the customer
async function sendInvoice(req, res, next) {
  try {
    const invoice = await getInvoiceViewById(req.params.id);
    if (!invoice) {
      return res.status(404).json({ success: false, message: 'Invoice not found.' });
    }

    const to = String(req.body?.to || invoice.billTo.email || '').trim();
    if (!to) {
      return res.status(400).json({ success: false, message: 'Customer email is missing on this invoice.' });
    }

    const pdfBuffer = await buildInvoicePdf(invoice);
    const result = await sendInvoiceEmail({
      to,
      customerName: invoice.billTo.name,
      invoiceNumber: invoice.invoiceNumber,
      total: invoice.total,
      dueDate: invoice.dueDate,
      pdfBuffer,
      businessName: invoice.business.name,
    });

    if (!result.sent) {
      return res.status(502).json({ success: false, message: `Invoice email was not sent: ${result.reason}` });
    }

    await pool.query('UPDATE invoices SET sent_at = NOW(), updated_at = NOW() WHERE id = $1', [req.params.id]);
    res.json({ success: true, message: `Invoice emailed to ${to}.`, sentTo: to });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listInvoices, getInvoiceByAppointment, getInvoiceById, createInvoice, updateInvoice,
  updateInvoiceStatus, deleteInvoice, downloadInvoicePDF, sendInvoice,
};