const pool = require('../config/db');
const { getAvailableSlotsForDate } = require('../utils/slots');
const { sendBookingConfirmation, sendAdminBookingAlert } = require('../utils/email');
const { ensureInvoice } = require('../utils/invoiceService');

const isStripeConfigured = !!process.env.STRIPE_SECRET_KEY;
const stripe = isStripeConfigured ? require('stripe')(process.env.STRIPE_SECRET_KEY) : null;

async function getAvailableSlots(req, res, next) {
  try {
    const { date } = req.query;
    if (!date) return res.status(400).json({ success: false, message: 'Date is required.' });

    const requestedDate = new Date(date + 'T00:00:00');
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (requestedDate < today) {
      return res.status(400).json({ success: false, message: 'Cannot book a date in the past.' });
    }

    const result = await getAvailableSlotsForDate(date);
    res.json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
}

async function findOrCreateCustomer(client, { fullName, email, phone, propertyAddress, propertyPostcode }) {
  const existing = await client.query('SELECT * FROM customers WHERE email = $1', [email]);

  if (existing.rows.length > 0) {
    const customer = existing.rows[0];
    await client.query(
      `UPDATE customers
       SET full_name = $1, phone = $2, property_address = $3, property_postcode = $4, updated_at = NOW()
       WHERE id = $5`,
      [fullName, phone, propertyAddress, propertyPostcode, customer.id]
    );
    return customer.id;
  }

  const inserted = await client.query(
    `INSERT INTO customers (full_name, email, phone, property_address, property_postcode)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [fullName, email, phone, propertyAddress, propertyPostcode]
  );
  return inserted.rows[0].id;
}

async function createAppointment(req, res, next) {
  const client = await pool.connect();
  try {
    const {
      fullName, email, phone, propertyPostcode,
      serviceId, pricingId, propertyAddress, additionalNotes,
      appointmentDate, timeSlot, paymentMethod,
    } = req.body;

    if (!fullName || !email || !phone || !serviceId || !pricingId || !propertyAddress || !appointmentDate || !timeSlot || !paymentMethod) {
      return res.status(400).json({ success: false, message: 'Missing required booking fields.' });
    }

    const validMethods = ['cash', 'card', 'paypal', 'bank_transfer'];
    if (!validMethods.includes(paymentMethod)) {
      return res.status(400).json({ success: false, message: 'Invalid payment method.' });
    }

    if (paymentMethod === 'card' && !isStripeConfigured) {
      return res.status(503).json({
        success: false,
        message: 'Card payments are not yet available. Please choose Cash or Bank Transfer for now.',
      });
    }

    await client.query('BEGIN');

    const slotCheck = await client.query(
      `SELECT id FROM appointments
       WHERE appointment_date = $1 AND time_slot = $2 AND status != 'cancelled'`,
      [appointmentDate, timeSlot]
    );
    if (slotCheck.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ success: false, message: 'This time slot has just been booked. Please choose another.' });
    }

    const pricingResult = await client.query(
  `SELECT sp.price, s.name AS service_name
   FROM service_pricing sp
   JOIN sub_services ss ON ss.id = sp.sub_service_id
   JOIN services s ON s.id = ss.service_id
   WHERE sp.id = $1 AND s.id = $2 AND sp.is_active = true`,
  [pricingId, serviceId]
);
    if (pricingResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Invalid service or pricing selection.' });
    }
    const { price, service_name: serviceName } = pricingResult.rows[0];

    const customerId = await findOrCreateCustomer(client, {
      fullName, email, phone, propertyAddress, propertyPostcode,
    });

    const initialStatus = (paymentMethod === 'cash' || paymentMethod === 'bank_transfer')
      ? 'confirmed'
      : 'pending_payment';

    const appointmentResult = await client.query(
      `INSERT INTO appointments
       (customer_id, service_id, pricing_id, property_address, additional_notes,
        appointment_date, time_slot, status, payment_method, price)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING id`,
      [
        customerId, serviceId, pricingId, propertyAddress, additionalNotes || null,
        appointmentDate, timeSlot, initialStatus, paymentMethod, price,
      ]
    );
    const appointmentId = appointmentResult.rows[0].id;

    await client.query('COMMIT');

    if (paymentMethod === 'card') {
      const session = await stripe.checkout.sessions.create({
        payment_method_types: ['card'],
        line_items: [{
          price_data: {
            currency: 'gbp',
            product_data: { name: serviceName },
            unit_amount: Math.round(price * 100),
          },
          quantity: 1,
        }],
        mode: 'payment',
        success_url: `${process.env.FRONTEND_URL}/booking/success?appointment=${appointmentId}`,
        cancel_url: `${process.env.FRONTEND_URL}/booking/cancelled?appointment=${appointmentId}`,
        metadata: { appointmentId: String(appointmentId) },
      });

      await pool.query('UPDATE appointments SET stripe_session_id = $1 WHERE id = $2', [session.id, appointmentId]);

      return res.json({ success: true, appointmentId, requiresPayment: true, checkoutUrl: session.url });
    }

    // Auto-prepare the invoice draft so the admin can open / edit / send it straight away.
    try {
      await ensureInvoice(appointmentId);
    } catch (invoiceErr) {
      console.error('Auto invoice draft failed (booking still succeeded):', invoiceErr.message);
    }

    // Respond first, then send both emails in the background — the customer never waits on SMTP.
    res.json({ success: true, appointmentId, requiresPayment: false, status: initialStatus });

    Promise.allSettled([
      sendBookingConfirmation({
        to: email,
        customerName: fullName,
        serviceName,
        date: appointmentDate,
        timeSlot,
        price,
        address: propertyAddress,
      }),
      sendAdminBookingAlert({
        appointmentId,
        customerName: fullName,
        customerEmail: email,
        customerPhone: phone,
        serviceName,
        date: appointmentDate,
        timeSlot,
        price,
        address: propertyAddress,
        postcode: propertyPostcode,
        paymentMethod,
        notes: additionalNotes,
        status: initialStatus,
      }),
    ]);
    return;
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
}

module.exports = { getAvailableSlots, createAppointment };