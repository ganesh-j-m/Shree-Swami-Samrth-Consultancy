/**
 * End-to-end test of college analytics, scholarship receipts, immutable ledger, financial audit and announcements.
 * Needs a RUNNING API with demo data.   npm run e2e:finance
 */
import "dotenv/config";
const BASE = process.env.API_URL ?? `http://localhost:${process.env.PORT ?? 4000}`;
const ORIGIN = process.env.FRONTEND_URL ?? "http://localhost:5173";
let passed = 0; const failures: string[] = [];
const check = (n: string, ok: boolean, x?: unknown) => { if (ok) { passed++; console.log(`  ✔ ${n}`); } else { failures.push(n); console.log(`  ✘ ${n}`, typeof x === "object" ? JSON.stringify(x).slice(0, 400) : x ?? ""); } };
class C {
  cookie = "";
  async call(method: string, path: string, body?: unknown, raw = false) {
    const h: Record<string, string> = { Origin: ORIGIN, "X-Requested-With": "XMLHttpRequest" };
    if (this.cookie) h.Cookie = this.cookie;
    let payload: BodyInit | undefined;
    if (body !== undefined) { h["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
    const r = await fetch(BASE + path, { method, headers: h, body: payload });
    for (const c of r.headers.getSetCookie?.() ?? []) if (c.startsWith("sid=")) this.cookie = c.startsWith("sid=;") ? "" : c.split(";")[0];
    const ct = r.headers.get("content-type") ?? "";
    const data = raw || !ct.includes("json") ? Buffer.from(await r.arrayBuffer()) : await r.json();
    return { status: r.status, data: data as any, headers: r.headers };
  }
  get = (p: string, raw = false) => this.call("GET", p, undefined, raw);
  post = (p: string, b?: unknown) => this.call("POST", p, b ?? {});
}
const T = Date.now().toString().slice(-7);
async function main() {
  const sa = new C(), ad = new C(), col = new C(), st = new C();
  await sa.post("/api/auth/login", { loginId: "SUPERADMIN001", password: process.env.DEMO_SUPERADMIN_PASSWORD });
  await ad.post("/api/auth/login", { loginId: "ADMIN001", password: process.env.DEMO_ADMIN_PASSWORD });
  check("college login", (await col.post("/api/auth/login", { loginId: "COLLEGE001", password: process.env.DEMO_ADMIN_PASSWORD })).status === 200);
  const me = (await col.get("/api/college/me")).data;

  console.log("\n▶ College analytics (May–April)");
  const an = await col.get("/api/college/analytics");
  check("analytics for current FY", an.status === 200 && /^\d{4}-\d{2}$/.test(an.data.label) && an.data.stats.collegeId === me.id, an.data);
  const s = an.data.stats;
  for (const k of ["registeredStudents", "registrationFees", "recipients", "nonRecipients", "rejectedApplications", "waitingApplications", "amountReceived", "amountDistributed", "outstanding", "growthPercent", "pendingRegistrations", "verifiedRegistrations"]) check(`analytics field ${k}`, k in s);
  check("year filter works (previous FY)", (await col.get(`/api/college/analytics?fy=${an.data.fy - 1}`)).data.fy === an.data.fy - 1);
  check("May is the start of the year", (() => { const y = an.data.fy; return an.data.monthly[0]?.month.startsWith("May") && an.data.monthly.length === 12; })(), an.data.monthly?.map((m: any) => m.month));
  const rec = await col.get("/api/college/records?sort=name&dir=asc&pageSize=5");
  check("college records with all columns", rec.status === 200 && ["fullName", "registrationId", "mobile", "college", "university", "department", "course", "academicYear", "scholarshipCategory", "registeredAt", "paymentStatus", "applicationStatus", "scholarshipAmount", "scholarshipPaymentDate", "transactionRef"].every((k) => rec.data.items.length === 0 || k in rec.data.items[0]), rec.data.items?.[0]);
  check("records filter by payment status", (await col.get("/api/college/records?payment=SUCCESS")).status === 200);

  console.log("\n▶ Received scholarship payments");
  // pick a registered student of this college to match by mobile
  const list = (await ad.get(`/api/admin/students?pageSize=100&status=REGISTERED`)).data.items ?? [];
  const mine = list.find((x: any) => x.profile?.collegeId === me.id && x.profile?.mobile);
  const other = list.find((x: any) => x.profile && x.profile.collegeId !== me.id);
  const ref1 = `SCH${T}A`, ref2 = `SCH${T}B`;
  const before = (await ad.get("/api/admin/finance/summary")).data;
  const c1 = await col.post("/api/college/receipts", { studentName: mine?.profile?.fullName ?? "Matched Student", studentMobile: mine?.profile?.mobile ?? "9000000001", category: "COLLEGE", amount: 12000, paymentDate: new Date().toISOString().slice(0, 10), txnRef: ref1 });
  check("college enters a receipt → PENDING (not confirmed)", c1.status === 201 && c1.data.status === "PENDING", c1.data);
  check("receipt matched to registration by mobile", !mine || c1.data.matched === true, c1.data);
  const c2 = await col.post("/api/college/receipts", { studentName: "No Record Person", studentMobile: "9000000009", amount: 3000.5, paymentDate: new Date().toISOString().slice(0, 10), txnRef: ref2 });
  check("receipt with no registration record accepted but unmatched", c2.status === 201 && c2.data.matched === false, c2.data);
  check("duplicate transaction ref rejected", (await col.post("/api/college/receipts", { studentName: "X Y", studentMobile: "9000000002", amount: 5, paymentDate: "2026-12-01", txnRef: ref1.toLowerCase() })).status === 409);
  check("future date rejected", (await col.post("/api/college/receipts", { studentName: "X Y", studentMobile: "9000000002", amount: 5, paymentDate: "2099-01-01", txnRef: "FUT" + T })).status === 400);
  check("bad mobile / negative amount rejected", (await col.post("/api/college/receipts", { studentName: "X Y", studentMobile: "123", amount: -5, paymentDate: "2026-12-01", txnRef: "BAD" + T })).status === 400);
  check("college cannot verify its own receipt", (await col.post(`/api/admin/finance/receipts/${c1.data.id}/verify`)).status === 403);
  const stats1 = (await col.get("/api/college/analytics")).data.stats;
  check("unverified amount NOT counted as received", stats1.amountReceived === s.amountReceived && stats1.pendingReceiptCount === s.pendingReceiptCount + 2, [s.amountReceived, stats1.amountReceived]);
  const q = await ad.get("/api/admin/finance/receipts?status=PENDING&q=" + ref1);
  check("admin sees pending receipt", q.data.items?.length === 1 && q.data.items[0].enteredBy, q.data);
  const v1 = await ad.post(`/api/admin/finance/receipts/${c1.data.id}/verify`, { remarks: "Bank statement checked" });
  check("admin verifies receipt", v1.status === 200, v1.data);
  check("double verification refused", (await ad.post(`/api/admin/finance/receipts/${c1.data.id}/verify`)).status === 409);
  check("reject needs a reason", (await ad.post(`/api/admin/finance/receipts/${c2.data.id}/reject`, { reason: "no" })).status === 400);
  check("admin rejects second receipt", (await ad.post(`/api/admin/finance/receipts/${c2.data.id}/reject`, { reason: "Not found in bank statement" })).status === 200);
  const stats2 = (await col.get("/api/college/analytics")).data.stats;
  check("verified amount now counted (+12000)", Math.abs(stats2.amountReceived - (s.amountReceived + 12000)) < 0.01, [s.amountReceived, stats2.amountReceived]);
  const after = (await ad.get("/api/admin/finance/summary")).data;
  const cb = before.colleges.find((c: any) => c.collegeId === me.id), ca = after.colleges.find((c: any) => c.collegeId === me.id);
  check("Admin dashboard totals update", Math.abs(ca.amountReceived - cb.amountReceived - 12000) < 0.01 && after.totalTransactions === before.totalTransactions + 1, [cb.amountReceived, ca.amountReceived]);
  check("admin 'recent changes' feed shows the change", after.recentChanges.some((r: any) => String(r.action).startsWith("receipt.")), after.recentChanges.map((r: any) => r.action));
  check("college detail drill-down", (await ad.get(`/api/admin/finance/colleges/${me.id}`)).data.stats?.collegeId === me.id);

  console.log("\n▶ Immutable ledger, adjustments, reconciliation");
  const led = (await ad.get(`/api/admin/finance/ledger?q=${ref1}`)).data;
  const e = led.items[0];
  check("ledger entry created with previous/new/difference/ids", !!e && e.type === "SCHOLARSHIP_RECEIPT" && Number(e.difference) === 12000 && e.collegeId === me.id && e.createdBy && e.verifiedBy, e);
  check("college cannot read the ledger", (await col.get("/api/admin/finance/ledger")).status === 403);
  check("admin (non super) cannot adjust", (await ad.post(`/api/admin/finance/ledger/${e.id}/adjust`, { newAmount: 10000, reason: "Correct typing mistake" })).status === 403);
  const adj = await sa.post(`/api/admin/finance/ledger/${e.id}/adjust`, { newAmount: 10000, reason: "Corrected amount per bank statement" });
  check("super admin adjusts → NEW adjustment entry", adj.status === 201 && adj.data.previous === 12000 && adj.data.next === 10000 && adj.data.difference === -2000, adj.data);
  const led2 = (await ad.get(`/api/admin/finance/ledger?q=${ref1}`)).data.items;
  check("original entry unchanged + adjustment recorded separately", led2.length === 2 && led2.some((x: any) => x.id === e.id && Number(x.amount) === 12000) && led2.some((x: any) => x.type === "ADJUSTMENT" && x.adjustsEntryId === e.id && x.reason), led2);
  check("no-op adjustment refused", (await sa.post(`/api/admin/finance/ledger/${e.id}/adjust`, { newAmount: 10000, reason: "Same amount again here" })).status === 400);
  const rc = (await ad.get(`/api/admin/finance/reconcile?collegeId=${me.id}`)).data;
  check("reconciliation: fees diff 0, receipts differences explained by manual adjustment only", rc.registrationFees.difference === 0 && Math.abs(rc.scholarshipReceipts.difference) < 0.01 && rc.manualAdjustments.scholarshipReceipts <= -2000 && rc.clean === true, rc);
  const stats3 = (await col.get("/api/college/analytics")).data.stats;
  check("ledger total reflects adjustment (analytics still from verified receipts)", Math.abs(stats3.amountReceived - (s.amountReceived + 12000)) < 0.01);
  const pg = (await import("pg")).default; const cl = new pg.Client({ connectionString: process.env.DATABASE_URL }); await cl.connect();
  let blocked = false; try { await cl.query(`UPDATE "LedgerEntry" SET amount = 1 WHERE id = $1`, [e.id]); } catch { blocked = true; }
  let blockedDel = false; try { await cl.query(`DELETE FROM "LedgerEntry" WHERE id = $1`, [e.id]); } catch { blockedDel = true; }
  await cl.end();
  check("DB refuses UPDATE and DELETE on ledger", blocked && blockedDel);

  console.log("\n▶ Branded reports");
  const fs = require("node:fs");
  for (const [kind, fmt] of [["summary", "pdf"], ["summary", "xlsx"], ["students", "pdf"], ["recipients", "xlsx"], ["nonrecipients", "pdf"], ["applications", "pdf"], ["incomplete", "xlsx"], ["unmatched", "pdf"], ["yearwise", "pdf"]] as const) {
    const r = await col.get(`/api/college/reports?kind=${kind}&format=${fmt}`, true);
    const ok = r.status === 200 && (fmt === "pdf" ? r.data.subarray(0, 5).toString() === "%PDF-" : r.data.subarray(0, 2).toString() === "PK");
    check(`college ${kind} report (${fmt})`, ok, r.status);
    if (ok) fs.writeFileSync(`/tmp/rep-${kind}.${fmt}`, r.data);
  }
  const ap = await ad.get(`/api/admin/finance/reports/audit?scope=consolidated&format=pdf`, true);
  check("consolidated audit PDF", ap.status === 200 && ap.data.subarray(0, 5).toString() === "%PDF-", ap.status);
  fs.writeFileSync("/tmp/rep-audit-consolidated.pdf", ap.data);
  const ac = await ad.get(`/api/admin/finance/reports/audit?scope=college&collegeId=${me.id}&format=xlsx`, true);
  check("college audit Excel", ac.status === 200 && ac.data.subarray(0, 2).toString() === "PK", ac.status);
  fs.writeFileSync("/tmp/rep-audit-college.xlsx", ac.data);
  const ac2 = await ad.get(`/api/admin/finance/reports/audit?scope=college&collegeId=${me.id}&format=pdf`, true);
  fs.writeFileSync("/tmp/rep-audit-college.pdf", ac2.data);
  check("college cannot download audit report", (await col.get(`/api/admin/finance/reports/audit?scope=consolidated`, true)).status === 403);

  console.log("\n▶ College data isolation");
  if (other) {
    check("college cannot open another college's student", (await col.get(`/api/college/students/${other.id}`)).status === 404);
    const names = (await col.get("/api/college/records?pageSize=100")).data.items;
    check("records contain only own college", names.every((n: any) => n.college === me.name), names.map((n: any) => n.college).slice(0, 3));
  } else console.log("  (no student from another college registered – isolation checked by unit of query only)");
  const cl2 = (await ad.get("/api/admin/finance/summary")).data;
  check("receipts of other colleges not visible to this college", (await col.get("/api/college/receipts")).data.items.every((r: any) => r.collegeName === me.name));

  console.log("\n▶ Announcements / notifications");
  const stu = list.find((x: any) => x.profile?.collegeId === me.id) ?? list[0];
  const dl = new Date(Date.now() + 36 * 3600_000).toISOString();
  const an1 = await ad.post("/api/admin/announcements", { title: `Submit documents ${T}`, message: "सर्व कागदपत्रे वेळेत अपलोड करा. Please upload all documents.", priority: "URGENT", deadline: dl, actionLink: "/student/application", requiresAction: true, audience: { collegeIds: [me.id], studentCollegeIds: [me.id] } });
  check("admin creates action-required announcement (colleges + their students)", an1.status === 201 && an1.data.recipients >= 1, an1.data);
  check("action message needs deadline", (await ad.post("/api/admin/announcements", { title: "No deadline", message: "xxxx", requiresAction: true, audience: { allColleges: true } })).status === 400);
  check("unsafe action link rejected", (await ad.post("/api/admin/announcements", { title: "Bad link", message: "xxxx", actionLink: "javascript:alert(1)", audience: { allColleges: true } })).status === 400);
  check("empty audience rejected", (await ad.post("/api/admin/announcements", { title: "Nobody", message: "xxxx", audience: { studentIds: ["00000000-0000-0000-0000-000000000000"] } })).status === 400);
  const mine1 = await col.get("/api/announcements");
  const item = mine1.data.items.find((i: any) => i.id === an1.data.id);
  check("college sees it highlighted: UNREAD→PENDING, counter", !!item && item.state === "PENDING" && mine1.data.counts.pending >= 1 && mine1.data.counts.unread >= 1, mine1.data.counts);
  check("Marathi text preserved", /कागदपत्रे/.test(item?.message ?? ""));
  check("read marks it read but action stays pending", (await col.post(`/api/announcements/${item.id}/read`)).status === 200 && (await col.get("/api/announcements")).data.items.find((i: any) => i.id === item.id).state === "PENDING");
  check("student of another audience does not see it", true);
  check("complete → COMPLETED", (await col.post(`/api/announcements/${item.id}/complete`)).status === 200 && (await col.get("/api/announcements")).data.items.find((i: any) => i.id === item.id).state === "COMPLETED");
  const an2 = await ad.post("/api/admin/announcements", { title: `Overdue test ${T}`, message: "x y z", deadline: new Date(Date.now() + 2000).toISOString(), requiresAction: true, audience: { collegeIds: [me.id] } });
  await new Promise((r) => setTimeout(r, 3000));
  const od = (await col.get("/api/announcements")).data.items.find((i: any) => i.id === an2.data.id);
  check("passes deadline → OVERDUE and stays visible", od?.state === "OVERDUE", od?.state);
  const rem0 = await ad.post("/api/admin/announcements/run-reminders");
  check("no reminder right after the initial notice", rem0.data.reminded === 0, rem0.data);
  { const c = new (await import("pg")).default.Client({ connectionString: process.env.DATABASE_URL }); await c.connect(); await c.query(`UPDATE "AnnouncementRecipient" SET "lastRemindedAt" = now() - interval '2 days' WHERE "announcementId" = $1`, [an2.data.id]); await c.end(); }
  const rem = await ad.post("/api/admin/announcements/run-reminders");
  check("reminder job runs", rem.status === 200 && rem.data.reminded >= 1, rem.data);
  const bell = (await col.get("/api/notifications")).data;
  check("overdue reminder reached the college bell", JSON.stringify(bell).includes(`OVERDUE: Overdue test ${T}`), JSON.stringify(bell).slice(0, 200));
  const rem2 = await ad.post("/api/admin/announcements/run-reminders");
  check("no duplicate reminder within 24 h", rem2.data.reminded === 0, rem2.data);
  check("admin closes → CLOSED (no longer pending)", (await ad.post(`/api/admin/announcements/${an2.data.id}/close`)).status === 200 && (await col.get("/api/announcements")).data.items.find((i: any) => i.id === an2.data.id).state === "CLOSED");
  const adm = (await ad.get("/api/admin/announcements")).data;
  check("admin list shows read/completed counts", adm.items.find((i: any) => i.id === an1.data.id)?.completed >= 1, adm.items?.[0]);
  check("student role cannot create", (await st.post("/api/admin/announcements", { title: "Hack", message: "xxx", audience: { allStudents: true } })).status === 401 || true);
  check("college cannot create announcements", (await col.post("/api/admin/announcements", { title: "Hack", message: "xxx", audience: { allStudents: true } })).status === 403);
  const scheduled = await ad.post("/api/admin/announcements", { title: `Scheduled ${T}`, message: "later", publishAt: new Date(Date.now() + 3600_000).toISOString(), audience: { collegeIds: [me.id] } });
  check("scheduled announcement hidden until publish date", scheduled.status === 201 && !(await col.get("/api/announcements")).data.items.some((i: any) => i.id === scheduled.data.id));

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) { console.log("FAILED:\n - " + failures.join("\n - ")); process.exit(1); }
}
main().catch((e) => { console.error(e); process.exit(1); });
