# Blood Donor Finder

A student-built blood donor coordination website. The interface uses plain HTML, CSS and JavaScript. The API uses Node.js and Express. Existing donor registrations, donor search, emergency requests and consent-based email alerts continue to use Google Sheets. New account, availability and request-tracking features use PostgreSQL.

This is a coordination platform, not a medical service. It does not determine donor eligibility or blood compatibility. Hospitals and qualified healthcare professionals must confirm compatibility and medical suitability. In an emergency, contact a hospital or local emergency services.

## What's included

- Existing public pages: home, donor search, donor registration, emergency request and about.
- Existing Google Sheets integration and Gmail SMTP alerts.
- Existing masked public donor phone numbers and separate email/contact consent fields.
- Account creation for donors and blood seekers using email and password.
- Google sign-in using Google Identity Services (requires OAuth setup).
- Password reset by email with a single-use, 30-minute token.
- Show/hide password controls on sign-in, registration and password-reset forms.
- Separate administrator sign-in; public registration cannot create administrator accounts.
- Donor availability setting: available / unavailable.
- Donor directory includes account donors only when they are available and have opted in to receive requests.
- Blood request workflow: pending, accepted, in progress, completed, rejected or cancelled.
- User dashboard with profile, availability and request history.
- Admin dashboard with platform counts and account suspension/restoration.
- Dashboard request refresh approximately every 20 seconds while the page is visible.

## Project structure

```text
.
.
├── index.html
├── find-donor.html
├── register.html
├── emergency.html
├── about.html
├── login.html
├── register-account.html
├── forgot-password.html
├── reset-password.html
├── dashboard.html
├── account-settings.html
├── admin-login.html
├── admin.html
├── netlify.toml
├── .gitignore
├── README.md
├── REPAIR_NOTES.md
├── Code.gs
├── appsscript.json
├── css/
│   ├── style.css
│   └── panel.css
├── js/
│   ├── config.js
│   ├── script.js
│   ├── auth.js
│   ├── ui-motion.js
│   └── vendor/
│       ├── gsap.min.js
│       ├── ScrollTrigger.min.js
│       ├── lucide.min.js
│       ├── LICENSE.gsap
│       └── LICENSE.lucide
└── backend/
    ├── server.js
    ├── auth.js
    ├── mailer.js
    ├── email-templates.js
    ├── schema.sql
    ├── create-admin.js
    ├── package.json
    └── package-lock.json
```

Set `FRONTEND_URL=http://localhost:5500` in `backend/.env` for local password-reset links; update it to the deployed frontend origin after deployment. The reset endpoint creates its token table automatically, and the matching table is also included in `backend/schema.sql`.

Secrets and machine-specific files are not included. Do not add `backend/.env`, service-account JSON keys, `node_modules`, or database backups to GitHub.

## Requirements

- Node.js 18 or newer
- A Google Spreadsheet and service account for the existing donor/emergency features
- Gmail App Password (required for Gmail alerts and password-reset emails)
- PostgreSQL database for accounts and dashboards
- Google OAuth Web Client ID for Google sign-in

## 1. Configure the existing Google Sheets and Gmail features

1. Create `backend/.env` by copying `backend/.env.example`.
2. Set `SPREADSHEET_ID` and `GOOGLE_SERVICE_ACCOUNT_JSON` (the complete service-account JSON on one line), or use `GOOGLE_APPLICATION_CREDENTIALS` locally.
3. Share the spreadsheet with the service-account email as Editor.
4. Set `GMAIL_USER` and `GMAIL_APP_PASSWORD` to the Gmail sender account and its Google App Password.
5. Keep the existing tabs and headers. The `Donors` tab must include `ContactConsent` in addition to the previous donor fields. The backend creates the `ContactRequests` tab when needed.

Existing donor records are not automatically converted into account records. Existing Google Sheets donor records continue to appear in the public donor search; the account-based availability and request workflow applies to users who create an account through `register-account.html`.

## 2. Configure PostgreSQL

Create a PostgreSQL database locally or on Render. Put its connection string in `backend/.env` as `DATABASE_URL`.

For local PostgreSQL, set `DATABASE_SSL=false`. For a hosted PostgreSQL service, use the provider's connection string and set `DATABASE_SSL=true` if required.

Run the schema once from the `backend` folder:

```bash
psql "$DATABASE_URL" -f schema.sql
```

Alternatively, open `schema.sql` in your database client and execute it against the selected database. The schema creates `users` and `blood_requests` tables and indexes.

## 3. Configure authentication secrets

Generate a long random JWT secret (at least 32 characters) and set `JWT_SECRET` in `backend/.env`. Do not reuse your Gmail password or Google credentials as this secret.

### Email and password accounts

Users can create donor or blood-seeker accounts at `register-account.html`, then sign in at `login.html`. Passwords are stored as bcrypt hashes. The backend applies a basic per-process sign-in rate limit.

Donor accounts require age (18–65), blood group, state, district and a valid 10-digit Indian mobile number. Donors must separately opt in to receive requests and set their availability to Available before appearing in the account donor directory.

### Google sign-in

1. In Google Cloud Console, configure the OAuth consent screen.
2. Create an OAuth Client ID of type Web application.
3. Add your local frontend origin (for example `http://127.0.0.1:5500`) and your future Netlify site origin to Authorized JavaScript origins.
4. Put the same client ID in both places:
   - `GOOGLE_CLIENT_ID` in `backend/.env`
   - `window.BDF_GOOGLE_CLIENT_ID` in `js/config.js`
5. Do not publish any client secret. This flow uses the public Web Client ID and server-side ID-token verification.

Google sign-in creates a blood-seeker account by default. Users who want to register as donors should use the account registration form and complete their donor details.

## 4. Create the first administrator

Administrator accounts are created by the site owner, not through public registration.

1. Set `ADMIN_NAME`, `ADMIN_EMAIL` and a unique `ADMIN_PASSWORD` (at least 12 characters) in `backend/.env`.
2. From the `backend` folder run:

   ```bash
   npm run admin
   ```

3. Remove `ADMIN_PASSWORD` from the environment after creating the account. Keep the admin password private.
4. Open `admin-login.html` to sign in. Normal user login does not accept administrator accounts.

## 5. Install and run locally

From the `backend` folder:

```bash
npm install
npm start
```

The API runs at `http://localhost:3000`. Check:

- `http://localhost:3000/`
- `http://localhost:3000/api/health`
- `http://localhost:3000/api/auth/health`

Run the frontend with VS Code Live Server, preferably at `http://127.0.0.1:5500`.

`js/config.js` currently points to `http://localhost:3000`. The legacy public pages use the same setting through `js/script.js`.

## 6. Render and Netlify deployment (later)

### Render backend

- Create a Web Service from the repository.
- Root directory: `backend`
- Build command: `npm install`
- Start command: `npm start`
- Add all required environment variables from `.env.example` in Render's Environment settings.
- Create a Render PostgreSQL database, set `DATABASE_URL`, and run `schema.sql` once against it.
- Run `npm run admin` once in an environment with the production database URL and admin setup variables, then remove `ADMIN_PASSWORD`.
- Add the exact Netlify origin to `ALLOWED_ORIGINS`.

### Netlify frontend

- Publish the project root (the folder containing `index.html`).
- No build command is required.
- Change `window.BDF_API_URL` in `js/config.js` to the Render API URL.
- Set `window.BDF_GOOGLE_CLIENT_ID` to the OAuth Web Client ID.
- Add the Netlify origin to the Google OAuth Authorized JavaScript origins.

Production cookies are configured as `HttpOnly`, `Secure` and `SameSite=None` so the Netlify frontend can call the Render API. Some browser privacy settings may restrict third-party cookies; a custom domain with frontend and API subdomains under the same site is preferable for a production launch.

## API groups

- Existing public APIs: `/api/donors`, `/api/donors/search`, `/api/emergency-requests`, `/api/contact-requests`, `/api/notifications`.
- Authentication: `/api/auth/register`, `/api/auth/login`, `/api/auth/google`, `/api/auth/me`, `/api/auth/logout`.
- Donor coordination: `/api/auth/directory`, `/api/auth/availability`, `/api/auth/requests`.
- Admin: `/api/auth/admin/login`, `/api/auth/admin/overview`, `/api/auth/admin/users`.

## Important scope and production notes

- The dashboard refreshes requests by polling; it is not a WebSocket-based instant push system.
- Email verification and password-reset workflows are not included in this build. Add them before opening registration to the public.
- The new account-based blood request workflow stores requests in PostgreSQL. Existing emergency requests continue to use Google Sheets and the legacy email-alert flow; they are not automatically merged into the account dashboard.
- Existing Sheets donors and new account donors are separate records until a deliberate, verified migration is designed. Do not bulk-import private phone numbers without checking consent and duplicates.
- The admin panel currently provides account overview and account suspension/restoration. It is not a full clinical or blood-bank management system.
- New account-based request status updates are restricted by role: donors can accept, decline, progress or complete their requests; requesters can cancel their own pending requests.
- Public donor search masks phone numbers. Do not add a route that exposes private donor phone numbers without a verified consent and ownership workflow.
- The app is a student project. Before real public use, add email verification, password reset, CSRF protection appropriate to the hosting setup, persistent/shared rate limiting, audit logs, backups, stronger monitoring, and a privacy policy/terms page.
