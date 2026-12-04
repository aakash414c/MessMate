# MessMate

MessMate is a full-stack digital mess management web app built for hostel and campus meal operations. Students, staff, managers, and administrators use role-specific dashboards for meal bookings, complaints, announcements, payment tracking, inventory, and daily operations. A shared support chatbot is also available on the public website and dashboards.

## Overview

This project is designed for a hostel mess workflow where:
- students can book meals and view menus
- staff can manage daily menus and attendance
- managers can monitor stock, waste, and supplier records
- admins can manage users, fees, reports, and activity logs

It uses Node.js, Express, MongoDB, and a browser-based frontend built with HTML, CSS, and JavaScript.

## Features

- Students can view menus, reserve or cancel meals, review meals, and submit complaints with optional photos.
- Staff can manage daily and recurring weekly menus, check-ins, complaints, and assigned duties.
- Managers can manage inventory, suppliers, purchase orders, measured food waste, and operational reports.
- Administrators can manage accounts and roles, monitor activity, and review fee summaries.
- Saved bookings can generate date-bound QR passes; staff can scan passes or use the booking-checked manual fallback.
- Students can review payment history and their administrative wallet ledger. Demo checkout is simulated; Razorpay can be configured for real payments.
- Sign-up and every sign-in require a short-lived email OTP; existing accounts verify an email address on their first sign-in.
- Paid fees send email receipts, and staff, managers, and administrators can reply to student complaints or feedback from their dashboards; failed emails can be retried.
- Announcements, opt-in browser push notifications, role-scoped search, and CSV reports support day-to-day operations.
- Shared Gemini support chat is available on the public landing page, sign-up page, and student, staff, manager, and admin dashboards.
- Users can switch between light and dark themes; the preference is saved across pages, with the system theme used until a choice is made.

## Appearance Theme

The theme button at the lower-left of the public pages and dashboards switches between light and dark appearance. MessMate follows the browser's system color preference until the user chooses a theme, then saves that choice to the account and browser. Signed-in users get the same choice across their browsers; signed-out users keep a browser-local preference.

## Tech Stack

- Frontend: HTML, CSS, JavaScript
- Backend: Node.js, Express
- Database: MongoDB with Mongoose
- Auth/session handling: HTTP-only SameSite session cookies with hashed opaque tokens
- Payments: Razorpay integration with an explicitly simulated local/demo payment flow
- AI support: Google Gemini API, accessed only by the server

## Requirements

- Node.js 20.19 or newer
- MongoDB running locally or a valid MongoDB connection string

## Quick Start

From the project directory:

```powershell
npm install
Copy-Item .env.example .env
npm run generate-vapid-keys
npm start
```

The VAPID command writes a stable push-notification key pair to `.env` without displaying the private key. Restart the server after changing environment values. If notifications were previously blocked, open the site settings beside the browser address bar, set Notifications to Allow, then return to the dashboard and click **Enable alerts**; browsers do not let websites override a blocked permission.

Then open:

```text
http://localhost:3000
```

Run the focused integration suite against an isolated in-memory MongoDB instance:

```powershell
npm test
```

The suite verifies database readiness, email OTP sign-in and sign-up, OTP replay/attempt limits, emailed payment receipts and staff replies using a local fake SMTP server, password enforcement, malformed request handling, public support-chat validation, booking and signed QR check-in, complaint-image delivery, wallet fee settlement, announcement read state, operational reports, waste and staff-duty workflows, and concurrent inventory and purchase-order updates.

## Email verification and notifications

MessMate sends a six-digit code to verify new student accounts and every sign-in. Existing accounts without a verified email are asked to provide one on first sign-in; access is granted only after its code is confirmed. Paid fee receipts are emailed to the verified address, with a resend option in payment history. Staff, managers, and administrators can save replies to complaints and feedback in their dashboard; MessMate emails the student and shows delivery failures so they can retry.

Configure an SMTP provider before users can sign in or register. Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, and `SMTP_FROM`; if the provider uses authentication, set both `SMTP_USER` and `SMTP_PASS`. For local development, store these values in the ignored `.env` file. For Render or Docker, configure them as deployment secrets/environment values. Use a provider-issued app password or SMTP credential, never commit it, and do not put it in browser code.

## Support Chat

The shared **Chat support** widget is on the public website, sign-up page, and all four role dashboards. It answers general MessMate questions and does not read account, complaint, payment, or other private project records. For account-specific help, users should sign in and use their dashboard or the complaint form.

To enable cloud responses:

1. Sign in to [Google AI Studio](https://aistudio.google.com/apikey) and create an API key in a project that has access to a Gemini free tier.
2. Set `GEMINI_API_KEY` in the server environment. For local development, add it to `.env`; for hosted services, add it as a secret environment variable in the host settings.
3. Restart the server.

`GEMINI_MODEL` defaults to `gemini-3.5-flash-lite`. Free-tier availability and usage quotas depend on Google's current terms and the selected project; do not enable billing unless you intend to use paid services. The public chat endpoint is rate-limited. Messages are sent to Google only when Gemini is configured; they are not stored by MessMate and may be used by Google to improve its products under free-tier terms. Without a Gemini key, a local guide answers common workflow questions without making an external request. The widget identifies which mode answered. Do not enter passwords, payment details, or other sensitive information. Never commit or share the API key.

## Environment Variables

Create a `.env` file based on `.env.example` and set values such as:

| Variable | Development default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | Use `production` on Render or the self-hosted Docker stack. Production startup validates required settings. |
| `PORT` | `3000` | Web server port |
| `TZ` | `Asia/Kolkata` | Campus timezone used by the server and student dashboard for booking cutoffs, date-bound QR passes, and date-based reports. |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/messplanner` | MongoDB connection string; required in production. |
| `MONGO_ROOT_PASSWORD` | empty | Self-hosted Docker only; at least 32 URL-safe characters for MongoDB's root account. |
| `MONGO_APP_PASSWORD` | empty | Self-hosted Docker only; at least 32 URL-safe characters for the app-scoped database user. |
| `DEMO_ACCOUNT_PASSWORD` | `MessMateDemo!2026` | Local seeded-account password; demo accounts are not seeded in production. |
| `QR_SIGNING_SECRET` | Random per local process | Stable random value with at least 32 bytes in production; do not rotate casually because it invalidates active QR passes. |
| `SMTP_HOST` | empty | SMTP server hostname; required in production for OTPs and transactional email. |
| `SMTP_PORT` | `587` | SMTP server port; use `465` with `SMTP_SECURE=true` for implicit TLS. |
| `SMTP_SECURE` | `false` | Use implicit TLS (`true`) or STARTTLS (`false`) according to the provider. |
| `SMTP_FROM` | empty | Sender email address used for verification codes, receipts, and replies. |
| `SMTP_USER` | empty | Optional SMTP username; set together with `SMTP_PASS` when authentication is required. |
| `SMTP_PASS` | empty | Optional SMTP password/app password; keep it in a secret store. |
| `BOOTSTRAP_ADMIN_USER_ID` | empty | Optional first production admin ID; pair with `BOOTSTRAP_ADMIN_PASSWORD`. Remove both after the initial account is created and verified. |
| `BOOTSTRAP_ADMIN_PASSWORD` | empty | One-time first-admin password (12–200 characters, meeting the password policy). Store only as a host secret. |
| `MESSMATE_PUBLIC_URL` | empty | Public HTTPS origin for the install QR on non-Render hosts. Render's service URL is detected automatically. |
| `VAPID_PUBLIC_KEY` | generated by `npm run generate-vapid-keys` | Public Web Push application-server key. |
| `VAPID_PRIVATE_KEY` | generated by `npm run generate-vapid-keys` | Private Web Push key; keep secret and stable. |
| `VAPID_SUBJECT` | `mailto:messmate-admin@example.com` | Contact URI included with Web Push requests. |
| `BREAKFAST_CUTOFF` | `07:30` | Booking cutoff for breakfast |
| `LUNCH_CUTOFF` | `10:30` | Booking cutoff for lunch |
| `SNACKS_CUTOFF` | `15:00` | Booking cutoff for snacks |
| `DINNER_CUTOFF` | `17:30` | Booking cutoff for dinner |
| `ALLOW_LATE_BOOKINGS` | `true` locally; `false` on the live service | Allows same-day bookings after cutoffs only in local simulated-payment or explicitly isolated demo mode. Production verification rejects it on the live-payment service. |
| `MESS_MONTHLY_FEE` | `2500` | Monthly fee in INR |
| `GEMINI_API_KEY` | empty | Optional, server-only Google Gemini API key for public support chat. Keep it secret; when unset, the chat uses its local common-question guide. |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Gemini model used by support chat. |
| `RAZORPAY_KEY_ID` | empty | Razorpay key ID |
| `RAZORPAY_KEY_SECRET` | empty | Razorpay secret |
| `ALLOW_DEMO_PAYMENTS` | `true` locally | Enables clearly labeled simulated checkout; required with `MESSMATE_DEMO_MODE=true` on the isolated hosted demo, never on the live-payment service. No money moves. |
| `MESSMATE_DEMO_MODE` | `false` | Allows simulated payments on the isolated hosted demo service only. It must not be enabled on the live-payment service. |

## Production Gate

Production startup requires an authenticated, persistent MongoDB URI, a stable 32-byte `QR_SIGNING_SECRET`, and working SMTP connection settings. The live-payment service also requires live Razorpay key credentials and rejects simulated payments and late bookings. A separate hosted demo service can explicitly enable simulated payments and late bookings with `MESSMATE_DEMO_MODE=true`; that mode rejects all Razorpay credentials and never transfers money. Keep its database separate from live student data. Demo accounts are disabled in production, and student accounts must be provisioned by an administrator.

Local development enables a simulated Razorpay-free checkout and late same-day bookings by default. The fixed monthly fee can be checked out with sample-only UPI (`student@demo`) or card (`4111 1111 1111 1111`, a future expiry and any 3-digit CVV); these values are validated in the browser and never sent to or stored by the server. No money moves. A repeat demo checkout explicitly restarts the existing simulated monthly payment record and replaces its demo receipt. To use the real provider, set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` from your Razorpay account and leave `ALLOW_DEMO_PAYMENTS=false`, `ALLOW_LATE_BOOKINGS=false`, and `MESSMATE_DEMO_MODE=false`.

## Demo Accounts

In development, the app seeds demo accounts for testing. Production does not create these default accounts. Set the one-time `BOOTSTRAP_ADMIN_USER_ID` and `BOOTSTRAP_ADMIN_PASSWORD` secrets when first deploying if an administrator account is needed. Once it is created and access is verified, remove those two environment variables.

| Role | Demo User ID |
| --- | --- |
| Student | `240010130009` |
| Staff | `BH4256854` |
| Manager | `BH4256838` |
| Admin | `BH4256836` |

## Project Structure

```text
.
├── css/
│   ├── support-chat.css
│   └── theme.css
├── js/
│   ├── support-chat.js
│   └── theme.js
├── assets/
├── index.html
├── signup.html
├── staff-dashboard.html
├── manager-dashboard.html
├── admin-dashboard.html
├── student-dashboard.html
├── manifest.webmanifest
├── service-worker.js
├── vendor/
├── server.js
├── run-memory-db.js
├── test/
├── scripts/
├── package.json
├── .env.example
├── README.md
└── Project Report/
```

## Running in This Environment

For local testing without a native MongoDB service, start the disposable in-memory database runner with:

```powershell
node run-memory-db.js
```

Data in that development database is lost when the runner stops. For a persistent local database, use:

```powershell
npm install
npm start
```

For a self-hosted Docker deployment:

```powershell
Copy-Item .env.example .env
node -e "const c=require('crypto');console.log('MONGO_ROOT_PASSWORD='+c.randomBytes(32).toString('base64url'));console.log('MONGO_APP_PASSWORD='+c.randomBytes(32).toString('base64url'))"
# Copy both generated values into .env.
node -e "console.log('QR_SIGNING_SECRET='+require('crypto').randomBytes(32).toString('hex'))"
# Set NODE_ENV=production, QR_SIGNING_SECRET, and live Razorpay credentials in .env.
npm run generate-vapid-keys
docker compose up --build -d
```

Generate each MongoDB password as at least 32 URL-safe characters. The Docker stack runs in production mode, creates an application-scoped MongoDB user, keeps MongoDB private to the Docker network, and persists its data in the `messmate_mongo` volume. The container validates its production environment before starting. Configure real secrets in `.env`; never commit that file. Mongo initialization only runs for a new data volume. For an existing volume, back it up and migrate MongoDB users before enabling authentication; do not delete the volume to force initialization.

After startup, check the service with `docker compose ps` and open `http://localhost:3000/api/health`. Keep the database volume and backups on persistent storage.

Create an on-demand database backup:

```powershell
npm run backup
```

The backup directory is `backups/` by default. Set `BACKUP_DIR` to a protected external location and schedule this command outside the application server. Use MongoDB Atlas continuous backups or managed snapshots for real institutional production.

## Notes

- **PWA / QR:** the app has a web manifest, app icons, install prompt, a limited offline shell, and a public-site QR endpoint. Booking QR passes can be generated for saved dates within the 14-day booking window, expire at the end of the campus date, and cannot be scanned before that date. The public-site QR is enabled only when the host has an HTTPS URL (`RENDER_EXTERNAL_URL` on Render or `MESSMATE_PUBLIC_URL` elsewhere). Dashboard data and API responses are never cached; bookings and check-ins still need a live connection.
- **Security:** Helmet supplies common security headers, production uses HTTPS-only cookies and HSTS, JSON input is size-limited, API responses are `no-store`, `/api/health` checks MongoDB readiness, and static hosting is limited to public pages plus the `assets`, `css`, `js`, and `vendor` folders. An enforced Content Security Policy blocks inline scripts, event handlers, and style attributes; Razorpay's checkout style is allowed only by a specific CSP hash. Rate-limit counters use a shared MongoDB store across app instances. The Gemini key is read only by the server and is never sent to the browser. The npm and pnpm lockfiles are synchronized.
- **Verification:** `npm test` runs the full test suite, including integration checks against a disposable in-memory MongoDB database. It covers readiness, authentication, password policy, malformed JSON and API 404 handling, the local support-chat fallback, demo-only late bookings, date-bound signed QR passes, complaint-image handling, repeat demo checkout, wallet fee settlement, and concurrent stock and purchase-order updates. Real camera hardware, live push delivery, Gemini AI responses, Razorpay sandbox transactions, and hosted deployment still require external setup.
- **Deployment cost:** the included Render Blueprint uses the Starter plan. Check Render's current pricing and service limits before deploying.
- The project is intended for academic and classroom demonstration use.
- MongoDB must be available for persistent data operations.

## Production Deployment

1. Push the project to GitHub and create a MongoDB Atlas database and dedicated database user for the app. Configure Atlas network access so the Render service can reach the cluster; do not commit database credentials.
2. In Render, create a Blueprint from the repository using `render.yaml`; set `MONGODB_URI` to the authenticated Atlas URI, configure SMTP host/from and provider-issued credentials, and add matching live `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` values. Add `GEMINI_API_KEY` as a secret environment variable only if you want to enable the optional support chat. Generate a VAPID pair with `npm run generate-vapid-keys` and add both values to Render if browser alerts are needed. Keep private keys secret. For the first deployment, set both `BOOTSTRAP_ADMIN_USER_ID` (4-32 letters, digits, `_` or `-`) and `BOOTSTRAP_ADMIN_PASSWORD` (12-200 characters meeting the password policy), or leave both empty and provision an administrator through another trusted process. Render generates the stable `QR_SIGNING_SECRET`.
3. Render runs `npm run start:production`, which validates configuration before starting the server; deployment fails with a clear message if required values are missing or inconsistent. After deployment, verify `/api/health` returns `{"status":"ok","app":"MessMate","database":"connected"}` and sign in with the bootstrap administrator. Then remove both bootstrap environment values from Render; keep the created admin account.
4. To enable deployments after successful GitHub checks, create a Render deploy hook for the service and add its URL as the `RENDER_DEPLOY_HOOK_URL` repository secret under GitHub **Settings > Secrets and variables > Actions**. The workflow deploys `main` only after the build succeeds. Disable Render's automatic deploy on push when using the hook, so an unchecked deployment does not race the workflow. Until the secret is added, CI succeeds and reports that deployment was skipped.

Never commit `.env` or paste production secrets into source files. Set `MESSMATE_PUBLIC_URL` only for a custom domain or a non-Render host; Render's public URL is detected automatically. See [Render's Node/Express deployment guide](https://render.com/docs/deploy-node-express-app), [Render environment-variable guidance](https://render.com/docs/configure-environment-variables), and [MongoDB Atlas connection setup](https://www.mongodb.com/docs/atlas/connect-to-database-deployment/).

### Public demo deployment (simulated payments)

Use the separate `render.demo.yaml` Blueprint only for a public academic demo. When creating the Blueprint in Render, select `render.demo.yaml` as its specification file. Create a dedicated MongoDB Atlas database for it, then provide its authenticated URI and one-time bootstrap administrator credentials in Render. This deployment keeps production HTTPS/cookie/security checks, but all simulated fee checkouts are explicitly marked as demos and move no money. Do not connect this service to live student data or add Razorpay keys. After the first successful login, remove the bootstrap administrator environment values and provision only test student accounts. Render assigns the public HTTPS URL after deployment.

## License

This project is provided for academic and educational purposes.

## Author

Aakash Rana
