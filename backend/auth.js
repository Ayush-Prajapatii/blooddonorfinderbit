const cloudinary = require('cloudinary').v2;
const multer = require('multer');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const { Pool } = require('pg');
const crypto = require('crypto');
const nodemailer = require('nodemailer');

const router = express.Router();

// CLOUDINARY CONFIGURATION
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

// PROFILE PHOTO UPLOAD CONFIGURATION
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 3 * 1024 * 1024 // 3 MB
  },
  fileFilter: (req, file, cb) => {
    const allowedTypes = [
      'image/jpeg',
      'image/png',
      'image/webp'
    ];

    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      const error = new Error('Only JPG, PNG and WEBP images are allowed.');
      error.status = 400;
      cb(error);
    }
  }
});

const pool = process.env.DATABASE_URL ? new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'false'
    ? false
    : { rejectUnauthorized: false }
}) : null;

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);
const cookieName = 'bdf_session';
const production = process.env.NODE_ENV === 'production';
const jwtSecret = process.env.JWT_SECRET;

const loginBuckets = new Map();
let resetMailer;

function getResetMailer() {
  const user = process.env.GMAIL_USER;
  const pass = String(process.env.GMAIL_APP_PASSWORD || '').replace(/\s/g, '');

  if (!user || !pass) return null;

  if (!resetMailer) {
    resetMailer = nodemailer.createTransport({
      service: 'gmail',
      auth: { user, pass }
    });
  }

  return resetMailer;
}


// =========================================
// EMAIL VERIFICATION OTP HELPERS
// =========================================

function hashEmailOtp(otp) {
  return crypto
    .createHmac('sha256', jwtSecret)
    .update(otp)
    .digest('hex');
}

async function sendEmailVerificationOtp(user) {
  const mailer = getResetMailer();

  if (!mailer) {
    throw new Error('Gmail email service is not configured.');
  }

  const otp = crypto.randomInt(100000, 1000000).toString();
  const otpHash = hashEmailOtp(otp);

  // Save only the hashed OTP in the database
  await pool.query(
    `INSERT INTO email_verification_otps
      (user_id, otp_hash, expires_at, attempts, last_sent_at)
     VALUES ($1, $2, NOW() + INTERVAL '5 minutes', 0, NOW())
     ON CONFLICT (user_id)
     DO UPDATE SET
       otp_hash = EXCLUDED.otp_hash,
       expires_at = EXCLUDED.expires_at,
       attempts = 0,
       last_sent_at = NOW(),
       created_at = NOW()`,
    [user.id, otpHash]
  );

  await mailer.sendMail({
    from: process.env.GMAIL_USER,
    to: user.email,
    subject: 'Verify your Blood Donor Finder account',
    text:
      `Hello ${user.name},\n\n` +
      `Your email verification code is: ${otp}\n\n` +
      `This code expires in 5 minutes. Do not share it with anyone.\n\n` +
      `If you did not create this account, you can ignore this email.`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:500px;margin:auto;padding:24px;">
        <h2>Verify your email</h2>
        <p>Hello ${String(user.name).replace(/[&<>"']/g, '')},</p>
        <p>Use this code to verify your Blood Donor Finder account:</p>
        <div style="font-size:32px;font-weight:bold;letter-spacing:8px;padding:16px;background:#f4f4f4;text-align:center;">
          ${otp}
        </div>
        <p>This code expires in <strong>5 minutes</strong>.</p>
        <p>Please do not share this code with anyone.</p>
      </div>
    `
  });
}


function loginLimit(req, res, next) {
  const key = String(req.ip || 'unknown');
  const now = Date.now();
  const bucket = loginBuckets.get(key);

  if (!bucket || now > bucket.until) {
    loginBuckets.set(key, {
      count: 1,
      until: now + 15 * 60 * 1000
    });
  } else {
    bucket.count++;

    if (bucket.count > 10) {
      return res.status(429).json({
        success: false,
        error: 'Too many attempts. Please try again later.'
      });
    }
  }

  next();
}

function ready(res) {
  if (!pool || !jwtSecret || jwtSecret.length < 32) {
    res.status(503).json({
      success: false,
      error: 'Authentication is not configured.'
    });
    return false;
  }

  return true;
}

function issue(res, user) {
  const token = jwt.sign(
    { sub: String(user.id), role: user.role },
    jwtSecret,
    {
      expiresIn: '7d',
      issuer: 'blood-donor-finder'
    }
  );

  res.cookie(cookieName, token, {
    httpOnly: true,
    secure: production,
    sameSite: production ? 'none' : 'lax',
    maxAge: 7 * 86400000,
    path: '/'
  });
}

function readCookie(req) {
  const raw = req.headers.cookie || '';

  const part = raw.split(';')
    .map(v => v.trim())
    .find(v => v.startsWith(cookieName + '='));

  return part
    ? decodeURIComponent(part.slice(cookieName.length + 1))
    : '';
}

async function requireUser(req, res, next) {
  try {
    if (!ready(res)) return;

    const token = readCookie(req);

    if (!token) {
      return res.status(401).json({
        success: false,
        error: 'Please sign in to continue.'
      });
    }

    const payload = jwt.verify(token, jwtSecret, {
      issuer: 'blood-donor-finder'
    });


    const result = await pool.query(
      `SELECT
          id, name, email, role, blood_group, phone,
          availability, profile_photo_url, created_at,
          account_deactivated_until
        FROM users
        WHERE id = $1 AND is_active = TRUE`,
      [payload.sub]
    );


    if (!result.rowCount) {
      return res.status(401).json({
        success: false,
        error: 'Your account is unavailable.'
      });
    }


    const user = result.rows[0];

    if (user.account_deactivated_until) {
      const deactivationEnd = new Date(user.account_deactivated_until);

      if (deactivationEnd > new Date()) {
        return res.status(403).json({
          success: false,
          accountDeactivated: true,
          error: 'Your account is temporarily deactivated.'
        });
      }

      // Automatically clear expired deactivation
      await pool.query(
        `UPDATE users
     SET account_deactivated_at = NULL,
         account_deactivated_until = NULL,
         updated_at = NOW()
     WHERE id = $1`,
        [user.id]
      );
    }

    req.user = user;
    next();

  } catch (error) {
    return res.status(401).json({
      success: false,
      error: 'Your session has expired. Please sign in again.'
    });
  }
}

function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') {
    return res.status(403).json({
      success: false,
      error: 'Administrator access is required.'
    });
  }

  next();
}

const safeUser = u => ({
  id: u.id,
  name: u.name,
  email: u.email,
  role: u.role,
  bloodGroup: u.blood_group || '',
  phone: u.phone || '',
  availability: u.availability || 'unavailable',
  profilePhotoUrl: u.profile_photo_url || '',
  createdAt: u.created_at
});

// HEALTH CHECK
router.get('/health', async (req, res) => {
  if (!pool) {
    return res.json({ configured: false });
  }

  try {
    await pool.query('SELECT 1');

    res.json({
      configured: true,
      database: 'connected'
    });
  } catch (error) {
    res.status(503).json({
      configured: true,
      database: 'unavailable'
    });
  }
});


// REGISTER
router.post('/register', async (req, res) => {
  if (!ready(res)) return;

  try {
    // 1. Cloudflare Turnstile verification
    const secret = process.env.TURNSTILE_SECRET_KEY;
    const turnstileToken = String(
      req.body['cf-turnstile-response'] ||
      req.body.turnstileToken ||
      ''
    ).trim();

    if (!secret) {
      console.error('[TURNSTILE] Secret key is missing.');
      return res.status(500).json({
        success: false,
        error: 'Security verification is not configured.'
      });
    }

    if (!turnstileToken) {
      return res.status(400).json({
        success: false,
        error: 'Please complete the security verification.'
      });
    }

    const verifyResponse = await fetch(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({
          secret,
          response: turnstileToken
        })
      }
    );

    const verification = await verifyResponse.json();

    if (!verification.success) {
      return res.status(400).json({
        success: false,
        error: 'Security verification failed. Please try again.'
      });
    }

    // 2. Read registration details
    const name = String(req.body.name || '').trim().slice(0, 100);
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    const role = ['donor', 'seeker'].includes(req.body.role)
      ? req.body.role
      : 'seeker';

    const bloodGroup = String(req.body.bloodGroup || '')
      .trim().toUpperCase();

    const phone = String(req.body.phone || '').replace(/\D/g, '');

    const age = Number(req.body.age);
    const state = String(req.body.state || '').trim().slice(0, 80);
    const district = String(req.body.district || '').trim().slice(0, 80);

    const contactConsent =
      req.body.contactConsent === 'true' ||
      req.body.contactConsent === true;

    // 3. Basic validation
    if (
      name.length < 2 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      password.length < 10 ||
      password.length > 128
    ) {
      return res.status(400).json({
        success: false,
        error: 'Enter a valid name and email. Password must be 10–128 characters.'
      });
    }

    // Phone is optional for BOTH donor and seeker
    if (phone && !/^[6-9]\d{9}$/.test(phone)) {
      return res.status(400).json({
        success: false,
        error: 'Enter a valid 10-digit mobile number.'
      });
    }

    // 4. Donor-specific validation
    if (
      role === 'donor' &&
      (
        !['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].includes(bloodGroup) ||
        !Number.isInteger(age) ||
        age < 18 ||
        age > 65 ||
        !state ||
        !district
      )
    ) {
      return res.status(400).json({
        success: false,
        error: 'Donor accounts require valid donor details.'
      });
    }


    // 5. Create account as unverified
    const hash = await bcrypt.hash(password, 12);

    const result = await pool.query(
      `INSERT INTO users
      (name, email, password_hash, role, blood_group,
       phone, age, state, district, contact_consent, email_verified)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,FALSE)
      RETURNING id,name,email,role,blood_group,phone,availability,created_at`,
      [
        name,
        email,
        hash,
        role,
        role === 'donor' ? bloodGroup : null,
        phone || null,
        role === 'donor' ? age : null,
        role === 'donor' ? state : null,
        role === 'donor' ? district : null,
        role === 'donor' ? contactConsent : false
      ]
    );

    const newUser = result.rows[0];

    // Send verification OTP
    try {
      await sendEmailVerificationOtp(newUser);
    } catch (mailError) {
      console.error('[EMAIL VERIFICATION SEND]', mailError.message);

      return res.status(503).json({
        success: false,
        accountCreated: true,
        email: newUser.email,
        error: 'Your account was created, but the verification email could not be sent. Please try resending the code.'
      });
    }

    // Do not create a login session before email verification
    res.status(201).json({
      success: true,
      verificationRequired: true,
      email: newUser.email,
      message: 'Your account has been created. Please check your email for the verification code.'
    });

  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({
        success: false,
        error: 'An account with this email already exists.'
      });
    }

    console.error('[AUTH REGISTER]', error.message);

    res.status(500).json({
      success: false,
      error: 'Unable to create your account right now.'
    });
  }
});

// =========================================
// VERIFY EMAIL OTP
// =========================================

router.post('/verify-email', async (req, res) => {
  if (!ready(res)) return;

  const email = String(req.body.email || '').trim().toLowerCase();
  const otp = String(req.body.otp || '').trim();

  if (!email || !/^\d{6}$/.test(otp)) {
    return res.status(400).json({
      success: false,
      error: 'Please enter a valid 6-digit verification code.'
    });
  }

  let client;

  try {
    client = await pool.connect();
    await client.query('BEGIN');

    const result = await client.query(
      `SELECT
         u.id, u.name, u.email, u.role, u.blood_group,
         u.phone, u.availability, u.created_at,
         u.is_active, u.profile_photo_url,
         o.otp_hash, o.expires_at, o.attempts
       FROM users u
       JOIN email_verification_otps o ON o.user_id = u.id
       WHERE u.email = $1 AND u.email_verified = FALSE
       FOR UPDATE OF u, o`,
      [email]
    );

    const record = result.rows[0];

    if (!record || !record.is_active) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        success: false,
        error: 'Invalid or expired verification code.'
      });
    }

    if (Number(record.attempts) >= 5) {
      await client.query(
        'DELETE FROM email_verification_otps WHERE user_id = $1',
        [record.id]
      );
      await client.query('COMMIT');

      return res.status(429).json({
        success: false,
        error: 'Too many incorrect attempts. Please request a new code.'
      });
    }

    if (new Date(record.expires_at) <= new Date()) {
      await client.query(
        'DELETE FROM email_verification_otps WHERE user_id = $1',
        [record.id]
      );
      await client.query('COMMIT');

      return res.status(400).json({
        success: false,
        error: 'Your verification code has expired. Please request a new one.'
      });
    }

    const submittedHash = hashEmailOtp(otp);
    const storedHash = Buffer.from(record.otp_hash, 'hex');
    const submittedBuffer = Buffer.from(submittedHash, 'hex');

    const isValid =
      storedHash.length === submittedBuffer.length &&
      crypto.timingSafeEqual(storedHash, submittedBuffer);

    if (!isValid) {
      await client.query(
        `UPDATE email_verification_otps
         SET attempts = attempts + 1
         WHERE user_id = $1`,
        [record.id]
      );

      await client.query('COMMIT');

      return res.status(400).json({
        success: false,
        error: 'Incorrect verification code.'
      });
    }

    const updated = await client.query(
      `UPDATE users
       SET email_verified = TRUE, updated_at = NOW()
       WHERE id = $1
       RETURNING id, name, email, role, blood_group,
                 phone, availability, created_at,
                 is_active, profile_photo_url`,
      [record.id]
    );

    await client.query(
      'DELETE FROM email_verification_otps WHERE user_id = $1',
      [record.id]
    );

    await client.query('COMMIT');

    const verifiedUser = updated.rows[0];

    issue(res, verifiedUser);

    return res.json({
      success: true,
      message: 'Email verified successfully.',
      user: safeUser(verifiedUser)
    });

  } catch (error) {
    if (client) {
      await client.query('ROLLBACK').catch(() => { });
    }

    console.error('[EMAIL VERIFICATION]', error.message);

    return res.status(500).json({
      success: false,
      error: 'Email verification failed. Please try again.'
    });

  } finally {
    if (client) client.release();
  }
});

// =========================================
// RESEND EMAIL VERIFICATION OTP
// =========================================

router.post('/resend-verification', async (req, res) => {
  if (!ready(res)) return;

  try {
    const email = String(req.body.email || '')
      .trim()
      .toLowerCase();

    if (!email) {
      return res.status(400).json({
        success: false,
        error: 'Email address is required.'
      });
    }

    const result = await pool.query(
      `SELECT id, name, email, is_active, email_verified
       FROM users
       WHERE email = $1`,
      [email]
    );

    const user = result.rows[0];

    if (!user || !user.is_active || user.email_verified) {
      return res.json({
        success: true,
        message: 'If your account needs verification, a new code will be sent.'
      });
    }

    // Prevent repeated emails: 60-second cooldown
    const otpResult = await pool.query(
      `SELECT last_sent_at
       FROM email_verification_otps
       WHERE user_id = $1`,
      [user.id]
    );

    if (otpResult.rows.length > 0) {
      const lastSent = new Date(otpResult.rows[0].last_sent_at);
      const secondsPassed = (Date.now() - lastSent.getTime()) / 1000;

      if (secondsPassed < 60) {
        const waitSeconds = Math.ceil(60 - secondsPassed);

        return res.status(429).json({
          success: false,
          error: `Please wait ${waitSeconds} seconds before requesting another code.`
        });
      }
    }

    await sendEmailVerificationOtp(user);

    return res.json({
      success: true,
      message: 'A new verification code has been sent to your email.'
    });

  } catch (error) {
    console.error('[RESEND VERIFICATION OTP]', error.message);

    return res.status(500).json({
      success: false,
      error: 'Could not send a new verification code. Please try again.'
    });
  }
});

// PASSWORD LOGIN
async function passwordLogin(req, res, adminOnly) {
  if (!ready(res)) return;

  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    const result = await pool.query(
      `SELECT id,name,email,role,password_hash,blood_group,
      phone,availability,created_at,is_active,email_verified,
      account_deactivated_until
      FROM users WHERE email=$1`,
      [email]
    );


    const user = result.rows[0];

    const valid =
      user &&
      user.is_active &&
      user.password_hash &&
      await bcrypt.compare(password, user.password_hash);

    if (
      !valid ||
      (adminOnly && user.role !== 'admin') ||
      (!adminOnly && user.role === 'admin')
    ) {
      return res.status(401).json({
        success: false,
        error: 'Email or password is incorrect.'
      });
    }

    // Require email verification for normal user login
    if (!adminOnly && user && !user.email_verified) {
      return res.status(403).json({
        success: false,
        verificationRequired: true,
        email: user.email,
        error: 'Please verify your email before signing in.'
      });
    }


    if (!adminOnly && user.account_deactivated_until) {
      const deactivationEnd = new Date(user.account_deactivated_until);

      if (deactivationEnd > new Date()) {
        return res.status(403).json({
          success: false,
          accountDeactivated: true,
          deactivatedUntil: user.account_deactivated_until,
          error: 'Your account is temporarily deactivated. You can reactivate it using your password.'
        });
      }

      // Automatically clear expired deactivation
      await pool.query(
        `UPDATE users
        SET account_deactivated_at = NULL,
        account_deactivated_until = NULL,
        updated_at = NOW()
        WHERE id = $1`,
        [user.id]
      );
    }

    issue(res, user);

    res.json({
      success: true,
      user: safeUser(user)
    });

  } catch (error) {
    console.error('[AUTH LOGIN]', error.message);

    res.status(500).json({
      success: false,
      error: 'Unable to sign in right now.'
    });
  }
}

// FORGOT PASSWORD
router.post('/forgot-password', loginLimit, async (req, res) => {
  if (!ready(res)) return;

  const generic =
    'If an account exists for that email, password reset instructions have been sent.';

  try {
    const email = String(req.body.email || '')
      .trim()
      .toLowerCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({
        success: false,
        error: 'Enter a valid email address.'
      });
    }

    const userResult = await pool.query(
      'SELECT id,email,is_active FROM users WHERE email=$1 AND is_active=TRUE',
      [email]
    );

    if (!userResult.rowCount) {
      return res.json({
        success: true,
        message: generic
      });
    }

    const mailer = getResetMailer();

    if (!mailer) {
      return res.status(503).json({
        success: false,
        error: 'Password reset email is not configured.'
      });
    }

    const rawToken = crypto.randomBytes(32).toString('hex');

    const tokenHash = crypto
      .createHash('sha256')
      .update(rawToken)
      .digest('hex');

    await pool.query(
      'DELETE FROM password_reset_tokens WHERE user_id=$1 OR expires_at < NOW()',
      [userResult.rows[0].id]
    );

    await pool.query(
      `INSERT INTO password_reset_tokens
       (user_id, token_hash, expires_at)
       VALUES ($1,$2,NOW() + INTERVAL '30 minutes')`,
      [userResult.rows[0].id, tokenHash]
    );

    const base = String(process.env.FRONTEND_URL || '')
      .replace(/\/$/, '');

    if (!base || !/^https?:\/\//i.test(base)) {
      throw new Error('FRONTEND_URL is not configured.');
    }

    const resetUrl =
      `${base}/reset-password.html?token=${encodeURIComponent(rawToken)}`;

    await mailer.sendMail({
      from: `"Blood Donor Finder" <${process.env.GMAIL_USER}>`,
      to: email,
      subject: 'Reset your Blood Donor Finder password',

      text:
        `We received a request to reset your password.
Open this link within 30 minutes:

${resetUrl}

If you did not request this, ignore this email.`,

      html:
        `<p>We received a request to reset your password.</p>
         <p><a href="${resetUrl}">Reset password</a></p>
         <p>This link expires in 30 minutes and can only be used once.</p>
         <p>If you did not request this, ignore this email.</p>`
    });

    return res.json({
      success: true,
      message: generic
    });

  } catch (error) {
    console.error('[PASSWORD RESET REQUEST]', error.message);

    res.status(500).json({
      success: false,
      error: 'Unable to process the reset request right now.'
    });
  }
});

// RESET PASSWORD
router.post('/reset-password', loginLimit, async (req, res) => {
  if (!ready(res)) return;

  try {
    const token = String(req.body.token || '');
    const password = String(req.body.password || '');

    if (!/^[a-f0-9]{64}$/i.test(token)) {
      return res.status(400).json({
        success: false,
        error: 'This reset link is invalid or expired. Request a new one.'
      });
    }

    if (password.length < 10 || password.length > 128) {
      return res.status(400).json({
        success: false,
        error: 'Password must be 10–128 characters.'
      });
    }

    const tokenHash = crypto
      .createHash('sha256')
      .update(token)
      .digest('hex');

    const found = await pool.query(
      `SELECT user_id FROM password_reset_tokens
       WHERE token_hash=$1 AND expires_at>NOW()`,
      [tokenHash]
    );

    if (!found.rowCount) {
      return res.status(400).json({
        success: false,
        error: 'This reset link is invalid or expired.'
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      const locked = await client.query(
        `SELECT user_id FROM password_reset_tokens
         WHERE token_hash=$1 AND expires_at>NOW()
         FOR UPDATE`,
        [tokenHash]
      );

      if (!locked.rowCount) {
        throw new Error('RESET_TOKEN_USED');
      }

      await client.query(
        `UPDATE users
         SET password_hash=$1, updated_at=NOW()
         WHERE id=$2 AND is_active=TRUE`,
        [passwordHash, locked.rows[0].user_id]
      );

      await client.query(
        'DELETE FROM password_reset_tokens WHERE user_id=$1',
        [locked.rows[0].user_id]
      );

      await client.query('COMMIT');

    } catch (error) {
      await client.query('ROLLBACK');
      throw error;

    } finally {
      client.release();
    }

    return res.json({
      success: true,
      message: 'Password updated. You can now sign in with your new password.'
    });

  } catch (error) {
    if (error.message === 'RESET_TOKEN_USED') {
      return res.status(400).json({
        success: false,
        error: 'This reset link has already been used.'
      });
    }

    console.error('[PASSWORD RESET]', error.message);

    res.status(500).json({
      success: false,
      error: 'Unable to reset your password right now.'
    });
  }
});

// LOGIN ROUTES
router.post('/login', loginLimit, (req, res) =>
  passwordLogin(req, res, false)
);

router.post('/admin/login', loginLimit, (req, res) =>
  passwordLogin(req, res, true)
);

// GOOGLE LOGIN
router.post('/google', async (req, res) => {
  if (!ready(res)) return;

  try {
    const credential = req.body.credential;

    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID
    });

    const payload = ticket.getPayload();

    if (!payload.email_verified) {
      return res.status(401).json({
        success: false,
        error: 'Google email is not verified.'
      });
    }

    const email = payload.email.toLowerCase();

    const result = await pool.query(
      `SELECT id,name,email,role,blood_group,phone,
       availability,created_at,is_active
       FROM users WHERE email=$1`,
      [email]
    );

    let user = result.rows[0];

    if (user && !user.is_active) {
      return res.status(403).json({
        success: false,
        error: 'Your account is unavailable.'
      });
    }

    if (!user) {
      const inserted = await pool.query(
        `INSERT INTO users (name,email,password_hash,role)
         VALUES ($1,$2,NULL,'seeker')
         RETURNING id,name,email,role,blood_group,phone,availability,created_at`,
        [
          payload.name || email.split('@')[0],
          email
        ]
      );

      user = inserted.rows[0];
    }

    if (user.role === 'admin') {
      return res.status(403).json({
        success: false,
        error: 'Please use administrator login.'
      });
    }

    issue(res, user);

    res.json({
      success: true,
      user: safeUser(user)
    });

  } catch (error) {
    console.error('[GOOGLE AUTH]', error.message);

    res.status(401).json({
      success: false,
      error: 'Google sign-in could not be completed.'
    });
  }
});

// CURRENT USER
router.get('/me', requireUser, (req, res) => {
  res.json({
    success: true,
    user: safeUser(req.user)
  });
});

// PROFILE PHOTO UPLOAD
router.post(
  '/profile/photo',
  requireUser,
  upload.single('profilePhoto'),
  async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({
          success: false,
          error: 'Please select a profile photo.'
        });
      }

      if (!process.env.CLOUDINARY_CLOUD_NAME ||
        !process.env.CLOUDINARY_API_KEY ||
        !process.env.CLOUDINARY_API_SECRET) {
        return res.status(503).json({
          success: false,
          error: 'Photo storage is not configured.'
        });
      }

      const uploadResult = await new Promise((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          {
            folder: 'blood-donor-finder/profiles',
            resource_type: 'image',
            transformation: [
              { width: 500, height: 500, crop: 'fill', gravity: 'face' }
            ]
          },
          (error, result) => {
            if (error) return reject(error);
            resolve(result);
          }
        );

        stream.end(req.file.buffer);
      });

      const result = await pool.query(
        `UPDATE users
        SET profile_photo_url = $1,
            profile_photo_public_id = $2,
            updated_at = NOW()
        WHERE id = $3 AND is_active = TRUE
        RETURNING id, name, email, role, blood_group,
                  phone, availability, profile_photo_url, created_at`,
        [
          uploadResult.secure_url,
          uploadResult.public_id,
          req.user.id
        ]
      );

      if (!result.rowCount) {
        return res.status(404).json({
          success: false,
          error: 'Account not found.'
        });
      }

      res.json({
        success: true,
        message: 'Profile photo updated successfully.',
        user: safeUser(result.rows[0])
      });

    } catch (error) {
      console.error('[PROFILE PHOTO UPLOAD]', error.message);

      res.status(500).json({
        success: false,
        error: 'Unable to upload profile photo.'
      });
    }
  }
);

// REMOVE PROFILE PHOTO
router.delete('/profile/photo', requireUser, async (req, res) => {
  try {
    // Get current profile photo public ID
    const userResult = await pool.query(
      `SELECT profile_photo_public_id
       FROM users
       WHERE id = $1 AND is_active = TRUE`,
      [req.user.id]
    );

    if (!userResult.rowCount) {
      return res.status(404).json({
        success: false,
        error: 'Account not found.'
      });
    }

    const publicId = userResult.rows[0].profile_photo_public_id;

    // Delete image from Cloudinary
    if (publicId) {
      await cloudinary.uploader.destroy(publicId);
    }

    // Remove photo details from database
    const result = await pool.query(
      `UPDATE users
       SET profile_photo_url = NULL,
           profile_photo_public_id = NULL,
           updated_at = NOW()
       WHERE id = $1 AND is_active = TRUE
       RETURNING id, name, email, role, blood_group,
                 phone, availability, profile_photo_url, created_at`,
      [req.user.id]
    );

    res.json({
      success: true,
      message: 'Profile photo removed successfully.',
      user: safeUser(result.rows[0])
    });

  } catch (error) {
    console.error('[PROFILE PHOTO REMOVE]', error.message);

    res.status(500).json({
      success: false,
      error: 'Unable to remove profile photo.'
    });
  }
});

// TEMPORARY ACCOUNT DEACTIVATION
router.post('/deactivate', requireUser, async (req, res) => {
  try {
    if (req.user.role === 'admin') {
      return res.status(403).json({
        success: false,
        error: 'Administrator accounts cannot be temporarily deactivated.'
      });
    }

    const durationDays = Number(req.body.durationDays);

    if (
      !Number.isInteger(durationDays) ||
      durationDays < 1 ||
      durationDays > 365
    ) {
      return res.status(400).json({
        success: false,
        error: 'Choose a duration between 1 and 365 days.'
      });
    }

    const result = await pool.query(
      `UPDATE users
       SET account_deactivated_at = NOW(),
           account_deactivated_until = NOW() + ($1 * INTERVAL '1 day'),
           updated_at = NOW()
       WHERE id = $2
         AND is_active = TRUE
       RETURNING account_deactivated_until`,
      [durationDays, req.user.id]
    );

    if (!result.rowCount) {
      return res.status(404).json({
        success: false,
        error: 'Account not found.'
      });
    }

    // Clear the login session
    res.clearCookie(cookieName, {
      httpOnly: true,
      secure: production,
      sameSite: production ? 'none' : 'lax',
      path: '/'
    });

    return res.json({
      success: true,
      message: 'Your account has been temporarily deactivated.',
      deactivatedUntil: result.rows[0].account_deactivated_until
    });

  } catch (error) {
    console.error('[ACCOUNT DEACTIVATION]', error.message);

    return res.status(500).json({
      success: false,
      error: 'Unable to deactivate your account right now.'
    });
  }
});

// EARLY ACCOUNT REACTIVATION
router.post('/reactivate', loginLimit, async (req, res) => {
  try {
    if (!ready(res)) return;

    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        error: 'Email and password are required.'
      });
    }

    const result = await pool.query(
      `SELECT id, name, email, role, password_hash,
              blood_group, phone, availability, created_at,
              is_active, email_verified, account_deactivated_until
       FROM users
       WHERE email = $1`,
      [email]
    );

    const user = result.rows[0];

    const valid = user &&
      user.is_active &&
      user.password_hash &&
      await bcrypt.compare(password, user.password_hash);

    if (!valid || user.role === 'admin') {
      return res.status(401).json({
        success: false,
        error: 'Invalid email or password.'
      });
    }

    if (!user.email_verified) {
      return res.status(403).json({
        success: false,
        verificationRequired: true,
        error: 'Please verify your email first.'
      });
    }

    // Check whether deactivation is currently active
    if (
      !user.account_deactivated_until ||
      new Date(user.account_deactivated_until) <= new Date()
    ) {
      // Clean up expired deactivation, if present
      if (user.account_deactivated_until) {
        await pool.query(
          `UPDATE users
           SET account_deactivated_at = NULL,
               account_deactivated_until = NULL,
               updated_at = NOW()
           WHERE id = $1`,
          [user.id]
        );
      }

      return res.status(400).json({
        success: false,
        error: 'Your account is not currently deactivated. Please sign in normally.'
      });
    }

    // Reactivate account
    await pool.query(
      `UPDATE users
       SET account_deactivated_at = NULL,
           account_deactivated_until = NULL,
           updated_at = NOW()
       WHERE id = $1`,
      [user.id]
    );

    issue(res, user);

    return res.json({
      success: true,
      message: 'Your account has been reactivated successfully.',
      user: safeUser(user)
    });

  } catch (error) {
    console.error('[ACCOUNT REACTIVATION]', error.message);

    return res.status(500).json({
      success: false,
      error: 'Unable to reactivate your account right now.'
    });
  }
});

// LOGOUT
router.post('/logout', (req, res) => {
  res.clearCookie(cookieName, {
    httpOnly: true,
    secure: production,
    sameSite: production ? 'none' : 'lax',
    path: '/'
  });

  res.json({ success: true });
});

// DONOR AVAILABILITY
router.patch('/availability', requireUser, async (req, res) => {
  if (req.user.role !== 'donor') {
    return res.status(403).json({
      success: false,
      error: 'Only donor accounts can change availability.'
    });
  }

  const availability = req.body.availability;

  if (!['available', 'unavailable'].includes(availability)) {
    return res.status(400).json({
      success: false,
      error: 'Choose available or unavailable.'
    });
  }

  const result = await pool.query(
    `UPDATE users SET availability=$1,updated_at=NOW()
     WHERE id=$2
     RETURNING id,name,email,role,blood_group,phone,availability,created_at`,
    [availability, req.user.id]
  );

  res.json({
    success: true,
    user: safeUser(result.rows[0])
  });
});

// DONOR DIRECTORY
router.get('/directory', async (req, res) => {
  if (!pool) {
    return res.json({
      success: true,
      donors: []
    });
  }

  try {
    const bloodGroup = String(req.query.bloodGroup || '').toUpperCase();
    const state = String(req.query.state || '').trim();
    const district = String(req.query.district || '').trim();

    const result = await pool.query(
      `SELECT id,name,age,blood_group,state,district,phone,availability
       FROM users
       WHERE role='donor'
       AND is_active=TRUE
       AND (account_deactivated_until IS NULL
            OR account_deactivated_until <= NOW())
       AND availability='available'
       AND contact_consent=TRUE
       AND ($1='' OR blood_group=$1)
       AND ($2='' OR LOWER(state)=LOWER($2))
       AND ($3='' OR LOWER(district)=LOWER($3))
       ORDER BY created_at DESC LIMIT 200`,
      [bloodGroup, state, district]
    );

    res.json({
      success: true,
      donors: result.rows.map(d => ({
        id: String(d.id),
        name: d.name,
        age: d.age,
        bloodGroup: d.blood_group,
        state: d.state,
        district: d.district,
        phone: d.phone
          ? `${d.phone.slice(0, 2)}XXXXX${d.phone.slice(-3)}`
          : '',
        availability: d.availability,
        source: 'account'
      }))
    });

  } catch (error) {
    console.error('[DONOR DIRECTORY]', error.message);

    res.status(500).json({
      success: false,
      error: 'Unable to load donor accounts.'
    });
  }
});

// USER REQUESTS
router.get('/requests', requireUser, async (req, res) => {
  const result = await pool.query(
    `SELECT id,requester_id,donor_id,blood_group,state,district,
     message,status,created_at,updated_at
     FROM blood_requests
     WHERE requester_id=$1 OR donor_id=$1
     ORDER BY created_at DESC LIMIT 100`,
    [req.user.id]
  );

  res.json({
    success: true,
    requests: result.rows
  });
});

// CREATE REQUEST
router.post('/requests', requireUser, async (req, res) => {
  if (req.user.role !== 'seeker') {
    return res.status(403).json({
      success: false,
      error: 'Only blood seeker accounts can create requests.'
    });
  }

  const bloodGroup = String(req.body.bloodGroup || '').toUpperCase();
  const state = String(req.body.state || '').trim().slice(0, 80);
  const district = String(req.body.district || '').trim().slice(0, 80);
  const message = String(req.body.message || '').trim().slice(0, 1000);
  const donorId = Number(req.body.donorId);

  if (
    !['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].includes(bloodGroup) ||
    !state ||
    !district ||
    !Number.isInteger(donorId)
  ) {
    return res.status(400).json({
      success: false,
      error: 'Complete the blood group, location and donor details.'
    });
  }

  const donor = await pool.query(
    `SELECT id FROM users
     WHERE id=$1 AND role='donor'
     AND availability='available'
     AND contact_consent=TRUE AND is_active=TRUE
     AND (account_deactivated_until IS NULL
          OR account_deactivated_until <= NOW())`,
    [donorId]
  );

  if (!donor.rowCount) {
    return res.status(404).json({
      success: false,
      error: 'This donor is not currently available.'
    });
  }

  const result = await pool.query(
    `INSERT INTO blood_requests
     (requester_id,donor_id,blood_group,state,district,message)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [req.user.id, donorId, bloodGroup, state, district, message]
  );

  res.status(201).json({
    success: true,
    request: result.rows[0]
  });
});

// UPDATE REQUEST STATUS
router.patch('/requests/:id/status', requireUser, async (req, res) => {
  const status = req.body.status;

  if (!['accepted', 'in_progress', 'completed', 'rejected', 'cancelled'].includes(status)) {
    return res.status(400).json({
      success: false,
      error: 'Invalid request status.'
    });
  }

  const transitions = req.user.role === 'donor'
    ? {
      accepted: 'pending',
      rejected: 'pending',
      in_progress: 'accepted',
      completed: 'in_progress'
    }
    : {
      cancelled: 'pending'
    };

  if (!Object.prototype.hasOwnProperty.call(transitions, status)) {
    return res.status(403).json({
      success: false,
      error: 'Your account cannot make this status change.'
    });
  }

  const participant = req.user.role === 'donor'
    ? 'donor_id'
    : 'requester_id';

  const result = await pool.query(
    `UPDATE blood_requests
     SET status=$1,updated_at=NOW()
     WHERE id=$2 AND ${participant}=$3 AND status=$4
     RETURNING *`,
    [status, req.params.id, req.user.id, transitions[status]]
  );

  if (!result.rowCount) {
    return res.status(404).json({
      success: false,
      error: 'Request not found or access denied.'
    });
  }

  res.json({
    success: true,
    request: result.rows[0]
  });
});

// ADMIN OVERVIEW
router.get('/admin/overview', requireUser, requireAdmin, async (req, res) => {
  const [users, donors, requests, donations] = await Promise.all([
    pool.query('SELECT COUNT(*)::int AS total FROM users WHERE is_active=TRUE'),
    pool.query(
      `SELECT COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE availability='available')::int AS available
       FROM users WHERE role='donor' AND is_active=TRUE`
    ),
    pool.query(
      `SELECT COUNT(*)::int AS total,
       COUNT(*) FILTER (WHERE status='pending')::int AS pending,
       COUNT(*) FILTER (WHERE status='completed')::int AS completed
       FROM blood_requests`
    ),
    pool.query(
      `SELECT COUNT(*)::int AS total
       FROM blood_requests WHERE status='completed'`
    )
  ]);

  res.json({
    success: true,
    stats: {
      users: users.rows[0].total,
      donors: donors.rows[0].total,
      availableDonors: donors.rows[0].available,
      requests: requests.rows[0].total,
      pendingRequests: requests.rows[0].pending,
      completedRequests: requests.rows[0].completed,
      completedDonations: donations.rows[0].total
    }
  });
});

// ADMIN USERS
router.get('/admin/users', requireUser, requireAdmin, async (req, res) => {
  const result = await pool.query(
    `SELECT
      id,
      name,
      email,
      phone,
      role,
      blood_group,
      availability,
      profile_photo_url,
      is_active,
      created_at
    FROM users
    ORDER BY created_at DESC
    LIMIT 200`
  );

  res.json({
    success: true,
    users: result.rows
  });
});

// ADMIN ACTIVATE / DEACTIVATE USER
router.patch('/admin/users/:id', requireUser, requireAdmin, async (req, res) => {
  if (Number(req.params.id) === Number(req.user.id)) {
    return res.status(400).json({
      success: false,
      error: 'You cannot suspend your own admin account.'
    });
  }

  const active = req.body.active === true;

  const result = await pool.query(
    `UPDATE users SET is_active=$1,updated_at=NOW()
     WHERE id=$2 RETURNING id,name,email,role,is_active`,
    [active, req.params.id]
  );

  if (!result.rowCount) {
    return res.status(404).json({
      success: false,
      error: 'Account not found.'
    });
  }

  res.json({
    success: true,
    user: result.rows[0]
  });
});


// ==========================================
// PASSWORD RESET EMAIL TRANSPORTER
// ==========================================

let resetTransporter;

function getResetTransporter() {
  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
    return null;
  }

  if (!resetTransporter) {
    resetTransporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: process.env.GMAIL_USER,
        pass: process.env.GMAIL_APP_PASSWORD.replace(/\s/g, '')
      }
    });
  }

  return resetTransporter;
}

// ==========================================
// FORGOT PASSWORD API
// ==========================================

router.post('/forgot-password', loginLimit, async (req, res) => {
  if (!ready(res)) return;

  try {
    const email = String(req.body.email || '')
      .trim()
      .toLowerCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({
        success: false,
        error: 'Enter a valid email address.'
      });
    }

    const result = await pool.query(
      'SELECT id,email FROM users WHERE email=$1 AND is_active=TRUE',
      [email]
    );

    const genericMessage =
      'If your account exists, password reset instructions have been sent.';

    if (!result.rowCount) {
      return res.json({
        success: true,
        message: genericMessage
      });
    }

    const transporter = getResetTransporter();

    if (!transporter) {
      return res.status(503).json({
        success: false,
        error: 'Email service is not configured.'
      });
    }

    // Generate secure random token
    const token = crypto.randomBytes(32).toString('hex');

    // Store only token hash in database
    const tokenHash = crypto
      .createHash('sha256')
      .update(token)
      .digest('hex');

    // Remove previous and expired tokens
    await pool.query(
      `DELETE FROM password_reset_tokens
       WHERE user_id=$1 OR expires_at < NOW()`,
      [result.rows[0].id]
    );

    // Save token with 30-minute expiry
    await pool.query(
      `INSERT INTO password_reset_tokens
       (user_id,token_hash,expires_at)
       VALUES ($1,$2,NOW() + INTERVAL '30 minutes')`,
      [result.rows[0].id, tokenHash]
    );

    const frontend = String(process.env.FRONTEND_URL || '')
      .replace(/\/$/, '');

    if (!frontend || !/^https?:\/\//i.test(frontend)) {
      throw new Error('FRONTEND_URL is missing or invalid.');
    }

    const resetLink =
      `${frontend}/reset-password.html?token=${encodeURIComponent(token)}`;

    // Send reset email
    await transporter.sendMail({
      from: process.env.GMAIL_USER,
      to: email,
      subject: 'Blood Donor Finder - Password Reset',

      text: `We received a request to reset your password.

Open this link within 30 minutes:

${resetLink}

If you did not request this, ignore this email.`
    });

    return res.json({
      success: true,
      message: genericMessage
    });

  } catch (error) {
    console.error('[FORGOT PASSWORD]', error.message);

    return res.status(500).json({
      success: false,
      error: 'Unable to send reset email.'
    });
  }
});


// ==========================================
// RESET PASSWORD API
// ==========================================

router.post('/reset-password', loginLimit, async (req, res) => {
  if (!ready(res)) return;

  try {
    const token = String(req.body.token || '');
    const password = String(req.body.password || '');

    if (!/^[a-f0-9]{64}$/i.test(token)) {
      return res.status(400).json({
        success: false,
        error: 'Invalid or expired reset link.'
      });
    }

    if (password.length < 10 || password.length > 128) {
      return res.status(400).json({
        success: false,
        error: 'Password must be 10 to 128 characters.'
      });
    }

    const tokenHash = crypto
      .createHash('sha256')
      .update(token)
      .digest('hex');

    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      // Lock token to prevent simultaneous reuse
      const found = await client.query(
        `SELECT user_id
         FROM password_reset_tokens
         WHERE token_hash=$1 AND expires_at>NOW()
         FOR UPDATE`,
        [tokenHash]
      );

      if (!found.rowCount) {
        await client.query('ROLLBACK');

        return res.status(400).json({
          success: false,
          error: 'Invalid or expired reset link.'
        });
      }

      const passwordHash = await bcrypt.hash(password, 12);

      await client.query(
        `UPDATE users
         SET password_hash=$1, updated_at=NOW()
         WHERE id=$2 AND is_active=TRUE`,
        [passwordHash, found.rows[0].user_id]
      );

      // Delete token after successful reset
      await client.query(
        'DELETE FROM password_reset_tokens WHERE user_id=$1',
        [found.rows[0].user_id]
      );

      await client.query('COMMIT');

      return res.json({
        success: true,
        message: 'Password successfully updated.'
      });

    } catch (error) {
      await client.query('ROLLBACK');
      throw error;

    } finally {
      client.release();
    }

  } catch (error) {
    console.error('[RESET PASSWORD]', error.message);

    return res.status(500).json({
      success: false,
      error: 'Unable to reset password.'
    });
  }
});


// ERROR HANDLER
router.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    const message = err.code === 'LIMIT_FILE_SIZE'
      ? 'Image size must be below 3 MB.'
      : 'Invalid file upload request.';
    return res.status(400).json({ success: false, error: message });
  }

  if (err && err.status === 400) {
    return res.status(400).json({ success: false, error: err.message });
  }

  console.error('[AUTH ROUTER]', err.message);

  res.status(500).json({
    success: false,
    error: 'An unexpected server error occurred.'
  });
});

module.exports = { router, pool };
