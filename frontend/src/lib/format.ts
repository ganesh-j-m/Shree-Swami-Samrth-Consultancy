export const inr = (v: unknown) => "₹" + Number(v ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 0 });
export const num = (v: unknown) => Number(v ?? 0).toLocaleString("en-IN");
export const date = (v?: string | Date | null) => (v ? new Date(v).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—");
export const dateTime = (v?: string | Date | null) => (v ? new Date(v).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
export const title = (s?: string | null) => (s ? s.toLowerCase().replace(/_/g, " ").replace(/^\w|\s\w/g, (c) => c.toUpperCase()) : "—");
export const daysLeft = (d?: string | null) => (d ? Math.ceil((new Date(d).getTime() - Date.now()) / 864e5) : null);

export const STATUS_TONE: Record<string, string> = {
  SUCCESS: "green", REGISTERED: "green", AWARDED: "green", APPROVED: "green", VERIFIED: "green", ACTIVE: "green", ISSUED: "green",
  SUBMITTED: "blue", UNDER_REVIEW: "blue", PAYMENT_RECEIVED: "blue", SHORTLISTED: "blue", REPORTED: "amber", ADMIN_VERIFIED: "amber", PENDING: "amber", IN_PROGRESS: "amber", OPEN: "amber", DRAFT: "slate", CLOSED: "slate", UPCOMING: "slate",
  FAILED: "red", REJECTED: "red", REFUNDED: "red", REVOKED: "red", NOT_SELECTED: "red", INACTIVE: "red",
};
const TONES: Record<string, string> = {
  green: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
  blue: "bg-sky-50 text-sky-700 ring-1 ring-sky-200",
  amber: "bg-amber-50 text-amber-700 ring-1 ring-amber-200",
  red: "bg-red-50 text-red-700 ring-1 ring-red-200",
  slate: "bg-slate-100 text-slate-600 ring-1 ring-slate-200",
};
export const toneClass = (status: string) => TONES[STATUS_TONE[status] ?? "slate"];
