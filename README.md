# Shri Swami Samarth Education Consultancy — Management Platform

A full-stack web application for a private scholarship consultancy: public website, **college portal**, student portal (registration, document upload, fee payment, certificate, scholarship tracking), staff panel and Super Admin panel (students, scholarships, results, payments, certificates, notifications, reports, settings).

**Design:** official logo + its colours (navy `#162951`, orange `#F67D20`, brown `#BA5004`), Poppins font (self-hosted, no Google Fonts).

**Stack:** React 18 + Vite + TypeScript + Tailwind + Framer Motion + Recharts · Node 20+/Express/TypeScript · PostgreSQL + Prisma 7.

---

## 0. Registration-workflow release (this upgrade)

**Implemented (all against the real backend/DB):** QR registration payment with screenshot + UTR + Admin approve/reject (registration confirmed only after approval); automatic confirmation PDF; Important Documents & Instructions (upload/replace/publish/archive); 39-field Final Information Form (draft, conditional validation, review, submit-lock, versioned corrections, PDF); 14 document slots with 300 KB limit enforced in browser and server, content sniffing, history; final submission + application ID + status flow; Admin "All student documents" (college → student → record, verify/reject/re-upload, ZIP/PDF); College dashboard (May–April analytics, records, received payments, 9 reports); Central Admin finance dashboard with 20 s auto-refresh; immutable ledger (DB trigger) + adjustments + reconciliation + audit reports; announcements with priority/deadline/action link, read/pending/completed/overdue, hourly reminders; branded PDF/Excel everywhere (logo, contacts, footer, page numbers); backup/restore scripts; RBAC with new permissions.

**Tested (automated, real API + Postgres 16):** `npm run smoke` 121/121, `npm run e2e` 99/99, `npm run e2e:finance` 78/78, backend + frontend `tsc` and `vite build` clean; Chromium screenshots of all new pages at 1440 px and 390 px: no JS errors, no horizontal overflow; backup → restore into a scratch DB reproduced identical row counts.

**NOT tested / limitations:** real Android device; live Neon/Render/Vercel; Razorpay, SMTP, SMS, Cloudinary (need your credentials); 5,000-student load test (schema is indexed, but not benchmarked). PDFs use Latin fonts, so Marathi text inside generated PDFs shows as "?" (the web UI renders Marathi with Noto Sans Devanagari). The reminder job runs inside the API process and sleeps with a free Render instance. Certificate/receipt PDFs are single page without page numbers; tabular reports have "page x of y". The certificate states it is a registration with the consultancy only. Cloudinary replacing the same logo key may need overwrite enabled. Backup needs `pg_dump` installed. Details: `docs/API.md`, `docs/DEPLOY-VERCEL-RENDER.md` (section 2b = how to upgrade a live DB).

Commands: `npm run e2e`, `npm run e2e:finance`, `npm run backup`, `npm run restore -- <dir> --yes`. Set `PAYMENT_MODE=off` in production if you do not use Razorpay.

---

## 1. Honest status — read this first

What was **actually run and verified** while building this:

| Area | Verified how |
|---|---|
| Backend compiles (`tsc`), frontend compiles and builds (`vite build`) | ran both |
| Database migration applies cleanly on PostgreSQL 16; seed runs | ran both |
| **120 automated API checks pass** (`npm run smoke`, in `backend/scripts/smoke-test.ts`) | login for 4 roles (Super Admin, Admin, College, Student); public API contains no money fields; college sees only its own students and no money, cannot use admin APIs; Super Admin creates/disables college logins and edits the website content; RBAC (staff cannot refund/edit settings/manage staff; limited staff blocked per module); CSRF/origin rejection; account lockout; forged payment signature rejected; failed → retry → success payment; duplicate payment blocked; registration ID + certificate issued only after verified payment; certificate PDF, receipt PDF, XLSX/CSV/PDF reports; public QR/number verification; refund revokes certificate; student data isolation; student-reports-award → staff verify → Super Admin approve workflow, and public stats only change after approval |
| UI in a real headless browser | every page of all four portals loads without console errors / failed API calls; full student journey (register → 3 form steps → upload → pay in test mode → download certificate) |

What was **NOT tested — needs your credentials or a real environment:**

* **Real Razorpay payments** (checkout popup, real signature, webhook). The server-side verification code is written per Razorpay's documented algorithm and is exercised in `mock` mode through the *same* code path, but it has not talked to Razorpay.
* **Email (SMTP)**, **SMS / WhatsApp (Twilio)** delivery. Without credentials these are recorded as `SKIPPED` in the notification log — they do not fail silently.
* **Cloudinary storage driver.** The local-disk driver is tested; Cloudinary is implemented but untested.
* Production deployment, HTTPS, load/performance testing, a security audit/penetration test.
* The migration SQL (`backend/prisma/migrations/0001_init`) was **generated by a script from `schema.prisma`** because Prisma's schema engine could not be downloaded in the build sandbox. It applies and the app runs on it, but if you prefer Prisma-generated SQL: `rm -rf backend/prisma/migrations && cd backend && npx prisma migrate dev --name init`.
* Browsers: only Chromium was used. Mobile layouts were checked at a 390 px-wide emulated viewport (no horizontal overflow on the public site) but not on real devices.

Known limitations: certificate PDF uses Latin fonts only (no Devanagari); live notifications (SSE) work for a single server instance (use Redis pub/sub if you scale out).

**Mock payment mode** (`PAYMENT_MODE=mock`, the dev default) uses a built-in test gateway and charges nothing. The server refuses to start in production with it.

---

### Upgrading an existing installation (overwrite)

1. Copy the new files over your project (keep your `.env` and `backend/uploads`).
2. `cd backend && npm install && npx prisma generate && npx prisma migrate deploy` — applies `0002_college_role` (adds the COLLEGE role and college agreement fields; safe to re-run). If you applied SQL by hand: `psql ... -f prisma/migrations/0002_college_role/migration.sql`.
3. Re-run the seed once (`npm run db:seed`) to create the COLLEGE role row (and the demo college login in dev), or insert a `Role` row named `COLLEGE`.
4. `cd ../frontend && npm install` (adds `@fontsource/poppins`).
5. In Super Admin → Website control, set the founder's name, message and photo.

**Public site shows no money.** Registration fee, revenue and award amounts are removed from the public API itself, not just hidden. Scholarship *eligibility text* is written by staff — avoid putting amounts in it if it must stay money-free.

## 2. Quick start (local)

Requirements: Node.js 20+, PostgreSQL 14+.

```bash
# 1. Database
createdb scholarship_consultancy          # or any name; adjust DATABASE_URL

# 2. Backend
cd backend
cp .env.example .env                      # edit DATABASE_URL; generate secrets (below)
npm install
npm run setup                             # prisma generate + migrate deploy + seed demo data
npm run dev                               # http://localhost:4000

# 3. Frontend (new terminal)
cd frontend
npm install
npm run dev                               # http://localhost:5173  (proxies /api to :4000)
```

Generate real secrets for `.env` (the values in `.env.example` are placeholders):

```bash
openssl rand -hex 32     # → JWT_SECRET
openssl rand -hex 32     # → DATA_ENCRYPTION_KEY  (exactly 64 hex chars; losing it makes stored bank numbers unreadable)
```

Open **http://localhost:5173** (use `localhost`, not `127.0.0.1` — the CSRF origin check compares against `FRONTEND_URL`).

Verify your install: with the API running, `cd backend && npm run smoke` (≈100 checks; creates a few throw-away "Smoke…" students; login attempts are rate-limited to 15 per 15 minutes per IP, so restart the API before re-running).

### Demo accounts (local development only)

| Role | Login ID | Password (from `backend/.env.example`) |
|---|---|---|
| Super Admin | `SUPERADMIN001` | `DmxOVclOnLI-39` |
| Admin / Staff | `ADMIN001` | `Dm7wxbzHWEd-34` |
| College (demo college login) | `COLLEGE001` | same as Admin |
| Student (registered, certificate issued) | `STUDENT001` … `STUDENT008` | `DmXHJsGklD6-90` |
| Student (submitted, unpaid / failed payment) | `STUDENT009`, `STUDENT010` | same |
| Student (draft) | `STUDENT011`, `STUDENT012` | same |

* Passwords are read from `DEMO_*_PASSWORD` in `.env`. **Quote values containing `#`** — dotenv treats an unquoted `#` as a comment.
* All sample colleges, students, scholarships, payments, applications, awards, stories and testimonials are flagged `isDemo` and labelled **DEMO** in the UI. They are fictional; never present them as real achievements.
* In production the seed **refuses to create demo data** unless `ALLOW_DEMO_SEED=true`, and then forces a password change on first login. Real deployments should seed only roles/permissions/academic years and create the Super Admin yourself (see §5).

---

### Fast mode (recommended for daily use and for real speed tests)

`npm run dev` for the frontend is the *development* server: it sends hundreds of separate files and is noticeably slower. For instant clicks run the built site from the backend on one port:

```bash
cd frontend && npm install && npm run build
cd ../backend && npm run build        # once; use `npm run dev` instead if you edit backend code
# backend/.env:  FRONTEND_URL=http://localhost:4000
npm start                              # or: npm run dev
```
Open **http://localhost:4000** (no Vite needed). Rebuild the frontend (`npm run build`) after changing it.

**Using Neon (or any remote database):** keep your Neon `DATABASE_URL` exactly as Neon gives it (use the **pooled** connection string, host contains `-pooler`, with `sslmode=require`). Pick the Neon region closest to you (Singapore / Mumbai for India) — every query is an internet round trip, so distance decides speed. The backend caches public/landing data in memory, keeps the Neon database awake with a light ping every 4 minutes, and reuses connections. Never change a Neon URL to `127.0.0.1`.

**Windows tip (only for a Postgres installed on your own PC):** in `backend/.env` write the database host as `127.0.0.1`, not `localhost` (`DATABASE_URL=postgresql://app:app@127.0.0.1:5432/scholarship`). On some Windows PCs `localhost` tries IPv6 first and every database call waits ~200 ms+. The backend prints `[slow] …` in its terminal for any API call slower than 400 ms — send me that line if something is still slow.

---

## 3. Roles & permissions

* **Student** — only their own records.
* **Admin / Staff** — the demo Admin has all 16 permissions (use *Full access* in the staff form to give anyone the same); module permissions assigned by the Super Admin (16 permissions, e.g. `students.view`, `results.update`, `awards.verify`), optionally restricted to specific colleges. Enforced on the server for every request.
* **College** — created by the Super Admin (Admin panel → Colleges → *Login*) after an agreement is signed. Sees only its own college's students, applications and progress (no payments, fees or amounts). Everything it sees is also visible to Admin/Super Admin. Isolation is enforced on the server from the login's linked college.
* **Super Admin** — everything, including **Website control** (banner, hero, sections on/off, founder message + photo, services, steps, categories, notices, FAQ, SEO, footer) — no code change needed, plus actions that can *never* be delegated: staff management, system settings, refunds, offline payments, final award approval, activating/deactivating students, viewing the activity log.

Scholarship-confirmation workflow: student reports award received (with proof) → staff verify documents → Super Admin approves → only then does the award count in public statistics.

Certificates state they confirm registration with the consultancy only — never a government or scholarship award; that wording is fixed in the template.

---

## 4. Integrations (need external credentials)

### Razorpay (payments)
1. Create a Razorpay account → Dashboard → Settings → API Keys → generate **Test** keys first.
2. In `backend/.env`: `PAYMENT_MODE=razorpay`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`.
3. Webhooks → add `https://YOUR-API-DOMAIN/api/webhooks/razorpay`, events `payment.captured`, `payment.failed`; set a secret and put it in `RAZORPAY_WEBHOOK_SECRET`.
4. Test with Razorpay test cards; confirm a payment becomes SUCCESS, a registration ID and certificate appear, and the webhook shows as delivered. Only then switch to Live keys.
5. The browser callback only *reports* the result; the server verifies the HMAC signature **and** fetches the payment from Razorpay (order + amount check) before marking SUCCESS. Webhooks and callbacks are idempotent (row-locked, one SUCCESS per student).
6. Refunds: the app records the refund and revokes the certificate; issue the actual money refund from the Razorpay dashboard.

### Email (SMTP)
Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` (any provider: Gmail app password, Brevo, SES SMTP, Zoho…). Email is also used for password-reset links.

### SMS / WhatsApp
`SMS_PROVIDER=twilio` + `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_SMS_FROM`, `TWILIO_WHATSAPP_FROM`; enable the channels in Super Admin → Settings → Notifications. In India, SMS needs DLT registration and WhatsApp needs approved templates. The adapter is isolated in `backend/src/services/messaging.ts` — add another provider there.

### File storage
Default `STORAGE_DRIVER=local` (files in `UPLOAD_DIR`, served only through authenticated endpoints — never a public folder). For production use `STORAGE_DRIVER=cloudinary` + `CLOUDINARY_URL`, or keep local storage on a persistent, backed-up volume.

Super Admin → Settings → **Integrations** shows which of these are configured.

---

## 4b. Scheduler
`ENABLE_SCHEDULER=true` runs a daily job that sends scholarship deadline alerts. Run it on **one** instance only.

---

## 5. Production deployment

1. **Server**: Ubuntu VPS (or any host) with Node 20+, PostgreSQL, nginx, a domain and HTTPS (Let's Encrypt/certbot).
2. **Backend**
   ```bash
   cd backend && npm ci && npm run build
   # .env: NODE_ENV=production, FRONTEND_URL=https://your-domain, TRUST_PROXY=true,
   #       strong JWT_SECRET + DATA_ENCRYPTION_KEY, PAYMENT_MODE=razorpay + keys, SMTP_*, DATABASE_URL
   npx prisma migrate deploy
   npx tsx prisma/seed.ts      # production: roles/permissions/academic years only (no demo data)
   pm2 start dist/server.js --name scholarship-api     # or a systemd service
   ```
   The server **refuses to start** in production with: mock payments, missing Razorpay keys/webhook secret, placeholder JWT/encryption secrets, or a non-https `FRONTEND_URL`.
3. **Create the real Super Admin** (the seed creates none in production). Easiest safe path: set `ALLOW_DEMO_SEED=true` once on a *fresh, empty* database, log in as `SUPERADMIN001` with your own `DEMO_SUPERADMIN_PASSWORD`, create your real Super Admin / staff in the UI, deactivate the demo users, and delete the demo data — or insert a User with role SUPER_ADMIN via SQL using a bcrypt hash (cost 12).
4. **Frontend**: `cd frontend && npm ci && npm run build` → serve `frontend/dist` with nginx; proxy `/api/` to `127.0.0.1:4000` on the **same domain** (cookies are SameSite=Lax, HTTP-only). Example:
   ```nginx
   server {
     listen 443 ssl http2; server_name your-domain;
     root /var/www/scholarship/dist;
     location /api/ { proxy_pass http://127.0.0.1:4000; proxy_set_header Host $host;
                      proxy_set_header X-Forwarded-For $remote_addr; proxy_set_header X-Forwarded-Proto $scheme;
                      proxy_buffering off; }   # buffering off keeps live notifications (SSE) working
     location / { try_files $uri /index.html; }
     client_max_body_size 8m;
   }
   ```
5. **Backups**: `scripts/backup.sh` (pg_dump + uploads, 30-day retention) from cron, and copy the output off the server. Test a restore (instructions in the script). Also back up `DATA_ENCRYPTION_KEY` separately.
6. **Before go-live checklist**: Razorpay live keys + webhook verified; SMTP tested; real privacy policy / terms / refund policy text (Super Admin → Settings) — the shipped texts are generic starting points, have them reviewed by a lawyer; contact details and logo set; all demo accounts removed.

---

## 6. Security summary
bcrypt (cost 12) password hashing · HTTP-only SameSite cookie sessions with server-side revocation (`tokenVersion`) · account lockout after 5 failures · rate limiting (global, login, registration, upload, public forms, verification) · zod validation on every endpoint · Prisma parameterised queries · helmet headers · CSRF defence (custom header + Origin check + SameSite) · upload validation by size and **magic bytes** (JPG/PNG/PDF, 5 MB) · files served only after authorisation · AES-256-GCM encryption of bank account numbers (only last 4 digits shown) · Aadhaar number is never collected (an optional document upload only) · no card data ever touches the server (Razorpay handles it) · audit log of staff actions · Excel/CSV exports neutralise formula injection · production start-up guards · generic error messages.
Temporary passwords (staff/student accounts created or reset by an admin, and bulk imports) are shown **once** in the UI and never stored in plain text.

## 7. Project structure
```
backend/
  prisma/            schema.prisma, migrations/, seed.ts
  scripts/           smoke-test.ts, gen-migration-sql.ts
  src/config/        env + permission catalogue
  src/lib/           prisma, crypto, ids, files, storage, pagination, audit
  src/middleware/    auth/RBAC, security, errors
  src/services/      payments, students, scholarship-flow, notify, messaging, reports, stats, pdf…
  src/routes/        auth, public, student, common, webhooks, admin/*
frontend/
  src/lib/           api client, auth, toast, hooks, formatters
  src/components/    ui kit, charts, logo, notification bell
  src/layouts/       public + role-themed portal layout
  src/pages/         public/, student/, admin/
docs/                see DEPLOYMENT-NOTES.md
scripts/backup.sh
```
Database: 28 tables (the 20 required entities plus password resets, courses, documents/transactions, ticket messages, contact messages, testimonials, success stories, counters).

## 8. Commands
| | |
|---|---|
| Backend dev / build / start | `npm run dev` / `npm run build` / `npm start` |
| Backend typecheck, smoke test | `npm run typecheck` / `npm run smoke` |
| DB | `npm run db:migrate:deploy`, `npm run db:seed`, `npm run db:studio` |
| Frontend dev / build | `npm run dev` / `npm run build` |

Bulk import: Students → *Import Excel* (download the template there). Duplicate prevention: mobile, email and PRN (per college) are unique. Students → *Find duplicates* lists records sharing the same name + date of birth.

### Speed on remote DB (Neon)
The Prisma client uses the `relationJoins` preview feature, so list pages (students, payments, applications) load related data in 1–2 SQL round trips instead of 5–7. Run `npx prisma generate` after upgrading (`npm install` does it via postinstall if configured).
