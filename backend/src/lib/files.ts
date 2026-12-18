import multer from "multer";
import path from "node:path";
import { badRequest } from "./http";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const ALLOWED: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "application/pdf": "pdf",
};

/** Verifies the real file type from its leading bytes — the client-supplied mimetype/extension is never trusted. */
export function sniffMime(buf: Buffer): keyof typeof ALLOWED | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.length >= 5 && buf.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  return null;
}

export function validateUpload(file: Express.Multer.File | undefined, opts: { imageOnly?: boolean } = {}) {
  if (!file) throw badRequest("No file uploaded");
  const real = sniffMime(file.buffer);
  if (!real) throw badRequest("Only JPG, PNG or PDF files are allowed");
  if (opts.imageOnly && real === "application/pdf") throw badRequest("Please upload a JPG or PNG image");
  return { mime: real, ext: ALLOWED[real], size: file.size };
}

export const safeFileName = (name: string) =>
  path.basename(name).replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "file";

export const uploadSingle = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 20 },
}).single("file");

export const uploadSpreadsheet = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ok = /\.(xlsx)$/i.test(file.originalname);
    cb(ok ? null : (badRequest("Please upload an .xlsx file") as any), ok);
  },
}).single("file");

/** Required-document uploads: hard 300 KB limit, enforced here on the server regardless of what the browser checked. */
export const MAX_DOC_BYTES = 300 * 1024;
const slotMulter = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_DOC_BYTES, files: 1, fields: 10 } }).single("file");
export const uploadSlotFile = (req: any, res: any, next: any) =>
  slotMulter(req, res, (err: any) => {
    if (err?.code === "LIMIT_FILE_SIZE") return next(badRequest("This file is larger than 300 KB. Please scan or compress it below 300 KB and upload again."));
    next(err);
  });
