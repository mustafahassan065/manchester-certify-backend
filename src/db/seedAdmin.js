const pool = require('../config/db');
const { hashPassword } = require('../utils/password');

async function seedAdmin() {
  const name = 'Super Admin';
  const email = 'admin@manchestercertify.co.uk';
  const plainPassword = 'ahmad001'; // change after first login

  const passwordHash = await hashPassword(plainPassword);

  await pool.query(
    `INSERT INTO admin_users (name, email, password_hash, role)
     VALUES ($1, $2, $3, 'super_admin')
     ON CONFLICT (email) DO NOTHING`,
    [name, email, passwordHash]
  );

  console.log('✅ Super admin seeded (or already existed).');
  console.log(`Login with: ${email} / ${plainPassword}`);
  process.exit(0);
}

seedAdmin();