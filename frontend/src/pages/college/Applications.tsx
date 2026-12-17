import { useNavigate } from "react-router-dom";
import { useTitle } from "@/lib/hooks";
import { date, title } from "@/lib/format";
import { Badge, DataTable, PageHeader } from "@/components/ui";

export default function CollegeApplications() {
  useTitle("Applications");
  const nav = useNavigate();
  const st = ["APPLIED", "UNDER_REVIEW", "APPROVED", "REJECTED", "AWARDED", "PAYMENT_RECEIVED"];
  return (
    <>
      <PageHeader title="Scholarship applications" subtitle="Applications made by your students." />
      <DataTable<any> endpoint="/college/applications" search={false} onRow={(r) => nav(`/college/students/${r.studentId}`)}
        filters={[{ key: "status", label: "Status", options: st.map((s) => [s, title(s)]) }]}
        columns={[
          { key: "studentName", header: "Student", render: (r) => <span className="font-semibold">{r.studentName}</span> },
          { key: "registrationId", header: "Reg. ID", render: (r) => r.registrationId ?? "—" },
          { key: "scholarship", header: "Scholarship" },
          { key: "provider", header: "Provider" },
          { key: "appliedAt", header: "Applied", render: (r) => date(r.appliedAt) },
          { key: "status", header: "Status", render: (r) => <Badge status={r.status} /> },
        ]} />
    </>
  );
}
