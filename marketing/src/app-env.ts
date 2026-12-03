/**
 * ツールが読む設定。routes/mcp.ts が組み立てて渡す。
 * secret は root の env.ts で宣言し、値は void secret（scripts/sync-secrets.sh が fnox から流し込む）。
 */
export interface Env {
  /** portal（Cloudflare MCP Server Portal）がこの Worker を呼ぶときの bearer token */
  MCP_BEARER_TOKEN: string;

  PRODUCTHUNT_API_TOKEN?: string;
}

/** ツールが利用者向けに返すエラー。メッセージに secret の値を含めない。 */
export class ToolError extends Error {}

export function requireSecret(env: Env, name: keyof Env): string {
  const v = env[name];
  if (typeof v !== "string" || v.trim() === "") {
    throw new ToolError(`${String(name)} が未設定（void secret put ${String(name)}）`);
  }
  return v.trim();
}
