# API reference – registration workflow release

Base: `/api`. Auth = HTTP-only `sid` cookie from `POST /api/auth/login {loginId,password}`. Every state-changing request must send `X-Requested-With: XMLHttpRequest` and an `Origin` equal to `FRONTEND_URL` (CSRF). Errors: `{error:{code,message,fieldErrors?}}`. Roles: SUPER_ADMIN, ADMIN (permission based), COLLEGE (own college only), STUDENT (own data only). Legacy endpoints (auth, public site, scholarships, awards, payments gateway, reports, settings…) are unchanged.

## Student – `/api/student/flow` (STUDENT)
| Method & path | Purpose |
|---|---|
| GET `/payment` | fee, mode, current payment status/history/reject reason |
| GET `/payment/qr` | QR image configured by Admin (authenticated) |
| POST `/payment/submit` (multipart `file`, `reference` = UTR) | upload screenshot -> status PENDING_VERIFICATION, unique reference ID; duplicate UTR rejected (409) |
| GET `/payment/proof` | own screenshot |
| GET `/overview` | registration status + the 5 ordered sections state |
| GET `/confirmation.pdf` | branded confirmation PDF (only after Admin verification) |
| GET `/instructions`, `/instructions/:id/file` | published Important Documents (preview/download) |
| GET/PUT `/form`, POST `/form/validate`, `/form/submit`, `/form/reset`, `/form/request-correction`, GET `/form/versions`, `/form.pdf` | 39-field final form: draft, server validation, lock on submit, versioned corrections, PDF |
| GET `/documents`, POST/DELETE `/documents/:slot`, GET `/documents/:id/file` | 14 slots (13 categories, Aadhaar front/back separate); max 300 KB, MIME + magic-byte check; replace keeps history |
| POST `/submit` | final submission -> application ID, locks, notifies Admin |

## Admin – `/api/admin` (permission in brackets)
| Path | Purpose |
|---|---|
| GET/PUT `/payment-qr/config`, POST/GET `/payment-qr/image` | QR, UPI id, fee, instructions, mode QR/ONLINE (settings) |
| GET `/payment-qr/queue?status&q`, GET `/payment-qr/:id`, `/:id/proof`, POST `/:id/approve`, `/:id/reject` | verification queue/history/download (payments.verify) |
| GET/POST `/info-docs`, PUT `/info-docs/:id`, POST `/info-docs/:id/replace`, GET `/info-docs/:id/file` | upload / replace / publish / archive instructions (documents.manage) |
| GET `/docs/colleges`, `/docs/colleges/:id/students`, `/docs/students/:id`, `/docs/documents/:docId/file` | ALL STUDENT DOCUMENTS drill-down (documents.manage) |
| POST `/docs/documents/:docId/review {action:VERIFY|REJECT|REUPLOAD, remarks}`; POST `/docs/students/:id/application-status` | review + status changes |
| GET `/docs/students/:id/info.pdf`, `/documents.zip` | download record / all documents |
| GET `/finance/summary?fy`, `/finance/colleges/:id?fy`, `/finance/receipts`, `/finance/reconcile` | central dashboard (poll every 20 s) |
| POST `/finance/receipts/:id/verify|reject` | verify scholarship receipts (payments.verify) |
| GET `/finance/ledger`, POST `/finance/ledger/:id/adjust` | immutable ledger; adjustments = new ADJUSTMENT rows (finance.audit; adjust: SUPER_ADMIN) |
| GET `/finance/reports/audit?scope=consolidated|college&collegeId&fy&format=pdf|xlsx` | audit reports |
| POST/GET `/announcements`, GET `/announcements/:id/recipients`, POST `/:id/close`, `/run-reminders` | notification composer (notifications.send) |
| POST `/settings/logo`, PUT `/settings/consultancy` | logo, footer note, contact details |

## College – `/api/college` (COLLEGE; always scoped to own college)
`GET /analytics?fy` · `GET /records` (search, sort, filters) · `GET|POST /receipts` (entered as PENDING; counted only after Admin verification) · `GET /reports?kind=summary|yearwise|students|recipients|nonrecipients|applications|incomplete|unmatched&fy&format=pdf|xlsx`.

## Messages – `/api/announcements` (STUDENT, COLLEGE)
`GET /` (with unread/pending/overdue counts) · `POST /:id/read` · `POST /:id/complete`.

## Definitions (server side)
FY = 1 May – 30 Apr (UTC). Received = verified scholarship receipts. Distributed = Admin-approved awards. Outstanding = max(distributed − received, 0). Recipients = students with a verified receipt up to FY end. Pending applications = SUBMITTED/UNDER_REVIEW; waiting = CORRECTION_REQUIRED/DOCUMENTS_VERIFIED. Unverified receipts are never counted.
