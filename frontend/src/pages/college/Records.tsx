import { useState } from "react";
import { FileSpreadsheet } from "lucide-react";
import { download } from "@/lib/api";
import { useTitle } from "@/lib/hooks";
import { useToast } from "@/lib/toast";
import { date, inr } from "@/lib/format";
import { Badge, DataTable, PageHeader } from "@/components/ui";

export default function CollegeRecords() {
  useTitle("Student records");
  const t = useToast();
  const [sort, setSort] = useState("createdAt"), [dir, setDir] = useState("desc");
  return (
    <>
      <PageHeader title="Student records" subtitle="College-wise records with registration, payment, application and scholarship details." actions={<button className="btn-secondary" onClick={() => download("/college/reports?kind=students&format=xlsx", "student-records.xlsx").catch(t.err)}><FileSpreadsheet size={16} />Excel</button>} />
      <DataTable<any> endpoint="/college/records" extraParams={{ sort, dir }} searchPlaceholder="Search name, mobile, registration ID…"
        toolbar={<div className="flex gap-2"><select className="input w-auto py-2" value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort by"><option value="createdAt">Newest</option><option value="registeredAt">Registration date</option><option value="name">Name</option></select><select className="input w-auto py-2" value={dir} onChange={(e) => setDir(e.target.value)} aria-label="Order"><option value="desc">Descending</option><option value="asc">Ascending</option></select></div>}
        filters={[{ key: "payment", label: "Payment", options: [["SUCCESS", "Verified"], ["PENDING_VERIFICATION", "Pending verification"], ["REJECTED", "Rejected"], ["NONE", "No payment"]] }, { key: "application", label: "Application", options: [["NOT_STARTED", "Not started"], ["DRAFT", "Draft"], ["INFO_SUBMITTED", "Documents pending"], ["SUBMITTED", "Submitted"], ["UNDER_REVIEW", "Under review"], ["CORRECTION_REQUIRED", "Correction required"], ["DOCUMENTS_VERIFIED", "Documents verified"], ["APPROVED", "Approved"], ["REJECTED", "Rejected"]] }]}
        columns={[
          { key: "fullName", header: "Student", render: (r) => <span className="font-semibold">{r.fullName}</span> },
          { key: "registrationId", header: "Reg. ID", render: (r) => r.registrationId ?? "—" },
          { key: "mobile", header: "Mobile" }, { key: "college", header: "College" }, { key: "university", header: "University", render: (r) => r.university || "—" },
          { key: "department", header: "Department", render: (r) => r.department || "—" }, { key: "course", header: "Course" }, { key: "academicYear", header: "Year", render: (r) => r.academicYear ?? "—" },
          { key: "scholarshipCategory", header: "Category", render: (r) => r.scholarshipCategory || "—" }, { key: "registeredAt", header: "Registered", render: (r) => date(r.registeredAt) },
          { key: "paymentStatus", header: "Payment", render: (r) => <Badge status={r.paymentStatus === "NONE" ? "DRAFT" : r.paymentStatus} label={r.paymentStatus === "NONE" ? "No payment" : undefined} /> },
          { key: "applicationStatus", header: "Application", render: (r) => <Badge status={r.applicationStatus === "—" ? "DRAFT" : r.applicationStatus} label={r.applicationStatus === "NOT_STARTED" ? "Not started" : undefined} /> },
          { key: "scholarshipAmount", header: "Scholarship", render: (r) => (r.scholarshipAmount ? inr(r.scholarshipAmount) : "—") }, { key: "scholarshipPaymentDate", header: "Paid on", render: (r) => date(r.scholarshipPaymentDate) },
          { key: "transactionRef", header: "Txn ref", render: (r) => <span className="font-mono text-xs">{r.transactionRef || "—"}</span> },
        ]} />
    </>
  );
}
