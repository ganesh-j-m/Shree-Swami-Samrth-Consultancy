import "dotenv/config";
import { z } from "zod";

const bool = z
  .enum(["true", "false", "1", "0", ""])
  .default("false")
  .transform((v) => v === "true" || v === "1");

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  FRONTEND_URL: z.string().url().default("http://localhost:5173"),
  TRUST_PROXY: bool,

  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  SESSION_HOURS: z.coerce.number().min(1).max(72).default(8),
  /** 32+ chars. Used to encrypt bank account numbers at rest (AES-256-GCM). */
  DATA_ENCRYPTION_KEY: z.string().min(32, "DATA_ENCRYPTION_KEY must be at least 32 characters"),

  STORAGE_DRIVER: z.enum(["local", "cloudinary"]).default("local"),
  UPLOAD_DIR: z.string().default("./uploads"),
  CLOUDINARY_URL: z.string().optional(),

  PAYMENT_MODE: z.enum(["razorpay", "mock", "off"]).default("mock"),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),

  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().default(587),
  SMTP_SECURE: bool,
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().default("Scholarship Consultancy <no-reply@example.com>"),

  SMS_PROVIDER: z.enum(["none", "twilio"]).default("none"),
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_SMS_FROM: z.string().optional(),
  TWILIO_WHATSAPP_FROM: z.string().optional(),

  ENABLE_SCHEDULER: bool,
  ALLOW_DEMO_SEED: bool,
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const msg = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
  throw new Error(`Invalid environment configuration:\n${msg}\nCopy .env.example to .env and fill it in.`);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === "production";

if (isProd) {
  const problems: string[] = [];
  // PAYMENT_MODE=off → registration is paid by QR + screenshot and verified by an Admin (no gateway needed).
  if (env.PAYMENT_MODE === "mock") problems.push("PAYMENT_MODE must be 'razorpay' or 'off' in production (mock is for development only)");
  if (env.PAYMENT_MODE === "razorpay") {
    if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) problems.push("RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are required");
    if (!env.RAZORPAY_WEBHOOK_SECRET) problems.push("RAZORPAY_WEBHOOK_SECRET is required");
  }
  if (/change|example|secret/i.test(env.JWT_SECRET)) problems.push("JWT_SECRET looks like a placeholder");
  if (/^0+$/.test(env.DATA_ENCRYPTION_KEY)) problems.push("DATA_ENCRYPTION_KEY is the all-zero placeholder");
  if (!env.FRONTEND_URL.startsWith("https://")) problems.push("FRONTEND_URL must be https in production");
  if (problems.length) throw new Error("Unsafe production configuration:\n  - " + problems.join("\n  - "));
}

export const razorpayConfigured = Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
export const smtpConfigured = Boolean(env.SMTP_HOST);
export const smsConfigured = env.SMS_PROVIDER === "twilio" && Boolean(env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN);
