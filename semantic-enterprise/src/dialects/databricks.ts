/**
 * Spark SQL / Databricks SQL generation helpers (Unity Catalog three-part names).
 * https://docs.databricks.com/en/sql/language-manual/sql-ref-names.html
 */

/** Escape a single UC / identifier segment for backtick quoting. */
export function escapeDatabricksIdentSegment(segment: string): string {
  return segment.replace(/`/g, "``");
}

/**
 * Turn a logical table ref into a quoted three-level name when possible.
 * - `catalog.schema.table` → `\`catalog\`.\`schema\`.\`table\``
 * - `schema.table` + defaultCatalog → `\`cat\`.\`schema\`.\`table\``
 */
export function qualifyUnityCatalogTableRef(
  tableRef: string,
  defaultCatalog?: string
): string {
  const parts = tableRef
    .split(".")
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length === 2 && defaultCatalog?.trim()) {
    parts.unshift(defaultCatalog.trim());
  }

  if (parts.length < 2 || parts.length > 3) {
    throw new Error(
      `table_ref must be schema.table or catalog.schema.table; got: ${tableRef}`
    );
  }

  return parts
    .map((p) => `\`${escapeDatabricksIdentSegment(p)}\``)
    .join(".");
}

export type DatabricksCompileMeta = {
  engine: "databricks_sql";
  unity_catalog_table: string;
};
