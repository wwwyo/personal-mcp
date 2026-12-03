# marketing の Worker のセットアップ

市場の情報を読む Worker（`marketing/`、Worker 名 `marketing-mcp`）のデプロイと secret の手順。コマンドはすべて `marketing/` で実行する。自分のデータを読む Worker（`worker/`）は [setup.md](setup.md)、カメラは [camera.md](camera.md)。

自分のデータ（Langfuse・自分の X）と、誰でも見られる市場の情報（Product Hunt・他人の X の公開投稿）を別の Worker・別の portal に分けている。自分のデータの鍵を、マーケの作業で使う portal（`mcp-marketing.wwwyo.dev`）に載せないため。

入口は `https://marketing-mcp.wwwyo.dev/mcp` だけで、Cloudflare Access の service token で守る。portal（`mcp-marketing.wwwyo.dev`）は service token を header で送り、edge の Access が通したリクエストに付く JWT（`Cf-Access-Jwt-Assertion`）を Worker がもう一度確かめる（`marketing/src/access.ts`）。service token の値は Cloudflare（Access と portal の server 登録）にだけ置き、手元にも repo にも残さない。

初回の順番は「Cloudflare につなぐ → service token と Access app を作る → secret を入れる → デプロイ → portal につなぐ」。`void deploy` は `env.ts` の必須 key（`ACCESS_AUD`）がリモートに無いと止まる。2〜5 は同じ shell で続けて流す（service token の値をその shell の変数にだけ持つため）。shell を閉じたら、2 で新しい token を作り直して 2 の残りと 5 をやり直す。

## ツール

| ツール | 返すもの | key |
| --- | --- | --- |
| `producthunt_top` | Product Hunt のその日（太平洋時間）の票数順 Top N | `PRODUCTHUNT_API_TOKEN` |
| `fxtwitter_post` | X の公開投稿 1 件（本文・投稿者・件数・画像と動画・引用・投票）。URL か投稿 ID で渡す | 不要（非公式の [FxTwitter API](https://github.com/FxEmbed/FxEmbed)） |
| `fxtwitter_search` | X の公開投稿を語で（`latest` 新しい順・`top` 人気順）。続きは `next_cursor` | 不要（FxTwitter の v2 `/2/search`） |
| `fxtwitter_replies` | X の公開投稿 1 件の元投稿・投稿者のスレッド・返信。URL か投稿 ID で渡す | 不要（FxTwitter の v2 `/2/conversation`） |
| `hn_search` | Hacker News の投稿・コメントを語で。新しい順・期間でも絞れる。綴りの近い語の結果は既定で外す | 不要（[HN Search API](https://hn.algolia.com/api)） |
| `stackexchange_search` | Stack Exchange の質問を語で。サイト（`softwarerecs` など）と「受理された回答なし」で絞れる | 任意 `STACKEXCHANGE_KEY`（無いと IP ごとに 1 日 300 回。Workers は IP を共有するので入れておく） |
| `appstore_search` | App Store のアプリを語で（評価・評価数・価格と、レビューを読む `app_id`） | 不要（iTunes Search API） |
| `appstore_reviews` | App Store のレビューを新しい順に 50 件ずつ（10 ページまで）。星の上限で絞れる | 不要（customer reviews RSS） |

どれも読み取りだけ。`fxtwitter_*` は非公式 API なので、落ちている・仕様が変わることがある。とくに検索と返信が使う v2（`/2/...`）は FxTwitter が仕様を約束していない口で、形が想定と違えば v2 の不調と分かるエラーを返す。検索の索引は浅く、0 件や 404 は投稿が無い証拠にならない（`warnings` に出す）。プロフィールの投稿一覧・鍵アカウントは読めない（それが要るときは X API、課金あり）。

## 1. Cloudflare につなぐ

```bash
mise install
cd marketing && bun install
bunx void connect --platform cloudflare   # worker/ で済ませていれば同じアカウントのまま
```

デプロイ用の repository secret `CLOUDFLARE_API_TOKEN`（worker/ と共有、setup.md の「3. デプロイする」）に、zone `wwwyo.dev` の権限を足す。独自ドメインを Worker に付けるため。「Edit Cloudflare Workers」テンプレートで外した Zone の行（Workers Routes: Edit など）を戻し、対象を `wwwyo.dev` に絞る。足りなければデプロイが権限エラーで止まるので、その表示に合わせて足す。

## 2. service token と Access app を作る

`void deploy` は Access app を作らない。wwwyo/apps の `apps.wwwyo.dev` と同じ形で、`cf` で 3 つ作る。

```bash
# portal が使う service token。値は変数にだけ持ち、画面に出さない
tok=$(cf zero-trust access service-tokens create --body '{"name":"marketing-mcp portal","duration":"forever"}')
token_id=$(jq -r .id <<<"$tok")
export MARKETING_MCP_ACCESS_HEADERS=$(jq -c '{headers:{"CF-Access-Client-Id":.client_id,"CF-Access-Client-Secret":.client_secret}}' <<<"$tok")
unset tok

# 入口全体。その service token だけを通す（Service Auth）
app=$(cf zero-trust access applications create --body "$(jq -nc --arg t "$token_id" '{
  name:"marketing-mcp", type:"self_hosted", domain:"marketing-mcp.wwwyo.dev",
  destinations:[{type:"public", uri:"marketing-mcp.wwwyo.dev"}],
  policies:[{name:"portal service token", decision:"non_identity", precedence:1,
             include:[{service_token:{token_id:$t}}]}],
  session_duration:"24h", app_launcher_visible:false}')")
aud=$(jq -r .aud <<<"$app")

# Void の readiness check 用。/__void/ready だけ誰でも通す（{ready, versionId} しか返さない）
cf zero-trust access applications create --body '{"name":"marketing-mcp /__void/ready","type":"self_hosted","domain":"marketing-mcp.wwwyo.dev/__void/ready","destinations":[{"type":"public","uri":"marketing-mcp.wwwyo.dev/__void/ready"}],"policies":[{"id":"9158a86a-88d1-4424-97f2-a17d91d0ccdf","precedence":1}],"session_duration":"24h","app_launcher_visible":false}' >/dev/null
```

`9158a86a-…` は apps が readiness に使っている reusable policy `Bypass everyone (wwwyo-apps readiness)`。readiness の Bypass を消すと、デプロイが 403 で止まって version が切り替わらない。

Access app を作り直すと AUD が変わる。新しい AUD を 3 で入れ直す（入れ直すまで全リクエストが 403）。service token を替えるときは、新しい token を作って app の policy を差し替え、5 の `--rotate-credentials` で portal にも送る。

## 3. secret を入れる

```bash
printf '%s' "$aud" | bunx void secret put ACCESS_AUD   # 秘密ではないが Access app を作るまで決まらないので secret で入れる
```

Product Hunt の token と Stack Exchange の key は fnox から入れる。名前と説明は [marketing/fnox.toml](../marketing/fnox.toml)。値は `marketing/fnox.local.toml`（gitignore 済み）に age で置く。provider の書き方と `FNOX_AGE_KEY` の渡し方は setup.md の「2. secret を入れる」と同じ。

```bash
export FNOX_AGE_KEY="$(security find-generic-password -a "$USER" -s mise-age-key -w)"
# me の mise から移す（値は画面に出さない）
mise exec -C ~/src/github.com/wwwyo/me -- printenv PRODUCTHUNT_API_TOKEN \
  | fnox -c ./fnox.local.toml set PRODUCTHUNT_API_TOKEN --provider age
# Stack Exchange の app key（任意）。https://stackapps.com/apps/oauth/register で無料登録して出る Key を貼る
fnox -c ./fnox.local.toml set STACKEXCHANGE_KEY --provider age

bun run secrets:sync      # fnox で復号して void secret put に流す
bunx void secret list     # 名前だけ確かめる（ACCESS_AUD・PRODUCTHUNT_API_TOKEN・STACKEXCHANGE_KEY）
```

## 4. デプロイする

[.github/workflows/deploy-marketing.yml](../.github/workflows/deploy-marketing.yml) が、main への push のうち `marketing/`・`mise.toml`・この workflow を変えたものでデプロイする。secret を入れる前に main へ入った自動デプロイは、必須 key が無くて止まる。3 のあとに流し直す。

```bash
gh workflow run deploy-marketing.yml -R wwwyo/personal-mcp
gh run watch -R wwwyo/personal-mcp "$(gh run list -R wwwyo/personal-mcp -w deploy-marketing.yml -L 1 --json databaseId -q '.[0].databaseId')"
```

Void が独自ドメイン `marketing-mcp.wwwyo.dev` を付け（DNS も Void が作る）、`/__void/ready` で新しい version を確かめてから切り替える。workers.dev と preview URL は閉じている。デプロイで `marketing/void.lock.json` が作られた・変わったと warning が出たら、手元で main を pull して `bunx void deploy` を流し、`void.lock.json` を commit する。

## 5. portal につなぐ

宣言は dotfiles の `mcp/cloudflare/servers/marketing.json` が正本（server ID `marketing`、`auth_type: bearer`、`hostname: https://marketing-mcp.wwwyo.dev/mcp`、credential は service token の header、portal は `marketing`、`on_behalf: false`）。portal は credential の `headers` をそのまま upstream に付けて呼ぶ。

```bash
# 動くことを先に確かめる（6 つのツール名が返る）
jq -r '.headers | to_entries[] | "\(.key): \(.value)"' <<<"$MARKETING_MCP_ACCESS_HEADERS" \
  | curl -sS https://marketing-mcp.wwwyo.dev/mcp -H @- \
    -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
    -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | jq -r '.result.tools[].name'

# 宣言どおりに server を作って portal に載せる（--recreate は credential_env の値を送る）
(cd ~/src/github.com/wwwyo/dotfiles && python3 mcp/cloudflare/apply.py --apply --recreate marketing)
unset MARKETING_MCP_ACCESS_HEADERS
```

載せたあと、ログイン済みの client からは新しい server が見えない。各 client で mcp-marketing の接続を切ってログインし直す。

service token を付けずに `https://marketing-mcp.wwwyo.dev/mcp` を呼ぶと Access の画面（302 か 403）が返る。それが返れば入口は閉じている。
