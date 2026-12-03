import { expect, test } from "vitest";
import type { Env } from "../src/app-env.ts";
import { handleMcp } from "../src/mcp.ts";
import { AUD, jwks, signAccess, TEAM } from "./access-fixture.ts";

const env: Env = { ACCESS_AUD: AUD, ACCESS_TEAM_DOMAIN: TEAM, ACCESS_JWKS: jwks };
const jwt = await signAccess();
const rpc = (body: unknown, token: string | null = jwt) =>
  new Request("https://marketing-mcp.wwwyo.dev/mcp", {
    method: "POST",
    headers: {
      ...(token ? { "Cf-Access-Jwt-Assertion": token } : {}),
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify(body),
  });

test("Access の JWT が無ければ 403", async () => {
  const res = await handleMcp(rpc({}, null), env);
  expect(res.status).toBe(403);
});

test("aud の違う JWT は 403", async () => {
  const res = await handleMcp(rpc({}, await signAccess({ aud: "other" })), env);
  expect(res.status).toBe(403);
});

test("POST 以外は 405", async () => {
  const req = new Request("https://marketing-mcp.wwwyo.dev/mcp", { headers: { "Cf-Access-Jwt-Assertion": jwt } });
  const res = await handleMcp(req, env);
  expect(res.status).toBe(405);
  expect(res.headers.get("Allow")).toBe("POST");
});

test("tools/list で全ツールが見える", async () => {
  const res = await handleMcp(rpc({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }), env);
  expect(res.status).toBe(200);
  const body = (await res.json()) as { result: { tools: { name: string }[] } };
  expect(body.result.tools.map((t) => t.name).sort()).toEqual([
    "appstore_reviews",
    "appstore_search",
    "fxtwitter_post",
    "fxtwitter_replies",
    "fxtwitter_search",
    "hn_search",
    "producthunt_top",
    "stackexchange_search",
  ]);
});

test("secret が無いツールは isError で理由を返す", async () => {
  const res = await handleMcp(
    rpc({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "producthunt_top", arguments: {} } }),
    env,
  );
  const body = (await res.json()) as { result: { isError: boolean; content: { text: string }[] } };
  expect(body.result.isError).toBe(true);
  expect(body.result.content[0]!.text).toContain("PRODUCTHUNT_API_TOKEN");
});

test("fxtwitter_post は x.com 以外の URL を fetch せずに断る", async () => {
  const res = await handleMcp(
    rpc({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "fxtwitter_post", arguments: { url: "https://example.com/a/status/1" } },
    }),
    env,
  );
  const body = (await res.json()) as { result: { isError: boolean; content: { text: string }[] } };
  expect(body.result.isError).toBe(true);
  expect(body.result.content[0]!.text).toContain("example.com");
});
