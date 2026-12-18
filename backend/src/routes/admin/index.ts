import { Router } from "express";
import { authenticate, enforcePasswordChange, requireStaff } from "../../middleware/auth";
import students from "./students";
import staff from "./staff";
import applications from "./applications";
import payments from "./payments";
import certificates from "./certificates";
import notifications from "./notifications";
import insights from "./insights";
import workflow from "./workflow";
import finance from "./finance";
import { adminRouter as announcementsAdmin } from "../announcements";
import { colleges, reference, scholarships } from "./catalog";
import { content, settings, tickets } from "./system";

/** Everything under /api/admin requires a staff session; each module then enforces its own permission server-side. */
const router = Router();
router.use(authenticate, requireStaff, enforcePasswordChange);

router.use("/students", students);
router.use("/staff", staff);
router.use("/scholarships", scholarships);
router.use("/colleges", colleges);
router.use("/payments", payments);
router.use("/certificates", certificates);
router.use("/notifications", notifications);
router.use("/settings", settings);
router.use("/tickets", tickets);
router.use("/content", content);
router.use("/reference", reference);
router.use("/", workflow);
router.use("/finance", finance);
router.use("/announcements", announcementsAdmin);
router.use("/", applications);
router.use("/", insights);

export default router;
