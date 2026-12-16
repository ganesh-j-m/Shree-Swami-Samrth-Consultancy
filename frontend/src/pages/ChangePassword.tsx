import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { homeFor, useAuth } from "@/lib/auth";
import { useToast } from "@/lib/toast";
import { Field } from "@/components/ui";
import { Brand } from "@/components/Logo";

export const pwSchema = z.string().min(8, "At least 8 characters").regex(/[A-Za-z]/, "Include a letter").regex(/\d/, "Include a number");
const schema = z.object({ currentPassword: z.string().min(1, "Required"), newPassword: pwSchema, confirm: z.string() }).refine((d) => d.newPassword === d.confirm, { path: ["confirm"], message: "Passwords do not match" });

export function ChangePasswordForm({ onDone }: { onDone?: () => void }) {
  const { refresh } = useAuth();
  const t = useToast();
  const { register, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });
  return (
    <form className="space-y-4" onSubmit={handleSubmit(async (v) => {
      try { await api.post("/auth/change-password", { currentPassword: v.currentPassword, newPassword: v.newPassword }); t.ok("Password changed"); reset(); await refresh(); onDone?.(); } catch (e) { t.err(e); }
    })}>
      <Field label="Current password" error={errors.currentPassword?.message}><input type="password" autoComplete="current-password" className="input" {...register("currentPassword")} /></Field>
      <Field label="New password" error={errors.newPassword?.message} hint="Minimum 8 characters with a letter and a number"><input type="password" autoComplete="new-password" className="input" {...register("newPassword")} /></Field>
      <Field label="Confirm new password" error={errors.confirm?.message}><input type="password" autoComplete="new-password" className="input" {...register("confirm")} /></Field>
      <button className="btn-primary w-full" disabled={isSubmitting}>Change password</button>
    </form>
  );
}

export default function ChangePassword() {
  const { user } = useAuth();
  const nav = useNavigate();
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-4">
      <div className="card w-full max-w-md p-6">
        <Brand /><h1 className="mt-5 text-xl font-bold">Set a new password</h1>
        {user?.mustChangePassword && <p className="mt-1 mb-4 text-sm text-slate-500">For your security you must replace the temporary password before continuing.</p>}
        <ChangePasswordForm onDone={() => user && nav(homeFor(user.role))} />
      </div>
    </div>
  );
}
