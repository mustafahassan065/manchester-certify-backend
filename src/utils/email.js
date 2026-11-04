const nodemailer = require('nodemailer');
require('dotenv').config();

const isEmailConfigured = !!(process.env.EMAIL_HOST && process.env.EMAIL_USER && process.env.EMAIL_PASSWORD);

let transporter = null;
if (isEmailConfigured) {
  transporter = nodemailer.createTransport({
    host: process.env.EMAIL_HOST,
    port: Number(process.env.EMAIL_PORT || 587),
    secure: false,
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASSWORD,
    },
  });
}

async function sendBookingConfirmation({ to, customerName, serviceName, date, timeSlot, price, address }) {
  if (!isEmailConfigured) {
    console.log(`[EMAIL SKIPPED — SMTP not set up yet] Would send confirmation to ${to} for ${serviceName} on ${date} at ${timeSlot}`);
    return;
  }

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <div style="background:#032046; padding:24px; text-align:center;">
        <h1 style="color:#D69C4D; margin:0; font-size:20px;">MANCHESTER CERTIFY</h1>
      </div>
      <div style="padding:24px; color:#032046;">
        <h2>Booking Confirmed</h2>
        <p>Hi ${customerName},</p>
        <p>Your appointment has been booked successfully. Here are the details:</p>
        <table style="width:100%; border-collapse:collapse; margin:16px 0;">
          <tr><td style="padding:8px 0; color:#666;">Service</td><td style="padding:8px 0; font-weight:bold;">${serviceName}</td></tr>
          <tr><td style="padding:8px 0; color:#666;">Date</td><td style="padding:8px 0; font-weight:bold;">${date}</td></tr>
          <tr><td style="padding:8px 0; color:#666;">Time</td><td style="padding:8px 0; font-weight:bold;">${timeSlot}</td></tr>
          <tr><td style="padding:8px 0; color:#666;">Property</td><td style="padding:8px 0; font-weight:bold;">${address}</td></tr>
          <tr><td style="padding:8px 0; color:#666;">Price</td><td style="padding:8px 0; font-weight:bold;">£${price}</td></tr>
        </table>
        <p>One of our certified assessors will be in touch if anything changes. If you have any questions, call us on 020 7946 0958.</p>
        <p style="margin-top:24px;">Thank you for choosing Manchester Certify.</p>
      </div>
    </div>
  `;

  try {
    await transporter.sendMail({
      from: process.env.EMAIL_FROM || 'Manchester Certify <no-reply@manchestercertify.co.uk>',
      to,
      subject: 'Your Manchester Certify Appointment is Confirmed',
      html,
    });
  } catch (err) {
    console.error('Email send failed (booking still succeeded):', err.message);
  }
}

async function sendAssessorCredentials({ to, name, email, password }) {
  if (!isEmailConfigured) {
    console.log(`[EMAIL SKIPPED — SMTP not set up yet] Would send assessor credentials to ${to} (email: ${email})`);
    return;
  }

  const loginUrl = `${process.env.FRONTEND_URL}/assessor/login`;

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <div style="background:#032046; padding:24px; text-align:center;">
        <h1 style="color:#D69C4D; margin:0; font-size:20px;">MANCHESTER CERTIFY</h1>
      </div>
      <div style="padding:24px; color:#032046;">
        <h2>Welcome to the Assessor Portal</h2>
        <p>Hi ${name},</p>
        <p>An account has been created for you on the Manchester Certify Assessor Portal. You can use it to view your assigned jobs and update their status.</p>
        <table style="width:100%; border-collapse:collapse; margin:16px 0;">
          <tr><td style="padding:8px 0; color:#666;">Login Email</td><td style="padding:8px 0; font-weight:bold;">${email}</td></tr>
          <tr><td style="padding:8px 0; color:#666;">Password</td><td style="padding:8px 0; font-weight:bold;">${password}</td></tr>
        </table>
        <p>
          <a href="${loginUrl}" style="display:inline-block; background:#D69C4D; color:#032046; padding:12px 24px; border-radius:6px; text-decoration:none; font-weight:bold;">
            Log In to Your Dashboard
          </a>
        </p>
        <p style="margin-top:24px; color:#666; font-size:13px;">
          Please keep these details safe. If you have any trouble logging in, contact the office on 020 7946 0958.
        </p>
      </div>
    </div>
  `;

  try {
    await transporter.sendMail({
      from: process.env.EMAIL_FROM || 'Manchester Certify <no-reply@manchestercertify.co.uk>',
      to,
      subject: 'Your Manchester Certify Assessor Portal Login',
      html,
    });
  } catch (err) {
    console.error('Assessor credential email failed (account still created):', err.message);
  }
}

async function sendJobOfferNotification({ to, name, serviceName, date, timeSlot, address, price }) {
  if (!isEmailConfigured) {
    console.log(`[EMAIL SKIPPED — SMTP not set up yet] Would notify ${to} of new job offer: ${serviceName} on ${date}`);
    return;
  }

  const loginUrl = `${process.env.FRONTEND_URL}/assessor/login`;

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <div style="background:#032046; padding:24px; text-align:center;">
        <h1 style="color:#D69C4D; margin:0; font-size:20px;">MANCHESTER CERTIFY</h1>
      </div>
      <div style="padding:24px; color:#032046;">
        <h2>New Job Available</h2>
        <p>Hi ${name},</p>
        <p>A new job has been offered to you. First to accept gets the job:</p>
        <table style="width:100%; border-collapse:collapse; margin:16px 0;">
          <tr><td style="padding:8px 0; color:#666;">Service</td><td style="padding:8px 0; font-weight:bold;">${serviceName}</td></tr>
          <tr><td style="padding:8px 0; color:#666;">Date</td><td style="padding:8px 0; font-weight:bold;">${date}</td></tr>
          <tr><td style="padding:8px 0; color:#666;">Time</td><td style="padding:8px 0; font-weight:bold;">${timeSlot}</td></tr>
          <tr><td style="padding:8px 0; color:#666;">Property</td><td style="padding:8px 0; font-weight:bold;">${address}</td></tr>
          <tr><td style="padding:8px 0; color:#666;">Fee</td><td style="padding:8px 0; font-weight:bold;">£${price}</td></tr>
        </table>
        <p>
          <a href="${loginUrl}" style="display:inline-block; background:#D69C4D; color:#032046; padding:12px 24px; border-radius:6px; text-decoration:none; font-weight:bold;">
            View Job Board
          </a>
        </p>
      </div>
    </div>
  `;

  try {
    await transporter.sendMail({
      from: process.env.EMAIL_FROM || 'Manchester Certify <no-reply@manchestercertify.co.uk>',
      to,
      subject: 'New Job Available — Manchester Certify',
      html,
    });
  } catch (err) {
    console.error('Job offer email failed:', err.message);
  }
}

module.exports = { sendBookingConfirmation, sendAssessorCredentials, sendJobOfferNotification };