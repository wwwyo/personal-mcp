import { ToolError } from "./app-env.ts";
import { clip, stripHtml } from "./text.ts";

// Hacker News の投稿・コメントを、Algolia が公開している HN Search API（key 不要）で探す。
// 取り方は wwwyo/marketingskills の social skill（references/listening.md の Hacker News）と揃える。
//
// Algolia は綴りの近い語も当てる（"notion" で "nation" が返る）。既定では、検索語を全部含む
// 結果だけを残し、外した件数を dropped_fuzzy で知らせる（黙って捨てない）。

const API = "https://hn.algolia.com/api/v1";
const TEXT_MAX = 600;

interface Hit {
  objectID: string;
  title?: string | null;
  url?: string | null;
  author?: string | null;
  points?: number | null;
  num_comments?: number | null;
  created_at?: string | null;
  story_text?: string | null;
  comment_text?: string | null;
  story_title?: string | null;
  story_id?: number | null;
}

export interface HnOptions {
  query: string;
  type?: "story" | "comment";
  sort?: "relevance" | "date";
  since_days?: number;
  n?: number;
  exact?: boolean;
}

/** 検索語を空白で区切った語（小文字）。引用符は外す */
export function terms(query: string): string[] {
  return query
    .toLowerCase()
    .replace(/["“”]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 0);
}

export async function searchHn(opts: HnOptions, fetchImpl: typeof fetch = fetch, now: Date = new Date()) {
  const query = opts.query.trim();
  if (!query) throw new ToolError("query を渡す");
  const type = opts.type ?? "story";
  const n = Math.max(1, Math.min(50, opts.n ?? 20));
  const exact = opts.exact ?? true;
  const params = new URLSearchParams({ query, tags: type, hitsPerPage: String(exact ? Math.min(100, n * 3) : n) });
  if (opts.since_days) {
    const since = Math.floor(now.getTime() / 1000) - Math.round(opts.since_days * 86400);
    params.set("numericFilters", `created_at_i>${since}`);
  }
  const endpoint = opts.sort === "date" ? "search_by_date" : "search";
  const res = await fetchImpl(`${API}/${endpoint}?${params}`, {
    headers: { Accept: "application/json", "User-Agent": "marketing-mcp/1.0" },
  });
  if (!res.ok) throw new ToolError(`HN Search: HTTP ${res.status}`);
  const body = (await res.json()) as { hits?: Hit[]; nbHits?: number };
  const all = (body.hits ?? []).map((h) => toItem(h, type));
  const want = terms(query);
  const kept = exact
    ? all.filter((it) => {
        const hay = `${it.title ?? ""} ${it.text} ${it.url ?? ""} ${it.story_title ?? ""}`.toLowerCase();
        return want.every((t) => hay.includes(t));
      })
    : all;
  return {
    fetched_at: now.toISOString(),
    source: "hn.algolia.com",
    query,
    type,
    total_matches: body.nbHits ?? null,
    dropped_fuzzy: all.length - kept.length,
    hits: kept.slice(0, n),
  };
}

function toItem(h: Hit, type: "story" | "comment") {
  const text = stripHtml((type === "comment" ? h.comment_text : h.story_text) ?? "");
  return {
    title: h.title ?? null,
    story_title: type === "comment" ? (h.story_title ?? null) : null,
    url: h.url ?? null,
    hn_url: `https://news.ycombinator.com/item?id=${h.objectID}`,
    author: h.author ?? null,
    points: h.points ?? null,
    num_comments: h.num_comments ?? null,
    created_at: h.created_at ?? null,
    text: clip(text, TEXT_MAX),
  };
}
