import { expect, test } from "vitest";
import { searchHn, terms } from "../src/hn.ts";
import { fakeFetch, json } from "./helpers.ts";

const now = new Date("2026-12-03T00:00:00Z");

test("検索語を語に分ける", () => {
  expect(terms(' "Notion"  Alternative ')).toEqual(["notion", "alternative"]);
});

test("既定では検索語を全部含む結果だけを残し、外した件数を返す", async () => {
  const { fetch, calls } = fakeFetch(() =>
    json({
      nbHits: 3,
      hits: [
        { objectID: "1", title: "Notion alternative for teams", url: "https://a.example", author: "a", points: 10, num_comments: 2, created_at: "2026-12-01T00:00:00Z" },
        { objectID: "2", title: "National emergency", author: "b" },
        { objectID: "3", title: "Ask HN", story_text: "<p>Any good notion <i>alternative</i>?</p>", author: "c" },
      ],
    }),
  );
  const r = await searchHn({ query: "notion alternative", n: 5 }, fetch, now);
  expect(calls[0]!.url.origin + calls[0]!.url.pathname).toBe("https://hn.algolia.com/api/v1/search");
  expect(calls[0]!.url.searchParams.get("tags")).toBe("story");
  expect(calls[0]!.url.searchParams.get("hitsPerPage")).toBe("15");
  expect(r.dropped_fuzzy).toBe(1);
  expect(r.hits.map((h) => h.hn_url)).toEqual([
    "https://news.ycombinator.com/item?id=1",
    "https://news.ycombinator.com/item?id=3",
  ]);
  expect(r.hits[1]!.text).toBe("Any good notion alternative?");
});

test("sort=date と since_days と comment は search_by_date と numericFilters に写る", async () => {
  const { fetch, calls } = fakeFetch(() =>
    json({ hits: [{ objectID: "9", comment_text: "nation", story_title: "x", author: "d" }] }),
  );
  const r = await searchHn({ query: "notion", type: "comment", sort: "date", since_days: 1, exact: false, n: 3 }, fetch, now);
  const u = calls[0]!.url;
  expect(u.pathname).toBe("/api/v1/search_by_date");
  expect(u.searchParams.get("tags")).toBe("comment");
  expect(u.searchParams.get("numericFilters")).toBe(`created_at_i>${now.getTime() / 1000 - 86400}`);
  expect(u.searchParams.get("hitsPerPage")).toBe("3");
  expect(r.dropped_fuzzy).toBe(0);
  expect(r.hits[0]).toMatchObject({ story_title: "x", text: "nation" });
});

test("空の検索語と HTTP エラーは ToolError", async () => {
  const { fetch } = fakeFetch(() => json({}, 503));
  await expect(searchHn({ query: "  " }, fetch)).rejects.toThrow("query");
  await expect(searchHn({ query: "a" }, fetch)).rejects.toThrow("HTTP 503");
});
