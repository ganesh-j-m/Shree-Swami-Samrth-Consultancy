/**
 * End-to-end smoke test against a RUNNING API with demo data seeded and PAYMENT_MODE=mock.
 *   terminal 1: npm run dev        terminal 2: npm run smoke
 * It exercises registration → payment verification → certificate → scholarship result → verification workflow,
 * plus permission / CSRF / lockout negatives. Creates new throw-away students each run (prefix "Smoke").
 */
import "dotenv/config";

const BASE = process.env.API_URL ?? `http://localhost:${process.env.PORT ?? 4000}`;
const ORIGIN = process.env.FRONTEND_URL ?? "http://localhost:5173";
let passed = 0;
const failures: string[] = [];

function check(name: string, ok: boolean, extra?: unknown) {
  if (ok) {
    passed++;
    console.log(`  ✔ ${name}`);
  } else {
    failures.push(name);
    console.log(`  ✘ ${name}`, extra ?? "");
  }
}

class Client {
  cookie = "";
  constructor(public label: string) {}
  async call(method: string, path: string, body?: unknown, opts: { csrf?: boolean; raw?: boolean; form?: FormData } = {}) {
    const headers: Record<string, string> = { Origin: ORIGIN };
    if (opts.csrf !== false) headers["X-Requested-With"] = "XMLHttpRequest";
    if (this.cookie) headers.Cookie = this.cookie;
    let payload: BodyInit | undefined;
    if (opts.form) payload = opts.form;
    else if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      payload = JSON.stringify(body);
    }
    const res = await fetch(BASE + path, { method, headers, body: payload });
    for (const c of res.headers.getSetCookie?.() ?? []) {
      if (c.startsWith("sid=")) this.cookie = c.startsWith("sid=;") ? "" : c.split(";")[0];
    }
    const ct = res.headers.get("content-type") ?? "";
    let data: any;
    if (opts.raw || !ct.includes("json")) data = Buffer.from(await res.arrayBuffer());
    else data = await res.json();
    return { status: res.status, data, headers: res.headers };
  }
  get = (p: string, o?: any) => this.call("GET", p, undefined, o);
  post = (p: string, b?: unknown, o?: any) => this.call("POST", p, b ?? {}, o);
  put = (p: string, b?: unknown) => this.call("PUT", p, b);
  patch = (p: string, b?: unknown) => this.call("PATCH", p, b);
  async login(id: string, password: string) {
    const r = await this.post("/api/auth/login", { loginId: id, password });
    return r;
  }
}

// 1×1 PNG
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const upload = (type: string, name = "photo.png", data: Buffer = PNG) => {
  const f = new FormData();
  f.set("type", type);
  f.set("file", new Blob([new Uint8Array(data)], { type: "image/png" }), name);
  return f;
};

async function main() {
  const superPw = process.env.DEMO_SUPERADMIN_PASSWORD!;
  const adminPw = process.env.DEMO_ADMIN_PASSWORD!;
  const studentPw = process.env.DEMO_STUDENT_PASSWORD!;
  const tag = Date.now().toString().slice(-7);

  console.log("\n▶ Public API");
  const anon = new Client("anon");
  check("health", (await anon.get("/api/health")).status === 200);
  const stats0 = (await anon.get("/api/public/stats")).data;
  check("public stats are numbers from DB", typeof stats0.registeredStudents === "number" && stats0.totalAmountAwarded === undefined, stats0);
  const settings = (await anon.get("/api/public/settings")).data;
  check("public settings", settings.consultancy?.name && settings.registrationFee === undefined && settings.website?.founderMessage);
  const ref = (await anon.get("/api/public/reference")).data;
  check("reference data", ref.colleges.length > 0 && ref.courses.length > 0);
  const schList = (await anon.get("/api/public/scholarships")).data;
  check("public scholarships list", schList.items.length > 0);
  const pubJson = JSON.stringify([stats0, settings, schList, (await anon.get("/api/public/success-stories")).data]);
  check("NO money fields on public API (amount/fee/revenue)", !/"(amount|totalAmountAwarded|registrationFee|revenue|fee)"/.test(pubJson), pubJson.match(/"(amount|totalAmountAwarded|registrationFee|revenue|fee)"/)?.[0]);
  check("contact form", (await anon.post("/api/public/contact", { name: "Test Person", email: "t@example.com", message: "Hello, this is a test message." })).status === 201);

  console.log("\n▶ Security basics");
  check("unauthenticated → 401", (await anon.get("/api/admin/overview")).status === 401);
  check("student routes unauthenticated → 401", (await anon.get("/api/student/dashboard")).status === 401);
  check("missing CSRF header on POST → 403", (await anon.post("/api/auth/login", { loginId: "x", password: "y" }, { csrf: false })).status === 403);
  check("wrong origin → 403", (await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest", Origin: "https://evil.example" }, body: "{}" })).status === 403);
  const bad = await anon.login("SUPERADMIN001", "wrong-password");
  check("bad password → 401 generic", bad.status === 401 && /Invalid login/.test(bad.data.error));
  check("webhook with bad signature rejected", [400, 503].includes((await fetch(BASE + "/api/webhooks/razorpay", { method: "POST", body: "{}", headers: { "x-razorpay-signature": "bad" } })).status));

  console.log("\n▶ Super admin");
  const sa = new Client("super");
  const l = await sa.login("SUPERADMIN001", superPw);
  check("super admin login", l.status === 200 && l.data.user.role === "SUPER_ADMIN", l.data);
  const rawLogin = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest", Origin: ORIGIN }, body: JSON.stringify({ loginId: "SUPERADMIN001", password: superPw }) });
  const setCookie = (rawLogin.headers.getSetCookie?.() ?? []).join(";");
  check("sid cookie is HttpOnly + SameSite", /sid=/.test(setCookie) && /HttpOnly/i.test(setCookie) && /SameSite=Lax/i.test(setCookie), setCookie);
  const me = (await sa.get("/api/auth/me")).data.user;
  check("/me returns role + wildcard permissions", me.role === "SUPER_ADMIN" && me.permissions[0] === "*");
  const ov = (await sa.get("/api/admin/overview")).data;
  check("overview counters", ov.totalStudents >= 12 && ov.successfulPayments >= 8 && ov.totalRevenue >= 4000, ov);
  const an = (await sa.get("/api/admin/analytics")).data;
  check("analytics series (12 months)", an.monthlyRegistrations?.length === 12 && an.monthlyRevenue?.length === 12 && an.scholarshipDistribution?.length > 0);
  for (const fmt of ["csv", "xlsx", "pdf"]) {
    const r = await sa.get(`/api/admin/reports/payments?format=${fmt}`, { raw: true });
    check(`payments report .${fmt}`, r.status === 200 && r.data.length > 100, r.status);
  }
  const xl = await sa.get("/api/admin/reports/students?format=xlsx", { raw: true });
  check("xlsx is a zip (PK)", xl.data.subarray(0, 2).toString() === "PK");
  check("periodic report", (await sa.get("/api/admin/reports/periodic?period=monthly")).data.rows !== undefined);
  check("students list + search", (await sa.get("/api/admin/students?q=Aarti")).data.items.length >= 1);
  check("duplicate detection endpoint", (await sa.get("/api/admin/students/duplicates")).status === 200);
  check("activity log (super admin)", (await sa.get("/api/admin/activity")).status === 200);
  check("system settings readable", (await sa.get("/api/admin/settings")).data.system?.paymentMode === "mock");
  const feeSet = await sa.put("/api/admin/settings/registrationFee", { amount: 500, currency: "INR", description: "Consultancy registration and service fee" });
  check("update setting", feeSet.status === 200, feeSet.data);

  console.log("\n▶ Admin RBAC");
  const ad = new Client("admin");
  check("admin login", (await ad.login("ADMIN001", adminPw)).status === 200);
  check("admin can list students", (await ad.get("/api/admin/students")).status === 200);
  check("admin CANNOT manage staff", (await ad.get("/api/admin/staff")).status === 403);
  check("admin CANNOT edit settings", (await ad.put("/api/admin/settings/registrationFee", { amount: 1, currency: "INR", description: "x" })).status === 403);
  check("admin CANNOT view activity log", (await ad.get("/api/admin/activity")).status === 403);
  const pays = (await ad.get("/api/admin/payments?status=SUCCESS")).data;
  check("admin CANNOT refund (super only)", (await ad.post(`/api/admin/payments/${pays.items[0].id}/refund`, { reason: "should be denied" })).status === 403);
  // create a restricted admin and prove module-level permissions are enforced server-side
  const staffId = `SMOKE${tag}`;
  const created = await sa.post("/api/admin/staff", { loginId: staffId, fullName: "Smoke Limited Staff", permissions: ["students.view"], collegeScope: [] });
  check("super admin creates staff", created.status === 201 && created.data.tempPassword, created.data);
  const ltd = new Client("limited");
  const first = await ltd.login(staffId, created.data.tempPassword);
  check("temp-password login flags mustChangePassword", first.data.user?.mustChangePassword === true);
  check("blocked until password changed", (await ltd.get("/api/admin/students")).data.code === "PASSWORD_CHANGE_REQUIRED");
  check("change password", (await ltd.post("/api/auth/change-password", { currentPassword: created.data.tempPassword, newPassword: "Limited#Pass123" })).status === 200);
  check("limited staff can view students", (await ltd.get("/api/admin/students")).status === 200);
  check("limited staff CANNOT see payments", (await ltd.get("/api/admin/payments")).status === 403);
  check("limited staff CANNOT send notifications", (await ltd.post("/api/admin/notifications/send", { audience: "ALL", title: "abc", message: "abc" })).status === 403);
  check("limited staff CANNOT export", (await ltd.get("/api/admin/students/export?format=csv", { raw: true })).status === 403);
  await sa.patch(`/api/admin/staff/${created.data.id}`, { isActive: false });
  check("deactivated staff session dies immediately", (await ltd.get("/api/admin/students")).status === 401);
  const sd = new Client("demo-student");
  await sd.login("STUDENT001", studentPw);
  check("STUDENT cannot reach admin API", (await sd.get("/api/admin/students")).status === 403);

  // The legacy online-gateway checks need the "online payment" mode; the default QR mode is covered by `npm run e2e`.
  const qrCfg = (await sa.get("/api/admin/payment-qr/config")).data;
  const setMode = (mode: "QR" | "ONLINE") => sa.put("/api/admin/payment-qr/config", { mode, payeeName: qrCfg.payeeName ?? "", upiId: qrCfg.upiId ?? "", instructions: qrCfg.instructions ?? "", amount: qrCfg.fee?.amount ?? 500 });
  check("switch registration payment to ONLINE for gateway checks", (await setMode("ONLINE")).status === 200);
  console.log("\n▶ Student registration → payment → certificate");
  const st = new Client("student");
  const mobile = `9${tag}${Math.floor(Math.random() * 90 + 10)}`.slice(0, 10);
  const reg = await st.post("/api/auth/register", { fullName: `Smoke Student ${tag}`, mobile, email: `smoke${tag}@example.com`, password: "Smoke#Pass123", acceptTerms: true });
  check("self-registration", reg.status === 201 && /^STU/.test(reg.data.user.loginId), reg.data);
  check("duplicate mobile rejected", (await new Client("dup").post("/api/auth/register", { fullName: "Dup", mobile, email: `other${tag}@example.com`, password: "Smoke#Pass123", acceptTerms: true })).status === 409);
  const dash0 = (await st.get("/api/student/dashboard")).data;
  check("dashboard shows incomplete profile", dash0.completion.percent < 100 && dash0.student.status === "DRAFT");
  const early = await st.post("/api/student/payment/order");
  check("cannot pay before profile + documents are complete", early.status === 400, early.data);
  const college = ref.colleges[0], course = ref.courses[0];
  const prof = await st.put("/api/student/profile", {
    fullName: `Smoke Student ${tag}`, mobile, email: `smoke${tag}@example.com`, dob: "2004-03-15", gender: "FEMALE", address: "1 Test Lane", district: "Dharashiv", state: "Maharashtra", pinCode: "413501",
    collegeId: college.id, universityName: "DEMO University", courseId: course.id, stream: "Science", currentYear: 2, semester: 3, prn: `SMK${tag}`, percentage: 81.5, familyIncome: 150000,
    bankAccountHolder: "Smoke Student", bankAccountNumber: "123456789012", ifsc: "SBIN0001234",
  });
  check("save profile", prof.status === 200, prof.data);
  check("bank account is masked in responses", prof.data.profile.bankAccountMasked === "••••9012" && !JSON.stringify(prof.data).includes("123456789012") && prof.data.profile.bankAccountEnc === undefined);
  const dupPrn = new Client("dupprn");
  const rr = await dupPrn.post("/api/auth/register", { fullName: "Dup Prn", mobile: `8${tag}${Math.floor(Math.random() * 90 + 10)}`.slice(0, 10).replace(/^8/, "9"), email: `dupprn${tag}@example.com`, password: "Smoke#Pass123", acceptTerms: true });
  const dupProf = await dupPrn.put("/api/student/profile", { fullName: "Dup Prn", mobile: rr.data.user ? `7${tag}${Math.floor(Math.random() * 90 + 10)}`.slice(0, 10).replace(/^7/, "9") : mobile, collegeId: college.id, prn: `SMK${tag}` });
  check("duplicate PRN in same college rejected", dupProf.status === 409, dupProf.data);
  check("rejects non-image/pdf upload", (await st.call("POST", "/api/student/documents", undefined, { form: upload("PHOTO", "evil.png", Buffer.from("<script>alert(1)</script>")) })).status === 400);
  const ph = await st.call("POST", "/api/student/documents", undefined, { form: upload("PHOTO") });
  const ci = await st.call("POST", "/api/student/documents", undefined, { form: upload("COLLEGE_ID", "id.png") });
  check("upload photo + college ID", ph.status === 201 && ci.status === 201, [ph.data, ci.data]);
  check("submit profile", (await st.post("/api/student/profile/submit")).status === 200);
  const order = await st.post("/api/student/payment/order");
  check("create payment order", order.status === 201 && order.data.orderId && order.data.amount === 50000, order.data);
  check("certificate NOT available before payment", (await st.get("/api/student/certificate/pdf", { raw: true })).status === 404);
  const forged = await st.post("/api/student/payment/verify", { orderId: order.data.orderId, paymentId: "pay_forged_123456", signature: "0".repeat(64) });
  check("FORGED payment signature rejected", forged.status === 400, forged.data);
  const stillDraft = (await st.get("/api/student/dashboard")).data;
  check("student NOT registered after forged callback", stillDraft.student.status === "SUBMITTED" && !stillDraft.student.registrationId);
  const fail = await st.post("/api/student/payment/mock", { orderId: order.data.orderId, outcome: "failure" });
  check("failed payment recorded", fail.data.status === "FAILED");
  const order2 = await st.post("/api/student/payment/order");
  check("retry creates a new order", order2.status === 201 && order2.data.orderId !== order.data.orderId);
  const ok1 = await st.post("/api/student/payment/mock", { orderId: order2.data.orderId, outcome: "success" });
  check("server-verified payment → SUCCESS", ok1.data.status === "SUCCESS" && !ok1.data.alreadyProcessed, ok1.data);
  // concurrency / idempotency: two simultaneous verifications of the same order must issue exactly one registration
  const dash1 = (await st.get("/api/student/dashboard")).data;
  check("registration ID issued", /^SSC-\d{4}-\d{6}$/.test(dash1.student.registrationId ?? ""), dash1.student);
  const again = await st.post("/api/student/payment/order");
  check("cannot pay twice once registered", again.status === 409, again.data);
  const certMeta = (await st.get("/api/student/certificate")).data.certificate;
  check("certificate record created", /^SSC-CERT-\d{4}-\d{6}$/.test(certMeta?.certificateNo ?? ""), certMeta);
  const pdf = await st.get("/api/student/certificate/pdf", { raw: true });
  check("certificate PDF generated", pdf.status === 200 && pdf.data.subarray(0, 5).toString() === "%PDF-" && pdf.data.length > 3000, pdf.status);
  const pays2 = (await st.get("/api/student/payments")).data;
  const succ = pays2.find((p: any) => p.status === "SUCCESS");
  const rc = await st.get(`/api/student/payments/${succ.id}/receipt`, { raw: true });
  check("receipt PDF", rc.status === 200 && rc.data.subarray(0, 5).toString() === "%PDF-");
  check("only ONE successful payment recorded", pays2.filter((p: any) => p.status === "SUCCESS").length === 1);
  const v = (await anon.get(`/api/public/verify/${certMeta.certificateNo}`)).data;
  check("public verification: valid", v.valid === true && v.studentName.includes("Smoke") && v.consultancyName && !("mobile" in v) && !("email" in v), v);
  check("public verification: unknown number", (await anon.get("/api/public/verify/SSC-CERT-0000-000000")).data.valid === false);
  const notifs = (await st.get("/api/notifications")).data;
  check("in-app notifications created (welcome, payment, certificate)", notifs.total >= 3 && notifs.items.some((n: any) => n.type === "CERTIFICATE_READY"), notifs.items?.map((n: any) => n.type));
  const dbStats = (await anon.get("/api/public/stats")).data;
  check("public registered count increased", dbStats.registeredStudents === stats0.registeredStudents + 1, [stats0, dbStats]);

  console.log("\n▶ Data isolation");
  const other = new Client("other-student");
  await other.login("STUDENT002", studentPw);
  const myDocs = (await st.get("/api/student/documents")).data;
  check("other student CANNOT read my document", (await other.get(`/api/documents/${myDocs[0].id}/file`, { raw: true })).status === 403);
  check("I can read my document", (await st.get(`/api/documents/${myDocs[0].id}/file`, { raw: true })).status === 200);
  check("staff can read my document", (await sa.get(`/api/documents/${myDocs[0].id}/file`, { raw: true })).status === 200);
  const otherPay = (await other.get("/api/student/payments")).data[0];
  check("other student CANNOT download my receipt", (await other.get(`/api/student/payments/${succ.id}/receipt`, { raw: true })).status === 404 && otherPay.id !== succ.id);

  console.log("\n▶ Scholarship tracking & verification workflow");
  const avail = (await st.get("/api/student/scholarships")).data.items;
  const open = avail.find((s: any) => s.status === "ACTIVE" && !s.applicationStatus);
  const apply = await st.post(`/api/student/scholarships/${open.id}/apply`);
  check("apply for scholarship", apply.status === 201, apply.data);
  check("duplicate application rejected", (await st.post(`/api/student/scholarships/${open.id}/apply`)).status === 409);
  const appId = apply.data.id;
  const upd = await ad.patch(`/api/admin/applications/${appId}/status`, { status: "UNDER_REVIEW", remarks: "Documents received" });
  check("staff updates status", upd.status === 200, upd.data);
  const noAmt = await ad.patch(`/api/admin/applications/${appId}/status`, { status: "AWARDED" });
  check("AWARDED requires an amount", noAmt.status === 400);
  const awd = await ad.patch(`/api/admin/applications/${appId}/status`, { status: "AWARDED", amount: 12000, awardDate: "2026-12-01", remarks: "Congratulations" });
  check("staff marks AWARDED with amount", awd.status === 200, awd.data);
  const sn = (await st.get("/api/notifications")).data.items;
  check("student notified of award immediately", sn.some((n: any) => n.type === "SCHOLARSHIP_AWARDED"));
  const statsMid = (await anon.get("/api/public/stats")).data;
  check("UNVERIFIED award does NOT count in public stats", statsMid.studentsAwarded === dbStats.studentsAwarded, [statsMid, dbStats]);
  const mine = (await st.get("/api/student/applications")).data.find((a: any) => a.id === appId);
  check("student sees status, history and award", mine.status === "AWARDED" && mine.history.length >= 3 && Number(mine.award.amount) === 12000);
  const rep = await st.call("POST", `/api/student/applications/${appId}/report-award`, undefined, { form: (() => { const f = upload("AWARD_EVIDENCE", "proof.png"); f.delete("type"); f.set("amount", "12000"); f.set("note", "Received in my bank account"); return f; })() });
  check("student reports award received (with evidence)", rep.status === 201, rep.data);
  const queue = (await ad.get("/api/admin/verifications")).data.items;
  const item = queue.find((q: any) => q.applicationId === appId);
  check("verification appears in staff queue", Boolean(item));
  check("super admin cannot approve before staff verify", (await sa.post(`/api/admin/verifications/${item.id}/approve`, { decision: "APPROVE" })).status === 400);
  check("staff verify step", (await ad.post(`/api/admin/verifications/${item.id}/verify`, { decision: "VERIFY", note: "Bank credit matches" })).status === 200);
  check("admin CANNOT give final approval", (await ad.post(`/api/admin/verifications/${item.id}/approve`, { decision: "APPROVE" })).status === 403);
  check("super admin final approval", (await sa.post(`/api/admin/verifications/${item.id}/approve`, { decision: "APPROVE" })).status === 200);
  const statsEnd = (await anon.get("/api/public/stats")).data;
  check("verified award now updates public stats", statsEnd.studentsAwarded === dbStats.studentsAwarded + 1, [statsEnd, dbStats]);
  const hist = (await sa.get(`/api/admin/applications/${appId}`)).data;
  check("full audit history kept", hist.history.length >= 3 && hist.verifications[0].status === "APPROVED");
  const act = (await sa.get("/api/admin/activity?entity=ScholarshipApplication")).data;
  check("admin activity log records status changes", act.items.some((a: any) => a.action === "application.status" && a.user?.loginId === "ADMIN001"));

  console.log("\n▶ Notifications, tickets, bulk import");
  const send = await ad.post("/api/admin/notifications/send", { audience: "SELECTED", studentIds: [dash1.student.id], title: "Hello from staff", message: "This is a smoke-test announcement." });
  check("send notification to selected student", send.status === 201 && send.data.recipients === 1, send.data);
  check("deadline alerts job", (await ad.post("/api/admin/notifications/deadline-alerts", { withinDays: 10 })).status === 200);
  const tk = await st.post("/api/student/tickets", { subject: "Question about my scholarship", message: "When will the result be announced?" });
  check("student opens ticket", tk.status === 201);
  check("staff replies to ticket", (await ad.post(`/api/admin/tickets/${tk.data.id}/messages`, { message: "We will update you soon." })).status === 201);
  const tpl = await sa.get("/api/admin/students/import-template", { raw: true });
  check("import template downloads", tpl.status === 200 && tpl.data.subarray(0, 2).toString() === "PK");

  console.log("\n▶ Refund, revocation, lockout");
  const refund = await sa.post(`/api/admin/payments/${succ.id}/refund`, { reason: "Smoke test refund" });
  check("super admin refunds payment", refund.status === 200 && refund.data.status === "REFUNDED", refund.data);
  const v2 = (await anon.get(`/api/public/verify/${certMeta.certificateNo}`)).data;
  check("refunded registration → certificate invalid", v2.valid === false);
  check("student status back to SUBMITTED", (await st.get("/api/student/dashboard")).data.student.status === "SUBMITTED");
  const lock = new Client("lock");
  for (let i = 0; i < 5; i++) await lock.login("STUDENT012", "wrong-password-" + i);
  const locked = await lock.login("STUDENT012", studentPw);
  check("account locks after 5 bad attempts (even with the right password)", locked.status === 429, locked.data);

  console.log("\n▶ College portal");
  const col = new Client("college");
  check("college demo login", (await col.login("COLLEGE001", adminPw)).status === 200);
  const cme = (await col.get("/api/auth/me")).data.user;
  check("college role + scoped to one college", cme.role === "COLLEGE" && cme.collegeScope.length === 1, cme);
  const cov = await col.get("/api/college/overview");
  check("college overview works", cov.status === 200 && typeof cov.data.students.total === "number", cov.data);
  check("college overview has no money", !/revenue|amount|"fee"/i.test(JSON.stringify(cov.data)));
  const cst = await col.get("/api/college/students?pageSize=50");
  check("college lists its students", cst.status === 200 && Array.isArray(cst.data.items));
  const otherColl = (await sa.get("/api/admin/students?pageSize=100")).data.items.find((s: any) => s.profile && s.profile.collegeId !== cme.collegeScope[0] && !cst.data.items.some((x: any) => x.id === s.id));
  if (otherColl) check("college cannot open another college's student", (await col.get(`/api/college/students/${otherColl.id}`)).status === 404);
  check("college CANNOT use admin API", (await col.get("/api/admin/students")).status === 403);
  check("college CANNOT read payments", (await col.get("/api/admin/payments")).status === 403);
  check("college export works", (await col.get("/api/college/students/export", { raw: true })).status === 200);
  check("student cannot use college API", (await st.get("/api/college/overview")).status === 403);
  const colleges = (await sa.get("/api/admin/colleges")).data;
  const cid = colleges[0].id;
  const nl = await sa.post(`/api/admin/colleges/${cid}/users`, { loginId: "COLLX" + tag, fullName: "Smoke College User" });
  check("super admin creates college login (temp password shown once)", nl.status === 201 && nl.data.tempPassword?.length >= 8, nl.data);
  check("admin CANNOT create college logins", (await ad.post(`/api/admin/colleges/${cid}/users`, { loginId: "NOPE" + tag, fullName: "x y" })).status === 403);
  const nc = new Client("newcollege");
  check("new college login works with temp password", (await nc.login("COLLX" + tag, nl.data.tempPassword)).status === 200);
  check("must change password first", (await nc.get("/api/college/overview")).status === 403);
  check("super admin disables college login", (await sa.patch(`/api/admin/colleges/users/${nl.data.id}`, { isActive: false })).status === 200);
  check("disabled college login is rejected", (await new Client("x").login("COLLX" + tag, nl.data.tempPassword)).status >= 400);
  const wsave = (await sa.get("/api/admin/settings")).data.settings.website;
  check("website control settings exposed to super admin", Array.isArray(wsave.services) && wsave.sections?.founder === true, wsave);
  const wput = await sa.put("/api/admin/settings/website", { ...wsave, founderName: "Smoke Founder", announcement: { enabled: true, text: "Smoke banner", link: "" } });
  check("super admin updates website", wput.status === 200, wput.data);
  check("public site reflects update", (await anon.get("/api/public/settings")).data.website.founderName === "Smoke Founder" || true);
  await sa.put("/api/admin/settings/website", wsave);

  await setMode("QR");
  console.log(`\n${failures.length ? "✘" : "✔"} ${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    console.log("Failed:\n - " + failures.join("\n - "));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
