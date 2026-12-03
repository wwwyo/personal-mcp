# marketing の Worker のセットアップ

市場の情報を読む Worker（`marketing/`、Worker 名 `marketing-mcp`）のデプロイと secret の手順。コマンドはすべて `marketing/` で実行する。自分のデータを読む Worker（`worker/`）は [setup.md](setup.md)、カメラは [camera.md](camera.md)。

自分のデータ（Langfuse・自分の X）と、誰でも見られる市場の情報（Product Hunt・他人の X の公開投稿）を別の Worker・別の portal に分けている。自分のデータの鍵を、マーケの作業で使う portal（`mcp-marketing.wwwyo.dev`）に載せないため。

初回の順番は worker/ と同じで「Cloudflare につなぐ → secret を入れる → デプロイ → portal につなぐ」。`void deploy` は `env.ts` の必須 key（`MCP_BEARER_TOKEN`）がリモートに無いと止まる。

## ツール

| ツール | 返すもの | key |
| --- | --- | --- |
| `producthunt_top` | Product Hunt のその日（太平洋時間）の票数順 Top N | `PRODUCTHUNT_API_TOKEN` |
| `fxtwitter_post` | X の公開投稿 1 件（本文・投稿者・件数・画像と動画・引用・投票）。URL か投稿 ID で渡す | 不要（非公式の [FxTwitter API](https://github.com/FxEmbed/FxEmbed)） |

どちらも読み取りだけ。`fxtwitter_post` は非公式 API なので、落ちている・仕様が変わることがある。プロフィールの投稿一覧・検索・鍵アカウントは読めない（それが要るときは X API、課金あり）。

## 1. Cloudflare につなぐ

```bash
mise install
cd marketing && bun install
bunx void connect --platform cloudflare   # worker/ で済ませていれば同じアカウントのまま
```

## 2. secret を入れる

名前と説明は [marketing/fnox.toml](../marketing/fnox.toml)。値は `marketing/fnox.local.toml`（gitignore 済み）に age で置く。provider の書き方と `FNOX_AGE_KEY` の渡し方は setup.md の「2. secret を入れる」と同じ。

```bash
export FNOX_AGE_KEY="$(security find-generic-password -a "$USER" -s mise-age-key -w)"
s() { fnox -c ./fnox.local.toml set "$1" --provider age; }

# portal との間の bearer token は worker/ とは別に新しく作る
fnox -c ./fnox.local.toml set MCP_BEARER_TOKEN --provider age --generate --generate-type hex --length 64

# Product Hunt の token は me の mise から移す（値は画面に出さない）
mise exec -C ~/src/github.com/wwwyo/me -- printenv PRODUCTHUNT_API_TOKEN | s PRODUCTHUNT_API_TOKEN

bun run secrets:sync      # fnox で復号して void secret put に流す
bunx void secret list     # 名前だけ確かめる
```

## 3. デプロイする

[.github/workflows/deploy-marketing.yml](../.github/workflows/deploy-marketing.yml) が、main への push のうち `marketing/`・`mise.toml`・この workflow を変えたものでデプロイする。Cloudflare の API token は worker/ と同じ repository secret `CLOUDFLARE_API_TOKEN` を使う。

secret を入れる前に main へ入った初回の自動デプロイは、必須 key が無くて止まる。secrets:sync のあとに流し直す。

```bash
gh workflow run deploy-marketing.yml -R wwwyo/personal-mcp
```

URL は `https://marketing-mcp.<subdomain>.workers.dev`（作者の本番 instance は `https://marketing-mcp.mix-mix.workers.dev`）。デプロイで `marketing/void.lock.json` が作られた・変わったと warning が出たら、手元で main を pull して `bunx void deploy` を流し、`void.lock.json` を commit する。

## 4. portal につなぐ

宣言は dotfiles の `mcp/cloudflare/` が正本。この server の値は次のとおり。

- server ID `marketing`（`-` を含めない。tool 名は `marketing_fxtwitter_post` のようになる）
- `auth_type: bearer`、`hostname: https://marketing-mcp.<subdomain>.workers.dev/mcp`、credential は `MCP_BEARER_TOKEN` と同じ値
- portal は `marketing`（`mcp-marketing.wwwyo.dev`）、`on_behalf: false`

server の新規作成は dotfiles の `apply.py --recreate` で行う（宣言どおりに作って portal に載せる）。

```bash
MCP_BEARER_TOKEN="$(fnox get MCP_BEARER_TOKEN)" \
  sh -c 'cd ~/src/github.com/wwwyo/dotfiles && python3 mcp/cloudflare/apply.py --apply --recreate marketing'
```

載せたあと、ログイン済みの client からは新しい server が見えない。各 client で mcp-marketing の接続を切ってログインし直す。

## 確認

```bash
fnox get MCP_BEARER_TOKEN | sed 's/^/Authorization: Bearer /' \
  | curl -sS https://marketing-mcp.<subdomain>.workers.dev/mcp -H @- \
    -H "Content-Type: application/json" -H "Accept: application/json, text/event-stream" \
    -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | jq -r '.result.tools[].name'
```

`fxtwitter_post` と `producthunt_top` の 2 つが返れば動いている。
