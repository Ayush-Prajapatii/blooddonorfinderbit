const nodemailer = require("nodemailer");

const BREVO_ENDPOINT = "https://api.brevo.com/v3/smtp/email";
const EMAIL_TIMEOUT_MS = 15000;

let cachedSmtpKey = "";
let smtpTransporter = null;

function sanitizeHeaderText(value, maxLength = 80) {
  return String(value || "")
    .replace(/[\r\n\t\u0000-\u001f\u007f]+/g, " ")
    .trim()
    .slice(0, maxLength);
}

/**
 * Returns the configured sender email address for outbound messages.
 */
function getSenderEmail() {
  return String(process.env.BREVO_SENDER_EMAIL || process.env.GMAIL_USER || "").trim();
}

/**
 * Returns true when Brevo HTTPS API credentials and a sender email are configured.
 */
function hasBrevoConfig() {
  return Boolean(String(process.env.BREVO_API_KEY || "").trim() && getSenderEmail());
}

/**
 * Returns true when Gmail SMTP credentials are configured.
 */
function hasGmailSmtpConfig() {
  const user = String(process.env.GMAIL_USER || "").trim();
  const pass = String(process.env.GMAIL_APP_PASSWORD || "").replace(/\s/g, "");
  return Boolean(user && pass);
}

/**
 * Returns true when at least one email transport (Brevo HTTPS or Gmail SMTP) is configured.
 */
function isEmailConfigured() {
  return hasBrevoConfig() || hasGmailSmtpConfig();
}

function getGmailTransporter() {
  const user = String(process.env.GMAIL_USER || "").trim();
  const pass = String(process.env.GMAIL_APP_PASSWORD || "").replace(/\s/g, "");
  if (!user || !pass) return null;

  const key = `${user}:${pass}`;
  if (!smtpTransporter || cachedSmtpKey !== key) {
    cachedSmtpKey = key;
    smtpTransporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user, pass },
      connectionTimeout: 15000,
      greetingTimeout: 10000,
      socketTimeout: 20000
    });
  }

  return smtpTransporter;
}

async function sendViaBrevo({ to, subject, text, html, senderName, senderEmail }) {
  const apiKey = String(process.env.BREVO_API_KEY || "").trim();
  const payload = {
    sender: { name: senderName, email: senderEmail },
    to: [{ email: to }],
    subject
  };

  if (text) payload.textContent = text;
  if (html) payload.htmlContent = html;

  const response = await fetch(BREVO_ENDPOINT, {
    method: "POST",
    headers: {
      accept: "application/json",
      "api-key": apiKey,
      "content-type": "application/json"
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS)
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.message || `Brevo API request failed (${response.status}).`);
    error.code = "BREVO_API_ERROR";
    error.responseCode = response.status;
    throw error;
  }

  return {
    provider: "brevo",
    messageId: data.messageId || null
  };
}

/**
 * Sends an email over Brevo's HTTPS API when BREVO_API_KEY is configured,
 * falling back to Gmail SMTP via Nodemailer when only Gmail credentials exist.
 */
async function sendEmail({ to, subject, text, html, fromName }) {
  const recipient = String(to || "").trim();
  if (!recipient) {
    const error = new Error("Recipient email is required.");
    error.code = "MISSING_RECIPIENT";
    throw error;
  }

  const senderEmail = getSenderEmail();
  const senderName = sanitizeHeaderText(
    fromName || process.env.EMAIL_FROM_NAME || process.env.GMAIL_FROM_NAME || "Blood Donor Finder",
    80
  ) || "Blood Donor Finder";

  if (hasBrevoConfig()) {
    return sendViaBrevo({ to: recipient, subject, text, html, senderName, senderEmail });
  }

  const transporter = getGmailTransporter();
  if (!transporter) {
    const error = new Error("Email service is not configured.");
    error.code = "EMAIL_NOT_CONFIGURED";
    throw error;
  }

  const info = await transporter.sendMail({
    from: `"${senderName}" <${senderEmail}>`,
    to: recipient,
    subject,
    text,
    html
  });

  return {
    provider: "gmail",
    messageId: info && info.messageId ? info.messageId : null
  };
}

module.exports = {
  getSenderEmail,
  hasBrevoConfig,
  hasGmailSmtpConfig,
  isEmailConfigured,
  sendEmail
};
