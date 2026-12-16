import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma, Prisma, Tx } from "../lib/prisma";
import { conflict, emptyToUndef } from "../lib/http";
import { encrypt, decrypt, maskLast4 } from "../lib/crypto";
import { newStudentLoginId } from "../lib/ids";
import { getCurrentAcademicYear } from "./settings";
import type { RoleName } from "../generated/prisma/enums";

export const BCRYPT_ROUNDS = 12;

const roleIds = new Map<RoleName, number>();
export async function roleId(name: RoleName): Promise<number> {
  if (!roleIds.has(name)) roleIds.set(name, (await prisma.role.findUniqueOrThrow({ where: { name } })).id);
  return roleIds.get(name)!;
}

const opt = <T extends z.ZodTypeAny>(s: T) => z.preprocess(emptyToUndef, s.optional());

export const mobileRule = z.string().trim().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit mobile number");
export const passwordRule = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(100)
  .regex(/[A-Za-z]/, "Password must contain a letter")
  .regex(/\d/, "Password must contain a number");

/** Every field is optional so students can save a draft; `missingProfileFields` enforces completeness on submit. */
export const profileSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name").max(120),
  dob: opt(z.coerce.date().max(new Date(), "Date of birth cannot be in the future").min(new Date("1950-01-01"))),
  gender: opt(z.enum(["MALE", "FEMALE", "OTHER"])),
  mobile: mobileRule,
  email: opt(z.string().trim().toLowerCase().email("Enter a valid email")),
  address: opt(z.string().trim().max(300)),
  district: opt(z.string().trim().max(80)),
  state: opt(z.string().trim().max(80)),
  pinCode: opt(z.string().trim().regex(/^\d{6}$/, "PIN code must be 6 digits")),
  collegeId: opt(z.coerce.number().int().positive()),
  universityName: opt(z.string().trim().max(150)),
  courseId: opt(z.coerce.number().int().positive()),
  stream: opt(z.string().trim().max(100)),
  currentYear: opt(z.coerce.number().int().min(1).max(6)),
  semester: opt(z.coerce.number().int().min(1).max(12)),
  prn: opt(z.string().trim().toUpperCase().min(3).max(30)),
  percentage: opt(z.coerce.number().min(0).max(100)),
  familyIncome: opt(z.coerce.number().min(0).max(1e9)),
  bankAccountHolder: opt(z.string().trim().max(120)),
  bankAccountNumber: opt(z.string().trim().regex(/^\d{9,18}$/, "Account number must be 9–18 digits")),
  ifsc: opt(z.string().trim().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, "Enter a valid IFSC code")),
});
export type ProfileInput = z.infer<typeof profileSchema>;

export const REQUIRED_PROFILE_FIELDS: Array<[keyof ProfileInput, string]> = [
  ["fullName", "Full name"],
  ["dob", "Date of birth"],
  ["gender", "Gender"],
  ["mobile", "Mobile number"],
  ["address", "Address"],
  ["district", "District"],
  ["state", "State"],
  ["pinCode", "PIN code"],
  ["collegeId", "College"],
  ["courseId", "Course"],
  ["currentYear", "Current year"],
  ["prn", "PRN / enrollment number"],
  ["percentage", "Previous percentage / CGPA"],
];

export const REQUIRED_DOCUMENTS = ["PHOTO", "COLLEGE_ID"] as const;

export function missingProfileFields(profile: Record<string, unknown> | null): string[] {
  if (!profile) return REQUIRED_PROFILE_FIELDS.map(([, label]) => label);
  return REQUIRED_PROFILE_FIELDS.filter(([k]) => profile[k] === null || profile[k] === undefined || profile[k] === "").map(([, label]) => label);
}

/** Splits out the bank account number so it is stored encrypted (plus last 4 digits for display). */
function toProfileData(input: Partial<ProfileInput>) {
  const { bankAccountNumber, ...rest } = input;
  const data: Record<string, unknown> = { ...rest };
  if (bankAccountNumber) {
    data.bankAccountEnc = encrypt(bankAccountNumber);
    data.bankAccountLast4 = bankAccountNumber.slice(-4);
  }
  return data as Prisma.StudentProfileUncheckedUpdateInput;
}

/** Never expose the encrypted number; the full account number is only ever decrypted via `revealBankAccount`. */
export function serializeProfile<T extends { bankAccountEnc?: string | null; bankAccountLast4?: string | null }>(p: T | null) {
  if (!p) return null;
  const { bankAccountEnc, ...rest } = p as any;
  return { ...rest, bankAccountMasked: maskLast4(p.bankAccountLast4) };
}

export function revealBankAccount(p: { bankAccountEnc: string | null }) {
  return p.bankAccountEnc ? decrypt(p.bankAccountEnc) : null;
}

export async function upsertProfile(studentId: string, input: Partial<ProfileInput>, db: Tx | typeof prisma = prisma) {
  const data = toProfileData(input);
  try {
    return await db.studentProfile.upsert({
      where: { studentId },
      create: { studentId, ...(data as any) },
      update: data,
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw conflict("A student with this PRN is already registered for the selected college", "DUPLICATE_STUDENT");
    }
    throw e;
  }
}

export async function assertNoDuplicateAccount(email?: string | null, mobile?: string | null) {
  if (email) {
    const e = await prisma.user.findFirst({ where: { email } });
    if (e) throw conflict("An account with this email already exists", "DUPLICATE_EMAIL");
  }
  if (mobile) {
    const m = await prisma.user.findFirst({ where: { mobile } });
    if (m) throw conflict("An account with this mobile number already exists", "DUPLICATE_MOBILE");
  }
}

export async function createStudentAccount(opts: {
  fullName: string;
  mobile: string;
  email?: string | null;
  password: string;
  mustChangePassword?: boolean;
  profile?: Partial<ProfileInput>;
  isDemo?: boolean;
  loginId?: string;
}) {
  await assertNoDuplicateAccount(opts.email, opts.mobile);
  const passwordHash = await bcrypt.hash(opts.password, BCRYPT_ROUNDS);
  const [rid, year] = await Promise.all([roleId("STUDENT"), getCurrentAcademicYear()]);
  try {
    return await prisma.$transaction(async (tx) => {
      const loginId = opts.loginId ?? (await newStudentLoginId(tx));
      const user = await tx.user.create({
        data: {
          loginId,
          fullName: opts.fullName,
          email: opts.email ?? null,
          mobile: opts.mobile,
          passwordHash,
          roleId: rid,
          mustChangePassword: opts.mustChangePassword ?? false,
          isDemo: opts.isDemo ?? false,
        },
      });
      const student = await tx.student.create({
        data: { userId: user.id, academicYearId: year.id, isDemo: opts.isDemo ?? false },
      });
      await upsertProfile(
        student.id,
        { ...opts.profile, fullName: opts.fullName, mobile: opts.mobile, email: opts.email ?? undefined } as ProfileInput,
        tx
      );
      return { user, student, loginId };
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw conflict("This student (email, mobile or PRN) is already registered", "DUPLICATE_STUDENT");
    }
    throw e;
  }
}

/** Students that look like the same person: same name + date of birth, or same name + mobile. */
export async function findPotentialDuplicates() {
  return prisma.$queryRaw<Array<{ key: string; count: number; ids: string[]; names: string[] }>>`
    SELECT lower(trim(sp."fullName")) || '|' || coalesce(sp."dob"::text, '') AS key,
           count(*)::int AS count,
           array_agg(s.id) AS ids,
           array_agg(sp."fullName") AS names
    FROM "StudentProfile" sp
    JOIN "Student" s ON s.id = sp."studentId" AND s."deletedAt" IS NULL
    WHERE sp."dob" IS NOT NULL
    GROUP BY lower(trim(sp."fullName")), sp."dob"
    HAVING count(*) > 1
    ORDER BY count(*) DESC
    LIMIT 200`;
}
