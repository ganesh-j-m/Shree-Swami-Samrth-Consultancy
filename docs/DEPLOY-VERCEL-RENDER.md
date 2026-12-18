# Go-live: Vercel (frontend) + Render (backend) + Neon (DB)

Rule: Neon and Render in the SAME region (Singapore). Frontend calls `/api` on its own domain; Vercel rewrites it to Render, so the login cookie and CSRF check work.

## 1. Neon (database)
- Project region: Singapore. Copy the POOLED connection string (host has `-pooler`, `?sslmode=require`).
- First time only: run migrations + seed from your laptop with that string in backend/.env:
  `cd backend && npm install && npx prisma generate && npx prisma migrate deploy`
  Real data: do NOT run demo seed. Create the first Super Admin as per README.

## 2. Render (backend) - Web Service, region Singapore, plan Starter (free sleeps)
- Root directory: `backend`
- Build: `npm install && npx prisma generate && npm run build`
- Start: `npm start`
- Env vars:
  NODE_ENV=production
  DATABASE_URL=<Neon pooled string, in quotes>
  FRONTEND_URL=https://<your-vercel-domain>   (no trailing slash)
  TRUST_PROXY=true
  JWT_SECRET=<random 48+ chars>
  DATA_ENCRYPTION_KEY=<64 hex chars>   (openssl rand -hex 32)
  STORAGE_DRIVER=cloudinary, CLOUDINARY_URL=cloudinary://key:secret@cloud   (Render disk is wiped on deploy; local uploads are lost)
  PAYMENT_MODE=off   (use this if you only collect fees via the Admin-verified QR; the QR mode is the default in Admin settings)
  OR PAYMENT_MODE=razorpay, RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET   (production refuses to start without these)
  SMTP_* (email) optional
- Razorpay webhook URL: https://<render-domain>/api/payments/webhook (check README for the exact path)

## 2b. Upgrading a LIVE database to the registration-workflow release
1. Back up first: `cd backend && npm run backup` (needs `pg_dump`) or use Neon's branch/restore.
2. `npx prisma migrate deploy` (applies `0003_registration_workflow`; idempotent; also grants the new permissions payments.verify / finance.audit / documents.manage to existing Admin users) -- or run `prisma/migrations/0003_registration_workflow/migration.sql` with psql.
3. `npx prisma generate`, then push to GitHub; Render and Vercel redeploy.
4. Admin -> Registration payments -> QR settings: upload the QR image, set UPI id, fee and instructions.
5. Admin -> Settings -> Consultancy: set contact details, footer note and logo (used on every PDF/Excel).
Note: the hourly reminder job runs inside the API process, so it does not run while a free Render instance sleeps.

## 3. Vercel (frontend)
- Root directory: `frontend`, framework Vite, build `npm run build`, output `dist`.
- Edit `frontend/vercel.json`: replace YOUR-BACKEND.onrender.com with your Render URL.

## 4. Check
- https://<vercel-domain>/api/health -> ok, login works, upload a doc, check Render logs for `[slow]` lines.
