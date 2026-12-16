import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { homeFor, useAuth } from "@/lib/auth";
import { useToast } from "@/lib/toast";
import { Field } from "@/components/ui";
import { useTitle } from "@/lib/hooks";

const schema = z.object({ loginId: z.string().trim().min(3, "Enter your login ID, email or mobile"), password: z.string().min(1, "Enter your password") });
export default function Login() {
  useTitle("Login");
  const { login } = useAuth();
  const nav = useNavigate();
  const loc = useLocation() as any;
  const t = useToast();
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });
  return (
    <div className="mx-auto flex max-w-md px-4 py-14">
      <div className="card w-full p-7">
        <h1 className="text-2xl font-bold text-navy">Welcome back</h1>
        <p className="mt-1 text-sm text-slate-500">Students, staff and administrators sign in here.</p>
        <form className="mt-6 space-y-4" onSubmit={handleSubmit(async (v) => {
          try { const u = await login(v.loginId, v.password); nav(loc.state?.from ?? homeFor(u.role), { replace: true }); } catch (e) { t.err(e); }
        })}>
          <Field label="Login ID / email / mobile" error={errors.loginId?.message}><input className="input" autoComplete="username" {...register("loginId")} /></Field>
          <Field label="Password" error={errors.password?.message}><input className="input" type="password" autoComplete="current-password" {...register("password")} /></Field>
          <button className="btn-primary w-full" disabled={isSubmitting}>{isSubmitting ? "Signing in…" : "Sign in"}</button>
        </form>
        <div className="mt-4 flex justify-between text-sm"><Link to="/forgot-password" className="text-brand">Forgot password?</Link><Link to="/register" className="font-semibold text-brand">Create student account</Link></div>
      </div>
    </div>
  );
}
