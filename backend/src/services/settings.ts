import { memo } from "../lib/memo";
import { z } from "zod";
import { prisma, Prisma } from "../lib/prisma";
import { academicYearLabel } from "../lib/ids";

const social = z.object({
  youtube: z.string().max(200).default(""),
  instagram: z.string().max(200).default(""),
  facebook: z.string().max(200).default(""),
  whatsapp: z.string().max(200).default(""),
});

export const settingSchemas = {
  consultancy: z.object({
    name: z.string().min(2).max(120),
    tagline: z.string().max(200),
    address: z.string().max(400),
    email: z.string().email().or(z.literal("")),
    phone: z.string().max(30),
    whatsapp: z.string().max(30),
    website: z.string().max(200),
    registrationNo: z.string().max(80),
    footerNote: z.string().max(200).default(""),
    social,
  }),
  paymentQr: z.object({
    mode: z.enum(["QR", "ONLINE"]),
    payeeName: z.string().max(120),
    upiId: z.string().max(80),
    instructions: z.string().max(1200),
  }),
  registrationFee: z.object({
    amount: z.coerce.number().min(1).max(1000000),
    currency: z.literal("INR").default("INR"),
    description: z.string().max(200),
  }),
  notifications: z.object({
    emailEnabled: z.boolean(),
    smsEnabled: z.boolean(),
    whatsappEnabled: z.boolean(),
  }),
  certificate: z.object({
    title: z.string().min(3).max(80),
    signatoryName: z.string().max(80),
    signatoryTitle: z.string().max(80),
    footerNote: z.string().max(300),
  }),
  website: z.object({
    heroTitle: z.string().max(160),
    heroSubtitle: z.string().max(400),
    mission: z.string().max(600),
    vision: z.string().max(600),
    faq: z.array(z.object({ q: z.string().max(200), a: z.string().max(800) })).max(30),
    // Founder message
    founderName: z.string().max(100),
    founderTitle: z.string().max(100),
    founderMessage: z.string().max(1500),
    // Super-Admin "website control"
    heroPrimaryCta: z.string().max(40),
    heroSecondaryCta: z.string().max(40),
    announcement: z.object({ enabled: z.boolean(), text: z.string().max(200), link: z.string().max(300) }),
    sections: z.object({
      stats: z.boolean(), about: z.boolean(), services: z.boolean(), how: z.boolean(), categories: z.boolean(),
      stories: z.boolean(), founder: z.boolean(), notices: z.boolean(), faq: z.boolean(), contact: z.boolean(),
    }),
    services: z.array(z.object({ title: z.string().max(80), desc: z.string().max(300), icon: z.string().max(20) })).max(12),
    steps: z.array(z.object({ title: z.string().max(80), desc: z.string().max(300) })).max(8),
    categories: z.array(z.string().max(60)).max(30),
    notices: z.array(z.object({ title: z.string().max(120), text: z.string().max(500), date: z.string().max(20), link: z.string().max(300) })).max(20),
    seoTitle: z.string().max(70),
    seoDescription: z.string().max(200),
    footerText: z.string().max(300),
  }),
  privacy: z.object({
    privacyPolicy: z.string().max(8000),
    terms: z.string().max(8000),
    refundPolicy: z.string().max(4000),
  }),
} as const;

export type SettingKey = keyof typeof settingSchemas;
export const SETTING_KEYS = Object.keys(settingSchemas) as SettingKey[];

export const SETTING_DEFAULTS: { [K in SettingKey]: z.infer<(typeof settingSchemas)[K]> } = {
  consultancy: {
    name: "Shri Swami Samarth Education Consultancy",
    tagline: "Scholarship guidance you can track, verify and trust",
    address: "",
    email: "",
    phone: "",
    whatsapp: "",
    website: "",
    registrationNo: "",
    footerNote: "",
    social: { youtube: "", instagram: "", facebook: "", whatsapp: "" },
  },
  paymentQr: { mode: "QR", payeeName: "", upiId: "", instructions: "1. Scan the QR code with any UPI app and pay the registration fee.\n2. Take a screenshot of the successful payment.\n3. Upload the screenshot here and enter the transaction (UTR) number.\n4. Your registration is confirmed only after the Admin verifies the payment." },
  registrationFee: { amount: 500, currency: "INR", description: "Consultancy registration and service fee" },
  notifications: { emailEnabled: true, smsEnabled: false, whatsappEnabled: false },
  certificate: {
    title: "Certificate of Registration",
    signatoryName: "Authorised Signatory",
    signatoryTitle: "Director",
    footerNote: "",
  },
  website: {
    founderName: "Founder",
    founderTitle: "Founder & Director",
    founderMessage:
      "Every student deserves a fair chance at the opportunities meant for them. We started this consultancy to make scholarship information simple, honest and easy to follow — from the first search to the final result. We guide, we track, and we stay with you at every step. Thank you for trusting us with your future.",
    heroPrimaryCta: "Register now",
    heroSecondaryCta: "Browse scholarships",
    announcement: { enabled: false, text: "", link: "" },
    sections: { stats: true, about: true, services: true, how: true, categories: true, stories: true, founder: true, notices: true, faq: true, contact: true },
    services: [
      { title: "Scholarship discovery", desc: "We match you with private and institutional scholarships you may be eligible for.", icon: "search" },
      { title: "Application support", desc: "Step-by-step help to prepare forms and documents correctly.", icon: "file" },
      { title: "Status tracking", desc: "Follow every application and result from one dashboard.", icon: "chart" },
      { title: "Verified certificate", desc: "A QR-verifiable certificate confirming your registration with us.", icon: "badge" },
    ],
    steps: [
      { title: "Register", desc: "Create your account and fill in your profile." },
      { title: "Upload documents", desc: "Add the required documents securely." },
      { title: "Complete registration", desc: "Pay the service fee and get your certificate." },
      { title: "Apply and track", desc: "Apply to matching scholarships and follow results." },
    ],
    categories: ["Merit", "Need-based", "Girls", "SC / ST / OBC", "Minority", "Sports", "Technical", "Medical", "Arts"],
    notices: [],
    seoTitle: "Shri Swami Samarth Education Consultancy",
    seoDescription: "Find, apply for and track scholarships with Shri Swami Samarth Education Consultancy.",
    footerText: "",
    heroTitle: "Find, apply for and track scholarships — all in one place",
    heroSubtitle:
      "We help students discover private and institutional scholarships, prepare applications and follow every result, with full transparency.",
    mission: "To make scholarship opportunities easy to find, easy to apply for and honest to track for every student.",
    vision: "A future where no deserving student misses an opportunity because of missing information or guidance.",
    faq: [
      {
        q: "What does the registration fee cover?",
        a: "It covers our consultancy service: scholarship discovery, application assistance, document guidance and status tracking. It is a service fee, not a scholarship fee.",
      },
      {
        q: "Does registration guarantee a scholarship?",
        a: "No. Scholarship decisions are made only by the scholarship providers. We guide and track your applications but cannot guarantee an award.",
      },
      {
        q: "Is the registration certificate a government document?",
        a: "No. It only confirms that you are registered with our consultancy. It is not a scholarship award or an approval by any authority.",
      },
      {
        q: "How can someone verify my certificate?",
        a: "Anyone can enter the certificate number or scan the QR code on our public verification page.",
      },
    ],
  },
  privacy: {
    privacyPolicy:
      "We collect only the information needed to register you and process scholarship applications. Bank details are stored encrypted. We never sell your data. You can ask us to correct or delete your data by raising a support ticket.",
    terms:
      "By registering you confirm the information you provide is true. The consultancy provides guidance and tracking services and does not guarantee any scholarship. Scholarship decisions rest solely with the providers.",
    refundPolicy:
      "Registration fees are refundable only as described by the consultancy and at the discretion of the Super Admin. Contact support for refund requests.",
  },
};

export async function getSetting<K extends SettingKey>(key: K): Promise<z.infer<(typeof settingSchemas)[K]>> {
  const row = await memo(`setting:${key}`, 15_000, () => prisma.systemSettings.findUnique({ where: { key } }));
  const def = SETTING_DEFAULTS[key] as any;
  if (!row) return def;
  // Older installs stored the name misspelt as "Smarth"; the correct name is "Samarth".
  const val = JSON.parse(JSON.stringify(row.value).replace(/Swami Smarth/gi, "Swami Samarth"));
  return (Array.isArray(def) || typeof val !== "object" ? val : { ...def, ...val }) as any;
}

export async function setSetting<K extends SettingKey>(key: K, value: unknown, userId: string) {
  const parsed = settingSchemas[key].parse(value) as Prisma.InputJsonValue;
  await prisma.systemSettings.upsert({
    where: { key },
    create: { key, value: parsed, updatedById: userId },
    update: { value: parsed, updatedById: userId },
  });
  return parsed;
}

type Db = Pick<typeof prisma, "academicYear">;

/** Current academic year; created on demand from today's date so registration never fails for lack of one. */
export async function getCurrentAcademicYear(db: Db = prisma) {
  const cur = await db.academicYear.findFirst({ where: { isCurrent: true } });
  if (cur) return cur;
  const label = academicYearLabel();
  const start = Number(label.slice(0, 4));
  return db.academicYear.upsert({
    where: { label },
    create: { label, startDate: new Date(Date.UTC(start, 5, 1)), endDate: new Date(Date.UTC(start + 1, 4, 31)), isCurrent: true },
    update: { isCurrent: true },
  });
}

/** How a student pays the registration fee. QR (screenshot + Admin verification) unless the Admin chose ONLINE and a gateway is available. */
export async function registrationPaymentMode(): Promise<"QR" | "ONLINE"> {
  const { env } = await import("../config/env");
  const q = await getSetting("paymentQr");
  return q.mode === "ONLINE" && env.PAYMENT_MODE !== "off" ? "ONLINE" : "QR";
}
