import { ToolError } from "./app-env.ts";

// X の公開投稿を 1 件、URL から読む。x.com を直接開くとログイン画面か空の JS が返るので、
// FixTweet プロジェクトの非公式 API（api.fxtwitter.com。key 不要）を使う。
// 取り方は wwwyo/marketingskills の tools/integrations/fxtwitter.md と揃える。
//
// 受け取った URL はそのまま fetch しない。投稿 ID だけを取り出して API の URL を組み立てる
// （任意の URL を Worker から叩かせない）。API は username を見ないので /i/status/<id> で引く。

const API = "https://api.fxtwitter.com";
const HOSTS = new Set([
  "x.com",
  "www.x.com",
  "mobile.x.com",
  "twitter.com",
  "www.twitter.com",
  "mobile.twitter.com",
  "fxtwitter.com",
  "fixupx.com",
]);
const ID = /^\d{1,20}$/;

/** x.com / twitter.com の投稿 URL か、投稿 ID そのものから ID を取り出す */
export function statusId(input: string): string {
  const s = input.trim();
  if (ID.test(s)) return s;
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    throw new ToolError("投稿の URL（https://x.com/<user>/status/<id>）か投稿 ID を渡す");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new ToolError("http(s) の URL を渡す");
  if (!HOSTS.has(url.hostname.toLowerCase())) {
    throw new ToolError(`x.com か twitter.com の投稿 URL を渡す（${url.hostname} は扱わない）`);
  }
  // /<user>/status/<id>、/i/status/<id>、/i/web/status/<id>。末尾の /photo/1 などは無視する
  const m = /\/status(?:es)?\/(\d{1,20})(?:\/|$)/.exec(url.pathname);
  if (!m?.[1]) throw new ToolError("URL に /status/<id> が無い（プロフィールや検索は読めない。1 件の投稿だけ）");
  return m[1];
}

interface Author {
  screen_name?: string;
  name?: string;
  followers?: number;
}
interface Tweet {
  id?: string;
  url?: string;
  text?: string;
  author?: Author;
  created_at?: string;
  created_timestamp?: number;
  likes?: number;
  retweets?: number;
  replies?: number;
  quotes?: number;
  bookmarks?: number;
  views?: number | null;
  lang?: string | null;
  replying_to?: string | null;
  replying_to_status?: string | null;
  quote?: Tweet | null;
  media?: {
    photos?: { url?: string }[];
    videos?: { url?: string; thumbnail_url?: string; duration?: number }[];
  } | null;
  poll?: { choices?: { label?: string; percentage?: number; count?: number }[]; total_votes?: number } | null;
}

/** 投稿 1 件。件数は取得時点のスナップショットなので fetched_at を付ける */
export async function readPost(input: string, fetchImpl: typeof fetch = fetch, now: Date = new Date()) {
  const id = statusId(input);
  const res = await fetchImpl(`${API}/i/status/${id}`, {
    headers: { Accept: "application/json", "User-Agent": "marketing-mcp/1.0" },
  });
  // 存在しない・削除済み・鍵アカウントの投稿は、HTTP 200 の HTML や 404 で返ることがある
  const unavailable = `投稿 ${id} は読めない（削除・鍵アカウント・存在しない、または FxTwitter の不調）`;
  if (res.status === 404) throw new ToolError(unavailable);
  if (!res.ok) throw new ToolError(`FxTwitter: HTTP ${res.status}`);
  let body: { code?: number; message?: string; tweet?: Tweet };
  try {
    body = (await res.json()) as typeof body;
  } catch {
    throw new ToolError(unavailable);
  }
  if (body.code !== 200 || !body.tweet) throw new ToolError(unavailable);
  const t = body.tweet;
  return {
    fetched_at: now.toISOString(),
    source: "api.fxtwitter.com（非公式）",
    ...summarize(t),
    replying_to: t.replying_to ?? null,
    replying_to_status: t.replying_to_status ?? null,
    quote: t.quote ? summarize(t.quote) : null,
    photos: (t.media?.photos ?? []).map((p) => p.url).filter((u): u is string => typeof u === "string"),
    videos: (t.media?.videos ?? []).map((v) => ({
      url: v.url ?? null,
      thumbnail_url: v.thumbnail_url ?? null,
      duration: v.duration ?? null,
    })),
    poll: t.poll?.choices
      ? {
          total_votes: t.poll.total_votes ?? null,
          choices: t.poll.choices.map((c) => ({ label: c.label ?? "", percentage: c.percentage ?? null })),
        }
      : null,
  };
}

function summarize(t: Tweet) {
  return {
    id: t.id ?? null,
    url: t.url ?? null,
    text: t.text ?? "",
    author: {
      screen_name: t.author?.screen_name ?? null,
      name: t.author?.name ?? null,
      followers: t.author?.followers ?? null,
    },
    created_at: t.created_timestamp ? new Date(t.created_timestamp * 1000).toISOString() : (t.created_at ?? null),
    lang: t.lang ?? null,
    likes: t.likes ?? null,
    retweets: t.retweets ?? null,
    replies: t.replies ?? null,
    quotes: t.quotes ?? null,
    bookmarks: t.bookmarks ?? null,
    // 古い投稿では null のことが多い
    views: t.views ?? null,
  };
}
