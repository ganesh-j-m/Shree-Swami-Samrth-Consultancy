/**
 * Fallback SQL generator.
 *
 * Reads prisma/schema.prisma and prints PostgreSQL DDL that follows Prisma's own naming
 * conventions (Model_field_key, Model_field_idx, Model_field_fkey, Model_pkey).
 *
 * The migration committed in prisma/migrations/0001_init was produced with this script because the
 * environment it was authored in could not download Prisma's schema-engine binary.
 * On a normal machine you can ignore this file, or regenerate the migration with Prisma itself:
 *
 *   rm -rf prisma/migrations && npx prisma migrate dev --name init
 *
 * Usage: npx tsx scripts/gen-migration-sql.ts > prisma/migrations/0001_init/migration.sql
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

type Field = {
  name: string;
  type: string;
  optional: boolean;
  list: boolean;
  attrs: string;
};
type Model = { name: string; fields: Field[]; blockAttrs: string[] };

const src = readFileSync(join(__dirname, "..", "prisma", "schema.prisma"), "utf8");
const enums = new Map<string, string[]>();
const models: Model[] = [];

let cur: { kind: "enum" | "model"; name: string; lines: string[] } | null = null;
for (const raw of src.split("\n")) {
  const line = raw.replace(/\/\/.*$/, "").trim();
  if (!line) continue;
  const open = line.match(/^(enum|model)\s+(\w+)\s*\{$/);
  if (open) {
    cur = { kind: open[1] as "enum" | "model", name: open[2], lines: [] };
    continue;
  }
  if (line === "}" && cur) {
    if (cur.kind === "enum") enums.set(cur.name, cur.lines);
    else {
      const fields: Field[] = [];
      const blockAttrs: string[] = [];
      for (const l of cur.lines) {
        if (l.startsWith("@@")) {
          blockAttrs.push(l);
          continue;
        }
        const m = l.match(/^(\w+)\s+(\w+)(\[\])?(\?)?\s*(.*)$/);
        if (!m) throw new Error("Cannot parse field: " + l);
        fields.push({ name: m[1], type: m[2], list: !!m[3], optional: !!m[4], attrs: m[5] });
      }
      models.push({ name: cur.name, fields, blockAttrs });
    }
    cur = null;
    continue;
  }
  if (cur) cur.lines.push(line);
}

const modelNames = new Set(models.map((m) => m.name));
const list = (s: string) => s.split(",").map((x) => x.trim().replace(/"/g, ""));
const cols = (names: string[]) => names.map((n) => `"${n}"`).join(", ");

function sqlType(f: Field): string {
  const native = f.attrs.match(/@db\.(\w+)(?:\(([^)]*)\))?/);
  let base: string;
  switch (f.type) {
    case "String":
      base = "TEXT";
      break;
    case "Int":
      base = f.attrs.includes("autoincrement()") ? "SERIAL" : "INTEGER";
      break;
    case "Boolean":
      base = "BOOLEAN";
      break;
    case "Json":
      base = "JSONB";
      break;
    case "DateTime":
      base = native?.[1] === "Date" ? "DATE" : "TIMESTAMP(3)";
      break;
    case "Decimal":
      base = native?.[1] === "Decimal" ? `DECIMAL(${native[2].replace(/\s/g, "")})` : "DECIMAL(65,30)";
      break;
    default:
      if (enums.has(f.type)) base = `"${f.type}"`;
      else throw new Error("Unknown type " + f.type);
  }
  return f.list ? `${base}[]` : base;
}

function sqlDefault(f: Field): string {
  const start = f.attrs.indexOf("@default(");
  if (start < 0) return "";
  let depth = 0;
  let i = start + "@default".length;
  const begin = i + 1;
  for (; i < f.attrs.length; i++) {
    if (f.attrs[i] === "(") depth++;
    if (f.attrs[i] === ")" && --depth === 0) break;
  }
  const v = f.attrs.slice(begin, i).trim();
  if (v === "autoincrement()" || v === "uuid()" || v === "cuid()") return "";
  if (v === "now()") return " DEFAULT CURRENT_TIMESTAMP";
  if (v === "true" || v === "false" || /^-?\d+$/.test(v)) return ` DEFAULT ${v}`;
  if (v.startsWith('"')) return ` DEFAULT '${v.slice(1, -1)}'`;
  if (enums.has(f.type)) return ` DEFAULT '${v}'`;
  throw new Error("Unsupported default " + v);
}

const out: string[] = [];
for (const [name, values] of enums) {
  out.push(`-- CreateEnum\nCREATE TYPE "${name}" AS ENUM (${values.map((v) => `'${v}'`).join(", ")});\n`);
}

const fks: string[] = [];
const indexes: string[] = [];

for (const m of models) {
  const scalar = m.fields.filter((f) => !modelNames.has(f.type));
  const lines = scalar.map((f) => {
    const nullable = f.optional || f.list ? "" : " NOT NULL";
    return `    "${f.name}" ${sqlType(f)}${sqlDefault(f)}${nullable}`;
  });
  const idField = scalar.find((f) => f.attrs.includes("@id"));
  const idBlock = m.blockAttrs.find((a) => a.startsWith("@@id"));
  const pk = idBlock ? list(idBlock.match(/\[(.*?)\]/)![1]) : [idField!.name];
  lines.push(`    CONSTRAINT "${m.name}_pkey" PRIMARY KEY (${cols(pk)})`);
  out.push(`-- CreateTable\nCREATE TABLE "${m.name}" (\n${lines.join(",\n")}\n);\n`);

  for (const f of scalar) {
    if (f.attrs.includes("@unique"))
      indexes.push(`CREATE UNIQUE INDEX "${m.name}_${f.name}_key" ON "${m.name}"("${f.name}");`);
  }
  for (const a of m.blockAttrs) {
    const mm = a.match(/^@@(unique|index)\(\[(.*?)\]/);
    if (!mm) continue;
    const names = list(mm[2]);
    const kind = mm[1] === "unique" ? "key" : "idx";
    indexes.push(
      `CREATE ${mm[1] === "unique" ? "UNIQUE " : ""}INDEX "${m.name}_${names.join("_")}_${kind}" ON "${m.name}"(${cols(names)});`
    );
  }
  for (const f of m.fields.filter((x) => modelNames.has(x.type))) {
    const rel = f.attrs.match(/@relation\(fields:\s*\[(.*?)\],\s*references:\s*\[(.*?)\](?:,\s*onDelete:\s*(\w+))?/);
    if (!rel) continue;
    const from = list(rel[1]);
    const to = list(rel[2]);
    const required = from.every((n) => !scalar.find((s) => s.name === n)!.optional);
    const onDelete = rel[3] ? rel[3].replace(/([a-z])([A-Z])/g, "$1 $2").toUpperCase().replace(" ", " ") : required ? "RESTRICT" : "SET NULL";
    fks.push(
      `ALTER TABLE "${m.name}" ADD CONSTRAINT "${m.name}_${from.join("_")}_fkey" FOREIGN KEY (${cols(from)}) REFERENCES "${f.type}"(${cols(to)}) ON DELETE ${onDelete} ON UPDATE CASCADE;`
    );
  }
}

out.push("-- CreateIndex\n" + indexes.join("\n") + "\n");
out.push("-- AddForeignKey\n" + fks.join("\n") + "\n");
out.push(
  `-- Data-integrity guard that Prisma's schema language cannot express:\n` +
    `-- a student can have at most ONE successful registration-fee payment (prevents duplicate payment processing).\n` +
    `CREATE UNIQUE INDEX "Payment_one_success_per_student_purpose" ON "Payment"("studentId", "purpose") WHERE "status" = 'SUCCESS';\n`
);
process.stdout.write(out.join("\n"));
