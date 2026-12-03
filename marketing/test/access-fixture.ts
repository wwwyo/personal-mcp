// Access の JWT を手元の鍵で作る（access.test.ts・mcp.test.ts が使う）
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from "jose";

export const TEAM = "https://team.cloudflareaccess.com";
export const AUD = "aud-tag";
const { publicKey, privateKey } = await generateKeyPair("RS256");
export const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256" }] });
export const otherKey = (await generateKeyPair("RS256")).privateKey;

export const signAccess = (claims: { iss?: string; aud?: string } = {}, key: CryptoKey = privateKey) =>
  new SignJWT({ common_name: "service-token-client-id" })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(claims.iss ?? TEAM)
    .setAudience(claims.aud ?? AUD)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(key);
