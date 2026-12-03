import { defineHandler } from "void";
import { env } from "void/env";
import type { Env } from "../src/app-env.ts";
import { handleMcp } from "../src/mcp.ts";

// /mcp だけを公開する（それ以外の path は Void が 404 を返す）。
// 認証と method の判定は handleMcp が持つので、POST 以外も同じ handler に通して 403 / 405 を返す
// （Void は export した method しか登録せず、残りは 404 になるため export しておく。理由は worker/routes/mcp.ts と同じ）。
const mcp = defineHandler((c) => {
  const appEnv: Env = {
    ACCESS_AUD: env.ACCESS_AUD,
    PRODUCTHUNT_API_TOKEN: env.PRODUCTHUNT_API_TOKEN,
    STACKEXCHANGE_KEY: env.STACKEXCHANGE_KEY,
  };
  return handleMcp(c.req.raw, appEnv);
});

export const POST = mcp;
export const GET = mcp;
export const PUT = mcp;
export const PATCH = mcp;
export const DELETE = mcp;
