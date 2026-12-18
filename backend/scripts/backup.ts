/**
 * Database + file backup.   npm run backup            (keeps the newest 14 backups, override with BACKUP_KEEP)
 * Creates backups/<timestamp>/ with  database.dump (pg_dump custom format) and, for local storage, uploads.tar.gz.
 * With Cloudinary storage the files already live (privately) at Cloudinary; only the database is dumped.
 * Requires the PostgreSQL client tools (pg_dump) on the machine that runs it.
 */
import "dotenv/config";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const url = process.env.DATABASE_URL;
if (!url) { console.error("DATABASE_URL is not set"); process.exit(1); }
const root = path.resolve(process.env.BACKUP_DIR ?? "backups");
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const dir = path.join(root, stamp);
fs.mkdirSync(dir, { recursive: true });

const dump = spawnSync("pg_dump", ["--format=custom", "--no-owner", "--file", path.join(dir, "database.dump"), url], { stdio: "inherit" });
if (dump.status !== 0) { console.error("pg_dump failed – is the PostgreSQL client installed?"); fs.rmSync(dir, { recursive: true, force: true }); process.exit(1); }

const uploads = path.resolve(process.env.UPLOAD_DIR ?? "uploads");
let files = "skipped (not local storage)";
if ((process.env.STORAGE_DRIVER ?? "local") === "local" && fs.existsSync(uploads)) {
  const tar = spawnSync("tar", ["-czf", path.join(dir, "uploads.tar.gz"), "-C", path.dirname(uploads), path.basename(uploads)], { stdio: "inherit" });
  if (tar.status !== 0) { console.error("tar failed"); process.exit(1); }
  files = "uploads.tar.gz";
}
fs.writeFileSync(path.join(dir, "MANIFEST.json"), JSON.stringify({ createdAt: new Date().toISOString(), database: "database.dump", files }, null, 2));

const keep = Number(process.env.BACKUP_KEEP ?? 14);
const all = fs.readdirSync(root).filter((d) => fs.statSync(path.join(root, d)).isDirectory()).sort();
for (const old of all.slice(0, Math.max(0, all.length - keep))) fs.rmSync(path.join(root, old), { recursive: true, force: true });
console.log(`Backup written to ${dir}  (database.dump, files: ${files})`);
