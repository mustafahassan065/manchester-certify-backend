const PDFDocument = require('pdfkit');
const path = require('path');
const fs = require('fs');

const NAVY = '#032046';
const GOLD = '#D69C4D';
const GREY = '#6B7280';
const LINE = '#DDE2EA';
const SOFT = '#F3F5F9';

const FONT_DIR = path.join(__dirname, '../../assets/fonts');
const FONT_FILES = {
  regular: 'montserrat-latin-400-normal.woff',
  semibold: 'montserrat-latin-600-normal.woff',
  bold: 'montserrat-latin-700-normal.woff',
};

function registerFonts(doc) {
  const names = { regular: 'Helvetica', semibold: 'Helvetica-Bold', bold: 'Helvetica-Bold', italic: 'Helvetica-Oblique' };
  Object.entries(FONT_FILES).forEach(([key, file]) => {
    const full = path.join(FONT_DIR, file);
    if (fs.existsSync(full)) {
      try {
        doc.registerFont(`M-${key}`, full);
        names[key] = `M-${key}`;
      } catch (err) {
        console.error('Font load failed, using Helvetica:', err.message);
      }
    }
  });
  return names;
}

function money(n) {
  return `£${Number(n || 0).toFixed(2)}`;
}

function fmtDate(value) {
  if (!value) return '—';
  const d = new Date(String(value).length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function statusInfo(status) {
  switch (status) {
    case 'paid': return { label: 'Paid', color: '#15803D' };
    case 'overdue': return { label: 'Overdue', color: '#DC2626' };
    case 'cancelled': return { label: 'Cancelled', color: GREY };
    default: return { label: 'Unpaid', color: '#B87F35' };
  }
}

function drawLogo(doc, f, x, y) {
  // Gold skyline mark
  doc.save();
  doc.lineWidth(1.6).strokeColor(GOLD).lineJoin('round');
  const s = 1.15;
  const p = (px, py) => [x + px * s, y + py * s];
  const poly = (pts) => {
    doc.moveTo(...p(...pts[0]));
    pts.slice(1).forEach((pt) => doc.lineTo(...p(...pt)));
    doc.stroke();
  };
  poly([[2, 34], [2, 14], [10, 9], [10, 34]]);
  poly([[10, 34], [10, 4], [18, 0], [18, 34]]);
  poly([[18, 34], [18, 9], [26, 3], [26, 34]]);
  poly([[26, 34], [26, 13], [34, 8], [34, 34]]);
  doc.moveTo(...p(0, 34)).lineTo(...p(36, 34)).stroke();
  doc.restore();

  doc.fillColor(NAVY).font(f.bold).fontSize(17).text('MANCHESTER', x + 48, y + 2, { characterSpacing: 0.3, lineBreak: false });
  doc.fillColor(GOLD).font(f.semibold).fontSize(15).text('CERTIFY', x + 48, y + 21, { characterSpacing: 2.2, lineBreak: false });
}

function drawShield(doc, x, y) {
  doc.save();
  doc.lineWidth(1.4).strokeColor(GOLD).lineJoin('round');
  doc.moveTo(x + 9, y).lineTo(x + 18, y + 3).lineTo(x + 18, y + 11)
    .bezierCurveTo(x + 18, y + 17, x + 13, y + 21, x + 9, y + 23)
    .bezierCurveTo(x + 5, y + 21, x, y + 17, x, y + 11)
    .lineTo(x, y + 3).closePath().stroke();
  doc.moveTo(x + 5, y + 11.5).lineTo(x + 8, y + 15).lineTo(x + 13.5, y + 8).stroke();
  doc.restore();
}

function labelValue(doc, f, label, value, x, y, width, opts = {}) {
  doc.font(f.bold).fontSize(8.5).fillColor(NAVY).text(label, x, y, { width, lineBreak: false });
  doc.font(opts.valueFont || f.regular).fontSize(8.5).fillColor(opts.color || NAVY)
    .text(value || '—', x, y, { width, align: 'right', lineBreak: false });
}

/**
 * Builds the invoice PDF and resolves with a Buffer.
 * `inv` is the object returned by invoiceService.toInvoiceView().
 */
function buildInvoicePdf(inv) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0, info: { Title: `Invoice ${inv.invoiceNumber}`, Author: inv.business?.name || 'Manchester Certify' } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const f = registerFonts(doc);
    const W = doc.page.width;
    const H = doc.page.height;
    const M = 42;
    const contentW = W - M * 2;
    const FOOTER_H = 58;

    const drawFooter = () => {
      doc.rect(0, H - FOOTER_H, W, FOOTER_H).fill(NAVY);
      drawShield(doc, M, H - FOOTER_H + 17);
      doc.fillColor('#FFFFFF').font(f.bold).fontSize(8.5).text('Professional. Reliable. Certified.', M + 30, H - FOOTER_H + 15, { lineBreak: false });
      doc.fillColor('#C9D3E3').font(f.regular).fontSize(7.5)
        .text('This is a computer generated invoice and does not require a signature.', M + 30, H - FOOTER_H + 30, { lineBreak: false });
    };

    // ---------- Header ----------
    drawLogo(doc, f, M, 38);
    doc.fillColor(NAVY).font(f.bold).fontSize(28).text('INVOICE', M, 38, { width: contentW, align: 'right', lineBreak: false });
    doc.fillColor(NAVY).font(f.regular).fontSize(11).text(`#${inv.invoiceNumber}`, M, 74, { width: contentW, align: 'right', lineBreak: false });

    // ---------- Business block (left) ----------
    const b = inv.business || {};
    let y = 118;
    doc.font(f.bold).fontSize(10).fillColor(NAVY).text(b.name || '', M, y, { width: 250 });
    y = doc.y + 3;
    doc.font(f.regular).fontSize(8.5).fillColor(NAVY).text(b.address || '', M, y, { width: 250, lineGap: 2 });
    y = doc.y + 8;
    const contactLine = (label, value) => {
      if (!value) return;
      doc.font(f.bold).fontSize(8.5).fillColor(NAVY).text(`${label}: `, M, y, { continued: true, width: 260 });
      doc.font(f.regular).text(value, { width: 260 });
      y = doc.y + 2;
    };
    contactLine('Phone', b.phone);
    contactLine('Email', b.email);
    contactLine('Website', b.website);
    const leftBottom = y;

    // ---------- Invoice meta box (right) ----------
    const boxX = W - M - 235;
    const boxY = 108;
    const boxH = 92;
    doc.roundedRect(boxX, boxY, 235, boxH, 5).lineWidth(0.8).strokeColor(LINE).stroke();
    const st = statusInfo(inv.status);
    const rowsMeta = [
      ['Invoice Date:', fmtDate(inv.issueDate), null],
      ['Due Date:', fmtDate(inv.dueDate), null],
      ['Payment Status:', st.label, st.color],
      ['Payment Method:', inv.paymentMethod, null],
    ];
    rowsMeta.forEach(([label, value, color], i) => {
      labelValue(doc, f, label, value, boxX + 14, boxY + 12 + i * 19, 207, color ? { color, valueFont: f.bold } : { valueFont: f.semibold });
    });

    // ---------- Bill To / Appointment ----------
    y = Math.max(leftBottom, boxY + boxH) + 26;
    const colW = (contentW - 24) / 2;
    const rightX = M + colW + 24;
    const sectionTop = y;

    doc.font(f.bold).fontSize(10).fillColor(NAVY).text('Bill To:', M, y);
    let ly = y + 18;
    const bt = inv.billTo || {};
    doc.font(f.bold).fontSize(9).text(bt.name || '', M, ly, { width: colW - 12 });
    ly = doc.y + 3;
    doc.font(f.regular).fontSize(8.5).text(bt.address || '', M, ly, { width: colW - 12, lineGap: 2 });
    ly = doc.y + 8;
    if (bt.email) {
      doc.font(f.bold).fontSize(8.5).text('Email: ', M, ly, { continued: true, width: colW - 12 });
      doc.font(f.regular).text(bt.email, { width: colW - 12 });
      ly = doc.y + 2;
    }
    if (bt.phone) {
      doc.font(f.bold).fontSize(8.5).text('Phone: ', M, ly, { continued: true, width: colW - 12 });
      doc.font(f.regular).text(bt.phone, { width: colW - 12 });
      ly = doc.y + 2;
    }

    doc.font(f.bold).fontSize(10).fillColor(NAVY).text('Appointment Details:', rightX, y);
    let ry = y + 18;
    const ap = inv.appointment || {};
    [
      ['Service Type:', ap.serviceType],
      ['Appointment Date:', fmtDate(ap.date)],
      ['Appointment Time:', ap.time],
    ].forEach(([label, value]) => {
      labelValue(doc, f, label, value, rightX, ry, colW, { valueFont: f.regular });
      ry += 17;
    });
    doc.font(f.bold).fontSize(8.5).fillColor(NAVY).text('Property Address:', rightX, ry, { lineBreak: false });
    ry += 14;
    doc.font(f.regular).fontSize(8.5).text(ap.propertyAddress || '—', rightX, ry, { width: colW, align: 'right', lineGap: 2 });
    ry = doc.y;

    const sectionBottom = Math.max(ly, ry);
    doc.moveTo(M + colW + 10, sectionTop).lineTo(M + colW + 10, sectionBottom).lineWidth(0.8).strokeColor(LINE).stroke();

    // ---------- Items table ----------
    y = sectionBottom + 26;
    const cols = { n: M + 12, desc: M + 48, qty: M + contentW - 200, unit: M + contentW - 150, amt: M + contentW - 80 };
    const drawTableHead = (yy) => {
      doc.roundedRect(M, yy, contentW, 28, 4).fillAndStroke(SOFT, LINE);
      doc.fillColor(NAVY).font(f.bold).fontSize(8.5);
      doc.text('#', cols.n, yy + 10, { lineBreak: false });
      doc.text('Description', cols.desc, yy + 10, { lineBreak: false });
      doc.text('Qty.', cols.qty, yy + 10, { width: 40, align: 'center', lineBreak: false });
      doc.text('Unit Price', cols.unit, yy + 10, { width: 62, align: 'right', lineBreak: false });
      doc.text('Amount', cols.amt, yy + 10, { width: 70, align: 'right', lineBreak: false });
      return yy + 28;
    };
    y = drawTableHead(y);

    (inv.items || []).forEach((it, idx) => {
      const descH = doc.font(f.regular).fontSize(8.5).heightOfString(it.description || '', { width: cols.qty - cols.desc - 10 });
      const rowH = Math.max(30, descH + 18);
      if (y + rowH > H - FOOTER_H - 230) {
        drawFooter();
        doc.addPage();
        y = drawTableHead(40);
      }
      doc.fillColor(NAVY).font(f.regular).fontSize(8.5);
      doc.text(String(idx + 1), cols.n, y + 11, { lineBreak: false });
      doc.text(it.description || '', cols.desc, y + 11, { width: cols.qty - cols.desc - 10 });
      doc.text(String(it.qty), cols.qty, y + 11, { width: 40, align: 'center', lineBreak: false });
      doc.text(money(it.unitPrice), cols.unit, y + 11, { width: 62, align: 'right', lineBreak: false });
      doc.text(money(it.qty * it.unitPrice), cols.amt, y + 11, { width: 70, align: 'right', lineBreak: false });
      y += rowH;
      doc.moveTo(M, y).lineTo(M + contentW, y).lineWidth(0.6).strokeColor(LINE).stroke();
    });

    // ---------- Totals ----------
    y += 18;
    const totX = M + contentW - 215;
    doc.fillColor(NAVY).font(f.regular).fontSize(9);
    doc.text('Subtotal', totX, y, { lineBreak: false });
    doc.text(money(inv.subtotal), totX, y, { width: 215, align: 'right', lineBreak: false });
    y += 20;
    doc.text(`VAT (${Number(inv.vatRate || 0)}%)`, totX, y, { lineBreak: false });
    doc.text(money(inv.vatAmount), totX, y, { width: 215, align: 'right', lineBreak: false });
    y += 22;
    doc.roundedRect(totX - 10, y, 225, 38, 5).fill(NAVY);
    doc.fillColor('#FFFFFF').font(f.bold).fontSize(12).text('Total', totX + 4, y + 12, { lineBreak: false });
    doc.fontSize(13).text(money(inv.total), totX, y + 11, { width: 205, align: 'right', lineBreak: false });
    y += 38;

    // ---------- Notes + Thank you ----------
    y = Math.max(y + 34, y);
    if (y > H - FOOTER_H - 110) {
      drawFooter();
      doc.addPage();
      y = 50;
    }
    doc.fillColor(NAVY).font(f.bold).fontSize(9.5).text('Notes:', M, y, { lineBreak: false });
    doc.font(f.regular).fontSize(8.5).text(inv.notes || 'Thank you for choosing Manchester Certify.', M, y + 17, { width: contentW * 0.55, lineGap: 3 });
    doc.fillColor(NAVY).font(f.italic).fontSize(30).text('Thank you!', M + contentW - 210, y + 6, { width: 200, align: 'center', lineBreak: false });
    doc.save();
    doc.moveTo(M + contentW - 190, y + 48).bezierCurveTo(M + contentW - 150, y + 54, M + contentW - 100, y + 50, M + contentW - 60, y + 44)
      .lineWidth(0.8).strokeColor(NAVY).stroke();
    doc.restore();

    drawFooter();
    doc.end();
  });
}

module.exports = { buildInvoicePdf };