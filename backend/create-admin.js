require('dotenv').config();
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');
(async () => {
  if (!process.env.DATABASE_URL || !process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD) {
    console.error('Set DATABASE_URL, ADMIN_EMAIL and ADMIN_PASSWORD in backend/.env first.'); process.exit(1);
  }
  if (process.env.ADMIN_PASSWORD.length < 12) { console.error('ADMIN_PASSWORD must be at least 12 characters.'); process.exit(1); }
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false } });
  try {
    const hash = await bcrypt.hash(process.env.ADMIN_PASSWORD, 12);
    await pool.query(`INSERT INTO users(name,email,password_hash,role,email_verified) VALUES($1,$2,$3,'admin',TRUE) ON CONFLICT(email) DO UPDATE SET password_hash=EXCLUDED.password_hash,role='admin',is_active=TRUE`, [process.env.ADMIN_NAME || 'Administrator', process.env.ADMIN_EMAIL.toLowerCase(), hash]);
    console.log('Admin account created/updated. Remove ADMIN_PASSWORD from the environment after setup.');
  } catch (e) { console.error('Admin setup failed:', e.message); process.exitCode=1; }
  finally { await pool.end(); }
})();
