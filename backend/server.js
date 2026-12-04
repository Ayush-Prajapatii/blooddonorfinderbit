const cors = require("cors");
const express = require("express");
const nodemailer = require("nodemailer");
const { google } = require("googleapis");
const path = require("path");
const crypto = require("crypto");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const authModule = require("./auth");

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const SPREADSHEET_ID = process.env.SPREADSHEET_ID;
const DONORS_SHEET = "Donors";
const EMERGENCY_SHEET = "EmergencyRequests";
const NOTIFICATIONS_SHEET = "Notifications";
const CONTACT_REQUESTS_SHEET = "ContactRequests";
const BLOOD_GROUPS = new Set(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"]);
const MAX_NOTIFICATION_ITEMS = 50;

app.disable("x-powered-by");
app.set("trust proxy", 1);

const defaultOrigins = [
  "http://127.0.0.1:3001",
  "http://localhost:3001",
  "http://127.0.0.1:5500",
  "http://localhost:5500",
  "https://blooddonorfinderbit.netlify.app"
];
const allowedOrigins = new Set([
  ...defaultOrigins,
  ...(process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
]);

app.use(cors({
  origin(origin, callback) {
    // Allow command-line tools and server-to-server health checks.
    if (!origin || allowedOrigins.has(origin)) return callback(null, true);
    return callback(new Error("Origin is not allowed by CORS."));
  },
  methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type"],
  credentials: true
}));
app.use(express.json({ limit: "20kb" }));

// Account, donor availability, request tracking and admin APIs.
app.use("/api/auth", authModule.router);

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Cache-Control", "no-store");
  next();
});

// Lightweight per-process rate limiter. For a multi-instance deployment,
// move this to a shared store such as Redis.
const rateBuckets = new Map();
function rateLimit({ windowMs, max, keyPrefix }) {
  return (req, res, next) => {
    const now = Date.now();
    const key = `${keyPrefix}:${req.ip || req.socket.remoteAddress || "unknown"}`;
    let bucket = rateBuckets.get(key);

    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs };
    }

    bucket.count += 1;
    rateBuckets.set(key, bucket);

    // Opportunistically remove expired entries.
    if (rateBuckets.size > 5000) {
      for (const [storedKey, value] of rateBuckets) {
        if (now >= value.resetAt) rateBuckets.delete(storedKey);
      }
    }

    res.setHeader("RateLimit-Limit", String(max));
    res.setHeader("RateLimit-Remaining", String(Math.max(0, max - bucket.count)));
    if (bucket.count > max) {
      res.setHeader("Retry-After", String(Math.ceil((bucket.resetAt - now) / 1000)));
      return res.status(429).json({
        success: false,
        error: "Too many requests. Please wait and try again."
      });
    }

    next();
  };
}

function cleanText(value, maxLength = 200) {
  return String(value == null ? "" : value).trim().slice(0, maxLength);
}
function normalize(value) {
  return cleanText(value, 200).toLowerCase().replace(/\s+/g, " ");
}
function cleanPhone(value) {
  let digits = String(value == null ? "" : value).replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  return digits;
}
function validPhone(phone) {
  return /^[6-9]\d{9}$/.test(phone);
}
function validEmail(email) {
  return !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}
function emailConsentIsTrue(value) {
  return value === true || String(value).trim().toLowerCase() === "true";
}
function maskPhone(value) {
  const digits = cleanPhone(value);
  return validPhone(digits) ? `${digits.slice(0, 2)}XXXXX${digits.slice(-3)}` : "";
}
function publicDonor(donor) {
  return {
    name: donor.Name || "",
    age: donor.Age || "",
    bloodGroup: donor.BloodGroup || "",
    state: donor.State || "",
    district: donor.District || "",
    // Never expose a donor's full phone number in a public directory.
    phone: maskPhone(donor.Phone),
    id: String(donor.ID || ""),
    contactEnabled: emailConsentIsTrue(donor.ContactConsent) && Boolean(String(donor.Email || "").trim())
  };
}

function sheetsConfigured() {
  return Boolean(
    SPREADSHEET_ID &&
    (process.env.GOOGLE_SERVICE_ACCOUNT_JSON || process.env.GOOGLE_APPLICATION_CREDENTIALS)
  );
}
let sheetsClientPromise;
async function getSheetsClient() {
  if (!SPREADSHEET_ID) {
    throw new Error("SPREADSHEET_ID is not configured.");
  }

  if (!sheetsConfigured()) {
    throw new Error(
      "Google Sheets credentials are missing. Configure GOOGLE_SERVICE_ACCOUNT_JSON or GOOGLE_APPLICATION_CREDENTIALS."
    );
  }

  if (!sheetsClientPromise) {
    let authOptions;
    if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
      let credentials;
      try {
        credentials = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
      } catch {
        throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON.");
      }
      authOptions = {
        credentials,
        scopes: ["https://www.googleapis.com/auth/spreadsheets"]
      };
    } else {
      authOptions = {
        keyFile: process.env.GOOGLE_APPLICATION_CREDENTIALS,
        scopes: ["https://www.googleapis.com/auth/spreadsheets"]
      };
    }

    const auth = new google.auth.GoogleAuth(authOptions);
    sheetsClientPromise = auth.getClient().then((authClient) =>
      google.sheets({ version: "v4", auth: authClient })
    ).catch((error) => {
      sheetsClientPromise = null;
      throw error;
    });
  }

  return sheetsClientPromise;
}

async function getRows(sheets, sheetName) {
  const result = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${sheetName}'!A:Z`
  });
  const values = result.data.values || [];
  if (values.length < 2) return [];

  const headers = values[0].map((header) => String(header).trim());
  return values.slice(1).filter((row) => row.some((cell) => cell !== "")).map((row) => {
    const record = {};
    headers.forEach((header, index) => {
      if (header) record[header] = row[index] == null ? "" : row[index];
    });
    return record;
  });
}

async function appendByHeaders(sheets, sheetName, record) {
  const headerResult = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${sheetName}'!1:1`
  });
  const headers = (headerResult.data.values || [])[0];
  if (!headers || headers.length === 0) {
    throw new Error(`Headers are missing in the ${sheetName} sheet.`);
  }

  const row = headers.map((header) => {
    const key = String(header).trim();
    return Object.prototype.hasOwnProperty.call(record, key) ? record[key] : "";
  });

  await sheets.spreadsheets.values.append({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${sheetName}'!A:Z`,
    valueInputOption: "RAW",
    insertDataOption: "INSERT_ROWS",
    requestBody: { values: [row] }
  });
}

async function ensureNotificationsSheet(sheets) {
  const metadata = await sheets.spreadsheets.get({
    spreadsheetId: SPREADSHEET_ID,
    fields: "sheets.properties.title"
  });
  const exists = (metadata.data.sheets || []).some(
    (sheet) => sheet.properties && sheet.properties.title === NOTIFICATIONS_SHEET
  );

  if (!exists) {
    try {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: {
          requests: [{ addSheet: { properties: { title: NOTIFICATIONS_SHEET } } }]
        }
      });
    } catch (error) {
      // Another request may have created it concurrently. Verify before failing.
      const check = await sheets.spreadsheets.get({
        spreadsheetId: SPREADSHEET_ID,
        fields: "sheets.properties.title"
      });
      const created = (check.data.sheets || []).some(
        (sheet) => sheet.properties && sheet.properties.title === NOTIFICATIONS_SHEET
      );
      if (!created) throw error;
    }
  }

  const headerCheck = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${NOTIFICATIONS_SHEET}'!A1:G1`
  });
  const headers = headerCheck.data.values && headerCheck.data.values[0];
  if (!headers || headers.filter(Boolean).length === 0) {
    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${NOTIFICATIONS_SHEET}'!A1:G1`,
      valueInputOption: "RAW",
      requestBody: {
        values: [["ID", "BloodGroup", "Location", "State", "District", "Message", "CreatedAt"]]
      }
    });
  }
}

let mailTransporter;
function getMailTransporter() {
  const user = process.env.GMAIL_USER;
  const password = String(process.env.GMAIL_APP_PASSWORD || "").replace(/\s/g, "");
  if (!user || !password) return null;

  if (!mailTransporter) {
    mailTransporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user, pass: password },
      connectionTimeout: 15000,
      greetingTimeout: 10000,
      socketTimeout: 20000
    });
  }
  return mailTransporter;
}

async function sendEmailSafely({ to, subject, text }) {
  if (!to) return { sent: false, reason: "missing_recipient" };
  const transporter = getMailTransporter();
  if (!transporter) {
    console.error("[EMAIL NOT SENT] Configure GMAIL_USER and GMAIL_APP_PASSWORD.");
    return { sent: false, reason: "email_not_configured" };
  }

  try {
    const info = await transporter.sendMail({
      from: `"${cleanText(process.env.GMAIL_FROM_NAME || "Blood Donor Finder", 80)}" <${process.env.GMAIL_USER}>`,
      to,
      subject,
      text
    });
    console.log("[EMAIL SENT]", { messageId: info.messageId, recipient: maskEmail(to) });
    return { sent: true };
  } catch (error) {
    // Avoid logging SMTP response text, which can contain account details.
    console.error("[EMAIL FAILED]", {
      code: error.code || "SMTP_ERROR",
      responseCode: error.responseCode || null
    });
    return { sent: false, reason: error.code || "smtp_error" };
  }
}
function maskEmail(value) {
  const parts = String(value || "").split("@");
  if (parts.length !== 2) return "***";
  return `${parts[0].slice(0, 1)}***@${parts[1]}`;
}

function locationMatchesDonor(donor, request) {
  const donorState = normalize(donor.State);
  const donorDistrict = normalize(donor.District);
  const requestState = normalize(request.state);
  const requestDistrict = normalize(request.district);
  const requestLocation = normalize(request.location);

  if (requestState && donorState !== requestState) return false;
  if (requestDistrict && donorDistrict !== requestDistrict) return false;
  if (requestState || requestDistrict) return true;

  return Boolean(
    requestLocation &&
    ((donorDistrict && requestLocation.includes(donorDistrict)) ||
      (donorState && requestLocation.includes(donorState)))
  );
}

function validateDonor(body) {
  const donor = {
    name: cleanText(body.name, 80),
    age: Number(body.age),
    bloodGroup: cleanText(body.bloodGroup, 3).toUpperCase(),
    state: cleanText(body.state, 100),
    district: cleanText(body.district, 100),
    phone: cleanPhone(body.phone),
    email: cleanText(body.email, 254).toLowerCase(),
    emailConsent: emailConsentIsTrue(body.emailConsent),
    contactConsent: emailConsentIsTrue(body.contactConsent)
  };

  if (
    donor.name.length < 2 ||
    !Number.isInteger(donor.age) || donor.age < 18 || donor.age > 65 ||
    !BLOOD_GROUPS.has(donor.bloodGroup) ||
    !donor.state || !donor.district ||
    !validPhone(donor.phone) ||
    !validEmail(donor.email) ||
    (donor.emailConsent && !donor.email)
  ) return null;

  return donor;
}

app.get("/", (req, res) => {
  res.json({ success: true, message: "Blood Donor Finder API is running." });
});

app.get("/api/health", (req, res) => {
  const ready = sheetsConfigured();
  res.status(ready ? 200 : 503).json({
    success: ready,
    status: ready ? "configured" : "configuration_required",
    services: {
      googleSheets: ready,
      gmail: Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD)
    }
  });
});

app.get("/api/donors", async (req, res) => {
  try {
    const sheets = await getSheetsClient();
    const donors = await getRows(sheets, DONORS_SHEET);
    let accountDonors = [];
    if (authModule.pool) {
      const result = await authModule.pool.query("SELECT id,name,age,blood_group,state,district,phone,availability FROM users WHERE role='donor' AND is_active=TRUE AND (account_deactivated_until IS NULL OR account_deactivated_until <= NOW()) AND availability='available' AND contact_consent=TRUE ORDER BY created_at DESC LIMIT 200");
      accountDonors = result.rows.map(d => ({ id:String(d.id), name:d.name, age:d.age, bloodGroup:d.blood_group, state:d.state, district:d.district, phone:d.phone ? `${d.phone.slice(0,2)}XXXXX${d.phone.slice(-3)}` : "", availability:d.availability, source:"account" }));
    }
    res.json({ success: true, donors: [...donors.map(publicDonor), ...accountDonors] });
  } catch (error) {
    console.error("Get donors error:", error.message);
    res.status(503).json({ success: false, error: "Unable to retrieve donors. Please try again later." });
  }
});

app.get("/api/donors/search", async (req, res) => {
  try {
    const bloodGroup = normalize(req.query.bloodGroup);
    const state = normalize(req.query.state);
    const district = normalize(req.query.district);
    const sheets = await getSheetsClient();
    const donors = await getRows(sheets, DONORS_SHEET);
    const matches = donors.filter((donor) =>
      (!bloodGroup || normalize(donor.BloodGroup) === bloodGroup) &&
      (!state || normalize(donor.State) === state) &&
      (!district || normalize(donor.District) === district)
    ).map(publicDonor);
    let accountDonors = [];
    if (authModule.pool) {
      const result = await authModule.pool.query(`SELECT id,name,age,blood_group,state,district,phone,availability FROM users WHERE role='donor' AND is_active=TRUE AND (account_deactivated_until IS NULL OR account_deactivated_until <= NOW()) AND availability='available' AND contact_consent=TRUE AND ($1='' OR LOWER(blood_group)=LOWER($1)) AND ($2='' OR LOWER(state)=LOWER($2)) AND ($3='' OR LOWER(district)=LOWER($3)) ORDER BY created_at DESC LIMIT 200`,[bloodGroup,state,district]);
      accountDonors = result.rows.map(d => ({ id:String(d.id), name:d.name, age:d.age, bloodGroup:d.blood_group, state:d.state, district:d.district, phone:d.phone ? `${d.phone.slice(0,2)}XXXXX${d.phone.slice(-3)}` : "", availability:d.availability, source:"account" }));
    }
    const combined = [...matches, ...accountDonors];
    res.json({ success: true, count: combined.length, donors: combined });
  } catch (error) {
    console.error("Search donors error:", error.message);
    res.status(503).json({ success: false, error: "Unable to search donors. Please try again later." });
  }
});

app.post("/api/donors", rateLimit({ windowMs: 60 * 60 * 1000, max: 5, keyPrefix: "register" }), async (req, res) => {
  const donor = validateDonor(req.body || {});
  if (!donor) {
    return res.status(400).json({ success: false, error: "Please provide valid donor details. Donors must be 18–65 years old." });
  }

  try {
    const sheets = await getSheetsClient();
    const donors = await getRows(sheets, DONORS_SHEET);
    const duplicate = donors.some((entry) => cleanPhone(entry.Phone) === donor.phone);
    if (duplicate) {
      return res.status(409).json({ success: false, error: "This phone number is already registered." });
    }

    await appendByHeaders(sheets, DONORS_SHEET, {
      ID: crypto.randomUUID(),
      Name: donor.name,
      Age: donor.age,
      BloodGroup: donor.bloodGroup,
      State: donor.state,
      District: donor.district,
      Phone: donor.phone,
      RegisteredAt: new Date().toISOString(),
      Email: donor.email,
      EmailConsent: donor.emailConsent,
      ContactConsent: donor.contactConsent
    });

    let welcomeEmailSent = false;
    if (donor.email) {
      const result = await sendEmailSafely({
        to: donor.email,
        subject: "Blood Donor Finder — Registration received",
        text: [
          `Hello ${donor.name},`,
          "",
          "Your donor registration has been received successfully.",
          "Thank you for being willing to help people who may need blood.",
          "",
          "This platform does not determine medical eligibility. Please follow screening and advice from a qualified healthcare professional.",
          "",
          "— Blood Donor Finder Team"
        ].join("\n")
      });
      welcomeEmailSent = result.sent;
    }

    return res.status(201).json({
      success: true,
      message: "Donor registered successfully.",
      welcomeEmailSent
    });
  } catch (error) {
    console.error("Register donor error:", error.message);
    return res.status(503).json({ success: false, error: "Unable to register donor. Check the backend configuration and try again." });
  }
});

async function ensureContactRequestsSheet(sheets) {
  const metadata = await sheets.spreadsheets.get({
    spreadsheetId: SPREADSHEET_ID,
    fields: "sheets.properties.title"
  });
  const exists = (metadata.data.sheets || []).some(
    (sheet) => sheet.properties && sheet.properties.title === CONTACT_REQUESTS_SHEET
  );
  if (!exists) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: { requests: [{ addSheet: { properties: { title: CONTACT_REQUESTS_SHEET } } }] }
    });
  }
  const check = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${CONTACT_REQUESTS_SHEET}'!A1:H1`
  });
  if (!(check.data.values || [])[0]?.some(Boolean)) {
    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${CONTACT_REQUESTS_SHEET}'!A1:H1`,
      valueInputOption: "RAW",
      requestBody: { values: [["ID", "DonorID", "RequesterName", "RequesterPhone", "RequesterEmail", "Message", "Status", "CreatedAt"]] }
    });
  }
}

app.post("/api/contact-requests", rateLimit({ windowMs: 60 * 60 * 1000, max: 5, keyPrefix: "contact-request" }), async (req, res) => {
  const body = req.body || {};
  const request = {
    donorId: cleanText(body.donorId, 80),
    requesterName: cleanText(body.name, 80),
    requesterPhone: cleanPhone(body.phone),
    requesterEmail: cleanText(body.email, 254).toLowerCase(),
    message: cleanText(body.message, 1000)
  };
  if (!request.donorId || request.requesterName.length < 2 || !validPhone(request.requesterPhone) || !validEmail(request.requesterEmail) || !request.requesterEmail) {
    return res.status(400).json({ success: false, error: "Enter your name, valid phone number, email and select a donor." });
  }
  try {
    const sheets = await getSheetsClient();
    const donors = await getRows(sheets, DONORS_SHEET);
    const donor = donors.find((item) => String(item.ID || "") === request.donorId);
    if (!donor) return res.status(404).json({ success: false, error: "Donor record not found." });
    if (!emailConsentIsTrue(donor.ContactConsent)) {
      return res.status(403).json({ success: false, error: "This donor has not enabled contact requests." });
    }
    const donorEmail = String(donor.Email || "").trim();
    if (!donorEmail || !validEmail(donorEmail)) {
      return res.status(409).json({ success: false, error: "This donor has no valid email address for contact requests." });
    }
    await ensureContactRequestsSheet(sheets);
    const requestId = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    await appendByHeaders(sheets, CONTACT_REQUESTS_SHEET, {
      ID: requestId,
      DonorID: request.donorId,
      RequesterName: request.requesterName,
      RequesterPhone: request.requesterPhone,
      RequesterEmail: request.requesterEmail,
      Message: request.message,
      Status: "Sent",
      CreatedAt: createdAt
    });
    const mail = await sendEmailSafely({
      to: donorEmail,
      subject: "Blood Donor Finder — someone requested to contact you",
      text: [
        `Hello ${cleanText(donor.Name || "Donor", 80)},`, "",
        "Someone found your donor listing and requested to contact you.", "",
        `Requester: ${request.requesterName}`,
        `Phone: ${request.requesterPhone}`,
        `Email: ${request.requesterEmail}`,
        request.message ? `Message: ${request.message}` : "",
        "",
        "You can decide whether to contact them. Your phone number has not been shared publicly.",
        "If you no longer want contact requests, update your contact-request consent on the website."
      ].filter(Boolean).join("\n")
    });
    if (!mail.sent) {
      return res.status(502).json({ success: false, saved: true, error: "Request was saved, but the donor notification email could not be sent." });
    }
    return res.status(201).json({ success: true, message: "Contact request sent to the donor." });
  } catch (error) {
    console.error("Contact request error:", error.message);
    return res.status(503).json({ success: false, error: "Unable to send the contact request. Please try again later." });
  }
});

app.post("/api/donors/withdraw-consent", rateLimit({ windowMs: 60 * 60 * 1000, max: 5, keyPrefix: "withdraw" }), async (req, res) => {
  const phone = cleanPhone((req.body || {}).phone);
  if (!validPhone(phone)) {
    return res.status(400).json({ success: false, error: "Please enter a valid 10-digit registered phone number." });
  }

  try {
    const sheets = await getSheetsClient();
    const result = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${DONORS_SHEET}'!A:Z`
    });
    const rows = result.data.values || [];
    if (rows.length < 2) {
      return res.status(404).json({ success: false, error: "No registered donor found with this phone number." });
    }

    const headers = rows[0].map((header) => String(header).trim());
    const phoneIndex = headers.indexOf("Phone");
    const consentIndex = headers.indexOf("EmailConsent");
    if (phoneIndex < 0 || consentIndex < 0) {
      throw new Error("Donors sheet requires Phone and EmailConsent columns.");
    }

    const matchedIndexes = [];
    rows.slice(1).forEach((row, index) => {
      if (cleanPhone(row[phoneIndex]) === phone) matchedIndexes.push(index + 2);
    });
    if (!matchedIndexes.length) {
      return res.status(404).json({ success: false, error: "No registered donor found with this phone number." });
    }

    const columnToLetter = (index) => {
      let value = index + 1;
      let letter = "";
      while (value > 0) {
        const remainder = (value - 1) % 26;
        letter = String.fromCharCode(65 + remainder) + letter;
        value = Math.floor((value - 1) / 26);
      }
      return letter;
    };
    const data = matchedIndexes.map((rowNumber) => ({
      range: `'${DONORS_SHEET}'!${columnToLetter(consentIndex)}${rowNumber}`,
      values: [[false]]
    }));
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: { valueInputOption: "RAW", data }
    });

    return res.json({ success: true, message: "Email alert consent has been withdrawn successfully." });
  } catch (error) {
    console.error("Withdraw consent error:", error.message);
    return res.status(503).json({ success: false, error: "Unable to update consent right now. Please try again." });
  }
});

app.post("/api/emergency-requests", rateLimit({ windowMs: 60 * 60 * 1000, max: 5, keyPrefix: "emergency" }), async (req, res) => {
  const body = req.body || {};
  const request = {
    patientName: cleanText(body.patientName, 80),
    bloodGroup: cleanText(body.bloodGroup, 3).toUpperCase(),
    location: cleanText(body.location, 200),
    state: cleanText(body.state, 100),
    district: cleanText(body.district, 100),
    phone: cleanPhone(body.phone),
    message: cleanText(body.message, 1000)
  };

  if (
    request.patientName.length < 2 ||
    !BLOOD_GROUPS.has(request.bloodGroup) ||
    !request.location ||
    !validPhone(request.phone)
  ) {
    return res.status(400).json({ success: false, error: "Please provide valid emergency request details." });
  }

  try {
    const sheets = await getSheetsClient();
    const requestId = crypto.randomUUID();
    const requestedAt = new Date().toISOString();

    await appendByHeaders(sheets, EMERGENCY_SHEET, {
      ID: requestId,
      PatientName: request.patientName,
      BloodGroup: request.bloodGroup,
      Location: request.location,
      State: request.state,
      District: request.district,
      Phone: request.phone,
      Message: request.message,
      RequestedAt: requestedAt
    });

    // The request is saved before secondary notification work. A notification
    // or email failure must not cause the user to resubmit and create duplicates.
    try {
      await ensureNotificationsSheet(sheets);
      await appendByHeaders(sheets, NOTIFICATIONS_SHEET, {
        ID: requestId,
        BloodGroup: request.bloodGroup,
        Location: request.location,
        State: request.state,
        District: request.district,
        Message: request.message,
        CreatedAt: requestedAt
      });
    } catch (notificationError) {
      console.error("Notification feed write failed:", notificationError.message);
    }

    const donors = await getRows(sheets, DONORS_SHEET);
    const matchingDonors = donors.filter((donor) =>
      String(donor.Email || "").trim() &&
      emailConsentIsTrue(donor.EmailConsent) &&
      normalize(donor.BloodGroup) === normalize(request.bloodGroup) &&
      locationMatchesDonor(donor, request)
    );

    const uniqueDonors = [];
    const seenEmails = new Set();
    for (const donor of matchingDonors) {
      const email = String(donor.Email).trim().toLowerCase();
      if (!seenEmails.has(email)) {
        seenEmails.add(email);
        uniqueDonors.push({ ...donor, Email: email });
      }
    }

    let alertsSent = 0;
    let alertsFailed = 0;
    for (const donor of uniqueDonors) {
      const result = await sendEmailSafely({
        to: donor.Email,
        subject: `Emergency blood request: ${request.bloodGroup}`,
        text: [
          `Hello ${donor.Name || "Donor"},`,
          "",
          "A new emergency request matches your registered blood group and location.",
          `Blood group needed: ${request.bloodGroup}`,
          `Location: ${request.location}`,
          request.district ? `District: ${request.district}` : "",
          request.state ? `State: ${request.state}` : "",
          `Contact number: ${request.phone}`,
          request.message ? `Additional details: ${request.message}` : "",
          "",
          "Please contact the requester only if you are willing and available.",
          "Medical eligibility and compatibility must be confirmed by qualified healthcare professionals.",
          "",
          "You received this email because you consented to emergency donor alerts. Use the website's consent withdrawal option to stop future alerts."
        ].filter(Boolean).join("\n")
      });
      if (result.sent) alertsSent += 1;
      else alertsFailed += 1;
    }

    console.log("[EMERGENCY ALERT SUMMARY]", {
      requestId,
      matchingDonors: uniqueDonors.length,
      alertsSent,
      alertsFailed
    });

    return res.status(201).json({
      success: true,
      message: "Emergency request submitted successfully.",
      matchingDonors: uniqueDonors.length,
      alertsSent,
      alertsFailed
    });
  } catch (error) {
    console.error("Emergency request error:", error.message);
    return res.status(503).json({ success: false, error: "Unable to submit the emergency request. Please try again later." });
  }
});

app.get("/api/notifications", async (req, res) => {
  try {
    const sheets = await getSheetsClient();
    const notifications = await getRows(sheets, NOTIFICATIONS_SHEET).catch(() => []);
    const requests = await getRows(sheets, EMERGENCY_SHEET).catch(() => []);
    const requestById = new Map(requests.map((item) => [String(item.ID || ""), item]));

    const result = notifications.slice(-MAX_NOTIFICATION_ITEMS).reverse().map((item) => {
      const request = requestById.get(String(item.ID || "")) || {};
      return {
        id: String(item.ID || ""),
        bloodGroup: String(item.BloodGroup || ""),
        location: String(item.Location || ""),
        district: String(item.District || ""),
        state: String(item.State || ""),
        message: String(item.Message || ""),
        contact: maskPhone(request.Phone),
        createdAt: item.CreatedAt || item.RequestedAt || ""
      };
    });
    res.json({ success: true, notifications: result });
  } catch (error) {
    console.error("Get notifications error:", error.message);
    res.status(503).json({ success: false, error: "Unable to load recent requests." });
  }
});

app.post("/api/test-email", rateLimit({ windowMs: 15 * 60 * 1000, max: 3, keyPrefix: "email-test" }), async (req, res) => {
  const recipient = process.env.GMAIL_USER;
  if (!recipient || !process.env.GMAIL_APP_PASSWORD) {
    return res.status(503).json({
      success: false,
      error: "Gmail is not configured. Add GMAIL_USER and GMAIL_APP_PASSWORD to the backend environment."
    });
  }

  const result = await sendEmailSafely({
    to: recipient,
    subject: "Blood Donor Finder — Gmail SMTP test",
    text: "Success! Your Blood Donor Finder backend sent this test email using Gmail SMTP and Nodemailer."
  });

  if (!result.sent) {
    return res.status(502).json({
      success: false,
      error: "Gmail could not send the test email. Check the backend logs and verify your Gmail App Password."
    });
  }

  return res.json({ success: true, message: "Gmail SMTP accepted the test email." });
});

app.use((error, req, res, next) => {
  if (error && error.type === "entity.parse.failed") {
    return res.status(400).json({ success: false, error: "Request body must contain valid JSON." });
  }
  if (error && /CORS/.test(error.message || "")) {
    return res.status(403).json({ success: false, error: "This website origin is not allowed." });
  }
  console.error("Unhandled request error:", error && error.message);
  return res.status(500).json({ success: false, error: "Unexpected server error." });
});

app.listen(PORT, () => {
  console.log(`Blood Donor Finder API listening on port ${PORT}`);
  console.log("Google Sheets configured:", sheetsConfigured());
  console.log("Gmail configured:", Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD));
});
