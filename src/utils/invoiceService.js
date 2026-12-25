const pool = require('../config/db');
const { generateInvoiceNumber } = require('./invoiceNumber');

const DEFAULT_BUSINESS = () => ({
  name: process.env.BUSINESS_NAME || 'Manchester Certify Ltd',
  address: process.env.BUSINESS_ADDRESS || '123 Business Street\nManchester\nM1 2AB\nUnited Kingdom',
  phone: process.env.BUSINESS_PHONE || '020 7946 0958',
  email: process.env.BUSINESS_EMAIL || 'info@manchestercertify.co.uk',
  website: process.env.BUSINESS_WEBSITE || 'manchestercertify.co.uk',
});

const PAYMENT_LABELS = {
  cash: 'Cash',
  card: 'Card',
  paypal: 'PayPal',
  bank_transfer: 'Bank Transfer',
};

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

// items: [{ description, qty, unitPrice }]  →  totals
function calcTotals(items, vatRate) {
  const clean = (items || []).map((it) => ({
    description: String(it.description || '').trim(),
    qty: Number(it.qty) > 0 ? Number(it.qty) : 1,
    unitPrice: Number(it.unitPrice) >= 0 ? Number(it.unitPrice) : 0,
  }));
  const subtotal = round2(clean.reduce((sum, it) => sum + it.qty * it.unitPrice, 0));
  const rate = Number(vatRate) >= 0 ? Number(vatRate) : 0;
  const vatAmount = round2(subtotal * rate / 100);
  const total = round2(subtotal + vatAmount);
  return { items: clean, subtotal, vatRate: rate, vatAmount, total };
}

function toDateOnly(value) {
  if (!value) return null;
  if (value instanceof Date) {
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(value).slice(0, 10);
}

// Prefills a full invoice "details" object from an appointment + customer.
async function buildDefaultDetails(appointmentId) {
  const result = await pool.query(
    `SELECT a.id, a.price, a.property_address, a.time_slot, a.payment_method,
            to_char(a.appointment_date, 'YYYY-MM-DD') AS appointment_date,
            c.full_name, c.email, c.phone, c.property_postcode,
            s.name AS service_name,
            sp.label AS pricing_label,
            ss.name AS sub_service_name
     FROM appointments a
     JOIN customers c ON c.id = a.customer_id
     JOIN services s ON s.id = a.service_id
     LEFT JOIN service_pricing sp ON sp.id = a.pricing_id
     LEFT JOIN sub_services ss ON ss.id = sp.sub_service_id
     WHERE a.id = $1`,
    [appointmentId]
  );
  const a = result.rows[0];
  if (!a) return null;

  const descriptionParts = [a.sub_service_name || a.service_name];
  if (a.pricing_label) descriptionParts.push(a.pricing_label);
  const description = a.sub_service_name && a.sub_service_name !== a.service_name
    ? `${a.sub_service_name}${a.pricing_label ? ` (${a.pricing_label})` : ''}`
    : descriptionParts.filter(Boolean).join(' — ');

  const address = [a.property_address, a.property_postcode].filter(Boolean).join(', ');

  return {
    business: DEFAULT_BUSINESS(),
    billTo: {
      name: a.full_name,
      address: address.replace(/, /g, '\n'),
      email: a.email,
      phone: a.phone,
    },
    appointment: {
      serviceType: a.service_name,
      date: a.appointment_date,
      time: a.time_slot,
      propertyAddress: address,
    },
    items: [{ description, qty: 1, unitPrice: Number(a.price) }],
    vatRate: 0,
    paymentMethod: PAYMENT_LABELS[a.payment_method] || 'Bank Transfer',
    _price: Number(a.price),
  };
}

// Returns the invoice row for an appointment, creating the auto-filled draft if it doesn't exist.
async function ensureInvoice(appointmentId) {
  const existing = await pool.query('SELECT * FROM invoices WHERE appointment_id = $1', [appointmentId]);
  if (existing.rows[0]) {
    // Older invoices (created before the editor existed) have no details yet — fill them in.
    if (!existing.rows[0].details) {
      const details = await buildDefaultDetails(appointmentId);
      if (details) {
        delete details._price;
        const totals = calcTotals(details.items, details.vatRate);
        const updated = await pool.query(
          `UPDATE invoices SET details = $1, subtotal = $2, vat_amount = $3, total = $4, updated_at = NOW()
           WHERE id = $5 RETURNING *`,
          [JSON.stringify(details), totals.subtotal, totals.vatAmount, totals.total, existing.rows[0].id]
        );
        return updated.rows[0];
      }
    }
    return existing.rows[0];
  }

  const details = await buildDefaultDetails(appointmentId);
  if (!details) return null;
  delete details._price;

  const customerRow = await pool.query('SELECT customer_id FROM appointments WHERE id = $1', [appointmentId]);
  const customerId = customerRow.rows[0].customer_id;
  const totals = calcTotals(details.items, details.vatRate);

  // Retry once if two requests race for the same invoice number.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const invoiceNumber = await generateInvoiceNumber();
    const due = new Date();
    due.setDate(due.getDate() + 7);
    try {
      const inserted = await pool.query(
        `INSERT INTO invoices (invoice_number, appointment_id, customer_id, subtotal, vat_amount, total, due_date, details)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [invoiceNumber, appointmentId, customerId, totals.subtotal, totals.vatAmount, totals.total, toDateOnly(due), JSON.stringify(details)]
      );
      return inserted.rows[0];
    } catch (err) {
      if (err.code === '23505') {
        const again = await pool.query('SELECT * FROM invoices WHERE appointment_id = $1', [appointmentId]);
        if (again.rows[0]) return again.rows[0];
        continue; // invoice_number clash — try the next number
      }
      throw err;
    }
  }
  return null;
}

// Flatten a DB row into what the editor / PDF use.
function toInvoiceView(row) {
  const details = row.details || {};
  const totals = calcTotals(details.items || [], details.vatRate || 0);
  return {
    id: row.id,
    appointmentId: row.appointment_id,
    invoiceNumber: row.invoice_number,
    issueDate: toDateOnly(row.issue_date),
    dueDate: toDateOnly(row.due_date),
    status: row.status,
    notes: row.notes || '',
    sentAt: row.sent_at || null,
    business: details.business || DEFAULT_BUSINESS(),
    billTo: details.billTo || {},
    appointment: details.appointment || {},
    items: totals.items,
    vatRate: totals.vatRate,
    paymentMethod: details.paymentMethod || 'Bank Transfer',
    subtotal: totals.subtotal,
    vatAmount: totals.vatAmount,
    total: totals.total,
  };
}

async function getInvoiceViewById(id) {
  const result = await pool.query('SELECT * FROM invoices WHERE id = $1', [id]);
  return result.rows[0] ? toInvoiceView(result.rows[0]) : null;
}

module.exports = {
  DEFAULT_BUSINESS, calcTotals, toDateOnly, ensureInvoice, toInvoiceView, getInvoiceViewById, round2,
};