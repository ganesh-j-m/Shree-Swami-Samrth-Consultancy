export type FieldDef = { key: string; en: string; mr?: string; type: "text" | "number" | "tel" | "email" | "textarea" | "radio" | "select" | "year"; options?: [string, string][]; req?: boolean; hint?: string; showIf?: (d: any) => boolean; upper?: boolean };
const YN: [string, string][] = [["YES", "Yes (होय)"], ["NO", "No (नाही)"]];

export const SECTIONS: { title: string; mr: string; fields: FieldDef[] }[] = [
  { title: "Personal & family background", mr: "वैयक्तिक व कौटुंबिक माहिती", fields: [
    { key: "fullName", en: "Student Full Name", type: "text", req: true },
    { key: "singleParent", en: "Are you a single-parent child?", mr: "तुम्ही सिंगल पॅरेंट कुटुंबातील विद्यार्थी आहात का?", type: "radio", options: YN, req: true },
    { key: "deceasedParent", en: "If Yes, which parent passed away?", mr: "जर होय, तर कोणत्या पालकांचे निधन झाले आहे?", type: "radio", options: [["FATHER", "Father (वडील)"], ["MOTHER", "Mother (आई)"]], showIf: (d) => d.singleParent === "YES", req: true },
    { key: "parentDeathYear", en: "In which year did your parent pass away?", mr: "तुमच्या पालकांचे निधन कोणत्या वर्षी झाले?", type: "year", showIf: (d) => d.singleParent === "YES", req: true },
    { key: "casteCategory", en: "Cast Category", type: "text", req: true },
    { key: "annualFamilyIncome", en: "Annual Family Income (₹)", type: "number", req: true },
    { key: "differentlyAbled", en: "Are you differently-abled?", mr: "तुम्हाला काही अपंगत्व आहे का?", type: "radio", options: [["YES", "YES"], ["NO", "NO"]], req: true },
    { key: "siblings", en: "No. of Siblings", mr: "बहीण भाऊ किती जण आहेत", type: "number", req: true },
    { key: "aadhaarAddress", en: "Full Address As Per Your Aadhaar Card With Pin Code", type: "textarea", hint: "Village, Taluka, District, State and 6-digit PIN code", req: true },
  ] },
  { title: "Contact details", mr: "संपर्क माहिती", fields: [
    { key: "email", en: "Email", mr: "ईमेल", type: "email", req: true },
    { key: "mobile", en: "Mobile Number", type: "tel", hint: "Exactly 10 digits", req: true },
    { key: "whatsapp", en: "WhatsApp Number", type: "tel", hint: "Exactly 10 digits", req: true },
    { key: "parentMobile", en: "Father or Mother Mobile Number", type: "tel", hint: "Exactly 10 digits", req: true },
  ] },
  { title: "10th & 12th academic details", mr: "१० वी व १२ वी शैक्षणिक माहिती", fields: [
    { key: "school10Name", en: "10th School Name", type: "text", req: true },
    { key: "percent10", en: "10th Percentage (%)", type: "number", req: true },
    { key: "passYear10", en: "10th Passing Year", type: "year", req: true },
    { key: "totalMarks10", en: "10th Total Marks (500/600/550)", type: "number", req: true },
    { key: "obtained10", en: "10th Obtained Marks", type: "number", req: true },
    { key: "roll10", en: "10th Roll Number", type: "text", req: true },
    { key: "group12", en: "12th Group", type: "radio", options: [["PCB", "PCB"], ["PCMB", "PCMB"], ["OTHER", "OTHER"]], req: true },
    { key: "college12Name", en: "12th College Name (Full)", type: "text", req: true },
    { key: "percent12", en: "12th Percentage (%)", type: "number", req: true },
    { key: "passYear12", en: "12th Passing Year", type: "year", req: true },
    { key: "totalMarks12", en: "12th Total Marks (600/650)", type: "number", req: true },
    { key: "obtained12", en: "12th Obtained Marks", type: "number", req: true },
    { key: "roll12", en: "12th Roll Number", type: "text", req: true },
  ] },
  { title: "Current education details", mr: "सध्याचे शिक्षण", fields: [
    { key: "courseName", en: "Current Course Name", type: "text", req: true },
    { key: "courseDuration", en: "Course Duration", type: "select", options: [["2", "2 Years"], ["3", "3 Years"], ["4", "4 Years"], ["OTHER", "Other"]], req: true },
    { key: "lastResult", en: "Last Sem / Year CGPA / Percentage (%)", type: "text", hint: "e.g. 8.4 CGPA or 76.5%", req: true },
    { key: "currentYear", en: "Current Academic Year", type: "radio", options: [["1", "1"], ["2", "2"], ["3", "3"], ["4", "4"], ["5", "5"]], req: true },
    { key: "instituteName", en: "Name of Institute", mr: "कॉलेजचे पूर्ण नाव लिहावे. शॉर्ट नाव वापरू नये.", type: "text", req: true },
    { key: "courseEndYear", en: "Passing Year", mr: "कोर्स पूर्ण होण्याचे वर्ष.", type: "year", req: true },
  ] },
  { title: "Parents, reference & bank details", mr: "पालक, संदर्भ व बँक तपशील", fields: [
    { key: "fatherNameMobile", en: "Father Full Name With Mobile Number", type: "text", req: true },
    { key: "motherNameMobile", en: "Mother Full Name With Mobile Number", type: "text", req: true },
    { key: "fatherIncome", en: "Father Annual Income (₹) As Per Income Certificate", type: "number", req: true },
    { key: "reference", en: "Reference (Father / Mother / Teacher With Mobile Number)", type: "text", req: true },
    { key: "bankHolderName", en: "Student's Full Name As Per Bank Passbook", type: "text", req: true },
    { key: "bankAccountNumber", en: "Bank Account Number", type: "text", hint: "Stored encrypted; never shown in full after submission", req: true },
    { key: "ifsc", en: "Bank IFSC Code", type: "text", upper: true, hint: "Format: SBIN0001234", req: true },
  ] },
];
export const ALL_FIELDS = SECTIONS.flatMap((s) => s.fields);
