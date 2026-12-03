import { defineEnv, string } from "void/env";

// Worker が読む secret の宣言（値はここに書かない）。名前と説明は fnox.toml と揃える。
// 本番の値は `bun run secrets:sync`（fnox → void secret put）で入れる。
// void deploy は必須の key がリモートに無いと止まる。ACCESS_AUD 以外は、
// 無ければそのツールだけが理由を返すので optional にしている（FxTwitter・HN・App Store は key が要らず、Stack Exchange は key 無しでも上限つきで動く）。
// ACCESS_AUD は秘密ではないが、Access app を作るまで値が決まらないので secret として入れる（docs/marketing.md）。
export default defineEnv({
  ACCESS_AUD: string(),
  PRODUCTHUNT_API_TOKEN: string().optional(),
  STACKEXCHANGE_KEY: string().optional(),
});
