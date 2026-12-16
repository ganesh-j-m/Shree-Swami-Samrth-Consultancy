import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "@/lib/api";
import { useToast } from "@/lib/toast";
import { Field } from "@/components/ui";
import { pwSchema } from "../ChangePassword";

export default function ForgotPassword({ reset }: { reset?: boolean }) {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const [v, setV] = useState("");
  const [pw, setPw] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const t = useToast();
  const nav = useNavigate();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (reset) {
        const ok = pwSchema.safeParse(pw);
        if (!ok.success) throw new Error(ok.error.issues[0].message);
        await api.post("/auth/reset-password", { token, newPassword: pw });
        t.ok("Password updated. Please sign in.");
        nav("/login");
      } else {
        await api.post("/auth/forgot-password", { identifier: v });
        setSent(true);
      }
    } catch (err) { t.err(err); } finally { setBusy(false); }
  }
  return (
    <div className="mx-auto max-w-md px-4 py-14">
      <div className="card p-7">
        <h1 className="text-2xl font-bold text-navy">{reset ? "Choose a new password" : "Reset your password"}</h1>
        {sent ? <p className="mt-4 text-sm text-slate-600">If an account matches, a reset link has been sent to the registered email. The link works for 1 hour. <Link to="/login" className="font-semibold text-brand">Back to login</Link></p> : (
          <form onSubmit={submit} className="mt-5 space-y-4">
            {reset ? <Field label="New password" hint="Minimum 8 characters with a letter and a number"><input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></Field>
              : <Field label="Login ID or email"><input className="input" value={v} onChange={(e) => setV(e.target.value)} required minLength={3} /></Field>}
            <button className="btn-primary w-full" disabled={busy}>{reset ? "Update password" : "Send reset link"}</button>
          </form>)}
      </div>
    </div>
  );
}
