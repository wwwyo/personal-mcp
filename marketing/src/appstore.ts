import { ToolError } from "./app-env.ts";
import { clip } from "./text.ts";

// App Store のアプリ検索とレビュー。どちらも Apple が公開している key 不要の口を使う。
// - 検索: iTunes Search API（https://itunes.apple.com/search。Apple の文書で 1 分 20 回ほどが目安）
// - レビュー: 国ごとの customer reviews の RSS（新しい順、1 ページ 50 件、10 ページまで）
// Google Play には他人のアプリのレビューを読む公式の口が無く、画面の取得は規約に反するので扱わない。

const SEARCH = "https://itunes.apple.com/search";
const COUNTRY = /^[a-z]{2}$/;
const APP_ID = /^\d{1,12}$/;
const UA = { Accept: "application/json", "User-Agent": "marketing-mcp/1.0" };

function country(c: string | undefined): string {
  const cc = (c ?? "jp").trim().toLowerCase();
  if (!COUNTRY.test(cc)) throw new ToolError("country は jp・us などの 2 文字の国コードで渡す");
  return cc;
}

interface App {
  trackId?: number;
  trackName?: string;
  sellerName?: string;
  formattedPrice?: string;
  price?: number;
  averageUserRating?: number;
  userRatingCount?: number;
  primaryGenreName?: string;
  trackViewUrl?: string;
  description?: string;
  releaseDate?: string;
  currentVersionReleaseDate?: string;
}

/** App Store でアプリを語で探す。レビューを読む app_id もここで分かる */
export async function searchApps(
  opts: { term: string; country?: string; n?: number },
  fetchImpl: typeof fetch = fetch,
  now: Date = new Date(),
) {
  const term = opts.term.trim();
  if (!term) throw new ToolError("term を渡す");
  const cc = country(opts.country);
  const n = Math.max(1, Math.min(25, opts.n ?? 10));
  const params = new URLSearchParams({ term, entity: "software", country: cc, limit: String(n) });
  const res = await fetchImpl(`${SEARCH}?${params}`, { headers: UA });
  if (!res.ok) throw new ToolError(`iTunes Search: HTTP ${res.status}`);
  // Content-Type は text/javascript で返るので、文字列から JSON として読む
  let body: { results?: App[] };
  try {
    body = JSON.parse(await res.text()) as typeof body;
  } catch {
    throw new ToolError("iTunes Search: 応答を JSON として読めない");
  }
  return {
    fetched_at: now.toISOString(),
    source: "itunes.apple.com/search",
    term,
    country: cc,
    apps: (body.results ?? []).map((a) => ({
      app_id: a.trackId ? String(a.trackId) : null,
      name: a.trackName ?? null,
      seller: a.sellerName ?? null,
      price: a.formattedPrice ?? (a.price ?? null),
      rating: a.averageUserRating ?? null,
      rating_count: a.userRatingCount ?? null,
      genre: a.primaryGenreName ?? null,
      url: a.trackViewUrl ?? null,
      released_at: a.releaseDate ?? null,
      updated_at: a.currentVersionReleaseDate ?? null,
      description: clip(a.description ?? "", 300),
    })),
  };
}

type Label = { label?: string } | undefined;
interface Entry {
  id?: Label;
  title?: Label;
  content?: Label;
  updated?: Label;
  author?: { name?: Label };
  "im:rating"?: Label;
  "im:version"?: Label;
  "im:voteSum"?: Label;
}

const PER_PAGE = 50;

/** App Store のレビューを新しい順に 1 ページ（50 件）読む。max_rating で低評価だけに絞れる */
export async function appReviews(
  opts: { app_id: string; country?: string; page?: number; max_rating?: number },
  fetchImpl: typeof fetch = fetch,
  now: Date = new Date(),
) {
  const id = opts.app_id.trim();
  if (!APP_ID.test(id)) throw new ToolError("app_id は数字（appstore_search の app_id か、App Store の URL の id 以降の数字）");
  const cc = country(opts.country);
  const page = Math.max(1, Math.min(10, opts.page ?? 1));
  const url = `https://itunes.apple.com/${cc}/rss/customerreviews/page=${page}/id=${id}/sortby=mostrecent/json`;
  const res = await fetchImpl(url, { headers: UA });
  if (!res.ok) throw new ToolError(`App Store レビュー: HTTP ${res.status}`);
  let body: { feed?: { entry?: Entry | Entry[] } };
  try {
    body = JSON.parse(await res.text()) as typeof body;
  } catch {
    throw new ToolError("App Store レビュー: 応答を JSON として読めない");
  }
  // レビューが 1 件だと entry が配列ではなく 1 つのオブジェクトで返る。評価の無い entry（アプリ自体の情報）は外す
  const raw = body.feed?.entry;
  const entries = (Array.isArray(raw) ? raw : raw ? [raw] : []).filter((e) => e["im:rating"]?.label);
  const reviews = entries.map((e) => ({
    rating: Number(e["im:rating"]?.label),
    title: e.title?.label ?? "",
    body: clip(e.content?.label ?? "", 1000),
    author: e.author?.name?.label ?? null,
    version: e["im:version"]?.label ?? null,
    votes: e["im:voteSum"]?.label !== undefined ? Number(e["im:voteSum"].label) : null,
    updated_at: e.updated?.label ?? null,
  }));
  const kept = opts.max_rating ? reviews.filter((r) => r.rating <= (opts.max_rating ?? 5)) : reviews;
  return {
    fetched_at: now.toISOString(),
    source: "App Store customer reviews RSS",
    app_id: id,
    country: cc,
    page,
    read: reviews.length,
    has_next_page: reviews.length >= PER_PAGE && page < 10,
    reviews: kept,
  };
}
