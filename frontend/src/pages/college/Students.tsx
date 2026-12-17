import { useNavigate } from "react-router-dom";
import { FileSpreadsheet } from "lucide-react";
import { download } from "@/lib/api";
import { useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { Badge, DataTable, PageHeader } from "@/components/ui";

export default function CollegeStudents() {
  useTitle("Our students");
  const nav = useNavigate();
  const t = useToast();
  return (
    <>
      <PageHeader title="Our students" subtitle="Students of your college registered with the consultancy." actions={<button className="btn-secondary" onClick={() => download("/college/students/export", "college-students.xlsx").catch(t.err)}><FileSpreadsheet size={16} />Excel</button>} />
      <DataTable<any> endpoint="/college/students" searchPlaceholder="Search name, mobile, PRN, registration ID…" onRow={(r) => nav(`/college/students/${r.id}`)}
        filters={[{ key: "status", label: "Status", options: [["REGISTERED", "Registered"], ["SUBMITTED", "Submitted"], ["DRAFT", "Draft"]] }]}
        columns={[
          { key: "registrationId", header: "Reg. ID", render: (r) => r.registrationId ?? "—" },
          { key: "fullName", header: "Name", render: (r) => <span className="font-semibold">{r.fullName}</span> },
          { key: "course", header: "Course" },
          { key: "year", header: "Year", render: (r) => r.year ?? "—" },
          { key: "mobile", header: "Mobile" },
          { key: "applications", header: "Applications" },
          { key: "status", header: "Status", render: (r) => <Badge status={r.status} /> },
        ]} />
    </>
  );
}
