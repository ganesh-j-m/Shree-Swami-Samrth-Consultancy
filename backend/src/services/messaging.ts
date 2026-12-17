import nodemailer from "nodemailer";
import { env, smtpConfigured, smsConfigured } from "../config/env";

/** Thrown by providers when a channel is not configured — recorded as SKIPPED rather than FAILED. */
export class ChannelNotConfigured extends Error {}

let transport: nodemailer.Transporter | null = null;
function getTransport() {
  if (!smtpConfigured) throw new ChannelNotConfigured("SMTP is not configured");
  transport ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
  });
  return transport;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export async function sendEmail(to: string, subject: string, message: string, brand: string) {
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden">
    <div style="background:#162951;color:#fff;padding:16px 20px;font-size:16px;font-weight:bold">${esc(brand)}</div>
    <div style="padding:20px;color:#111827;font-size:15px;line-height:1.55">
      <p style="margin:0 0 8px;font-weight:bold">${esc(subject)}</p>
      <p style="margin:0;white-space:pre-line">${esc(message)}</p>
    </div>
    <div style="background:#f9fafb;color:#6b7280;padding:12px 20px;font-size:12px">This is an automated message from ${esc(brand)}.</div>
  </div>`;
  await getTransport().sendMail({ from: env.SMTP_FROM, to, subject, text: message, html });
}

function normaliseIndianMobile(m: string) {
  const d = m.replace(/\D/g, "");
  if (d.length === 10) return `+91${d}`;
  if (d.length === 12 && d.startsWith("91")) return `+${d}`;
  return m.startsWith("+") ? m : `+${d}`;
}

async function twilio(to: string, from: string | undefined, body: string) {
  if (!smsConfigured || !from) throw new ChannelNotConfigured("SMS/WhatsApp provider is not configured");
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: "Basic " + Buffer.from(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ To: to, From: from, Body: body }),
  });
  if (!res.ok) throw new Error(`Provider responded ${res.status}`);
}

/**
 * SMS / WhatsApp integration layer. Only Twilio is wired up (set SMS_PROVIDER=twilio). To add another provider
 * (MSG91, Gupshup, Meta WhatsApp Cloud API …) implement these two functions — nothing else in the app changes.
 * NOTE: the Twilio adapter follows Twilio's documented REST API but has not been exercised against a live account.
 */
export async function sendSms(mobile: string, text: string) {
  await twilio(normaliseIndianMobile(mobile), env.TWILIO_SMS_FROM, text);
}

export async function sendWhatsApp(mobile: string, text: string) {
  const from = env.TWILIO_WHATSAPP_FROM;
  await twilio(`whatsapp:${normaliseIndianMobile(mobile)}`, from ? (from.startsWith("whatsapp:") ? from : `whatsapp:${from}`) : undefined, text);
}
