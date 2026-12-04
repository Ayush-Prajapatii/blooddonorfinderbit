# Repair notes — Blood Donor Finder

## Changes made in this repair pass

- Kept the existing HTML/CSS/JavaScript frontend and Node.js/Express backend.
- Replaced the Resend-only email sender with Nodemailer + Gmail SMTP using
  `GMAIL_USER` and `GMAIL_APP_PASSWORD`.
- Corrected the backend package entry point and added `start`, `dev`, `check`,
  and `test` scripts.
- Routed donor listing, donor search, and notification-feed reads through the
  Node.js API instead of mixing Apps Script and Node.js endpoints.
- Added `GET /api/notifications`; emergency requests now attempt to create a
  notification-feed row in the `Notifications` tab.
- Kept Google Sheets as the data store.
- Changed Sheets writes to `RAW` input mode to avoid treating user-submitted
  text as spreadsheet formulas.
- Added basic per-IP request limits and security response headers.
- Added stricter server-side validation and matching by the supplied state and
  district fields.
- Public donor responses now mask phone numbers and do not return email
  addresses. The old Apps Script donor DTO was also changed to mask phone
  numbers in case that legacy deployment is still reachable.
- Removed the uploaded `.env` and service-account credentials file from this
  repaired copy; added a safe `.env.example`.
- Rewrote the README with local setup and free-hosting configuration.

## Checks performed

- `npm test` passed (Node syntax checks for the backend and frontend JS).
- Backend process started successfully using the dependency tree supplied in
  the original archive.
- Root API returned HTTP 200.
- Health endpoint correctly reported missing deployment configuration.
- Invalid donor and emergency payloads were rejected with HTTP 400.

## Not yet verified

Real Gmail delivery and live Google Sheets reads/writes cannot be verified
without valid credentials and access to the actual spreadsheet. Configure
those values in your hosting provider, then run the Gmail test endpoint and
the verification checklist in `README.md`.

## Important remaining production work

- Add OTP or another ownership check to consent withdrawal. The current route
  accepts a registered phone number and should not be treated as strong
  identity verification.
- Add a donor contact/consent workflow before exposing any full phone number.
  The public directory intentionally shows only masked numbers.
- Consider a shared rate-limit store if deploying multiple backend instances.
- Confirm that the existing Google Sheet has all exact header columns listed
  in the README.
- Rotate any real Gmail App Password or Google service-account key that was
  included in the uploaded archive. Never upload those secrets to GitHub.


## Contact Donor feature (local build)

- Donor registration now includes a separate optional `ContactConsent` checkbox. It is independent of emergency-alert `EmailConsent`.
- Add an exact `ContactConsent` column to the `Donors` sheet header row before testing this feature. Existing donor rows without this value are treated as not opted in.
- The donor directory now includes a Request Contact form. The backend sends the requester's name, phone, email and message to the donor only when `ContactConsent` is TRUE. The donor's phone remains masked in the public directory.
- Contact requests are saved to a `ContactRequests` sheet; the backend creates this tab and its headers automatically.
- This working copy's frontend API URL is `http://localhost:3000` for local Live Server testing. Before deployment, change `NODE_API_URL` in `js/script.js` to the deployed backend URL and update backend CORS `ALLOWED_ORIGINS` for the production frontend domain.
- Do not include `.env`, `credentials.json`, or `node_modules` in a public repository or deployment bundle.
