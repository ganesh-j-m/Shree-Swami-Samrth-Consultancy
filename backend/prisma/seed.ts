/**
 * Seed script.
 *  1. Always (idempotent): roles + permissions + the Super Admin / Admin / Student demo logins' roles.
 *  2. Demo data (colleges, students, scholarships, payments, applications, awards) — clearly flagged isDemo = true.
 *
 * Demo data is NEVER created when NODE_ENV=production unless ALLOW_DEMO_SEED=true.
 * Run:  npm run db:seed
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import { PERMISSION_LIST } from "../src/config/permissions";

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const isProd = process.env.NODE_ENV === "production";
const demoAllowed = !isProd || process.env.ALLOW_DEMO_SEED === "true";

const pw = {
  super: process.env.DEMO_SUPERADMIN_PASSWORD,
  admin: process.env.DEMO_ADMIN_PASSWORD,
  student: process.env.DEMO_STUDENT_PASSWORD,
};

const pad = (n: number, w = 6) => String(n).padStart(w, "0");
const daysFromNow = (d: number) => new Date(Date.now() + d * 864e5);
const hash = (p: string) => bcrypt.hash(p, 12);

async function seedBase() {
  for (const name of ["SUPER_ADMIN", "ADMIN", "STUDENT", "COLLEGE"] as const) {
    await prisma.role.upsert({ where: { name }, create: { name, description: name.replace("_", " ") }, update: {} });
  }
  for (const [code, description] of PERMISSION_LIST) {
    await prisma.permission.upsert({ where: { code }, create: { code, description }, update: { description } });
  }
  // Academic years
  const cur = new Date().getMonth() >= 5 ? new Date().getFullYear() : new Date().getFullYear() - 1;
  for (const y of [cur - 1, cur]) {
    const label = `${y}-${String((y + 1) % 100).padStart(2, "0")}`;
    await prisma.academicYear.upsert({
      where: { label },
      create: { label, startDate: new Date(Date.UTC(y, 5, 1)), endDate: new Date(Date.UTC(y + 1, 4, 31)), isCurrent: y === cur },
      update: { isCurrent: y === cur },
    });
  }
  console.log("✔ roles, permissions, academic years");
}

async function nextSeq(key: string) {
  const r = await prisma.counter.upsert({ where: { key }, create: { key, value: 1 }, update: { value: { increment: 1 } } });
  return r.value;
}

async function seedDemo() {
  if (!pw.super || !pw.admin || !pw.student) {
    throw new Error("Set DEMO_SUPERADMIN_PASSWORD, DEMO_ADMIN_PASSWORD and DEMO_STUDENT_PASSWORD in .env to create the demo accounts.");
  }
  const mustChange = isProd; // forced password change if demo accounts are ever seeded in production
  const roles = Object.fromEntries((await prisma.role.findMany()).map((r) => [r.name, r.id]));
  const year = (await prisma.academicYear.findFirstOrThrow({ where: { isCurrent: true } }));

  // ── Staff ──
  await prisma.user.upsert({
    where: { loginId: "SUPERADMIN001" },
    create: { loginId: "SUPERADMIN001", fullName: "Demo Super Admin", email: "superadmin.demo@example.com", passwordHash: await hash(pw.super), roleId: roles.SUPER_ADMIN, mustChangePassword: mustChange, isDemo: true },
    update: {},
  });
  const admin = await prisma.user.upsert({
    where: { loginId: "ADMIN001" },
    create: { loginId: "ADMIN001", fullName: "Demo Staff Member", email: "admin.demo@example.com", passwordHash: await hash(pw.admin), roleId: roles.ADMIN, mustChangePassword: mustChange, isDemo: true },
    update: {},
  });
  const adminPerms = PERMISSION_LIST.map((p) => p[0]); // demo Admin gets every Admin-level permission (full access)
  const perms = await prisma.permission.findMany({ where: { code: { in: adminPerms } } });
  await prisma.userPermission.createMany({ data: perms.map((p) => ({ userId: admin.id, permissionId: p.id })), skipDuplicates: true });

  // ── Reference data ──
  const courseNames = ["B.Sc. Computer Science", "B.A.", "B.Com.", "B.Sc. Agriculture", "B.E. Computer Engineering", "B.Pharmacy"];
  const courses = [];
  for (const name of courseNames) courses.push(await prisma.course.upsert({ where: { name }, create: { name }, update: {} }));
  const collegeData = [
    ["DEMO College of Arts, Science and Commerce", "DEMO University A", "Dharashiv"],
    ["DEMO Institute of Engineering", "DEMO University A", "Latur"],
    ["DEMO Agriculture College", "DEMO University B", "Beed"],
    ["DEMO College of Pharmacy", "DEMO University B", "Dharashiv"],
  ];
  const colleges = [];
  for (const [name, university, district] of collegeData) {
    colleges.push(await prisma.college.upsert({ where: { name }, create: { name, university, district, state: "Maharashtra", isDemo: true }, update: {} }));
  }

  // ── College portal demo login (agreement details are demo placeholders) ──
  await prisma.college.update({ where: { id: colleges[0].id }, data: { contactPerson: "DEMO Principal", contactEmail: "principal.demo@example.com", agreementDate: new Date(Date.UTC(new Date().getFullYear(), 5, 1)) } });
  await prisma.user.upsert({
    where: { loginId: "COLLEGE001" },
    create: { loginId: "COLLEGE001", fullName: "DEMO College Coordinator", email: "college.demo@example.com", collegeScope: [colleges[0].id], passwordHash: await hash(pw.admin), roleId: roles.COLLEGE, mustChangePassword: mustChange, isDemo: true },
    update: { collegeScope: [colleges[0].id] },
  });

  // ── Scholarships (all DEMO) ──
  const schData = [
    { name: "DEMO Merit Excellence Scholarship", provider: "DEMO Foundation", category: "MERIT_BASED", amount: 25000, deadline: daysFromNow(40), status: "ACTIVE", eligibility: "Minimum 75% in the previous year.", docs: ["Marksheet", "College ID", "Bonafide certificate"] },
    { name: "DEMO Need-Based Support Grant", provider: "DEMO Trust", category: "NEED_BASED", amount: 15000, deadline: daysFromNow(5), status: "ACTIVE", eligibility: "Family income within the limit set by the provider (details shared after registration).", docs: ["Income certificate", "Marksheet"] },
    { name: "DEMO Corporate Future Leaders", provider: "DEMO Corp Ltd", category: "CORPORATE", amount: 50000, deadline: daysFromNow(60), status: "ACTIVE", eligibility: "Engineering / Computer Science students.", docs: ["Marksheet", "Resume"] },
    { name: "DEMO College Alumni Scholarship", provider: "DEMO Alumni Association", category: "COLLEGE", amount: 10000, deadline: daysFromNow(20), status: "ACTIVE", eligibility: "Students of partner colleges.", docs: ["College ID"] },
    { name: "DEMO Private Women in STEM Award", provider: "DEMO Private Trust", category: "PRIVATE", amount: 30000, deadline: daysFromNow(90), status: "UPCOMING", eligibility: "Female students in science streams.", docs: ["Marksheet", "Bonafide certificate"] },
    { name: "DEMO Institutional Rural Talent Fund", provider: "DEMO Institution", category: "INSTITUTIONAL", amount: 20000, deadline: daysFromNow(-30), status: "CLOSED", eligibility: "Students from rural districts.", docs: ["Residence proof"] },
  ] as const;
  const scholarships = [];
  for (const s of schData) {
    const existing = await prisma.scholarship.findFirst({ where: { name: s.name } });
    scholarships.push(
      existing ??
        (await prisma.scholarship.create({
          data: { name: s.name, provider: s.provider, category: s.category, amount: s.amount, deadline: s.deadline, status: s.status, eligibility: s.eligibility, requiredDocuments: [...s.docs], academicYearId: year.id, isDemo: true, terms: "DEMO DATA — not a real scholarship." },
        }))
    );
  }

  // ── Students ──
  const people = [
    ["Aarti Patil", "FEMALE"], ["Rohan Deshmukh", "MALE"], ["Sneha Jadhav", "FEMALE"], ["Omkar Shinde", "MALE"], ["Pooja More", "FEMALE"], ["Vikas Kale", "MALE"],
    ["Neha Pawar", "FEMALE"], ["Sagar Gaikwad", "MALE"], ["Komal Bhosale", "FEMALE"], ["Prathamesh Kulkarni", "MALE"], ["Riya Chavan", "FEMALE"], ["Aniket Salunke", "MALE"],
  ] as const;
  const studentHash = await hash(pw.student);
  const created: Array<{ id: string; index: number }> = [];
  for (let i = 0; i < people.length; i++) {
    const loginId = `STUDENT${pad(i + 1, 3)}`;
    let user = await prisma.user.findUnique({ where: { loginId } });
    if (user) continue; // already seeded
    const [name, gender] = people[i];
    const college = colleges[i % colleges.length];
    const course = courses[i % courses.length];
    // 0-7 registered & paid, 8-9 submitted (unpaid), 10-11 draft
    const state = i < 8 ? "REGISTERED" : i < 10 ? "SUBMITTED" : "DRAFT";
    user = await prisma.user.create({
      data: { loginId, fullName: name, email: `${loginId.toLowerCase()}.demo@example.com`, mobile: `98765${pad(43210 + i, 5)}`, passwordHash: studentHash, roleId: roles.STUDENT, mustChangePassword: mustChange, isDemo: true },
    });
    const registrationId = state === "REGISTERED" ? `SSC-${year.label.slice(2, 4)}${year.label.slice(5, 7)}-${pad(await nextSeq("registration"))}` : null;
    const student = await prisma.student.create({
      data: {
        userId: user.id, status: state, registrationId, academicYearId: year.id, isDemo: true,
        registeredAt: state === "REGISTERED" ? daysFromNow(-(80 - i * 6)) : null,
        storyConsent: i === 0, photoConsent: false,
        profile: {
          create: {
            fullName: name, gender, dob: new Date(Date.UTC(2003 + (i % 3), i % 12, 5 + i)), mobile: user.mobile!, email: user.email,
            address: "DEMO address line", district: college.district, state: "Maharashtra", pinCode: "413501",
            collegeId: college.id, universityName: college.university, courseId: course.id, stream: course.name, currentYear: (i % 3) + 1, semester: ((i % 3) + 1) * 2 - 1,
            prn: `DEMOPRN${pad(i + 1, 4)}`, percentage: 62 + ((i * 7) % 33), familyIncome: 120000 + i * 35000,
          },
        },
      },
    });
    created.push({ id: student.id, index: i });

    if (state === "REGISTERED") {
      const receiptNo = `RCPT-${new Date().getFullYear()}-${pad(await nextSeq("receipt"))}`;
      const payment = await prisma.payment.create({
        data: { studentId: student.id, amount: 500, status: "SUCCESS", receiptNo, razorpayOrderId: `order_demo_${pad(i + 1, 4)}`, method: "ONLINE", paidAt: student.registeredAt, academicYearId: year.id, isDemo: true },
      });
      await prisma.paymentTransaction.create({ data: { paymentId: payment.id, razorpayPaymentId: `pay_demo_${pad(i + 1, 4)}`, status: "SUCCESS", source: "CHECKOUT_VERIFY", amount: 500, method: "MOCK", payload: { demo: true } } });
      await prisma.certificate.create({
        data: { studentId: student.id, certificateNo: `SSC-CERT-${new Date().getFullYear()}-${pad(await nextSeq("certificate"))}`, qrToken: `demo-${loginId.toLowerCase()}-${Math.random().toString(36).slice(2, 12)}` },
      });
    } else if (state === "SUBMITTED" && i === 8) {
      await prisma.payment.create({ data: { studentId: student.id, amount: 500, status: "FAILED", receiptNo: `RCPT-${new Date().getFullYear()}-${pad(await nextSeq("receipt"))}`, razorpayOrderId: `order_demo_f${i}`, failureReason: "Demo failed payment", isDemo: true } });
    }
    if (i === 0) {
      // keep demo logins in sync with the login-id sequence used for real students
      await prisma.counter.upsert({ where: { key: "student-login" }, create: { key: "student-login", value: 1000 }, update: {} });
    }
  }

  // ── Applications / results (registered students only) ──
  const registered = await prisma.student.findMany({ where: { isDemo: true, status: "REGISTERED" }, orderBy: { createdAt: "asc" } });
  const open = scholarships.filter((s) => s.status === "ACTIVE");
  const plan: Array<[number, number, "APPLIED" | "UNDER_REVIEW" | "APPROVED" | "REJECTED" | "AWARDED" | "PAYMENT_RECEIVED"]> = [
    [0, 0, "PAYMENT_RECEIVED"], [0, 1, "UNDER_REVIEW"], [1, 0, "AWARDED"], [2, 2, "APPROVED"], [3, 1, "REJECTED"],
    [4, 3, "APPLIED"], [5, 0, "UNDER_REVIEW"], [6, 2, "AWARDED"], [7, 3, "APPLIED"], [2, 0, "REJECTED"],
  ];
  for (const [si, sci, status] of plan) {
    const student = registered[si];
    const sch = open[sci];
    if (!student || !sch) continue;
    if (await prisma.scholarshipApplication.findUnique({ where: { studentId_scholarshipId: { studentId: student.id, scholarshipId: sch.id } } })) continue;
    const app = await prisma.scholarshipApplication.create({ data: { studentId: student.id, scholarshipId: sch.id, status, appliedAt: daysFromNow(-30), remarks: status === "REJECTED" ? "DEMO: eligibility criteria not met" : null } });
    await prisma.applicationStatusHistory.create({ data: { applicationId: app.id, toStatus: "APPLIED", remarks: "Application submitted (DEMO)" } });
    if (status !== "APPLIED") await prisma.applicationStatusHistory.create({ data: { applicationId: app.id, fromStatus: "APPLIED", toStatus: status, remarks: "DEMO update" } });
    if (status === "AWARDED" || status === "PAYMENT_RECEIVED") {
      // Verified demo awards (so dashboards/charts show data) — flagged isDemo and labelled in the UI.
      await prisma.scholarshipAward.create({ data: { applicationId: app.id, amount: Number(sch.amount ?? 10000), awardDate: daysFromNow(-10), verificationStatus: "APPROVED", approvedAt: daysFromNow(-9), isDemo: true, remarks: "DEMO DATA" } });
    }
  }
  // One pending student report in the verification queue
  const pendingApp = await prisma.scholarshipApplication.findFirst({ where: { status: "APPROVED", student: { isDemo: true } } });
  if (pendingApp && !(await prisma.scholarshipVerification.findFirst({ where: { applicationId: pendingApp.id } }))) {
    await prisma.scholarshipVerification.create({ data: { applicationId: pendingApp.id, status: "REPORTED", reportedAmount: 50000, studentNote: "DEMO: I received the scholarship amount in my bank account." } });
  }

  // ── Website content ──
  if ((await prisma.testimonial.count({ where: { isDemo: true } })) === 0) {
    await prisma.testimonial.createMany({
      data: [
        { name: "DEMO Student A", role: "B.Sc. student (demo testimonial)", content: "DEMO TESTIMONIAL — the process was clear and I could track every step of my application from my phone.", isPublished: true, isDemo: true },
        { name: "DEMO Parent B", role: "Parent (demo testimonial)", content: "DEMO TESTIMONIAL — the team explained which documents were needed and kept us informed about deadlines.", isPublished: true, isDemo: true },
      ],
    });
  }
  const award = await prisma.scholarshipAward.findFirst({ where: { isDemo: true, application: { student: { storyConsent: true } } } });
  if (award && !(await prisma.successStory.findUnique({ where: { awardId: award.id } }))) {
    await prisma.successStory.create({ data: { awardId: award.id, story: "DEMO STORY — This is sample content showing how a verified, consented success story appears on the website.", isPublished: true, isDemo: true } });
  }
  console.log(`✔ demo data (${created.length} new students) — all flagged isDemo`);
}

async function main() {
  await seedBase();
  if (demoAllowed) await seedDemo();
  else console.log("• Demo data skipped (production). Set ALLOW_DEMO_SEED=true to force.");
  console.log("\nDemo logins (passwords are in your .env DEMO_* variables):");
  console.log("  SUPER ADMIN : SUPERADMIN001\n  ADMIN       : ADMIN001\n  COLLEGE     : COLLEGE001  (same password as ADMIN001)\n  STUDENT     : STUDENT001  (registered, certificate issued)\n              STUDENT009 (profile submitted, unpaid) · STUDENT011 (draft)");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
