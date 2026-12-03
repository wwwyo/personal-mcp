import type { JWTVerifyGetKey } from "jose";

/**
 * ツールが読む設定。routes/mcp.ts が組み立てて渡す。
 * secret は root の env.ts で宣言し、値は void secret（scripts/sync-secrets.sh が fnox から流し込む）。
 */
export interface Env {
  /** この Worker の入口を守る Access application の AUD Tag（秘密ではない。void secret で入れる） */
  ACCESS_AUD: string;
  /** テストだけが差し替える。本番は access.ts の ACCESS_TEAM_DOMAIN と Access の公開鍵を使う */
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_JWKS?: JWTVerifyGetKey;

  PRODUCTHUNT_API_TOKEN?: string;
  /** 任意。無くても stackexchange_search は動くが、上限が IP ごとに 1 日 300 回になる */
  STACKEXCHANGE_KEY?: string;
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
