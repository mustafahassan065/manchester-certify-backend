const nodemailer = require('nodemailer');
require('dotenv').config();

const isEmailConfigured = !!(process.env.EMAIL_HOST && process.env.EMAIL_USER && process.env.EMAIL_PASSWORD);

const FROM = () => process.env.EMAIL_FROM || 'Manchester Certify <info@manchestercertify.co.uk>';
const ADMIN_EMAIL = () => process.env.ADMIN_NOTIFY_EMAIL || process.env.EMAIL_USER || 'info@manchestercertify.co.uk';

let transporter = null;
if (isEmailConfigured) {
  const port = Number(process.env.EMAIL_PORT || 465);
  transporter = nodemailer.createTransport({
    host: process.env.EMAIL_HOST,
    port,
    // Hostinger: port 465 = SSL (secure: true), port 587 = STARTTLS (secure: false)
    secure: port === 465,
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASSWORD,
    },
  });
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtDate(d) {
  if (!d) return '';
  const date = d instanceof Date ? d : new Date(String(d).length === 10 ? `${d}T00:00:00` : d);
  if (Number.isNaN(date.getTime())) return String(d);
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function layout(title, bodyHtml) {
  return `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border:1px solid #e6e9ee;">
      <div style="background:#032046; padding:24px; text-align:center;">
        <h1 style="color:#D69C4D; margin:0; font-size:20px; letter-spacing:1px;">MANCHESTER CERTIFY</h1>
      </div>
      <div style="padding:24px; color:#032046;">
        <h2 style="margin-top:0;">${title}</h2>
        ${bodyHtml}
      </div>
      <div style="background:#032046; padding:14px; text-align:center; color:#ffffff; font-size:12px;">
        Professional. Reliable. Certified. &nbsp;|&nbsp; manchestercertify.co.uk
      </div>
    </div>`;
}

function row(label, value) {
  return `<tr><td style="padding:8px 0; color:#666; width:38%;">${label}</td><td style="padding:8px 0; font-weight:bold;">${value}</td></tr>`;
}

async function safeSend(options, failureLabel) {
  try {
    await transporter.sendMail({ from: FROM(), ...options });
    return true;
  } catch (err) {
    console.error(`${failureLabel}:`, err.message);
    return false;
  }
}

// 1) Customer — booking confirmation
async function sendBookingConfirmation({ to, customerName, serviceName, date, timeSlot, price, address }) {
  if (!isEmailConfigured) {
    console.log(`[EMAIL SKIPPED — SMTP not set up yet] Would send confirmation to ${to} for ${serviceName} on ${date} at ${timeSlot}`);
    return false;
  }

  const html = layout('Booking Confirmed', `
    <p>Hi ${esc(customerName)},</p>
    <p>Your appointment has been booked successfully. Here are the details:</p>
    <table style="width:100%; border-collapse:collapse; margin:16px 0;">
      ${row('Service', esc(serviceName))}
      ${row('Date', esc(fmtDate(date)))}
      ${row('Time', esc(timeSlot))}
      ${row('Property', esc(address))}
      ${row('Price', `£${esc(price)}`)}
    </table>
    <p>One of our certified assessors will be in touch if anything changes. If you have any questions, call us on 020 7946 0958 or reply to this email.</p>
    <p style="margin-top:24px;">Thank you for choosing Manchester Certify.</p>
  `);

  return safeSend({ to, subject: 'Your Manchester Certify Appointment is Confirmed', html }, 'Booking confirmation email failed (booking still succeeded)');
}

// 2) Admin — new booking alert
async function sendAdminBookingAlert({
  appointmentId, customerName, customerEmail, customerPhone, serviceName, date, timeSlot,
  price, address, postcode, paymentMethod, notes, status,
}) {
  const to = ADMIN_EMAIL();
  if (!isEmailConfigured) {
    console.log(`[EMAIL SKIPPED — SMTP not set up yet] Would alert admin (${to}) of new booking #${appointmentId}`);
    return false;
  }

  const adminUrl = `${process.env.FRONTEND_URL || ''}/admin/appointments`;
  const html = layout('New Booking Received', `
    <p>A new booking has just been made on the website.</p>
    <table style="width:100%; border-collapse:collapse; margin:16px 0;">
      ${row('Booking #', esc(appointmentId))}
      ${row('Customer', esc(customerName))}
      ${row('Email', esc(customerEmail))}
      ${row('Phone', esc(customerPhone))}
      ${row('Service', esc(serviceName))}
      ${row('Date', esc(fmtDate(date)))}
      ${row('Time', esc(timeSlot))}
      ${row('Property', esc(address) + (postcode ? `, ${esc(postcode)}` : ''))}
      ${row('Price', `£${esc(price)}`)}
      ${row('Payment', esc(String(paymentMethod || '').replace('_', ' ')))}
      ${row('Status', esc(String(status || '').replace('_', ' ')))}
      ${notes ? row('Notes', esc(notes)) : ''}
    </table>
    <p>
      <a href="${adminUrl}" style="display:inline-block; background:#D69C4D; color:#032046; padding:12px 24px; border-radius:6px; text-decoration:none; font-weight:bold;">
        Open Admin Panel
      </a>
    </p>
  `);

  return safeSend(
    { to, replyTo: customerEmail || undefined, subject: `New Booking #${appointmentId} — ${serviceName} (${fmtDate(date)} ${timeSlot})`, html },
    'Admin booking alert email failed'
  );
}

// 3) Assessor — credentials
async function sendAssessorCredentials({ to, name, email, password }) {
  if (!isEmailConfigured) {
    console.log(`[EMAIL SKIPPED — SMTP not set up yet] Would send assessor credentials to ${to} (email: ${email})`);
    return false;
  }

  const loginUrl = `${process.env.FRONTEND_URL}/assessor/login`;
  const html = layout('Welcome to the Assessor Portal', `
    <p>Hi ${esc(name)},</p>
    <p>An account has been created for you on the Manchester Certify Assessor Portal. You can use it to view your assigned jobs and update their status.</p>
    <table style="width:100%; border-collapse:collapse; margin:16px 0;">
      ${row('Login Email', esc(email))}
      ${row('Password', esc(password))}
    </table>
    <p>
      <a href="${loginUrl}" style="display:inline-block; background:#D69C4D; color:#032046; padding:12px 24px; border-radius:6px; text-decoration:none; font-weight:bold;">
        Log In to Your Dashboard
      </a>
    </p>
    <p style="margin-top:24px; color:#666; font-size:13px;">
      Please keep these details safe. If you have any trouble logging in, contact the office on 020 7946 0958.
    </p>
  `);

  return safeSend({ to, subject: 'Your Manchester Certify Assessor Portal Login', html }, 'Assessor credential email failed (account still created)');
}

// 4) Assessor — new job offer
async function sendJobOfferNotification({ to, name, serviceName, date, timeSlot, address, price }) {
  if (!isEmailConfigured) {
    console.log(`[EMAIL SKIPPED — SMTP not set up yet] Would notify ${to} of new job offer: ${serviceName} on ${date}`);
    return false;
  }

  const loginUrl = `${process.env.FRONTEND_URL}/assessor/login`;
  const html = layout('New Job Available', `
    <p>Hi ${esc(name)},</p>
    <p>A new job has been offered to you. First to accept gets the job:</p>
    <table style="width:100%; border-collapse:collapse; margin:16px 0;">
      ${row('Service', esc(serviceName))}
      ${row('Date', esc(fmtDate(date)))}
      ${row('Time', esc(timeSlot))}
      ${row('Property', esc(address))}
      ${row('Fee', `£${esc(price)}`)}
    </table>
    <p>
      <a href="${loginUrl}" style="display:inline-block; background:#D69C4D; color:#032046; padding:12px 24px; border-radius:6px; text-decoration:none; font-weight:bold;">
        View Job Board
      </a>
    </p>
  `);

  return safeSend({ to, subject: 'New Job Available — Manchester Certify', html }, 'Job offer email failed');
}

// 5) Customer — invoice with PDF attached. Returns { sent, reason }
async function sendInvoiceEmail({ to, customerName, invoiceNumber, total, dueDate, pdfBuffer, businessName }) {
  if (!isEmailConfigured) {
    console.log(`[EMAIL SKIPPED — SMTP not set up yet] Would send invoice ${invoiceNumber} to ${to}`);
    return { sent: false, reason: 'Email (SMTP) is not configured on the server yet.' };
  }

  const html = layout(`Invoice ${esc(invoiceNumber)}`, `
    <p>Hi ${esc(customerName)},</p>
    <p>Please find your invoice from ${esc(businessName || 'Manchester Certify')} attached as a PDF.</p>
    <table style="width:100%; border-collapse:collapse; margin:16px 0;">
      ${row('Invoice No.', esc(invoiceNumber))}
      ${row('Amount', `£${Number(total).toFixed(2)}`)}
      ${dueDate ? row('Due Date', esc(fmtDate(dueDate))) : ''}
    </table>
    <p>If you have any questions, just reply to this email or call us on 020 7946 0958.</p>
    <p style="margin-top:24px;">Thank you for choosing Manchester Certify.</p>
  `);

  try {
    await transporter.sendMail({
      from: FROM(),
      to,
      subject: `Your Invoice ${invoiceNumber} — Manchester Certify`,
      html,
      attachments: [{ filename: `${invoiceNumber}.pdf`, content: pdfBuffer, contentType: 'application/pdf' }],
    });
    return { sent: true };
  } catch (err) {
    console.error('Invoice email failed:', err.message);
    return { sent: false, reason: err.message };
  }
}


// 6) Admin — an assessor submitted a job + report
async function sendAdminReportSubmitted({ appointmentId, assessorName, customerName, serviceName, date, address }) {
  const to = ADMIN_EMAIL();
  if (!isEmailConfigured) {
    console.log(`[EMAIL SKIPPED — SMTP not set up yet] Would alert admin that job #${appointmentId} was submitted`);
    return false;
  }

  const adminUrl = `${process.env.FRONTEND_URL || ''}/admin/job-reports`;
  const html = layout('Job Submitted — Report Awaiting Review', `
    <p>${esc(assessorName)} has submitted a job and uploaded the report.</p>
    <table style="width:100%; border-collapse:collapse; margin:16px 0;">
      ${row('Job #', esc(appointmentId))}
      ${row('Service', esc(serviceName))}
      ${row('Customer', esc(customerName))}
      ${row('Date', esc(fmtDate(date)))}
      ${row('Property', esc(address))}
    </table>
    <p>
      <a href="${adminUrl}" style="display:inline-block; background:#D69C4D; color:#032046; padding:12px 24px; border-radius:6px; text-decoration:none; font-weight:bold;">
        Review Report
      </a>
    </p>
  `);

  return safeSend({ to, subject: `Report submitted — Job #${appointmentId} (${assessorName})`, html }, 'Report submitted alert failed');
}

module.exports = {
  isEmailConfigured: () => isEmailConfigured,
  sendBookingConfirmation,
  sendAdminBookingAlert,
  sendAssessorCredentials,
  sendJobOfferNotification,
  sendInvoiceEmail,
  sendAdminReportSubmitted,
};