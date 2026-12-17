import { memo } from "../lib/memo";
import { Router } from "express";
import { z } from "zod";
import { env, razorpayConfigured } from "../config/env";
import { prisma } from "../lib/prisma";
import { asyncHandler, notFound, validate, vq } from "../lib/http";
import { pageArgs, pageQuery, paged, plain } from "../lib/pagination";
import { storage } from "../lib/storage";
import { sniffMime } from "../lib/files";
import { getSetting } from "../services/settings";
import { publicStats } from "../services/stats";
import { verifyCertificate } from "../services/documents-pdf";
import { publicFormLimiter, verifyLimiter } from "../middleware/security";

const router = Router();

router.get(
  "/settings",
  asyncHandler(async (_req, res) => {
    const [consultancy, website, privacy] = await Promise.all([getSetting("consultancy"), getSetting("website"), getSetting("privacy")]);
    res.setHeader("Cache-Control", "public, max-age=30");
    res.json({
      consultancy,
      website,
      privacy,
      paymentMode: env.PAYMENT_MODE,
      paymentsConfigured: env.PAYMENT_MODE === "mock" || razorpayConfigured,
    });
  })
);

router.get(
  "/stats",
  asyncHandler(async (_req, res) => {
    res.setHeader("Cache-Control", "public, max-age=60");
    res.json(await memo("public:stats", 30_000, publicStats));
  })
);

router.get(
  "/reference",
  asyncHandler(async (_req, res) => {
    res.json(await memo("public:reference", 60_000, async () => {
      const [colleges, courses, years] = await Promise.all([
        prisma.college.findMany({ where: { isActive: true, deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true, university: true, district: true } }),
        prisma.course.findMany({ orderBy: { name: "asc" } }),
        prisma.academicYear.findMany({ orderBy: { startDate: "desc" } }),
      ]);
      return { colleges, courses, academicYears: years };
    }));
  })
);

router.get(
  "/scholarships",
  validate({
    query: pageQuery.extend({
      q: z.string().trim().max(100).optional(),
      category: z.enum(["PRIVATE", "COLLEGE", "CORPORATE", "MERIT_BASED", "NEED_BASED", "INSTITUTIONAL"]).optional(),
      status: z.enum(["ACTIVE", "UPCOMING", "CLOSED"]).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const q = vq<any>(req);
    const where = {
      deletedAt: null,
      status: q.status ?? { in: ["ACTIVE", "UPCOMING"] },
      ...(q.category ? { category: q.category } : {}),
      ...(q.q ? { OR: [{ name: { contains: q.q, mode: "insensitive" } }, { provider: { contains: q.q, mode: "insensitive" } }] } : {}),
    } as any;
    const [items, total] = await Promise.all([
      prisma.scholarship.findMany({ where, orderBy: [{ deadline: "asc" }, { name: "asc" }], ...pageArgs(q), select: { id: true, name: true, provider: true, category: true, eligibility: true, requiredDocuments: true, deadline: true, seats: true, status: true, isDemo: true } }),
      prisma.scholarship.count({ where }),
    ]);
    res.json(plain(paged(items, total, q)));
  })
);

router.get(
  "/success-stories",
  asyncHandler(async (_req, res) => {
    // Only stories that staff published AND the student consented to.
    const stories = await prisma.successStory.findMany({ where: { isPublished: true }, orderBy: { createdAt: "desc" }, take: 12 });
    const awards = await prisma.scholarshipAward.findMany({
      where: { id: { in: stories.map((s) => s.awardId) }, verificationStatus: "APPROVED", application: { student: { storyConsent: true, deletedAt: null } } },
      include: { application: { include: { scholarship: true, student: { include: { profile: { include: { college: true } } } } } } },
    });
    const byId = new Map(awards.map((a) => [a.id, a]));
    const items = stories.flatMap((s) => {
      const a = byId.get(s.awardId);
      if (!a) return [];
      const st = a.application.student;
      return [{
        id: s.id,
        name: st.profile?.fullName ?? "",
        college: st.profile?.college?.name ?? "",
        scholarship: a.application.scholarship.name,
        story: s.story,
        hasPhoto: st.photoConsent,
        isDemo: s.isDemo,
      }];
    });
    res.json(items);
  })
);

router.get(
  "/story-photo/:id",
  asyncHandler(async (req, res) => {
    const story = await prisma.successStory.findFirst({ where: { id: req.params.id, isPublished: true } });
    if (!story) throw notFound();
    const award = await prisma.scholarshipAward.findUnique({ where: { id: story.awardId }, include: { application: { include: { student: true } } } });
    const st = award?.application.student;
    if (!st || !st.photoConsent || !st.storyConsent) throw notFound();
    const doc = await prisma.uploadedDocument.findFirst({ where: { studentId: st.id, type: "PHOTO", deletedAt: null }, orderBy: { createdAt: "desc" } });
    if (!doc) throw notFound();
    res.setHeader("Content-Type", doc.mimeType);
    res.setHeader("Cache-Control", "public, max-age=300");
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.send(await storage.get(doc.storageKey));
  })
);

router.get(
  "/testimonials",
  asyncHandler(async (_req, res) => {
    res.json(await prisma.testimonial.findMany({ where: { isPublished: true }, orderBy: { createdAt: "desc" }, take: 12, select: { id: true, name: true, role: true, content: true, isDemo: true } }));
  })
);

router.post(
  "/contact",
  publicFormLimiter,
  validate({
    body: z.object({
      name: z.string().trim().min(2).max(100),
      email: z.string().trim().toLowerCase().email(),
      mobile: z.string().trim().max(15).optional(),
      message: z.string().trim().min(10).max(2000),
      website: z.string().max(0).optional(), // honeypot: real users never fill this
    }),
  }),
  asyncHandler(async (req, res) => {
    const { website, ...data } = req.body;
    if (!website) await prisma.contactMessage.create({ data });
    res.status(201).json({ ok: true });
  })
);

router.get(
  "/verify/:code",
  verifyLimiter,
  asyncHandler(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.json(plain(await verifyCertificate(req.params.code.slice(0, 80))));
  })
);

router.get(
  "/founder-photo",
  asyncHandler(async (_req, res) => {
    let data: Buffer;
    try {
      data = await storage.get("branding/founder");
    } catch {
      res.status(204).end(); // no photo uploaded: the page shows a logo placeholder
      return;
    }
    res.setHeader("Content-Type", sniffMime(data) ?? "image/jpeg");
    res.setHeader("Cache-Control", "public, max-age=300");
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.send(data);
  })
);

router.get(
  "/logo",
  asyncHandler(async (_req, res) => {
    let data: Buffer;
    try {
      data = await storage.get("branding/logo");
    } catch {
      throw notFound("No custom logo uploaded");
    }
    res.setHeader("Content-Type", sniffMime(data) ?? "image/png");
    res.setHeader("Cache-Control", "public, max-age=300");
    res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    res.send(data);
  })
);

export default router;
