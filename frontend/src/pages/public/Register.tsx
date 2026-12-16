import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Link, useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useToast } from "@/lib/toast";
import { Field } from "@/components/ui";
import { useTitle } from "@/lib/hooks";
import { pwSchema } from "../ChangePassword";

const schema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name"),
  mobile: z.string().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number"),
  email: z.string().trim().email("Enter a valid email"),
  password: pwSchema,
  acceptTerms: z.literal(true, { errorMap: () => ({ message: "Please accept the terms to continue" }) }),
});
export default function Register() {
  useTitle("Create your account");
  const nav = useNavigate();
  const { refresh } = useAuth();
  const t = useToast();
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });
  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <div className="card p-7">
        <h1 className="text-2xl font-bold text-navy">Create your student account</h1>
        <p className="mt-1 text-sm text-slate-500">Step 1 of 2 — then complete your profile and registration.</p>
        <form className="mt-6 space-y-4" onSubmit={handleSubmit(async (v) => {
          try { const r = await api.post("/auth/register", v); await refresh(); t.ok(`Account created. Your login ID is ${r.user.loginId}`); nav("/student/registration"); } catch (e) { t.err(e); }
        })}>
          <Field label="Full name" error={errors.fullName?.message}><input className="input" autoComplete="name" {...register("fullName")} /></Field>
          <Field label="Mobile number" error={errors.mobile?.message}><input className="input" inputMode="numeric" maxLength={10} autoComplete="tel" {...register("mobile")} /></Field>
          <Field label="Email" error={errors.email?.message}><input className="input" type="email" autoComplete="email" {...register("email")} /></Field>
          <Field label="Password" error={errors.password?.message} hint="Minimum 8 characters with a letter and a number"><input className="input" type="password" autoComplete="new-password" {...register("password")} /></Field>
          <label className="flex items-start gap-2 text-sm text-slate-600"><input type="checkbox" className="mt-1" {...register("acceptTerms")} />
            <span>I accept the <Link to="/terms" target="_blank" className="text-brand underline">terms</Link> and <Link to="/privacy" target="_blank" className="text-brand underline">privacy policy</Link>, and understand this is a private consultancy, not a government body.</span></label>
          {errors.acceptTerms && <p className="err">{errors.acceptTerms.message}</p>}
          <button className="btn-primary w-full" disabled={isSubmitting}>{isSubmitting ? "Creating…" : "Create account"}</button>
        </form>
        <p className="mt-4 text-center text-sm text-slate-500">Already registered? <Link to="/login" className="font-semibold text-brand">Sign in</Link></p>
      </div>
    </div>
  );
}
