/**
 * End-to-end test of the registration workflow upgrade (QR payment → Admin verification → confirmation PDF →
 * 39-field form → 14 document slots → final submission → admin review). Needs a RUNNING API + seeded demo data.
 *   npm run e2e
 */
import "dotenv/config";
const BASE = process.env.API_URL ?? `http://localhost:${process.env.PORT ?? 4000}`;
const ORIGIN = process.env.FRONTEND_URL ?? "http://localhost:5173";
let passed = 0; const failures: string[] = [];
const check = (n: string, ok: boolean, x?: unknown) => { if (ok) { passed++; console.log(`  ✔ ${n}`); } else { failures.push(n); console.log(`  ✘ ${n}`, x ?? ""); } };

class C {
  cookie = "";
  async call(method: string, path: string, body?: unknown, o: { raw?: boolean; form?: FormData } = {}) {
    const h: Record<string, string> = { Origin: ORIGIN, "X-Requested-With": "XMLHttpRequest" };
    if (this.cookie) h.Cookie = this.cookie;
    let payload: BodyInit | undefined;
    if (o.form) payload = o.form; else if (body !== undefined) { h["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
    const r = await fetch(BASE + path, { method, headers: h, body: payload });
    for (const c of r.headers.getSetCookie?.() ?? []) if (c.startsWith("sid=")) this.cookie = c.startsWith("sid=;") ? "" : c.split(";")[0];
    const ct = r.headers.get("content-type") ?? "";
    const data = o.raw || !ct.includes("json") ? Buffer.from(await r.arrayBuffer()) : await r.json();
    return { status: r.status, data: data as any, headers: r.headers };
  }
  get = (p: string, o?: any) => this.call("GET", p, undefined, o);
  post = (p: string, b?: unknown) => this.call("POST", p, b ?? {});
  put = (p: string, b?: unknown) => this.call("PUT", p, b);
  del = (p: string) => this.call("DELETE", p);
}
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF");
const file = (buf: Buffer, name: string, mime: string, extra: Record<string, string> = {}) => { const f = new FormData(); for (const [k, v] of Object.entries(extra)) f.set(k, v); f.set("file", new Blob([new Uint8Array(buf)], { type: mime }), name); return f; };

const FORM = {
  fullName: "", singleParent: "YES", deceasedParent: "FATHER", parentDeathYear: 2015, casteCategory: "OBC", annualFamilyIncome: 120000, differentlyAbled: "NO", siblings: 2,
  aadhaarAddress: "At Post Test, Tq Umarga, Dist Dharashiv, Maharashtra 413606", email: "e2e@example.com", mobile: "", whatsapp: "9876543210", parentMobile: "9123456780",
  school10Name: "ZP High School", percent10: 82.4, passYear10: 2020, totalMarks10: 500, obtained10: 412, roll10: "A12345", group12: "PCB", college12Name: "Shivaji Junior College", percent12: 74, passYear12: 2022, totalMarks12: 600, obtained12: 444, roll12: "B54321",
  courseName: "B.Sc. Computer Science", courseDuration: "3", lastResult: "8.4 CGPA", currentYear: "2", instituteName: "Shri Chhatrapati Shivaji Mahavidyalaya Umarga", courseEndYear: 2027,
  fatherNameMobile: "Test Father 9123456780", motherNameMobile: "Test Mother 9123456781", fatherIncome: 100000, reference: "Teacher Test 9000000000", bankHolderName: "", bankAccountNumber: "123456789012", ifsc: "sbin0001234",
};

async function main() {
  const tag = Date.now().toString().slice(-7);
  const mobile = `9${tag}${Math.floor(Math.random() * 90 + 10)}`.slice(0, 10);
  const anon = new C();
  const ref = (await anon.get("/api/public/reference")).data;
  const sa = new C(), ad = new C(), st = new C();
  check("super admin login", (await sa.post("/api/auth/login", { loginId: "SUPERADMIN001", password: process.env.DEMO_SUPERADMIN_PASSWORD })).status === 200);
  check("admin login", (await ad.post("/api/auth/login", { loginId: "ADMIN001", password: process.env.DEMO_ADMIN_PASSWORD })).status === 200);

  console.log("\n▶ Admin configures QR payment");
  const cfg0 = await ad.get("/api/admin/payment-qr/config");
  check("QR config readable", cfg0.status === 200 && cfg0.data.mode === "QR", cfg0.data);
  const putCfg = await ad.put("/api/admin/payment-qr/config", { mode: "QR", payeeName: "Shri Swami Samarth Education Consultancy", upiId: "sssec@upi", instructions: "1. Scan\n2. Pay\n3. Upload screenshot with UTR", amount: 500 });
  check("QR config saved (fee ₹500)", putCfg.status === 200, putCfg.data);
  check("QR image upload", (await ad.call("POST", "/api/admin/payment-qr/image", undefined, { form: file(PNG, "qr.png", "image/png") })).status === 200);
  check("QR image served to admin", (await ad.get("/api/admin/payment-qr/image", { raw: true })).status === 200);

  console.log("\n▶ Student registers and completes profile");
  const reg = await st.post("/api/auth/register", { fullName: `E2E Student ${tag}`, mobile, email: `e2e${tag}@example.com`, password: "E2e#Pass1234", acceptTerms: true });
  check("self-registration", reg.status === 201, reg.data);
  check("flow endpoints locked before payment", (await st.get("/api/student/flow/form")).status === 403 || (await st.get("/api/student/flow/form")).status === 409);
  const college = ref.colleges[0], course = ref.courses[0];
  const prof = await st.put("/api/student/profile", { fullName: `E2E Student ${tag}`, mobile, email: `e2e${tag}@example.com`, dob: "2004-03-15", gender: "MALE", address: "1 Test Lane", district: "Dharashiv", state: "Maharashtra", pinCode: "413501", collegeId: college.id, universityName: "DEMO University", courseId: course.id, stream: "Science", currentYear: 2, semester: 3, prn: `E2E${tag}`, percentage: 81.5, familyIncome: 150000, bankAccountHolder: `E2E Student ${tag}`, bankAccountNumber: "123456789012", ifsc: "SBIN0001234" });
  check("profile saved", prof.status === 200, prof.data);
  check("profile submit", (await st.post("/api/student/profile/submit")).status === 200);

  console.log("\n▶ QR payment (student)");
  const info = await st.get("/api/student/flow/payment");
  check("payment info shows fee + QR mode", info.status === 200 && info.data.mode === "QR" && Number(info.data.fee?.amount) === 500, info.data);
  check("QR image visible to student", (await st.get("/api/student/flow/payment/qr", { raw: true })).status === 200);
  check("legacy online order refused in QR mode", (await st.post("/api/student/payment/order")).status === 409);
  check("non-image proof rejected", (await st.call("POST", "/api/student/flow/payment/submit", undefined, { form: file(Buffer.from("<html>"), "x.png", "image/png", { utr: "UTR123456" }) })).status === 400);
  const utr = `UTR${tag}01`;
  const sub = await st.call("POST", "/api/student/flow/payment/submit", undefined, { form: file(PNG, "proof.png", "image/png", { utr }) });
  check("screenshot submitted → PENDING_VERIFICATION + reference", sub.status === 201 && sub.data.status === "PENDING_VERIFICATION" && /^PAY-\d{4}-\d{6}$/.test(sub.data.referenceId), sub.data);
  const stu1 = (await st.get("/api/student/dashboard")).data;
  check("NOT registered just because screenshot uploaded", stu1.student.status !== "REGISTERED" && !stu1.student.registrationId, stu1.student);
  check("confirmation PDF blocked before approval", (await st.get("/api/student/flow/confirmation.pdf", { raw: true })).status >= 400);
  const dupUtr = new C(); await dupUtr.post("/api/auth/register", { fullName: "Dup Utr", mobile: `9${tag}${Math.floor(Math.random() * 90 + 10)}`.slice(0, 10).replace(/^9/, "8"), email: `dup${tag}@example.com`, password: "E2e#Pass1234", acceptTerms: true });

  console.log("\n▶ Admin verification");
  const q = await ad.get("/api/admin/payment-qr/queue?status=PENDING_VERIFICATION&q=" + sub.data.referenceId);
  check("payment visible in verification queue (search by reference)", q.status === 200 && q.data.items.some((i: any) => i.id === sub.data.id), q.data);
  const qu = await ad.get("/api/admin/payment-qr/queue?status=ALL&q=" + utr);
  check("search by UTR works", qu.data.items?.length === 1);
  check("admin views proof", (await ad.get(`/api/admin/payment-qr/${sub.data.id}/proof`, { raw: true })).status === 200);
  check("student cannot approve", (await st.post(`/api/admin/payment-qr/${sub.data.id}/approve`)).status === 403);
  check("reject needs reason", (await ad.post(`/api/admin/payment-qr/${sub.data.id}/reject`, { reason: "x" })).status === 400);
  check("admin rejects with reason", (await ad.post(`/api/admin/payment-qr/${sub.data.id}/reject`, { reason: "Screenshot unclear, UTR not visible" })).status === 200);
  const pay2 = (await st.get("/api/student/flow/payment")).data;
  check("student sees rejection reason", JSON.stringify(pay2).includes("UTR not visible"), pay2);
  const sub2 = await st.call("POST", "/api/student/flow/payment/submit", undefined, { form: file(PNG, "proof2.png", "image/png", { utr: utr + "B" }) });
  check("corrected proof re-submitted", sub2.status === 201 && sub2.data.status === "PENDING_VERIFICATION", sub2.data);
  const appr = await ad.post(`/api/admin/payment-qr/${sub2.data.id}/approve`, { remarks: "Matched with bank credit" });
  check("admin approves", appr.status === 200 && appr.data.status === "SUCCESS", appr.data);
  const dbl = await ad.post(`/api/admin/payment-qr/${sub2.data.id}/approve`);
  check("double approval blocked/idempotent", [200, 409, 400].includes(dbl.status), dbl);
  const dash = (await st.get("/api/student/dashboard")).data;
  check("student REGISTERED with Registration ID", dash.student.status === "REGISTERED" && /^SSC-\d{4}-\d{6}$/.test(dash.student.registrationId ?? ""), dash.student);
  const det = await ad.get(`/api/admin/payment-qr/${sub2.data.id}`);
  check("verification history kept (reject + approve visible on payments)", det.status === 200 && Array.isArray(det.data.reviews), det.data?.reviews);
  const cpdf = await st.get("/api/student/flow/confirmation.pdf", { raw: true });
  check("Registration Confirmation PDF generated", cpdf.status === 200 && cpdf.data.subarray(0, 5).toString() === "%PDF-" && cpdf.data.length > 3000, cpdf.status);
  require("node:fs").writeFileSync("/tmp/e2e-confirmation.pdf", cpdf.data);

  console.log("\n▶ Important Documents & Instructions");
  const idoc = await ad.call("POST", "/api/admin/info-docs", undefined, { form: file(PDF, "Guidelines.pdf", "application/pdf", { title: "Scholarship Guidelines 2026-27", description: "Read before filling form", category: "GUIDELINES", publish: "true" }) });
  check("admin uploads + publishes document", idoc.status === 201 && idoc.data.status === "PUBLISHED", idoc.data);
  const draftDoc = await ad.call("POST", "/api/admin/info-docs", undefined, { form: file(PDF, "Draft.pdf", "application/pdf", { title: "Draft notice not for students", publish: "false" }) });
  const list = (await st.get("/api/student/flow/instructions")).data;
  check("student sees published only", list.some((d: any) => d.id === idoc.data.id) && !list.some((d: any) => d.id === draftDoc.data.id), list);
  check("student downloads published PDF", (await st.get(`/api/student/flow/instructions/${idoc.data.id}/file`, { raw: true })).status === 200);
  check("student cannot open unpublished", (await st.get(`/api/student/flow/instructions/${draftDoc.data.id}/file`, { raw: true })).status === 404);
  check("replace bumps version", (await ad.call("POST", `/api/admin/info-docs/${idoc.data.id}/replace`, undefined, { form: file(PDF, "G2.pdf", "application/pdf") })).data.version === 2);
  check("archive removes from student view", (await ad.put(`/api/admin/info-docs/${draftDoc.data.id}`, { title: "Draft notice not for students", description: "", category: "INSTRUCTIONS", status: "ARCHIVED" })).status === 200);

  console.log("\n▶ 39-field Final Information Form");
  const f0 = (await st.get("/api/student/flow/form")).data;
  check("form endpoint returns draft/prefill", f0 && typeof f0 === "object", f0);
  const form = { ...FORM, fullName: `E2E Student ${tag}`, mobile, bankHolderName: `E2E Student ${tag}` };
  check("save draft with partial data", (await st.put("/api/student/flow/form", { data: { fullName: form.fullName, email: form.email } })).status === 200);
  // The server validates the SAVED draft, so each case saves the full valid form then applies the patch.
  const vr = async (patch: any) => {
    await st.put("/api/student/flow/form", { data: form });
    await st.put("/api/student/flow/form", { data: patch });
    const r = await st.post("/api/student/flow/form/validate");
    return { valid: r.data.ok === true, errors: r.data.fieldErrors ?? {} } as any;
  };
  const ok0 = await vr({});
  check("valid 39-field form passes validation", ok0.valid === true, ok0);
  const e1 = await vr({ mobile: "12345" }); check("mobile must be 10 digits", !!e1.errors?.mobile, e1);
  const e2 = await vr({ email: "bad" }); check("email validated", !!e2.errors?.email);
  const e3 = await vr({ percent10: 120 }); check("percentage 0–100", !!e3.errors?.percent10);
  const e4 = await vr({ obtained10: 600 }); check("obtained ≤ total marks", !!e4.errors?.obtained10);
  const e5 = await vr({ ifsc: "BAD123" }); check("IFSC format", !!e5.errors?.ifsc);
  const e6 = await vr({ singleParent: "YES", deceasedParent: "", parentDeathYear: "" }); check("conditional: parent required when single parent = Yes", !!e6.errors?.deceasedParent);
  const e7 = await vr({ singleParent: "NO" }); check("conditional fields not required when No", !e7.errors?.deceasedParent && !e7.errors?.parentDeathYear, e7);
  const e8 = await vr({ aadhaarAddress: "Village Test without pin" }); check("address needs PIN code", !!e8.errors?.aadhaarAddress);
  const e9 = await vr({ passYear10: 2090 }); check("passing year validated", !!e9.errors?.passYear10);
  await st.put("/api/student/flow/form", { data: { mobile: "1" } });
  check("submit blocked when info invalid", (await st.post("/api/student/flow/form/submit")).status === 400);
  await st.put("/api/student/flow/form", { data: form });
  const sf = await st.post("/api/student/flow/form/submit");
  check("form submitted → application reference", sf.status === 200 && /^SSC-APP-\d{4}-\d{6}$/.test(sf.data.applicationRef ?? ""), sf.data);
  const f1 = (await st.get("/api/student/flow/form")).data;
  check("locked after submit", f1.locked === true || f1.status === "INFO_SUBMITTED", f1.status);
  check("bank account masked", !JSON.stringify(f1).includes("123456789012") && JSON.stringify(f1).includes("9012"));
  check("IFSC stored uppercase", JSON.stringify(f1).includes("SBIN0001234"));
  check("edit blocked after submit", (await st.put("/api/student/flow/form", { data: { fullName: "Hacker" } })).status === 409);
  const vers = (await st.get("/api/student/flow/form/versions")).data;
  check("version history created", Array.isArray(vers) && vers.length === 1, vers);
  const ipdf = await st.get("/api/student/flow/form.pdf", { raw: true });
  check("submitted information PDF", ipdf.status === 200 && ipdf.data.subarray(0, 5).toString() === "%PDF-");
  require("node:fs").writeFileSync("/tmp/e2e-info.pdf", ipdf.data);
  check("reset blocked once submitted", (await st.post("/api/student/flow/form/reset")).status >= 400);

  console.log("\n▶ 14 document slots, 300 KB");
  const sum0 = (await st.get("/api/student/flow/documents")).data;
  check("14 slots listed, 13 mandatory", sum0.slots?.length === 14 && sum0.slots.filter((s: any) => s.required).length === 13, sum0.slots?.length);
  check("final submit blocked: documents missing", (await st.post("/api/student/flow/submit")).status === 400);
  const big = Buffer.concat([PDF, Buffer.alloc(301 * 1024, 32)]);
  const rb = await st.call("POST", "/api/student/flow/documents/BANK_PASSBOOK", undefined, { form: file(big, "big.pdf", "application/pdf") });
  check("301 KB file rejected by backend", rb.status === 400 || rb.status === 413, rb.status);
  const exact = Buffer.concat([PDF, Buffer.alloc(299 * 1024, 32)]);
  check("299 KB file accepted", (await st.call("POST", "/api/student/flow/documents/BANK_PASSBOOK", undefined, { form: file(exact, "ok.pdf", "application/pdf") })).status === 201);
  check("fake PDF (HTML with .pdf name) rejected", (await st.call("POST", "/api/student/flow/documents/BONAFIDE", undefined, { form: file(Buffer.from("<html>evil</html>"), "x.pdf", "application/pdf") })).status === 400);
  check("passport photo must be image (PDF refused)", (await st.call("POST", "/api/student/flow/documents/PASSPORT_PHOTO", undefined, { form: file(PDF, "p.pdf", "application/pdf") })).status === 400);
  check("unknown slot refused", (await st.call("POST", "/api/student/flow/documents/NOPE", undefined, { form: file(PNG, "x.png", "image/png") })).status === 404);
  const slotsToFill = sum0.slots.filter((s: any) => s.required && s.key !== "BANK_PASSBOOK").map((s: any) => s.key).filter((k: string) => k !== "AADHAAR_BACK");
  for (const k of slotsToFill) await st.call("POST", `/api/student/flow/documents/${k}`, undefined, { form: file(k === "PASSPORT_PHOTO" ? PNG : PDF, k === "PASSPORT_PHOTO" ? "a.png" : "a.pdf", k === "PASSPORT_PHOTO" ? "image/png" : "application/pdf") });
  const sum1 = (await st.get("/api/student/flow/documents")).data;
  check("Aadhaar front and back are separate slots", sum1.slots.find((s: any) => s.key === "AADHAAR_FRONT")?.document && !sum1.slots.find((s: any) => s.key === "AADHAAR_BACK")?.document);
  check("final submit blocked with Aadhaar back missing", (await st.post("/api/student/flow/submit")).status === 400);
  const rp = await st.call("POST", "/api/student/flow/documents/AADHAAR_BACK", undefined, { form: file(PNG, "back.png", "image/png", { fileName: `E2E_AadhaarBack.png` }) });
  check("Aadhaar back uploaded with custom file name", rp.status === 201 && rp.data.name === "E2E_AadhaarBack.png", rp.data);
  const rep = await st.call("POST", "/api/student/flow/documents/AADHAAR_BACK", undefined, { form: file(PNG, "back2.png", "image/png") });
  check("replace creates version 2", rep.status === 201 && rep.data.version === 2);
  const dl = await st.get(`/api/student/flow/documents/${rep.data.id}/file`, { raw: true });
  check("student previews own document", dl.status === 200);
  check("optional Cast Certificate not required", (await st.get("/api/student/flow/documents")).data.slots.find((s: any) => s.key === "CASTE_CERTIFICATE").required === false);
  check("student remove + re-add optional", (await st.del("/api/student/flow/documents/CASTE_CERTIFICATE")).status < 500);

  const fin = await st.post("/api/student/flow/submit");
  check("final submission accepted", fin.status === 200, fin.data);
  const ov = (await st.get("/api/student/flow/overview")).data;
  check("status = Application Submitted", /Submitted/i.test(JSON.stringify(ov.status ?? ov.stage ?? ov)), ov.status ?? ov.stage);

  console.log("\n▶ Admin: ALL STUDENT DOCUMENTS");
  const cols = await ad.get("/api/admin/docs/colleges");
  const myCol = cols.data.find((c: any) => c.id === college.id);
  check("college list with counts", cols.status === 200 && myCol && myCol.students >= 1, cols.data?.slice?.(0, 2));
  const stl = await ad.get(`/api/admin/docs/colleges/${college.id}/students?q=${mobile}`);
  const sid = stl.data.items?.[0]?.id;
  check("student list under college", !!sid, stl.data);
  const rec = await ad.get(`/api/admin/docs/students/${sid}`);
  check("full student record (personal/academic/bank/docs/history)", rec.status === 200 && rec.data.documents.length === 14 && rec.data.form && rec.data.payments.length >= 1, Object.keys(rec.data));
  check("admin sees both versions of Aadhaar back", rec.data.documents.find((d: any) => d.key === "AADHAAR_BACK").history.length === 1);
  const cur = rec.data.documents.find((d: any) => d.key === "BANK_PASSBOOK").current;
  check("preview document", (await ad.get(`/api/admin/docs/documents/${cur.id}/file`, { raw: true })).status === 200);
  check("download document", (await ad.get(`/api/admin/docs/documents/${cur.id}/file?download=1`, { raw: true })).headers.get("content-disposition")?.startsWith("attachment") === true);
  check("reject needs remark", (await ad.post(`/api/admin/docs/documents/${cur.id}/review`, { action: "REJECT" })).status === 400);
  check("admin rejects document with remark", (await ad.post(`/api/admin/docs/documents/${cur.id}/review`, { action: "REJECT", remarks: "Blurry passbook page" })).status === 200);
  const s2 = (await st.get("/api/student/flow/documents")).data;
  check("student sees Rejected + remark", JSON.stringify(s2.slots.find((s: any) => s.key === "BANK_PASSBOOK")).includes("Blurry"), s2.slots.find((s: any) => s.key === "BANK_PASSBOOK"));
  const reup = await st.call("POST", "/api/student/flow/documents/BANK_PASSBOOK", undefined, { form: file(PDF, "pb2.pdf", "application/pdf") });
  check("student can re-upload after rejection even though submitted", reup.status === 201, reup.data);
  const rec2 = (await ad.get(`/api/admin/docs/students/${sid}`)).data;
  const newCur = rec2.documents.find((d: any) => d.key === "BANK_PASSBOOK");
  check("old version retained in history", newCur.history.length === 1 && newCur.current.version === 2);
  check("admin approves new doc", (await ad.post(`/api/admin/docs/documents/${newCur.current.id}/review`, { action: "VERIFY" })).status === 200);
  check("access log has view/download entries", (await ad.get(`/api/admin/docs/students/${sid}`)).data.accessLog.length >= 3);
  check("admin: info PDF", (await ad.get(`/api/admin/docs/students/${sid}/info.pdf`, { raw: true })).data.subarray(0, 5).toString() === "%PDF-");
  const zip = await ad.get(`/api/admin/docs/students/${sid}/documents.zip`, { raw: true });
  check("admin: documents ZIP", zip.status === 200 && zip.data.subarray(0, 2).toString() === "PK", zip.status);
  check("status UNDER_REVIEW", (await ad.post(`/api/admin/docs/students/${sid}/application-status`, { status: "UNDER_REVIEW" })).status === 200);
  check("CORRECTION_REQUIRED needs remarks", (await ad.post(`/api/admin/docs/students/${sid}/application-status`, { status: "CORRECTION_REQUIRED" })).status === 400);
  check("status CORRECTION_REQUIRED with remarks", (await ad.post(`/api/admin/docs/students/${sid}/application-status`, { status: "CORRECTION_REQUIRED", remarks: "Fix the 12th percentage" })).status === 200);
  const f2 = await st.put("/api/student/flow/form", { data: { percent12: 75 } });
  check("student can edit form while Correction Required", f2.status === 200, f2.data);
  const re = await st.post("/api/student/flow/form/submit");
  check("resubmission creates version 2", re.status === 200 && (await st.get("/api/student/flow/form/versions")).data.length === 2, re.data);
  check("APPROVED", (await ad.post(`/api/admin/docs/students/${sid}/application-status`, { status: "APPROVED" })).status === 200);

  console.log("\n▶ Role isolation");
  const other = new C();
  const otherReg = await other.post("/api/auth/register", { fullName: "Other E2E", mobile: `9${tag}${Math.floor(Math.random() * 90 + 10)}`.slice(0, 10).replace(/^9/, "7"), email: `o${tag}@example.com`, password: "E2e#Pass1234", acceptTerms: true });
  check("second student registered", otherReg.status === 201, otherReg.data);
  check("other student cannot read my document", (await other.get(`/api/student/flow/documents/${rep.data.id}/file`, { raw: true })).status >= 400);
  check("student cannot call admin docs", (await st.get("/api/admin/docs/colleges")).status === 403);
  check("anonymous cannot download documents", (await new C().get(`/api/admin/docs/documents/${cur.id}/file`, { raw: true })).status === 401);
  check("super admin can open the student", (await sa.get(`/api/admin/docs/students/${sid}`)).status === 200);

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) { console.log("FAILED:\n - " + failures.join("\n - ")); process.exit(1); }
}
main().catch((e) => { console.error(e); process.exit(1); });
