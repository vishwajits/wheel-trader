/**
 * Databricks OAuth 2.0 client credentials (M2M) for service principals.
 * @see https://docs.databricks.com/en/dev-tools/authentication-oauth.html
 */

type Cached = { token: string; expiresAtMs: number };
const cacheByKey = new Map<string, Cached>();

function cacheKey(
  tokenUrl: string,
  clientId: string,
  scope: string
): string {
  return `${tokenUrl}|${clientId}|${scope}`;
}

export type FetchM2mTokenParams = {
  /** Workspace URL for workspace-level issuer, e.g. https://dbc-....cloud.databricks.com */
  workspaceHost: string;
  clientId: string;
  clientSecret: string;
  /** Default all-apis per Databricks M2M docs */
  scope: string;
  /** If set, use account-level token endpoint instead of workspace /oidc/v1/token */
  accountId?: string;
};

function tokenEndpoint(params: FetchM2mTokenParams): string {
  const id = params.accountId?.trim();
  if (id) {
    return `https://accounts.cloud.databricks.com/oidc/accounts/${id}/v1/token`;
  }
  const host = params.workspaceHost.trim().replace(/\/$/, "");
  return `${host}/oidc/v1/token`;
}

export async function fetchM2mAccessToken(
  params: FetchM2mTokenParams
): Promise<string> {
  const tokenUrl = tokenEndpoint(params);
  const key = cacheKey(tokenUrl, params.clientId, params.scope);
  const now = Date.now();
  const hit = cacheByKey.get(key);
  if (hit && now < hit.expiresAtMs - 60_000) {
    return hit.token;
  }

  const body = new URLSearchParams({
    grant_type: "client_credentials",
    scope: params.scope,
  });

  const basic = Buffer.from(
    `${params.clientId}:${params.clientSecret}`,
    "utf8"
  ).toString("base64");

  const res = await fetch(tokenUrl, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });

  const text = await res.text();
  let json: { access_token?: string; expires_in?: number; error?: string };
  try {
    json = JSON.parse(text) as typeof json;
  } catch {
    throw new Error(
      `OAuth token response not JSON (${res.status}): ${text.slice(0, 400)}`
    );
  }

  if (!res.ok || !json.access_token) {
    const msg = json.error ?? text.slice(0, 400);
    throw new Error(`OAuth M2M token request failed (${res.status}): ${msg}`);
  }

  const expiresIn = json.expires_in ?? 3600;
  cacheByKey.set(key, {
    token: json.access_token,
    expiresAtMs: now + expiresIn * 1000,
  });

  return json.access_token;
}
