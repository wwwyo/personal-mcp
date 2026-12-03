import { expect, test } from "vitest";
import { appReviews, searchApps } from "../src/appstore.ts";
import { fakeFetch } from "./helpers.ts";

// どちらの口も Content-Type が JSON ではない（text/javascript）
const js = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "text/javascript; charset=utf-8" } });

test("アプリ検索は iTunes Search API を software で引く", async () => {
  const { fetch, calls } = fakeFetch(() =>
    js({
      resultCount: 1,
      results: [
        { trackId: 1232780281, trackName: "Notion", sellerName: "Notion Labs", formattedPrice: "無料", averageUserRating: 4.7, userRatingCount: 1000, primaryGenreName: "仕事効率化", trackViewUrl: "https://apps.apple.com/jp/app/id1232780281", description: "x".repeat(400) },
      ],
    }),
  );
  const r = await searchApps({ term: "notion", country: "JP", n: 3 }, fetch);
  const u = calls[0]!.url;
  expect(u.origin + u.pathname).toBe("https://itunes.apple.com/search");
  expect(Object.fromEntries(u.searchParams)).toEqual({ term: "notion", entity: "software", country: "jp", limit: "3" });
  expect(r.apps[0]).toMatchObject({ app_id: "1232780281", name: "Notion", price: "無料", rating: 4.7 });
  expect(r.apps[0]!.description).toHaveLength(301);
});

const entry = (rating: string, title: string) => ({
  id: { label: title },
  title: { label: title },
  content: { label: `${title} body` },
  updated: { label: "2026-12-01T00:00:00-07:00" },
  author: { name: { label: "someone" } },
  "im:rating": { label: rating },
  "im:version": { label: "1.2" },
  "im:voteSum": { label: "4" },
});

test("レビューは国とページから RSS の URL を組み、星で絞る", async () => {
  const { fetch, calls } = fakeFetch(() => js({ feed: { entry: [entry("5", "great"), entry("2", "cannot export")] } }));
  const r = await appReviews({ app_id: "1232780281", country: "us", page: 2, max_rating: 3 }, fetch);
  expect(calls[0]!.url.href).toBe(
    "https://itunes.apple.com/us/rss/customerreviews/page=2/id=1232780281/sortby=mostrecent/json",
  );
  expect(r.read).toBe(2);
  expect(r.has_next_page).toBe(false);
  expect(r.reviews).toEqual([
    { rating: 2, title: "cannot export", body: "cannot export body", author: "someone", version: "1.2", votes: 4, updated_at: "2026-12-01T00:00:00-07:00" },
  ]);
});

test("entry が 1 件だけのオブジェクトでも、無くても読める", async () => {
  const one = fakeFetch(() => js({ feed: { entry: entry("1", "bad") } }));
  expect((await appReviews({ app_id: "1" }, one.fetch)).reviews).toHaveLength(1);
  const none = fakeFetch(() => js({ feed: {} }));
  expect((await appReviews({ app_id: "1" }, none.fetch)).reviews).toEqual([]);
});

test("数字でない app_id と国コードは fetch せずに断る", async () => {
  const { fetch, calls } = fakeFetch(() => js({}));
  await expect(appReviews({ app_id: "../x" }, fetch)).rejects.toThrow("app_id");
  await expect(appReviews({ app_id: "1", country: "jpn" }, fetch)).rejects.toThrow("country");
  expect(calls).toHaveLength(0);
});
