const pool = require('../config/db');
const { sendBookingConfirmation, sendAdminBookingAlert } = require('../utils/email');
const { ensureInvoice } = require('../utils/invoiceService');

const isStripeConfigured = !!process.env.STRIPE_SECRET_KEY;
const stripe = isStripeConfigured ? require('stripe')(process.env.STRIPE_SECRET_KEY) : null;

async function stripeWebhook(req, res) {
  if (!isStripeConfigured) {
    return res.status(503).json({ success: false, message: 'Stripe not configured.' });
  }

  const sig = req.headers['stripe-signature'];
  let event;

  try {
    event = stripe.webhooks.constructEvent(req.body, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    console.error('Webhook signature verification failed:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    const appointmentId = session.metadata.appointmentId;

    try {
      const result = await pool.query(
        `UPDATE appointments
         SET status = 'confirmed', stripe_payment_intent = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING *`,
        [session.payment_intent, appointmentId]
      );

      const appointment = result.rows[0];
      if (appointment) {
        const details = await pool.query(
          `SELECT c.full_name, c.email, c.phone, c.property_postcode, s.name AS service_name
           FROM appointments a
           JOIN customers c ON c.id = a.customer_id
           JOIN services s ON s.id = a.service_id
           WHERE a.id = $1`,
          [appointmentId]
        );
        const info = details.rows[0];

        try {
          await ensureInvoice(appointmentId);
        } catch (invoiceErr) {
          console.error('Auto invoice draft failed:', invoiceErr.message);
        }

        await Promise.allSettled([
          sendBookingConfirmation({
            to: info.email,
            customerName: info.full_name,
            serviceName: info.service_name,
            date: appointment.appointment_date,
            timeSlot: appointment.time_slot,
            price: appointment.price,
            address: appointment.property_address,
          }),
          sendAdminBookingAlert({
            appointmentId,
            customerName: info.full_name,
            customerEmail: info.email,
            customerPhone: info.phone,
            serviceName: info.service_name,
            date: appointment.appointment_date,
            timeSlot: appointment.time_slot,
            price: appointment.price,
            address: appointment.property_address,
            postcode: info.property_postcode,
            paymentMethod: 'card',
            notes: appointment.additional_notes,
            status: 'confirmed',
          }),
        ]);
      }
    } catch (err) {
      console.error('Error updating appointment after payment:', err);
    }
  }

  res.json({ received: true });
}

module.exports = { stripeWebhook };