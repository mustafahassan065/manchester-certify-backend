const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
require('dotenv').config();

const authRoutes = require('./routes/authRoutes');
const serviceRoutes = require('./routes/serviceRoutes');
const appointmentRoutes = require('./routes/appointmentRoutes');
const paymentRoutes = require('./routes/paymentRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const adminAppointmentRoutes = require('./routes/adminAppointmentRoutes');
const customerRoutes = require('./routes/customerRoutes');
const assessorRoutes = require('./routes/assessorRoutes');
const assessorPortalRoutes = require('./routes/assessorPortalRoutes');
const invoiceRoutes = require('./routes/invoiceRoutes');
const adminPaymentRoutes = require('./routes/adminPaymentRoutes');
const adminServiceRoutes = require('./routes/adminServiceRoutes');
const calendarRoutes = require('./routes/calendarRoutes');
const reportRoutes = require('./routes/reportRoutes');
const settingsRoutes = require('./routes/settingsRoutes');
const adminUserRoutes = require('./routes/adminUserRoutes');
const { notFound, errorHandler } = require('./middleware/errorHandler');

const app = express();

app.use(cors({ origin: process.env.FRONTEND_URL, credentials: true }));
app.use(morgan('dev'));

app.use('/api/payments', paymentRoutes);

app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ success: true, status: 'ok', timestamp: new Date().toISOString() });
});

// Public routes
app.use('/api/auth', authRoutes);
app.use('/api/services', serviceRoutes);
app.use('/api/appointments', appointmentRoutes);

// Admin routes (protected)
app.use('/api/admin/dashboard', dashboardRoutes);
app.use('/api/admin/appointments', adminAppointmentRoutes);
app.use('/api/admin/customers', customerRoutes);
app.use('/api/admin/assessors', assessorRoutes);
app.use('/api/admin/invoices', invoiceRoutes);
app.use('/api/admin/payments', adminPaymentRoutes);
app.use('/api/admin/services', adminServiceRoutes);
app.use('/api/admin/calendar', calendarRoutes);
app.use('/api/admin/reports', reportRoutes);
app.use('/api/admin/settings', settingsRoutes);
app.use('/api/admin/users', adminUserRoutes);

// Assessor portal (protected)
app.use('/api/assessor', assessorPortalRoutes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;