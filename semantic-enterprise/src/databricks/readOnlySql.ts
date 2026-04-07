/**
 * Server-side guardrails: only single-statement SELECT / WITH … SELECT may run on the warehouse.
 */

/** Whole-word SQL keywords disallowed inside read-only metric SQL (uppercased tokens). */
const FORBIDDEN = new Set(
  [
    "INSERT",
    "UPDATE",
    "DELETE",
    "MERGE",
    "TRUNCATE",
    "CREATE",
    "DROP",
    "ALTER",
    "REPLACE",
    "GRANT",
    "REVOKE",
    "CALL",
    "COPY",
    "VACUUM",
    "OPTIMIZE",
  ].map((s) => s.toUpperCase())
);

export function stripSqlComments(sql: string): string {
  let s = sql.replace(/\/\*[\s\S]*?\*\//g, " ");
  s = s.replace(/--[^\n]*/g, " ");
  return s;
}

function splitStatements(sql: string): string[] {
  return sql
    .split(";")
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
}

function firstSignificantToken(upper: string): string | undefined {
  const m = upper.match(/\b([A-Z_]+)\b/);
  return m?.[1];
}

/**
 * Throws if SQL is not a single read-only SELECT-style statement.
 */
export function assertReadOnlySelect(sql: string): void {
  const stripped = stripSqlComments(sql);
  const parts = splitStatements(stripped);
  if (parts.length !== 1) {
    throw new Error(
      "Only a single SQL statement is allowed; remove extra semicolons or batches."
    );
  }
  const body = parts[0]!;
  const upper = body.toUpperCase().replace(/\s+/g, " ").trim();
  const first = firstSignificantToken(upper);
  if (first !== "SELECT" && first !== "WITH") {
    throw new Error(
      `Read-only execution allows only SELECT or WITH … SELECT; found leading token "${first ?? ""}".`
    );
  }
  const tokens = upper.match(/\b[A-Z_][A-Z0-9_]*\b/g) ?? [];
  for (const t of tokens) {
    if (FORBIDDEN.has(t)) {
      throw new Error(`Forbidden keyword for read-only execution: ${t}`);
    }
  }
}

/**
 * Cap rows returned without rewriting inner aggregates (outer LIMIT wrapper).
 */
export function wrapSelectWithRowLimit(sql: string, limit: number): string {
  const inner = sql.trim().replace(/;\s*$/, "");
  assertReadOnlySelect(inner);
  if (!Number.isFinite(limit) || limit < 1 || limit > 1_000_000) {
    throw new Error("row limit must be between 1 and 1_000_000");
  }
  return `SELECT * FROM (\n${inner}\n) AS _semantic_readonly_sub\nLIMIT ${Math.floor(limit)}`;
}
