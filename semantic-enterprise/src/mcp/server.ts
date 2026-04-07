#!/usr/bin/env node
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { executeReadOnlyStatement } from "../databricks/executeStatement.js";
import { loadDatabricksExecConfig } from "../databricks/config.js";
import { wrapSelectWithRowLimit } from "../databricks/readOnlySql.js";
import { compileOptionsFromEnv } from "../semantic/compileEnv.js";
import { loadSemanticModelFromYaml } from "../semantic/loadModel.js";
import { compileSemanticRequest } from "../semantic/compiler.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultModelPath = path.resolve(
  __dirname,
  "../../models/sample.semantic.yaml"
);

async function main() {
  const modelPath = process.env.SEMANTIC_MODEL_PATH ?? defaultModelPath;
  const model = await loadSemanticModelFromYaml(modelPath);
  const compileOpts = compileOptionsFromEnv();
  const databricksExec = loadDatabricksExecConfig();

  const server = new Server(
    { name: "semantic-spine-databricks", version: "0.1.0" },
    { capabilities: { tools: {} } }
  );

  const baseTools = [
    {
      name: "list_metrics",
      description:
        "List governed business metrics (Databricks / Unity Catalog deployment). Descriptions and owning team from the semantic model repo.",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "compile_metric_query",
      description:
        "Compile a canonical metric id into Spark SQL / Databricks SQL (Unity Catalog–qualified tables). Use the returned SQL against a SQL warehouse or all-purpose cluster per customer IAM; do not invent columns or joins outside this tool.",
      inputSchema: {
        type: "object",
        properties: {
          metric: {
            type: "string",
            description: "Canonical metric id, e.g. net_revenue_usd",
          },
          dimensions: {
            type: "array",
            items: { type: "string" },
            description: "Dimension ids to slice by, e.g. order_date, region",
          },
        },
        required: ["metric"],
      },
    },
  ];

  const executeTool = databricksExec
    ? {
        name: "execute_metric_query",
        description:
          "Metrics-only execution: compiles the canonical metric internally then runs read-only SQL on this deployment's single Databricks SQL warehouse (no arbitrary SQL / no execute_compiled_sql tool). Auth: OAuth M2M (DATABRICKS_CLIENT_ID + DATABRICKS_CLIENT_SECRET) preferred, or DATABRICKS_TOKEN PAT. Set SEMANTIC_EXEC_DISABLED=1 to disable execution.",
        inputSchema: {
          type: "object",
          properties: {
            metric: {
              type: "string",
              description: "Canonical metric id, e.g. net_revenue_usd",
            },
            dimensions: {
              type: "array",
              items: { type: "string" },
              description: "Dimension ids to slice by",
            },
            row_limit: {
              type: "integer",
              description:
                "Max rows to return (capped by server SEMANTIC_EXEC_ROW_LIMIT, default 5000)",
            },
          },
          required: ["metric"],
        },
      }
    : null;

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [...baseTools, ...(executeTool ? [executeTool] : [])],
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    if (name === "list_metrics") {
      const lines = Object.entries(model.metrics).map(([id, m]) => ({
        id,
        description: m.description ?? "",
        owner_team: m.owner_team ?? "",
        formula_measure: m.formula,
      }));
      return {
        content: [{ type: "text", text: JSON.stringify(lines, null, 2) }],
      };
    }

    if (name === "compile_metric_query") {
      const metric = (args as { metric?: string })?.metric;
      const dimensions = (args as { dimensions?: string[] })?.dimensions;
      if (!metric) {
        return {
          content: [{ type: "text", text: "Missing metric" }],
          isError: true,
        };
      }
      try {
        const { sql, notes, meta } = compileSemanticRequest(
          model,
          { metric, dimensions },
          compileOpts
        );
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({ sql, notes, meta }, null, 2),
            },
          ],
        };
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        return {
          content: [{ type: "text", text: message }],
          isError: true,
        };
      }
    }

    if (name === "execute_metric_query") {
      if (!databricksExec) {
        return {
          content: [
            {
              type: "text",
              text:
                "Execution unavailable: set DATABRICKS_HOST and DATABRICKS_WAREHOUSE_ID plus either OAuth (DATABRICKS_CLIENT_ID + DATABRICKS_CLIENT_SECRET) or PAT (DATABRICKS_TOKEN). If SEMANTIC_EXEC_DISABLED=1, only compile tools are available.",
            },
          ],
          isError: true,
        };
      }
      const metric = (args as { metric?: string })?.metric;
      const dimensions = (args as { dimensions?: string[] })?.dimensions;
      const rowLimitArg = (args as { row_limit?: number })?.row_limit;
      if (!metric) {
        return {
          content: [{ type: "text", text: "Missing metric" }],
          isError: true,
        };
      }
      try {
        const { sql: compiled, notes, meta } = compileSemanticRequest(
          model,
          { metric, dimensions },
          compileOpts
        );
        const requested =
          rowLimitArg !== undefined && Number.isFinite(rowLimitArg)
            ? Math.floor(rowLimitArg)
            : databricksExec.rowLimit;
        const rowCap = Math.min(
          Math.max(1, requested),
          databricksExec.rowLimit
        );
        const toRun = wrapSelectWithRowLimit(compiled, rowCap);
        const result = await executeReadOnlyStatement(
          { ...databricksExec, rowLimit: rowCap },
          toRun
        );
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  columns: result.columns,
                  rows: result.rows,
                  row_count: result.rows.length,
                  statement_id: result.statement_id,
                  warehouse_id: result.warehouse_id,
                  manifest_truncated: result.manifest_truncated,
                  compile_notes: notes,
                  meta,
                },
                null,
                2
              ),
            },
          ],
        };
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        return {
          content: [{ type: "text", text: message }],
          isError: true,
        };
      }
    }

    return {
      content: [{ type: "text", text: `Unknown tool: ${name}` }],
      isError: true,
    };
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
