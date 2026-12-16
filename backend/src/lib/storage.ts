import fs from "node:fs/promises";
import path from "node:path";
import { v2 as cloudinary } from "cloudinary";
import { env } from "../config/env";

/**
 * Private file storage. Files are never served statically: every download goes through an authenticated
 * API route that checks ownership / permissions first.
 *
 *  - "local"      → files on disk under UPLOAD_DIR (fully implemented and exercised in local testing).
 *  - "cloudinary" → uploaded as type "private"; downloads use short-lived signed URLs fetched server-side.
 *                   Requires CLOUDINARY_URL. Implemented per Cloudinary's API but NOT exercised in testing.
 */
export interface Storage {
  put(key: string, data: Buffer, mime: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
}

const root = path.resolve(env.UPLOAD_DIR);

function localPath(key: string) {
  const full = path.resolve(root, key);
  if (!full.startsWith(root + path.sep)) throw new Error("Invalid storage key"); // path-traversal guard
  return full;
}

const local: Storage = {
  async put(key, data) {
    const p = localPath(key);
    await fs.mkdir(path.dirname(p), { recursive: true });
    await fs.writeFile(p, data, { mode: 0o640 });
  },
  async get(key) {
    return fs.readFile(localPath(key));
  },
  async remove(key) {
    await fs.rm(localPath(key), { force: true });
  },
};

function cloudinaryStorage(): Storage {
  if (!env.CLOUDINARY_URL) throw new Error("STORAGE_DRIVER=cloudinary requires CLOUDINARY_URL");
  cloudinary.config({ secure: true });
  const publicId = (key: string) => key.replace(/\.[^.]+$/, "");
  const format = (key: string) => key.split(".").pop() ?? "";
  return {
    async put(key, data, mime) {
      await new Promise<void>((resolve, reject) => {
        cloudinary.uploader
          .upload_stream(
            {
              public_id: publicId(key),
              type: "private",
              resource_type: mime === "application/pdf" ? "image" : "image",
              overwrite: false,
            },
            (err) => (err ? reject(err) : resolve())
          )
          .end(data);
      });
    },
    async get(key) {
      const url = cloudinary.utils.private_download_url(publicId(key), format(key), {
        resource_type: "image",
        type: "private",
        expires_at: Math.floor(Date.now() / 1000) + 300,
      });
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Cloudinary download failed (${res.status})`);
      return Buffer.from(await res.arrayBuffer());
    },
    async remove(key) {
      await cloudinary.uploader.destroy(publicId(key), { type: "private", resource_type: "image" });
    },
  };
}

export const storage: Storage = env.STORAGE_DRIVER === "cloudinary" ? cloudinaryStorage() : local;
