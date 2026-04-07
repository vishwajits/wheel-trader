# Customer VPC: colocate this container with private connectivity to the Databricks workspace
# (AWS/Azure/GCP Private Link or IP access lists). The MCP server speaks stdio only; your
# platform (Cursor, k8s sidecar, agent host) attaches stdin/stdout.
#
# Typical env:
#   SEMANTIC_MODEL_PATH=/app/models/your-model.yaml   (mount ConfigMap / volume)
#   UNITY_CATALOG_DEFAULT=main                       (if table_ref is schema.table only)
#   SEMANTIC_SQL_DIALECT=databricks                  (default; set generic for other engines)
# Read-only execution — metrics-only (no raw SQL tool); single warehouse per deployment:
#   DATABRICKS_HOST=https://adb-....azuredatabricks.net
#   DATABRICKS_WAREHOUSE_ID=...                      (SQL warehouse GUID)
# Auth (pick one; OAuth preferred if both set):
#   DATABRICKS_CLIENT_ID / DATABRICKS_CLIENT_SECRET  (OAuth M2M service principal)
#   DATABRICKS_OAUTH_SCOPE=all-apis                  (optional)
#   DATABRICKS_ACCOUNT_ID=...                       (optional; account-level token issuer)
#   DATABRICKS_TOKEN=...                            (legacy PAT)
#   SEMANTIC_EXEC_DISABLED=1                         (compile-only MCP)
#   SEMANTIC_EXEC_ROW_LIMIT=5000
#   SEMANTIC_EXEC_WAIT_TIMEOUT=50s
#   SEMANTIC_EXEC_POLL_MS=500
#   SEMANTIC_EXEC_MAX_POLL_MS=120000

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json ./
RUN npm install
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY models ./models
RUN chown -R node:node /app
USER node
ENV NODE_ENV=production
ENV SEMANTIC_SQL_DIALECT=databricks
ENV SEMANTIC_MODEL_PATH=/app/models/sample.semantic.yaml
CMD ["node", "dist/mcp/server.js"]
