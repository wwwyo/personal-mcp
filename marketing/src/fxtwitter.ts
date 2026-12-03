import { ToolError } from "./app-env.ts";
import { clip, stripHtml } from "./text.ts";

// X の公開投稿を 1 件、URL から読む（検索と返信は下の v2）。x.com を直接開くとログイン画面か空の JS が返るので、
// FixTweet プロジェクトの非公式 API（api.fxtwitter.com。key 不要）を使う。
// 取り方は wwwyo/marketingskills の tools/integrations/fxtwitter.md と揃える。
//
// 受け取った URL はそのまま fetch しない。投稿 ID だけを取り出して API の URL を組み立てる
// （任意の URL を Worker から叩かせない）。API は username を見ないので /i/status/<id> で引く。

const API = "https://api.fxtwitter.com";
// 検索と返信は v2（/2/...）にしかない。v2 は FxTwitter が仕様を約束していない口なので、
// 形が違えば黙って空を返さず、v2 の不調と分かるエラーにする。
const V2 = `${API}/2`;
const HEADERS = { Accept: "application/json", "User-Agent": "marketing-mcp/1.0" };
const V2_NOTE = "v2 は FxTwitter の非公式で仕様の約束がない口なので、止まる・形が変わることがある";
/** 一覧で返す本文の上限（長文投稿で応答が膨らまないように） */
const LIST_TEXT_MAX = 1000;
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
  /** v2 は retweets ではなく reposts で返す */
  reposts?: number;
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
  const res = await fetchImpl(`${API}/i/status/${id}`, { headers: HEADERS });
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
    retweets: t.retweets ?? t.reposts ?? null,
    replies: t.replies ?? null,
    quotes: t.quotes ?? null,
    bookmarks: t.bookmarks ?? null,
    // 古い投稿では null のことが多い
    views: t.views ?? null,
  };
}

/** v2 の一覧の 1 件。本文は LIST_TEXT_MAX で切り、返信先を付ける */
function listItem(t: Tweet) {
  const s = summarize(t);
  return {
    ...s,
    text: clip(s.text, LIST_TEXT_MAX),
    replying_to: t.replying_to ?? null,
    replying_to_status: t.replying_to_status ?? null,
  };
}

const isTweet = (x: unknown): x is Tweet => typeof x === "object" && x !== null && !Array.isArray(x);

function nextCursor(body: { cursor?: { bottom?: unknown } | null }): string | null {
  const c = body.cursor?.bottom;
  return typeof c === "string" && c !== "" ? c : null;
}

async function getV2(url: URL, fetchImpl: typeof fetch): Promise<Response> {
  try {
    return await fetchImpl(url, { headers: HEADERS });
  } catch {
    throw new ToolError(`FxTwitter v2 に繋がらない（${V2_NOTE}）`);
  }
}

/** FxTwitter が JSON の message で理由を返していれば添える（検索が X 側の制限で止まっているときなど） */
function apiMessage(body: unknown): string {
  const m = typeof body === "object" && body !== null ? (body as { message?: unknown }).message : undefined;
  return typeof m === "string" && m.trim() !== "" ? `: ${clip(stripHtml(m), 200)}` : "";
}

async function v2Failure(res: Response, label: string): Promise<ToolError> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    body = undefined;
  }
  return new ToolError(`FxTwitter v2 ${label}: HTTP ${res.status}${apiMessage(body)}（${V2_NOTE}）`);
}

/** HTTP 200 でも本文の code が 200 以外なら失敗として扱う */
function bodyFailure(body: unknown, label: string): ToolError | null {
  const code = typeof body === "object" && body !== null ? (body as { code?: unknown }).code : undefined;
  if (typeof code === "number" && code !== 200) {
    return new ToolError(`FxTwitter v2 ${label}: code ${code}${apiMessage(body)}（${V2_NOTE}）`);
  }
  return null;
}

async function v2Json<T>(res: Response): Promise<T> {
  try {
    return (await res.json()) as T;
  } catch {
    throw new ToolError(`FxTwitter v2 の応答が JSON でない（${V2_NOTE}）`);
  }
}

export interface SearchArgs {
  query: string;
  feed?: "latest" | "top";
  n?: number;
  cursor?: string;
}

/** X の公開投稿を語で探す（FxTwitter v2 の /2/search）。索引は浅く、語によっては何も返らない */
export async function searchPosts(args: SearchArgs, fetchImpl: typeof fetch = fetch, now: Date = new Date()) {
  const feed = args.feed ?? "latest";
  const n = args.n ?? 20;
  const url = new URL(`${V2}/search`);
  url.searchParams.set("q", args.query);
  url.searchParams.set("count", String(n));
  url.searchParams.set("feed", feed);
  if (args.cursor) url.searchParams.set("cursor", args.cursor);
  const res = await getV2(url, fetchImpl);
  const base = { fetched_at: now.toISOString(), source: "api.fxtwitter.com/2（非公式）", query: args.query, feed };
  // 無料の検索は索引が浅く、索引に無い語は 404 で返る。0 件と同じ扱いにして、理由を warnings で伝える
  if (res.status === 404) {
    return {
      ...base,
      results: [],
      next_cursor: null,
      warnings: ["FxTwitter の検索はこの語を索引していない（404）。語や feed を変えるか、0 件として扱う。投稿が無い証拠にはならない"],
    };
  }
  if (!res.ok) throw await v2Failure(res, "search");
  const body = await v2Json<{ results?: unknown; cursor?: { bottom?: unknown } | null }>(res);
  const failed = bodyFailure(body, "search");
  if (failed) throw failed;
  if (!Array.isArray(body.results)) throw new ToolError(`FxTwitter v2 search の応答に results が無い（${V2_NOTE}）`);
  // 1 件ずつ { status: {...} } で包まれていることも、投稿そのものが並ぶこともある
  const results = body.results
    .map((it) => {
      const wrapped = isTweet(it) ? (it as { status?: unknown }).status : undefined;
      return isTweet(wrapped) ? wrapped : it;
    })
    .filter(isTweet)
    .slice(0, n)
    .map(listItem);
  const warnings: string[] = [];
  if (results.length === 0) warnings.push("0 件。FxTwitter の検索は索引が浅いので、投稿が無い証拠にはならない");
  return { ...base, results, next_cursor: nextCursor(body), warnings };
}

export interface RepliesArgs {
  url: string;
  n?: number;
  cursor?: string;
}

/** 投稿 1 件への返信と、投稿者自身が続けたスレッドを読む（FxTwitter v2 の /2/conversation） */
export async function readReplies(args: RepliesArgs, fetchImpl: typeof fetch = fetch, now: Date = new Date()) {
  const id = statusId(args.url);
  const n = args.n ?? 20;
  const url = new URL(`${V2}/conversation/${id}`);
  if (args.cursor) url.searchParams.set("cursor", args.cursor);
  const res = await getV2(url, fetchImpl);
  if (res.status === 404) {
    throw new ToolError(`投稿 ${id} の返信は読めない（削除・鍵アカウント・存在しない、または FxTwitter の不調）`);
  }
  if (!res.ok) throw await v2Failure(res, "conversation");
  const body = await v2Json<{
    status?: unknown;
    thread?: unknown;
    replies?: unknown;
    cursor?: { bottom?: unknown } | null;
  }>(res);
  const failed = bodyFailure(body, "conversation");
  if (failed) throw failed;
  if (!isTweet(body.status)) throw new ToolError(`FxTwitter v2 conversation の応答に status が無い（${V2_NOTE}）`);
  const thread = Array.isArray(body.thread) ? body.thread.filter(isTweet) : [];
  const replies = Array.isArray(body.replies) ? body.replies.filter(isTweet) : [];
  const warnings: string[] = [];
  if (replies.length > n) warnings.push(`返信 ${replies.length} 件のうち先頭 ${n} 件だけ返した`);
  return {
    fetched_at: now.toISOString(),
    source: "api.fxtwitter.com/2（非公式）",
    post: listItem(body.status),
    thread: thread.map(listItem),
    replies: replies.slice(0, n).map(listItem),
    truncated: replies.length > n,
    next_cursor: nextCursor(body),
    warnings,
  };
}
