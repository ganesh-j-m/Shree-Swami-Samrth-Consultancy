import { Link } from "react-router-dom";
import { useAuth } from "@/lib/auth";
import { useFetch, useTitle } from "@/lib/hooks";
import { date } from "@/lib/format";
import { PageHeader } from "@/components/ui";

export default function CollegeAccount() {
  useTitle("Account");
  const { user } = useAuth();
  const { data: c } = useFetch<any>("/college/me");
  return (
    <>
      <PageHeader title="Account" />
      <div className="card max-w-xl space-y-3 p-6 text-sm">
        <p><span className="label">Login ID</span><b>{user?.loginId}</b></p>
        <p><span className="label">Name</span>{user?.fullName}</p>
        <p><span className="label">College</span>{c?.name}</p>
        <p><span className="label">Agreement date</span>{date(c?.agreementDate)}</p>
        <Link to="/change-password" className="btn-primary">Change password</Link>
        <p className="text-xs text-slate-400">Need more access or a new login? Contact the consultancy's Super Admin.</p>
      </div>
    </>
  );
}
