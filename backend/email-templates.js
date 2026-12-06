const THEME = {
  primary: "#9e193c",
  primaryHover: "#7d112e",
  bg: "#f8fafc",
  surface: "#ffffff",
  subtleSurface: "#f1f5f9",
  text: "#0f172a",
  bodyText: "#334155",
  muted: "#475569",
  softAccent: "#fff1f4",
  softAccentBorder: "#fecdd3",
  border: "#e2e8f0",
  danger: "#c81e1e",
  dangerBg: "#fef2f2",
  dangerBorder: "#fecaca",
  success: "#15803d",
  successBg: "#ecfdf5",
  successBorder: "#bbf7d0",
  warning: "#b45309",
  warningBg: "#fffbeb",
  warningBorder: "#fde68a",
  info: "#1d4ed8",
  infoBg: "#eff6ff",
  infoBorder: "#bfdbfe"
};

const FONT_SANS =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const FONT_MONO =
  'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

const TONE_MAP = {
  brand: {
    bg: THEME.softAccent,
    border: THEME.softAccentBorder,
    text: THEME.primary
  },
  urgent: {
    bg: THEME.dangerBg,
    border: THEME.dangerBorder,
    text: THEME.danger
  },
  success: {
    bg: THEME.successBg,
    border: THEME.successBorder,
    text: THEME.success
  },
  warning: {
    bg: THEME.warningBg,
    border: THEME.warningBorder,
    text: THEME.warning
  },
  info: {
    bg: THEME.infoBg,
    border: THEME.infoBorder,
    text: THEME.info
  }
};

/**
 * Escapes HTML special characters for safe rendering across email clients.
 */
function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Normalizes multi-line text into safe HTML paragraphs/line breaks.
 */
function escapeHtmlWithBreaks(value) {
  return escapeHtml(value).replace(/\r?\n/g, "<br>");
}

/**
 * Validates and returns an HTTP(S) URL or null if missing/unsafe.
 */
function safeHttpUrl(url) {
  const raw = String(url || "").trim();
  if (!/^https?:\/\/[^\s"'<>]+$/i.test(raw)) return null;
  return raw;
}

/**
 * Resolves the configured frontend base URL without trailing slashes.
 */
function getFrontendBaseUrl() {
  return safeHttpUrl(String(process.env.FRONTEND_URL || "").replace(/\/+$/, ""));
}

/**
 * Builds a frontend page URL only when FRONTEND_URL is configured.
 */
function buildFrontendUrl(path) {
  const base = getFrontendBaseUrl();
  if (!base) return null;
  const cleanPath = String(path || "").replace(/^\/+/, "");
  return cleanPath ? `${base}/${cleanPath}` : base;
}

function renderBadge(label, tone = "brand") {
  if (!label) return "";
  const style = TONE_MAP[tone] || TONE_MAP.brand;
  return `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px 0;">
      <tr>
        <td style="background-color:${style.bg};border:1px solid ${style.border};border-radius:999px;padding:4px 12px;font-family:${FONT_SANS};font-size:12px;font-weight:700;line-height:1.3;color:${style.text};letter-spacing:0.02em;">
          ${escapeHtml(label)}
        </td>
      </tr>
    </table>
  `.trim();
}

function renderOtpCard({ label = "Verification code", otp, expiryText }) {
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0;background-color:${THEME.softAccent};border:1px solid ${THEME.softAccentBorder};border-radius:12px;">
      <tr>
        <td align="center" style="padding:22px 16px;">
          <div style="font-family:${FONT_SANS};font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:${THEME.muted};margin:0 0 8px 0;">
            ${escapeHtml(label)}
          </div>
          <div style="font-family:${FONT_MONO};font-size:32px;font-weight:800;letter-spacing:8px;line-height:1.2;color:${THEME.primary};margin:0;">
            ${escapeHtml(otp)}
          </div>
          ${expiryText ? `
          <div style="font-family:${FONT_SANS};font-size:13px;line-height:1.5;color:${THEME.muted};margin:10px 0 0 0;">
            ${escapeHtml(expiryText)}
          </div>` : ""}
        </td>
      </tr>
    </table>
  `.trim();
}

function renderKeyValueCard(rows, { highlightAccent = false } = {}) {
  const validRows = (rows || []).filter((row) => row && row.value !== undefined && row.value !== null && String(row.value).trim() !== "");
  if (!validRows.length) return "";

  const borderColor = highlightAccent ? THEME.dangerBorder : THEME.border;
  const bgColor = highlightAccent ? THEME.dangerBg : THEME.bg;

  const rowHtml = validRows.map((row, index) => {
    const isLast = index === validRows.length - 1;
    const rowBorder = isLast ? "none" : `1px solid ${borderColor}`;
    const valueColor = row.highlight ? THEME.primary : THEME.text;
    const valueFont = row.mono ? FONT_MONO : FONT_SANS;

    return `
      <tr>
        <td valign="top" style="padding:10px 0;border-bottom:${rowBorder};width:34%;font-family:${FONT_SANS};font-size:13px;font-weight:600;line-height:1.45;color:${THEME.muted};">
          ${escapeHtml(row.label)}
        </td>
        <td valign="top" style="padding:10px 0 10px 12px;border-bottom:${rowBorder};font-family:${valueFont};font-size:14px;font-weight:${row.bold ? "700" : "500"};line-height:1.5;color:${valueColor};word-break:break-word;overflow-wrap:anywhere;">
          ${escapeHtmlWithBreaks(row.value)}
        </td>
      </tr>
    `;
  }).join("");

  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0;background-color:${bgColor};border:1px solid ${borderColor};border-radius:12px;">
      <tr>
        <td style="padding:6px 18px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
            ${rowHtml}
          </table>
        </td>
      </tr>
    </table>
  `.trim();
}

function renderCallout({ tone = "warning", title, text }) {
  const style = TONE_MAP[tone] || TONE_MAP.warning;
  return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0 0 0;background-color:${style.bg};border:1px solid ${style.border};border-radius:10px;">
      <tr>
        <td style="padding:13px 16px;font-family:${FONT_SANS};font-size:13px;line-height:1.55;color:${THEME.bodyText};">
          ${title ? `<strong style="color:${style.text};display:block;margin-bottom:3px;">${escapeHtml(title)}</strong>` : ""}
          <span>${escapeHtmlWithBreaks(text)}</span>
        </td>
      </tr>
    </table>
  `.trim();
}

function renderCtaButton({ label, url, urgent = false }) {
  const href = safeHttpUrl(url);
  if (!href || !label) return "";
  const bgColor = urgent ? THEME.danger : THEME.primary;

  return `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 6px 0;">
      <tr>
        <td align="center" bgcolor="${bgColor}" style="background-color:${bgColor};border-radius:10px;">
          <a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 22px;font-family:${FONT_SANS};font-size:14px;font-weight:700;line-height:1.2;color:#ffffff;text-decoration:none;border-radius:10px;border:1px solid ${bgColor};">
            ${escapeHtml(label)}
          </a>
        </td>
      </tr>
    </table>
  `.trim();
}

function renderFallbackLink(url) {
  const href = safeHttpUrl(url);
  if (!href) return "";
  return `
    <p style="margin:12px 0 0 0;font-family:${FONT_SANS};font-size:12px;line-height:1.55;color:${THEME.muted};word-break:break-all;overflow-wrap:anywhere;">
      If the button does not work, copy and paste this link into your browser:<br>
      <a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" style="color:${THEME.primaryHover};text-decoration:underline;">${escapeHtml(href)}</a>
    </p>
  `.trim();
}

function renderLayout({
  preheader,
  topAccentColor = THEME.primary,
  badge,
  badgeTone = "brand",
  title,
  greeting,
  intro,
  bodyHtml = "",
  footerNote
}) {
  const homeUrl = buildFrontendUrl("");
  const brandHtml = `
    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
      <tr>
        <td align="center" valign="middle" width="34" height="34" bgcolor="${THEME.primary}" style="width:34px;height:34px;background-color:${THEME.primary};border-radius:9px;font-family:${FONT_SANS};font-size:20px;font-weight:800;line-height:34px;color:#ffffff;text-align:center;">
          +
        </td>
        <td valign="middle" style="padding-left:10px;font-family:${FONT_SANS};font-size:17px;font-weight:800;letter-spacing:-0.02em;color:${THEME.text};line-height:1.2;">
          Blood Donor <span style="color:${THEME.primary};">Finder</span>
        </td>
      </tr>
    </table>
  `.trim();

  const headerBrand = homeUrl
    ? `<a href="${escapeHtml(homeUrl)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;color:${THEME.text};">${brandHtml}</a>`
    : brandHtml;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${escapeHtml(title)}</title>
  <style>
    @media only screen and (max-width: 600px) {
      .bdf-outer { padding: 16px 10px !important; }
      .bdf-pad { padding-left: 20px !important; padding-right: 20px !important; }
      .bdf-h1 { font-size: 21px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:${THEME.bg};color:${THEME.text};font-family:${FONT_SANS};-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;">
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${THEME.bg};">
    ${escapeHtml(preheader || title)}
  </div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${THEME.bg}" style="background-color:${THEME.bg};width:100%;">
    <tr>
      <td align="center" class="bdf-outer" style="padding:28px 16px;">
        <!--[if mso]>
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" align="center">
        <tr><td>
        <![endif]-->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;background-color:${THEME.surface};border:1px solid ${THEME.border};border-radius:16px;overflow:hidden;">
          <tr>
            <td height="4" bgcolor="${topAccentColor}" style="height:4px;line-height:4px;font-size:1px;background-color:${topAccentColor};">&nbsp;</td>
          </tr>
          <tr>
            <td class="bdf-pad" style="padding:20px 28px;border-bottom:1px solid ${THEME.border};background-color:${THEME.surface};">
              ${headerBrand}
            </td>
          </tr>
          <tr>
            <td class="bdf-pad" style="padding:28px 28px 24px 28px;">
              ${renderBadge(badge, badgeTone)}
              <h1 class="bdf-h1" style="margin:0 0 12px 0;font-family:${FONT_SANS};font-size:23px;font-weight:800;line-height:1.25;letter-spacing:-0.02em;color:${THEME.text};">
                ${escapeHtml(title)}
              </h1>
              ${greeting ? `<p style="margin:0 0 10px 0;font-family:${FONT_SANS};font-size:15px;font-weight:600;line-height:1.55;color:${THEME.text};">${escapeHtml(greeting)}</p>` : ""}
              ${intro ? `<p style="margin:0 0 8px 0;font-family:${FONT_SANS};font-size:15px;line-height:1.6;color:${THEME.bodyText};">${escapeHtmlWithBreaks(intro)}</p>` : ""}
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td class="bdf-pad" bgcolor="${THEME.subtleSurface}" style="padding:18px 28px;background-color:${THEME.subtleSurface};border-top:1px solid ${THEME.border};font-family:${FONT_SANS};font-size:12px;line-height:1.6;color:${THEME.muted};">
              <strong style="color:${THEME.text};">Blood Donor Finder</strong> &bull; Community Blood Coordination<br>
              ${escapeHtml(footerNote || "This automated message was sent by Blood Donor Finder.")}
            </td>
          </tr>
        </table>
        <!--[if mso]>
        </td></tr>
        </table>
        <![endif]-->
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * 1. Account Email Verification OTP (Registration & Resend OTP)
 */
function buildVerificationOtpEmail({ name, otp, expiresMinutes = 5 }) {
  const safeName = String(name || "there").trim() || "there";
  const subject = "Verify your Blood Donor Finder account";
  const verifyUrl = buildFrontendUrl("register-account.html");

  const text = [
    `Hello ${safeName},`,
    "",
    `Your Blood Donor Finder verification code is: ${otp}`,
    "",
    `This code expires in ${expiresMinutes} minutes.`,
    "If the code expires, return to the verification page and request a new code.",
    "",
    "Security notice: Never share this code with anyone. If you did not create this account, you can safely ignore this email.",
    "",
    "— Blood Donor Finder"
  ].join("\n");

  const html = renderLayout({
    preheader: `Your verification code is ${otp} (expires in ${expiresMinutes} minutes).`,
    badge: "Account Verification",
    badgeTone: "brand",
    title: "Verify your email address",
    greeting: `Hello ${safeName},`,
    intro: "Enter the 6-digit verification code below to confirm your email and activate your Blood Donor Finder account.",
    bodyHtml: [
      renderOtpCard({
        label: "6-Digit Verification Code",
        otp,
        expiryText: `This code expires in ${expiresMinutes} minutes.`
      }),
      `<p style="margin:0;font-family:${FONT_SANS};font-size:13.5px;line-height:1.6;color:${THEME.muted};">Need a fresh code? Return to the verification screen and choose <strong>Resend code</strong>.</p>`,
      renderCallout({
        tone: "warning",
        title: "Security notice",
        text: "Never share this verification code with anyone. Blood Donor Finder staff will never ask for your code. If you did not register for an account, you can safely ignore this email."
      }),
      verifyUrl ? renderFallbackLink(verifyUrl) : ""
    ].filter(Boolean).join("\n"),
    footerNote: "Sent because this email was entered during Blood Donor Finder account registration."
  });

  return { subject, text, html };
}

/**
 * 2. Password Reset Link Email (Preserves existing 30-minute reset URL flow)
 */
function buildPasswordResetEmail({ resetUrl, expiresMinutes = 30 }) {
  const subject = "Reset your Blood Donor Finder password";
  const safeUrl = safeHttpUrl(resetUrl);

  const text = [
    "Hello,",
    "",
    "We received a request to reset the password for your Blood Donor Finder account.",
    `Open this link within ${expiresMinutes} minutes to set a new password:`,
    "",
    safeUrl || String(resetUrl || ""),
    "",
    `This link expires in ${expiresMinutes} minutes and can only be used once.`,
    "Security notice: If you did not request a password reset, you can ignore this email and your password will remain unchanged.",
    "",
    "— Blood Donor Finder"
  ].join("\n");

  const html = renderLayout({
    preheader: `Use this link within ${expiresMinutes} minutes to reset your Blood Donor Finder password.`,
    badge: "Password Recovery",
    badgeTone: "brand",
    title: "Reset your password",
    greeting: "Hello,",
    intro: `We received a request to reset your Blood Donor Finder account password. Use the button below within ${expiresMinutes} minutes to choose a new password.`,
    bodyHtml: [
      renderCtaButton({ label: "Reset password", url: safeUrl }),
      renderFallbackLink(safeUrl),
      renderCallout({
        tone: "warning",
        title: "Security notice",
        text: `This single-use reset link expires in ${expiresMinutes} minutes. If you did not request a password reset, no action is needed and your account remains protected.`
      })
    ].filter(Boolean).join("\n"),
    footerNote: "Sent in response to a password recovery request on Blood Donor Finder."
  });

  return { subject, text, html };
}

/**
 * 3. Welcome Email (Non-blocking notification after successful email verification)
 */
function buildWelcomeEmail({ name, role, bloodGroup }) {
  const safeName = String(name || "there").trim() || "there";
  const isDonor = String(role || "").toLowerCase() === "donor";
  const dashboardUrl = buildFrontendUrl("dashboard.html") || buildFrontendUrl("login.html");
  const subject = "Welcome to Blood Donor Finder";

  const roleSummary = isDonor
    ? "Your donor account is now verified. You can update your availability status, manage contact consent, and view matching community blood requests from your dashboard."
    : "Your account is now verified. You can search registered donors by blood group and location, submit blood requests, and track activity from your dashboard.";

  const text = [
    `Hello ${safeName},`,
    "",
    "Welcome to Blood Donor Finder! Your email address has been verified successfully.",
    roleSummary,
    ...(bloodGroup ? [`Registered blood group: ${bloodGroup}`] : []),
    ...(dashboardUrl ? ["", `Open your dashboard: ${dashboardUrl}`] : []),
    "",
    "Note: Blood Donor Finder supports coordination only and does not establish medical eligibility to donate.",
    "",
    "— Blood Donor Finder"
  ].join("\n");

  const html = renderLayout({
    preheader: "Your Blood Donor Finder email is verified and your account is ready.",
    badge: "Email Verified",
    badgeTone: "success",
    title: "Welcome to Blood Donor Finder",
    greeting: `Hello ${safeName},`,
    intro: "Your email address has been verified and your account is ready to use.",
    bodyHtml: [
      renderKeyValueCard([
        { label: "Account role", value: isDonor ? "Blood Donor" : "Seeker / Member", bold: true },
        ...(bloodGroup ? [{ label: "Blood group", value: bloodGroup, bold: true, highlight: true, mono: true }] : []),
        { label: "What you can do", value: isDonor ? "Manage donor availability, consent settings, and community request updates." : "Search available donors by blood group & district, and coordinate blood requests." }
      ]),
      `<p style="margin:0;font-family:${FONT_SANS};font-size:14.5px;line-height:1.6;color:${THEME.bodyText};">${escapeHtml(roleSummary)}</p>`,
      renderCtaButton({ label: "Open Your Dashboard", url: dashboardUrl }),
      renderCallout({
        tone: "info",
        title: "Coordination & medical notice",
        text: "Blood Donor Finder helps connect community members and does not determine medical eligibility. Always consult qualified healthcare professionals or licensed blood banks."
      })
    ].filter(Boolean).join("\n"),
    footerNote: "You received this welcome confirmation because your Blood Donor Finder email was verified."
  });

  return { subject, text, html };
}

/**
 * 4. Donor Registration Confirmation (Sheet-backed public donor registration)
 */
function buildDonorRegistrationEmail({ name, bloodGroup, district, state, emailConsent, contactConsent }) {
  const safeName = String(name || "Donor").trim() || "Donor";
  const subject = "Blood Donor Finder — Donor registration received";
  const directoryUrl = buildFrontendUrl("find-donor.html");
  const locationText = [district, state].filter((v) => String(v || "").trim()).join(", ");

  const text = [
    `Hello ${safeName},`,
    "",
    "Your donor registration on Blood Donor Finder has been received successfully.",
    ...(bloodGroup ? [`Blood group: ${bloodGroup}`] : []),
    ...(locationText ? [`Location: ${locationText}`] : []),
    `Emergency email alerts: ${emailConsent ? "Opted in" : "Not opted in"}`,
    `Directory contact requests: ${contactConsent ? "Enabled" : "Not enabled"}`,
    "",
    "Thank you for being willing to help people who may need blood.",
    "This platform does not determine medical eligibility. Please follow screening and advice from a qualified healthcare professional.",
    ...(directoryUrl ? ["", `Visit Blood Donor Finder: ${directoryUrl}`] : []),
    "",
    "— Blood Donor Finder Team"
  ].join("\n");

  const html = renderLayout({
    preheader: `Thank you ${safeName} — your ${bloodGroup || ""} donor registration has been received.`,
    badge: "Donor Registration Confirmed",
    badgeTone: "success",
    title: "Thank you for registering as a donor",
    greeting: `Hello ${safeName},`,
    intro: "Your donor registration has been saved successfully. Thank you for stepping forward to help your community.",
    bodyHtml: [
      renderKeyValueCard([
        { label: "Registered name", value: safeName, bold: true },
        { label: "Blood group", value: bloodGroup, bold: true, highlight: true, mono: true },
        { label: "Location", value: locationText },
        { label: "Emergency alerts", value: emailConsent ? "Opted in for matching alerts" : "Not subscribed" },
        { label: "Contact requests", value: contactConsent ? "Enabled (phone kept private)" : "Disabled" }
      ]),
      renderCtaButton({ label: "Explore Blood Donor Finder", url: directoryUrl }),
      renderCallout({
        tone: "warning",
        title: "Next steps & medical screening",
        text: "Registration does not establish medical eligibility to donate. Always complete health screening with a qualified doctor or licensed blood bank before donating. You can withdraw email consent anytime on the registration page."
      })
    ].filter(Boolean).join("\n"),
    footerNote: "Sent because you provided this email during donor registration on Blood Donor Finder."
  });

  return { subject, text, html };
}

/**
 * 5. Donor Contact Request Email (Sent to consented donor)
 */
function buildContactRequestEmail({ donorName, requesterName, requesterPhone, requesterEmail, message }) {
  const safeDonorName = String(donorName || "Donor").trim() || "Donor";
  const subject = "Blood Donor Finder — Someone requested to contact you";
  const manageUrl = buildFrontendUrl("register.html#withdraw-title");

  const text = [
    `Hello ${safeDonorName},`,
    "",
    "Someone found your donor listing on Blood Donor Finder and requested to contact you.",
    "",
    `Requester: ${requesterName}`,
    `Phone: ${requesterPhone}`,
    `Email: ${requesterEmail}`,
    ...(message ? [`Message: ${message}`] : []),
    "",
    "You can decide whether to contact them. Your phone number has not been shared publicly.",
    "If you no longer want contact requests, update your consent settings on the website.",
    ...(manageUrl ? ["", `Manage consent: ${manageUrl}`] : []),
    "",
    "— Blood Donor Finder"
  ].join("\n");

  const html = renderLayout({
    preheader: `${requesterName} sent a donor contact request via Blood Donor Finder.`,
    badge: "Donor Contact Request",
    badgeTone: "brand",
    title: "Someone requested to contact you",
    greeting: `Hello ${safeDonorName},`,
    intro: "A community member found your donor listing on Blood Donor Finder and asked to reach out to you.",
    bodyHtml: [
      renderKeyValueCard([
        { label: "Requester name", value: requesterName, bold: true },
        { label: "Phone number", value: requesterPhone, bold: true, mono: true },
        { label: "Email address", value: requesterEmail },
        { label: "Message", value: message }
      ]),
      renderCallout({
        tone: "info",
        title: "Your privacy stays protected",
        text: "Your phone number has not been shared publicly. You are completely in control of whether and how you choose to respond."
      }),
      renderCtaButton({ label: "Manage Consent Preferences", url: manageUrl })
    ].filter(Boolean).join("\n"),
    footerNote: "You received this notification because your donor listing has contact requests enabled."
  });

  return { subject, text, html };
}

/**
 * 6. Emergency Blood Request Alert (Sent to matching opted-in donors)
 */
function buildEmergencyAlertEmail({ donorName, bloodGroup, location, district, state, phone, message }) {
  const safeDonorName = String(donorName || "Donor").trim() || "Donor";
  const subject = `Urgent: Emergency blood request for ${bloodGroup}`;
  const requestsUrl = buildFrontendUrl("emergency.html");

  const text = [
    `Hello ${safeDonorName},`,
    "",
    "URGENT: A new emergency blood request matches your registered blood group and location.",
    "",
    `Blood group needed: ${bloodGroup}`,
    `Hospital / Location: ${location}`,
    ...(district ? [`District: ${district}`] : []),
    ...(state ? [`State: ${state}`] : []),
    `Contact number: ${phone}`,
    ...(message ? [`Additional details: ${message}`] : []),
    "",
    "Please contact the requester directly only if you are willing and available to help.",
    "Medical eligibility and compatibility must be confirmed by qualified healthcare professionals.",
    "",
    "You received this email because you consented to emergency donor alerts. Use the website's consent withdrawal option to stop future alerts.",
    ...(requestsUrl ? ["", `View blood request page: ${requestsUrl}`] : [])
  ].join("\n");

  const html = renderLayout({
    preheader: `Urgent ${bloodGroup} blood request near ${location}${district ? `, ${district}` : ""}.`,
    topAccentColor: THEME.danger,
    badge: `Urgent Blood Request • ${bloodGroup}`,
    badgeTone: "urgent",
    title: `Emergency blood request: ${bloodGroup}`,
    greeting: `Hello ${safeDonorName},`,
    intro: "A new urgent request matches your registered blood group and location. Please respond directly only if you are willing and available.",
    bodyHtml: [
      renderKeyValueCard(
        [
          { label: "Blood group needed", value: bloodGroup, bold: true, highlight: true, mono: true },
          { label: "Hospital / Location", value: location, bold: true },
          { label: "District", value: district },
          { label: "State", value: state },
          { label: "Contact number", value: phone, bold: true, mono: true },
          { label: "Additional details", value: message }
        ],
        { highlightAccent: true }
      ),
      renderCtaButton({ label: "View Blood Requests Feed", url: requestsUrl, urgent: true }),
      renderCallout({
        tone: "warning",
        title: "Medical & consent notice",
        text: "Medical eligibility and cross-match compatibility must always be verified by qualified healthcare professionals. You received this alert because you opted into emergency donor emails; you can withdraw consent anytime on the website."
      })
    ].filter(Boolean).join("\n"),
    footerNote: "Urgent coordination alert sent to consented donors matching this blood group and area."
  });

  return { subject, text, html };
}

/**
 * 7. Password Changed Security Notification (Non-blocking notification after successful reset)
 */
function buildPasswordChangedEmail({ name }) {
  const safeName = String(name || "there").trim() || "there";
  const subject = "Your Blood Donor Finder password was changed";
  const loginUrl = buildFrontendUrl("login.html");
  const forgotUrl = buildFrontendUrl("forgot-password.html");
  const timestamp = new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC";

  const text = [
    `Hello ${safeName},`,
    "",
    "This is a confirmation that the password for your Blood Donor Finder account was successfully changed.",
    `Time: ${timestamp}`,
    "",
    "If you made this change, no further action is needed.",
    "Security alert: If you did NOT reset your password, request a password reset immediately and secure your email account.",
    ...(forgotUrl ? [`Reset password: ${forgotUrl}`] : []),
    "",
    "— Blood Donor Finder Security"
  ].join("\n");

  const html = renderLayout({
    preheader: "Security notice: your Blood Donor Finder account password was updated.",
    badge: "Security Alert",
    badgeTone: "success",
    title: "Your password was changed",
    greeting: `Hello ${safeName},`,
    intro: "Your Blood Donor Finder account password was updated successfully.",
    bodyHtml: [
      renderKeyValueCard([
        { label: "Account action", value: "Password updated via recovery link", bold: true },
        { label: "Completed at", value: timestamp, mono: true }
      ]),
      renderCtaButton({ label: "Sign in to Your Account", url: loginUrl }),
      renderCallout({
        tone: "urgent",
        title: "Did you make this change?",
        text: "If you updated your password, no further action is required. If you did not authorize this change, reset your password immediately and review your email account security."
      }),
      forgotUrl ? renderFallbackLink(forgotUrl) : ""
    ].filter(Boolean).join("\n"),
    footerNote: "Automated security notification sent after a completed password reset."
  });

  return { subject, text, html };
}

/**
 * 8. Backend Email Delivery Test
 */
function buildTestEmail({ providerLabel = "Transactional Email" } = {}) {
  const subject = "Blood Donor Finder — Email delivery test";
  const homeUrl = buildFrontendUrl("");

  const text = [
    "Success! Your Blood Donor Finder backend delivered this test email.",
    `Transport mode: ${providerLabel}`,
    "",
    "— Blood Donor Finder"
  ].join("\n");

  const html = renderLayout({
    preheader: "Test email from Blood Donor Finder backend delivered successfully.",
    badge: "System Verification",
    badgeTone: "success",
    title: "Email delivery test passed",
    greeting: "Hello,",
    intro: "Your Blood Donor Finder backend generated and sent this transactional email successfully.",
    bodyHtml: [
      renderKeyValueCard([
        { label: "Service", value: "Blood Donor Finder API", bold: true },
        { label: "Delivery status", value: "Accepted for delivery", bold: true },
        { label: "Transport", value: providerLabel }
      ]),
      renderCtaButton({ label: "Open Blood Donor Finder", url: homeUrl })
    ].filter(Boolean).join("\n"),
    footerNote: "Generated by the /api/test-email verification endpoint."
  });

  return { subject, text, html };
}

module.exports = {
  THEME,
  buildContactRequestEmail,
  buildDonorRegistrationEmail,
  buildEmergencyAlertEmail,
  buildFrontendUrl,
  buildPasswordChangedEmail,
  buildPasswordResetEmail,
  buildTestEmail,
  buildVerificationOtpEmail,
  buildWelcomeEmail,
  escapeHtml
};
