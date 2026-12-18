/**
 * Restore a backup made by `npm run backup`.
 *   npm run restore -- backups/<timestamp> --yes
 * This REPLACES the current database contents (pg_restore --clean) and unpacks uploads. Stop the API first.
 * The ledger trigger is part of the dump, so immutability is restored with the data.
 */
import "dotenv/config";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [dirArg, flag] = process.argv.slice(2);
if (!dirArg || flag !== "--yes") { console.error("Usage: npm run restore -- <backup-folder> --yes   (this overwrites the current database)"); process.exit(1); }
const url = process.env.DATABASE_URL;
if (!url) { console.error("DATABASE_URL is not set"); process.exit(1); }
const dir = path.resolve(dirArg);
const dump = path.join(dir, "database.dump");
if (!fs.existsSync(dump)) { console.error(`No database.dump in ${dir}`); process.exit(1); }

const r = spawnSync("pg_restore", ["--clean", "--if-exists", "--no-owner", "--dbname", url, dump], { stdio: "inherit" });
if (r.status !== 0 && r.status !== 1) { console.error("pg_restore failed"); process.exit(1); } // exit 1 = warnings only (e.g. objects that did not exist yet)
const tarball = path.join(dir, "uploads.tar.gz");
if (fs.existsSync(tarball)) {
  const up = path.resolve(process.env.UPLOAD_DIR ?? "uploads");
  const t = spawnSync("tar", ["-xzf", tarball, "-C", path.dirname(up)], { stdio: "inherit" });
  if (t.status !== 0) { console.error("tar extract failed"); process.exit(1); }
}
console.log("Restore finished. Start the API and run `npm run e2e` or check the dashboards.");
