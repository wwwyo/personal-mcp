// Cloudflare Access が付ける JWT（Cf-Access-Jwt-Assertion）を検証する。
// https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/
// wwwyo/apps の src/access.ts と同じもの（repo を分けているので写しで持つ）。
//
// 入口（marketing-mcp.wwwyo.dev）は edge の Access が service token で絞る。Worker でも JWT を確かめ、
// Access app の設定漏れや別の入口があっても素通しにならないようにする（fail closed）。

import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

/** Zero Trust の team domain。wwwyo.dev と同じアカウント。秘密ではないのでコードに置く */
export const ACCESS_TEAM_DOMAIN = "https://damp-cake-aa68.cloudflareaccess.com";

const jwksByTeam = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

/**
 * @param aud Access application の Application Audience (AUD) Tag。空なら常に拒否する
 * @param jwks テストで鍵を差し替えるときだけ渡す
 */
export async function verifyAccess(
  req: Request,
  aud: string | undefined,
  teamDomain: string = ACCESS_TEAM_DOMAIN,
  jwks?: JWTVerifyGetKey,
): Promise<boolean> {
  if (!teamDomain || !aud) return false;
  const token = req.headers.get("Cf-Access-Jwt-Assertion");
  if (!token) return false;
  const issuer = teamDomain.replace(/\/$/, "");
  if (!jwks) {
    let set = jwksByTeam.get(issuer);
    if (!set) jwksByTeam.set(issuer, (set = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`))));
    jwks = set;
  }
  try {
    await jwtVerify(token, jwks, { issuer, audience: aud });
    return true;
  } catch {
    return false;
  }
}
