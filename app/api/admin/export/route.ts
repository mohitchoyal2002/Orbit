import { exportSql } from "@/lib/data-export";
import { endpoint, ownerAccess } from "@/lib/operations-access";

export const GET = () => endpoint(async () => {
  await ownerAccess();
  let sql = "";
  for await (const part of exportSql()) sql += part;
  const day = new Date().toISOString().slice(0, 10);
  return new Response(sql, { headers: {
    "Content-Type": "application/sql; charset=utf-8",
    "Content-Disposition": `attachment; filename="orbitflow-${day}.sql"`,
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow",
  } });
});
