export type DatabricksPatAuth = { kind: "pat"; token: string };

export type DatabricksOAuthAuth = {
  kind: "oauth";
  clientId: string;
  clientSecret: string;
  scope: string;
  /** Use account-level issuer; workspace API calls still use `host` */
  accountId?: string;
};

export type DatabricksAuth = DatabricksPatAuth | DatabricksOAuthAuth;

export type DatabricksExecConfig = {
  /** Workspace URL, e.g. https://adb-xxx.2.azuredatabricks.net */
  host: string;
  auth: DatabricksAuth;
  warehouseId: string;
  rowLimit: number;
  /** Passed to Statement API `wait_timeout`, e.g. 30s */
  waitTimeout: string;
  pollIntervalMs: number;
  maxPollMs: number;
};

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function truthyEnv(name: string): boolean {
  const v = process.env[name]?.trim().toLowerCase();
  return v === "1" || v === "true" || v === "yes";
}

/**
 * When unset or incomplete, execution tools are not registered (compile-only MCP).
 * Set SEMANTIC_EXEC_DISABLED=1 to force compile-only even if Databricks auth is configured.
 *
 * Auth (first match):
 * - DATABRICKS_CLIENT_ID + DATABRICKS_CLIENT_SECRET → OAuth M2M (preferred if both set)
 * - DATABRICKS_TOKEN → PAT
 */
export function loadDatabricksExecConfig(): DatabricksExecConfig | null {
  if (truthyEnv("SEMANTIC_EXEC_DISABLED")) {
    return null;
  }

  const host = process.env.DATABRICKS_HOST?.trim().replace(/\/$/, "");
  const warehouseId = process.env.DATABRICKS_WAREHOUSE_ID?.trim();
  if (!host || !warehouseId) return null;

  const clientId = process.env.DATABRICKS_CLIENT_ID?.trim();
  const clientSecret = process.env.DATABRICKS_CLIENT_SECRET?.trim();
  const pat = process.env.DATABRICKS_TOKEN?.trim();

  let auth: DatabricksAuth | null = null;
  if (clientId && clientSecret) {
    auth = {
      kind: "oauth",
      clientId,
      clientSecret,
      scope: process.env.DATABRICKS_OAUTH_SCOPE?.trim() || "all-apis",
      accountId: process.env.DATABRICKS_ACCOUNT_ID?.trim() || undefined,
    };
  } else if (pat) {
    auth = { kind: "pat", token: pat };
  }

  if (!auth) return null;

  return {
    host,
    auth,
    warehouseId,
    rowLimit: parsePositiveInt(process.env.SEMANTIC_EXEC_ROW_LIMIT, 5000),
    waitTimeout: process.env.SEMANTIC_EXEC_WAIT_TIMEOUT?.trim() || "50s",
    pollIntervalMs: parsePositiveInt(process.env.SEMANTIC_EXEC_POLL_MS, 500),
    maxPollMs: parsePositiveInt(process.env.SEMANTIC_EXEC_MAX_POLL_MS, 120_000),
  };
}
