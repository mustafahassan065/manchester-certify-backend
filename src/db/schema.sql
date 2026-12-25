-- ============================================
-- MANCHESTER CERTIFY — DATABASE SCHEMA
-- ============================================

CREATE TABLE IF NOT EXISTS admin_users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  email VARCHAR(150) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(50) NOT NULL DEFAULT 'admin',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS assessors (
  id SERIAL PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  email VARCHAR(150) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  phone VARCHAR(30),
  specialization VARCHAR(100),
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY,
  full_name VARCHAR(150) NOT NULL,
  email VARCHAR(150) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  property_address TEXT,
  property_postcode VARCHAR(20),
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customers_email ON customers(email);

CREATE TABLE IF NOT EXISTS services (
  id SERIAL PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  code VARCHAR(30) NOT NULL UNIQUE,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  display_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS service_pricing (
  id SERIAL PRIMARY KEY,
  service_id INT NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  label VARCHAR(150) NOT NULL,
  price NUMERIC(10,2) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT true,
  display_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_service_pricing_label UNIQUE (service_id, label)
);

CREATE INDEX IF NOT EXISTS idx_service_pricing_service ON service_pricing(service_id);

CREATE TABLE IF NOT EXISTS business_settings (
  id SERIAL PRIMARY KEY,
  working_days VARCHAR(50) NOT NULL DEFAULT 'Mon,Tue,Wed,Thu,Fri,Sat',
  start_time TIME NOT NULL DEFAULT '08:00',
  end_time TIME NOT NULL DEFAULT '18:30',
  slot_duration_minutes INT NOT NULL DEFAULT 30,
  business_name VARCHAR(150) DEFAULT 'Manchester Certify',
  business_email VARCHAR(150) DEFAULT 'info@manchestercertify.co.uk',
  business_phone VARCHAR(30) DEFAULT '020 7946 0958',
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS blocked_dates (
  id SERIAL PRIMARY KEY,
  blocked_date DATE NOT NULL UNIQUE,
  reason VARCHAR(255),
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS appointments (
  id SERIAL PRIMARY KEY,
  customer_id INT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  service_id INT NOT NULL REFERENCES services(id),
  pricing_id INT REFERENCES service_pricing(id),
  assessor_id INT REFERENCES assessors(id) ON DELETE SET NULL,

  property_address TEXT NOT NULL,
  additional_notes TEXT,

  appointment_date DATE NOT NULL,
  time_slot VARCHAR(20) NOT NULL,

  status VARCHAR(30) NOT NULL DEFAULT 'pending',
  -- 'pending' | 'pending_payment' | 'confirmed' | 'assigned' | 'in_progress' | 'completed' | 'cancelled'

  payment_method VARCHAR(30), -- 'cash' | 'card' | 'paypal' | 'bank_transfer'
  price NUMERIC(10,2) NOT NULL,

  stripe_session_id VARCHAR(255),
  stripe_payment_intent VARCHAR(255),

  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_appointments_date ON appointments(appointment_date);
CREATE INDEX IF NOT EXISTS idx_appointments_status ON appointments(status);
CREATE INDEX IF NOT EXISTS idx_appointments_assessor ON appointments(assessor_id);
CREATE INDEX IF NOT EXISTS idx_appointments_customer ON appointments(customer_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_appointment_slot
  ON appointments(appointment_date, time_slot)
  WHERE status != 'cancelled';

CREATE TABLE IF NOT EXISTS invoices (
  id SERIAL PRIMARY KEY,
  invoice_number VARCHAR(30) UNIQUE NOT NULL,
  appointment_id INT NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  customer_id INT NOT NULL REFERENCES customers(id),

  subtotal NUMERIC(10,2) NOT NULL,
  vat_amount NUMERIC(10,2) NOT NULL DEFAULT 0,
  total NUMERIC(10,2) NOT NULL,

  status VARCHAR(30) NOT NULL DEFAULT 'pending',

  issue_date DATE NOT NULL DEFAULT CURRENT_DATE,
  due_date DATE NOT NULL,

  notes TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status);
CREATE INDEX IF NOT EXISTS idx_invoices_customer ON invoices(customer_id);

CREATE TABLE IF NOT EXISTS payments (
  id SERIAL PRIMARY KEY,
  invoice_id INT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  amount NUMERIC(10,2) NOT NULL,
  method VARCHAR(30) NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'pending',
  transaction_reference VARCHAR(150),
  paid_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_invoice ON payments(invoice_id);

INSERT INTO business_settings (id, working_days, start_time, end_time, slot_duration_minutes)
VALUES (1, 'Mon,Tue,Wed,Thu,Fri,Sat', '08:00', '18:30', 30)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS assessor_requests (
  id SERIAL PRIMARY KEY,
  full_name VARCHAR(150) NOT NULL,
  email VARCHAR(150) NOT NULL,
  phone VARCHAR(30) NOT NULL,
  specialization VARCHAR(100),
  experience_years INT,
  qualifications TEXT,
  message TEXT,
  cv_file_path VARCHAR(500),
  status VARCHAR(30) NOT NULL DEFAULT 'pending', -- 'pending' | 'approved' | 'rejected'
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_assessor_requests_status ON assessor_requests(status);


ALTER TABLE assessors ADD COLUMN IF NOT EXISTS postcode_areas VARCHAR(255);
ALTER TABLE assessors ADD COLUMN IF NOT EXISTS standard_rate NUMERIC(10,2);
ALTER TABLE assessors ADD COLUMN IF NOT EXISTS max_distance_miles INT DEFAULT 25;

-- Assessor application form extra fields
ALTER TABLE assessor_requests ADD COLUMN IF NOT EXISTS accreditation_body VARCHAR(150);
ALTER TABLE assessor_requests ADD COLUMN IF NOT EXISTS accreditation_number VARCHAR(100);
ALTER TABLE assessor_requests ADD COLUMN IF NOT EXISTS accreditation_certificate_path VARCHAR(500);
ALTER TABLE assessor_requests ADD COLUMN IF NOT EXISTS postcode_areas VARCHAR(255);
ALTER TABLE assessor_requests ADD COLUMN IF NOT EXISTS standard_rate NUMERIC(10,2);
ALTER TABLE assessor_requests ADD COLUMN IF NOT EXISTS services_applied VARCHAR(255);

-- Job Offers — admin offers one appointment to multiple assessors, first to accept wins
CREATE TABLE IF NOT EXISTS job_offers (
  id SERIAL PRIMARY KEY,
  appointment_id INT NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  assessor_id INT NOT NULL REFERENCES assessors(id) ON DELETE CASCADE,
  status VARCHAR(30) NOT NULL DEFAULT 'offered', -- 'offered' | 'accepted' | 'declined' | 'expired'
  offered_at TIMESTAMP NOT NULL DEFAULT NOW(),
  responded_at TIMESTAMP,
  UNIQUE (appointment_id, assessor_id)
);

CREATE INDEX IF NOT EXISTS idx_job_offers_appointment ON job_offers(appointment_id);
CREATE INDEX IF NOT EXISTS idx_job_offers_assessor ON job_offers(assessor_id);
CREATE INDEX IF NOT EXISTS idx_job_offers_status ON job_offers(status);

-- Assessor Documents — ID, Insurance, DBS etc. with expiry tracking
CREATE TABLE IF NOT EXISTS assessor_documents (
  id SERIAL PRIMARY KEY,
  assessor_id INT NOT NULL REFERENCES assessors(id) ON DELETE CASCADE,
  document_type VARCHAR(100) NOT NULL, 
  file_path VARCHAR(500) NOT NULL,
  expiry_date DATE,
  status VARCHAR(30) NOT NULL DEFAULT 'valid', -- 'valid' | 'expiring_soon' | 'expired'
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_assessor_documents_assessor ON assessor_documents(assessor_id);

-- Job Reports — the actual certification report workflow
CREATE TABLE IF NOT EXISTS job_reports (
  id SERIAL PRIMARY KEY,
  appointment_id INT NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  assessor_id INT NOT NULL REFERENCES assessors(id) ON DELETE CASCADE,
  status VARCHAR(30) NOT NULL DEFAULT 'draft', -- 'draft' | 'awaiting_review' | 'approved' | 'returned'
  notes TEXT,
  file_path VARCHAR(500),
  admin_feedback TEXT,
  submitted_at TIMESTAMP,
  reviewed_at TIMESTAMP,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE (appointment_id)
);

CREATE INDEX IF NOT EXISTS idx_job_reports_assessor ON job_reports(assessor_id);
CREATE INDEX IF NOT EXISTS idx_job_reports_status ON job_reports(status);

ALTER TABLE appointments ADD COLUMN IF NOT EXISTS assessor_fee NUMERIC(10,2);
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS assessor_paid_at TIMESTAMP;

ALTER TABLE assessor_documents ADD COLUMN IF NOT EXISTS category VARCHAR(30) NOT NULL DEFAULT 'document';
ALTER TABLE assessor_documents ADD COLUMN IF NOT EXISTS reference_number VARCHAR(100);
-- ============================================
-- EMAIL / INVOICE EDITOR / REPORT UPDATE
-- (safe to run more than once)
-- ============================================
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS details JSONB;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS sent_at TIMESTAMP;
ALTER TABLE job_reports ADD COLUMN IF NOT EXISTS report_link VARCHAR(500);