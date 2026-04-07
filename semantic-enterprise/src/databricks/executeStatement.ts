import { authHeadersForRequest } from "./auth.js";
import type { DatabricksExecConfig } from "./config.js";

type StmtResponse = {
  statement_id?: string;
  status?: { state?: string };
  result?: {
    data_array?: unknown[][];
    row_count?: number;
    chunk_index?: number;
    next_chunk_index?: number;
    next_chunk_internal_link?: string;
  };
  manifest?: {
    format?: string;
    total_row_count?: number;
    total_chunk_count?: number;
    truncated?: boolean;
    schema?: {
      columns?: Array<{ name?: string; type_text?: string; type_name?: string }>;
    };
  };
  error?: { error_code?: string; message?: string };
};

async function parseJsonBody(res: Response): Promise<StmtResponse> {
  const text = await res.text();
  try {
    return JSON.parse(text) as StmtResponse;
  } catch {
    throw new Error(`Non-JSON response (${res.status}): ${text.slice(0, 500)}`);
  }
}

async function postStatement(
  cfg: DatabricksExecConfig,
  statement: string
): Promise<StmtResponse> {
  const url = `${cfg.host}/api/2.0/sql/statements`;
  const res = await fetch(url, {
    method: "POST",
    headers: await authHeadersForRequest(cfg, true),
    body: JSON.stringify({
      statement,
      warehouse_id: cfg.warehouseId,
      wait_timeout: cfg.waitTimeout,
      on_wait_timeout: "CONTINUE",
    }),
  });
  const json = await parseJsonBody(res);
  if (!res.ok) {
    const msg = json.error?.message ?? res.statusText;
    throw new Error(`Databricks statement submit failed (${res.status}): ${msg}`);
  }
  return json;
}

async function getStatement(
  cfg: DatabricksExecConfig,
  statementId: string
): Promise<StmtResponse> {
  const url = `${cfg.host}/api/2.0/sql/statements/${statementId}`;
  const res = await fetch(url, {
    headers: await authHeadersForRequest(cfg, false),
  });
  const json = await parseJsonBody(res);
  if (!res.ok) {
    const msg = json.error?.message ?? res.statusText;
    throw new Error(`Databricks get statement failed (${res.status}): ${msg}`);
  }
  return json;
}

async function getChunk(
  cfg: DatabricksExecConfig,
  statementId: string,
  chunkIndex: number
): Promise<StmtResponse> {
  const url = `${cfg.host}/api/2.0/sql/statements/${statementId}/result/chunks/${chunkIndex}`;
  const res = await fetch(url, {
    headers: await authHeadersForRequest(cfg, false),
  });
  const json = await parseJsonBody(res);
  if (!res.ok) {
    const msg = json.error?.message ?? res.statusText;
    throw new Error(`Databricks get chunk failed (${res.status}): ${msg}`);
  }
  return json;
}

function terminalState(state: string | undefined): boolean {
  return (
    state === "SUCCEEDED" ||
    state === "FAILED" ||
    state === "CANCELED" ||
    state === "CLOSED"
  );
}

export type ExecuteStatementResult = {
  statement_id: string;
  columns: string[];
  rows: unknown[][];
  status: string;
  warehouse_id: string;
  manifest_truncated?: boolean;
};

/**
 * Submit SQL, poll until completion, concatenate inline JSON_ARRAY chunks (capped by cfg.rowLimit on submit side).
 */
export async function executeReadOnlyStatement(
  cfg: DatabricksExecConfig,
  statement: string
): Promise<ExecuteStatementResult> {
  let current = await postStatement(cfg, statement);
  let statementId = current.statement_id;
  if (!statementId) {
    throw new Error("Databricks response missing statement_id");
  }

  const deadline = Date.now() + cfg.maxPollMs;
  let state = current.status?.state;

  while (!terminalState(state) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, cfg.pollIntervalMs));
    current = await getStatement(cfg, statementId);
    state = current.status?.state;
  }

  if (state !== "SUCCEEDED") {
    const msg = current.error?.message ?? `Statement ended in state ${state ?? "UNKNOWN"}`;
    throw new Error(msg);
  }

  const columns =
    current.manifest?.schema?.columns?.map((c) => c.name ?? "column") ?? [];

  const rows: unknown[][] = [];
  const totalChunks = current.manifest?.total_chunk_count ?? 1;

  const appendRows = (data: unknown[][] | undefined) => {
    if (!data?.length) return;
    for (const row of data) {
      rows.push(row);
      if (rows.length >= cfg.rowLimit) return;
    }
  };

  appendRows(current.result?.data_array);

  for (let i = 1; i < totalChunks && rows.length < cfg.rowLimit; i++) {
    const chunk = await getChunk(cfg, statementId, i);
    appendRows(chunk.result?.data_array);
  }

  return {
    statement_id: statementId,
    columns,
    rows,
    status: state,
    warehouse_id: cfg.warehouseId,
    manifest_truncated: current.manifest?.truncated,
  };
}
