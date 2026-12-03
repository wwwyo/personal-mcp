import { defineEnv, string } from "void/env";

// Worker が読む secret の宣言（値はここに書かない）。名前と説明は fnox.toml と揃える。
// 本番の値は `bun run secrets:sync`（fnox → void secret put）で入れる。
// void deploy は必須の key がリモートに無いと止まる。MCP_BEARER_TOKEN 以外は、
// 無ければそのツールだけが理由を返すので optional にしている（FxTwitter は key が要らない）。
export default defineEnv({
  MCP_BEARER_TOKEN: string(),
  PRODUCTHUNT_API_TOKEN: string().optional(),
});
