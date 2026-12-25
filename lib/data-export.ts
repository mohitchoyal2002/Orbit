import { database } from "@/db/connection";

// Sign-in sessions belong to one origin, and rate limits expire within hours.
const SKIPPED = new Set(["google_auth_flows", "google_auth_sessions", "rate_limits"]);
const PAGE = 200;

const name = (value: string) => `"${value.replace(/"/g, '""')}"`;

function literal(value: unknown) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return `'${value.replace(/'/g, "''")}'`;
  throw new Error("Unsupported column value");
}

/** SQL that copies every row into another database that already has the same migrations. */
export async function* exportSql() {
  const db = database();
  const { results: tables } = await db.prepare(`SELECT name FROM sqlite_master WHERE type='table'
    AND substr(name,1,7)!='sqlite_' AND substr(name,1,1)!='_' AND substr(name,1,3)!='d1_' ORDER BY name`).all<{ name: string }>();
  yield "PRAGMA defer_foreign_keys=TRUE;\n";
  for (const table of tables) {
    if (SKIPPED.has(table.name)) continue;
    let last = 0;
    let count = 0;
    while (true) {
      const { results } = await db.prepare(`SELECT rowid AS "export rowid",* FROM ${name(table.name)} WHERE rowid>? ORDER BY rowid LIMIT ${PAGE}`)
        .bind(last).all<Record<string, unknown>>();
      if (!results.length) break;
      let sql = "";
      for (const { "export rowid": rowid, ...row } of results) {
        sql += `INSERT INTO ${name(table.name)}(${Object.keys(row).map(name).join(",")}) VALUES(${Object.values(row).map(literal).join(",")});\n`;
        last = Number(rowid);
      }
      count += results.length;
      yield sql;
      if (results.length < PAGE) break;
    }
    yield `-- ${table.name}: ${count} rows\n`;
  }
  yield "-- complete\n";
}
