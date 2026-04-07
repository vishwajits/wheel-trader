import { fetchM2mAccessToken } from "./oauthToken.js";
import type { DatabricksExecConfig } from "./config.js";

export async function resolveDatabricksAccessToken(
  cfg: DatabricksExecConfig
): Promise<string> {
  if (cfg.auth.kind === "pat") {
    return cfg.auth.token;
  }
  return fetchM2mAccessToken({
    workspaceHost: cfg.host,
    clientId: cfg.auth.clientId,
    clientSecret: cfg.auth.clientSecret,
    scope: cfg.auth.scope,
    accountId: cfg.auth.accountId,
  });
}

export async function authHeadersForRequest(
  cfg: DatabricksExecConfig,
  contentTypeJson: boolean
): Promise<HeadersInit> {
  const token = await resolveDatabricksAccessToken(cfg);
  const h: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  if (contentTypeJson) {
    h["Content-Type"] = "application/json";
  }
  return h;
}
