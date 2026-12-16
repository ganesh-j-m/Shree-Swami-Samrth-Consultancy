# Operations notes

* **Scaling out:** live notifications use in-process Server-Sent Events. With >1 API instance, add a Redis pub/sub bridge in `backend/src/services/notify.ts`, or rely on the 60-second polling fallback in the UI bell.
* **Scheduler:** enable on exactly one instance (`ENABLE_SCHEDULER=true`).
* **Key rotation:** `DATA_ENCRYPTION_KEY` encrypts bank account numbers. Rotating requires re-encrypting `StudentProfile.bankAccountEnc`; there is no automatic tool yet.
* **Fee changes:** apply to new payments only; existing receipts are unchanged.
* **Data retention:** deleted students/scholarships are soft-deleted (hidden, kept for audit). Add a retention job if your policy requires hard deletion.
* **Monitoring:** `GET /api/health` for uptime checks; logs go to stdout (use pm2/systemd/journald).
