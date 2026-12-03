// Access JWT の検証が aud・iss・署名を見て、欠けたら拒否する（fail closed）ことを確かめる。
import { describe, expect, test } from "vitest";
import { verifyAccess } from "../src/access.ts";
import { AUD, jwks, otherKey, signAccess, TEAM } from "./access-fixture.ts";

const req = (token?: string) =>
  new Request("https://marketing-mcp.wwwyo.dev/mcp", token ? { headers: { "Cf-Access-Jwt-Assertion": token } } : {});

describe("verifyAccess", () => {
  test("正しい JWT は通す", async () => {
    expect(await verifyAccess(req(await signAccess()), AUD, TEAM, jwks)).toBe(true);
  });
  test("header が無ければ拒否", async () => {
    expect(await verifyAccess(req(), AUD, TEAM, jwks)).toBe(false);
  });
  test("aud 違いは拒否", async () => {
    expect(await verifyAccess(req(await signAccess({ aud: "other" })), AUD, TEAM, jwks)).toBe(false);
  });
  test("iss 違いは拒否", async () => {
    expect(await verifyAccess(req(await signAccess({ iss: "https://evil.cloudflareaccess.com" })), AUD, TEAM, jwks)).toBe(false);
  });
  test("別の鍵の署名は拒否", async () => {
    expect(await verifyAccess(req(await signAccess({}, otherKey)), AUD, TEAM, jwks)).toBe(false);
  });
  test("AUD が空なら拒否", async () => {
    expect(await verifyAccess(req(await signAccess()), "", TEAM, jwks)).toBe(false);
    expect(await verifyAccess(req(await signAccess()), undefined, TEAM, jwks)).toBe(false);
  });
});
