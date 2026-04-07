import {
  qualifyUnityCatalogTableRef,
  type DatabricksCompileMeta,
} from "../dialects/databricks.js";
import type { SemanticModel } from "./schema.js";

export type SemanticRequest = {
  metric: string;
  dimensions?: string[];
  /** ISO date range for future time-intelligence expansion */
  time_range?: { start: string; end: string };
};

export type CompileResult = {
  sql: string;
  notes: string[];
  meta?: DatabricksCompileMeta;
};

export type CompileOptions = {
  /**
   * `databricks`: Unity Catalog–qualified FROM, Spark SQL–friendly output.
   * `generic`: pass table_ref through unchanged (non-Databricks targets).
   */
  dialect: "databricks" | "generic";
  /** When dialect is databricks and table_ref is two-part, prepend this catalog. */
  unityCatalogDefault?: string;
};

const defaultCompileOptions: CompileOptions = {
  dialect: "databricks",
};

/**
 * Deterministic SQL sketch from a semantic request.
 * Production systems add join path planning, time intelligence, RLS injection, and validation.
 */
export function compileSemanticRequest(
  model: SemanticModel,
  req: SemanticRequest,
  options: CompileOptions = defaultCompileOptions
): CompileResult {
  const notes: string[] = [];
  const metric = model.metrics[req.metric];
  if (!metric) {
    throw new Error(`Unknown metric: ${req.metric}`);
  }

  const measureName = metric.formula;
  const measure = model.measures[measureName];
  if (!measure) {
    throw new Error(`Metric ${req.metric} references unknown measure: ${measureName}`);
  }

  const entity = model.entities[measure.entity];
  if (!entity) {
    throw new Error(`Measure ${measureName} references unknown entity: ${measure.entity}`);
  }

  const dims = req.dimensions?.length
    ? req.dimensions
    : metric.default_dimensions ?? [];

  const selectParts: string[] = [];
  const groupParts: string[] = [];

  for (const d of dims) {
    const dim = model.dimensions[d];
    if (!dim) {
      notes.push(`Skipped unknown dimension: ${d}`);
      continue;
    }
    if (dim.entity !== measure.entity) {
      notes.push(
        `Skipped dimension ${d}: entity ${dim.entity} requires join path (not implemented in stub).`
      );
      continue;
    }
    const alias = d;
    selectParts.push(`${dim.expression} AS ${alias}`);
    groupParts.push(dim.expression);
  }

  selectParts.push(`${measure.expression} AS ${req.metric}`);

  const tableAlias = measure.entity;
  let fromRelation: string;
  let meta: DatabricksCompileMeta | undefined;

  if (options.dialect === "databricks") {
    const qualified = qualifyUnityCatalogTableRef(
      entity.table_ref,
      options.unityCatalogDefault
    );
    fromRelation = `${qualified} AS ${tableAlias}`;
    meta = {
      engine: "databricks_sql",
      unity_catalog_table: qualified,
    };
  } else {
    fromRelation = `${entity.table_ref} AS ${tableAlias}`;
  }

  const sql = [
    `SELECT ${selectParts.join(", ")}`,
    `FROM ${fromRelation}`,
    groupParts.length ? `GROUP BY ${groupParts.join(", ")}` : "",
    `/* semantic_namespace=${model.namespace} metric=${req.metric} engine=${meta?.engine ?? "generic"} */`,
  ]
    .filter(Boolean)
    .join("\n");

  notes.push("Join paths not expanded — single-entity metrics only in this stub.");
  notes.push(
    "Run against a Databricks SQL warehouse or Spark with Unity Catalog privileges; enforce RLS/CLS in UC, not in this compiler."
  );
  return { sql, notes, meta };
}
