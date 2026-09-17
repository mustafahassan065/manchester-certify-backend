const pool = require('../config/db');

// Generates sequential invoice numbers like INV-2026-00001
async function generateInvoiceNumber() {
  const year = new Date().getFullYear();
  const result = await pool.query(
    `SELECT invoice_number FROM invoices
     WHERE invoice_number LIKE $1
     ORDER BY id DESC LIMIT 1`,
    [`INV-${year}-%`]
  );

  let nextNumber = 1;
  if (result.rows[0]) {
    const lastNumber = parseInt(result.rows[0].invoice_number.split('-')[2], 10);
    nextNumber = lastNumber + 1;
  }

  return `INV-${year}-${String(nextNumber).padStart(5, '0')}`;
}

module.exports = { generateInvoiceNumber };