import { type Env, ToolError } from "./app-env.ts";
import { clip, decodeEntities, stripHtml } from "./text.ts";

// Stack Exchange（Stack Overflow・Super User・Software Recommendations など）の質問を
// 公式の API v2.3（search/advanced）で探す。key 無しでも使えるが、上限が IP ごとに 1 日 300 回で、
// Workers は送信元の IP を他と共有するので、STACKEXCHANGE_KEY（stackapps.com で無料登録。
// Stack Exchange の文書では秘密ではない）があれば付けて 1 日 10,000 回にする。
// 内容は CC BY-SA。引用するときは link と author を一緒に出す。

const API = "https://api.stackexchange.com/2.3/search/advanced";
const SITE = /^[a-z0-9][a-z0-9.-]{0,59}$/;
const BODY_MAX = 600;

interface Item {
  title?: string;
  link?: string;
  score?: number;
  answer_count?: number;
  is_answered?: boolean;
  accepted_answer_id?: number;
  view_count?: number;
  tags?: string[];
  creation_date?: number;
  body?: string;
  owner?: { display_name?: string };
}

export interface SeOptions {
  query: string;
  site?: string;
  sort?: "relevance" | "activity" | "creation" | "votes";
  no_accepted_answer?: boolean;
  since_days?: number;
  n?: number;
}

export async function searchStackExchange(
  env: Env,
  opts: SeOptions,
  fetchImpl: typeof fetch = fetch,
  now: Date = new Date(),
) {
  const query = opts.query.trim();
  if (!query) throw new ToolError("query を渡す");
  const site = (opts.site ?? "stackoverflow").trim().toLowerCase();
  if (!SITE.test(site)) throw new ToolError("site は stackoverflow・superuser・softwarerecs などのサイト名で渡す");
  const n = Math.max(1, Math.min(50, opts.n ?? 20));
  const params = new URLSearchParams({
    q: query,
    site,
    order: "desc",
    sort: opts.sort ?? "relevance",
    pagesize: String(n),
    filter: "withbody",
  });
  if (opts.no_accepted_answer) params.set("accepted", "False");
  if (opts.since_days) params.set("fromdate", String(Math.floor(now.getTime() / 1000) - Math.round(opts.since_days * 86400)));
  const key = env.STACKEXCHANGE_KEY?.trim();
  if (key) params.set("key", key);
  const res = await fetchImpl(`${API}?${params}`, {
    headers: { Accept: "application/json", "User-Agent": "marketing-mcp/1.0" },
  });
  // エラーも JSON（error_id・error_name・error_message）で返る。key は URL にしか載せないので、message に混ざらない
  const body = (await res.json().catch(() => ({}))) as {
    items?: Item[];
    has_more?: boolean;
    quota_remaining?: number;
    error_name?: string;
    error_message?: string;
  };
  if (!res.ok || body.error_name) {
    const why = body.error_name ? `${body.error_name}: ${body.error_message ?? ""}` : `HTTP ${res.status}`;
    const hint = body.error_name === "throttle_violation" && !key ? "（STACKEXCHANGE_KEY を入れると上限が上がる）" : "";
    throw new ToolError(`Stack Exchange: ${clip(why, 300)}${hint}`);
  }
  return {
    fetched_at: now.toISOString(),
    source: `api.stackexchange.com（${site}。CC BY-SA）`,
    query,
    site,
    has_more: body.has_more ?? false,
    quota_remaining: body.quota_remaining ?? null,
    questions: (body.items ?? []).map((q) => ({
      title: decodeEntities(q.title ?? ""),
      link: q.link ?? null,
      author: q.owner?.display_name ? decodeEntities(q.owner.display_name) : null,
      score: q.score ?? null,
      answer_count: q.answer_count ?? null,
      has_accepted_answer: q.accepted_answer_id !== undefined,
      view_count: q.view_count ?? null,
      tags: q.tags ?? [],
      created_at: q.creation_date ? new Date(q.creation_date * 1000).toISOString() : null,
      body: clip(stripHtml(q.body ?? ""), BODY_MAX),
    })),
  };
}
