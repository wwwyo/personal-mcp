import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { verifyAccess } from "./access.ts";
import type { Env } from "./app-env.ts";
import { buildServer } from "./server.ts";

/**
 * 市場を見るための外部サービスを呼ぶ remote MCP server の本体（routes/mcp.ts が /mcp で呼ぶ）。
 * Cloudflare MCP Server Portal の upstream。portal は Access の service token を header で送り、
 * edge の Access が通したリクエストに付く JWT だけを受ける（検証は access.ts）。
 * stateless（session を持たない）の Streamable HTTP で、POST ごとに server を作る。
 */
export async function handleMcp(request: Request, env: Env): Promise<Response> {
  if (!(await verifyAccess(request, env.ACCESS_AUD, env.ACCESS_TEAM_DOMAIN, env.ACCESS_JWKS))) {
    return new Response("forbidden", { status: 403 });
  }
  if (request.method !== "POST") {
    // stateless なので SSE の GET と session の DELETE は持たない
    return new Response("method not allowed", { status: 405, headers: { Allow: "POST" } });
  }
  const server = buildServer(env);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(request);
}
