import { useEffect, useState } from "react";
import { useFetch, useTitle } from "@/lib/hooks";
import { api } from "@/lib/api";
import { useToast } from "@/lib/toast";
import { ChangePasswordForm } from "../ChangePassword";
import { PageHeader } from "@/components/ui";

export default function Account() {
  useTitle("Account");
  const t = useToast();
  const { data } = useFetch<any>("/student/profile");
  const [c, setC] = useState({ storyConsent: false, photoConsent: false });
  useEffect(() => { if (data) setC({ storyConsent: data.storyConsent, photoConsent: data.photoConsent }); }, [data]);
  const save = async (n: typeof c) => { setC(n); try { const r = await api.patch("/student/consent", n); setC({ storyConsent: r.storyConsent, photoConsent: r.photoConsent }); t.ok("Preference saved"); } catch (e) { t.err(e); } };
  return (
    <>
      <PageHeader title="My account" subtitle={data ? `Login ID: ${data.loginId}` : ""} />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card p-6"><h2 className="mb-4 font-bold">Change password</h2><ChangePasswordForm /></div>
        <div className="card p-6">
          <h2 className="mb-1 font-bold">Public success stories</h2>
          <p className="mb-4 text-sm text-slate-500">If you are awarded a scholarship, we may feature your story on our website — only if you agree. You can change this any time.</p>
          <label className="flex items-center gap-3 py-2 text-sm"><input type="checkbox" checked={c.storyConsent} onChange={(e) => save({ storyConsent: e.target.checked, photoConsent: e.target.checked && c.photoConsent })} />Feature my name, college, scholarship and amount</label>
          <label className={`flex items-center gap-3 py-2 text-sm ${c.storyConsent ? "" : "opacity-50"}`}><input type="checkbox" disabled={!c.storyConsent} checked={c.photoConsent} onChange={(e) => save({ ...c, photoConsent: e.target.checked })} />Also show my photograph</label>
        </div>
      </div>
    </>
  );
}
