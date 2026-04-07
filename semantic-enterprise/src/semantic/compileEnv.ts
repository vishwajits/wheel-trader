import type { CompileOptions } from "./compiler.js";

/** MCP / long-running process defaults from environment (customer VPC–friendly). */
export function compileOptionsFromEnv(): CompileOptions {
  const dialect =
    process.env.SEMANTIC_SQL_DIALECT === "generic" ? "generic" : "databricks";
  const unityCatalogDefault = process.env.UNITY_CATALOG_DEFAULT?.trim() || undefined;
  return { dialect, unityCatalogDefault };
}
