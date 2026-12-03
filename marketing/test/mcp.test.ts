import { expect, test } from "vitest";
import { handleMcp } from "../src/mcp.ts";

const env = { MCP_BEARER_TOKEN: "tok" } as never;
const rpc = (body: unknown, auth = "Bearer tok") =>
  new Request("https://marketing-mcp.example.workers.dev/mcp", {
    method: "POST",
    headers: { Authorization: auth, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
    body: JSON.stringify(body),
  });

test("bearer が違えば 401", async () => {
  const res = await handleMcp(rpc({}, "Bearer nope"), env);
  expect(res.status).toBe(401);
});

test("POST 以外は 405", async () => {
  const req = new Request("https://marketing-mcp.example.workers.dev/mcp", { headers: { Authorization: "Bearer tok" } });
  const res = await handleMcp(req, env);
  expect(res.status).toBe(405);
  expect(res.headers.get("Allow")).toBe("POST");
});

test("tools/list で全ツールが見える", async () => {
  const res = await handleMcp(rpc({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }), env);
  expect(res.status).toBe(200);
  const body = (await res.json()) as { result: { tools: { name: string }[] } };
  expect(body.result.tools.map((t) => t.name).sort()).toEqual(["fxtwitter_post", "producthunt_top"]);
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
