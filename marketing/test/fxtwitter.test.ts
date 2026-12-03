import { expect, test } from "vitest";
import { readPost, readReplies, searchPosts, statusId } from "../src/fxtwitter.ts";
import { fakeFetch, json } from "./helpers.ts";

test("投稿 URL と ID から投稿 ID を取り出す", () => {
  expect(statusId("https://x.com/jack/status/20")).toBe("20");
  expect(statusId("https://twitter.com/jack/status/20?s=46&t=abc")).toBe("20");
  expect(statusId("https://mobile.twitter.com/i/web/status/1234567890123456789")).toBe("1234567890123456789");
  expect(statusId("https://x.com/i/status/20/photo/1")).toBe("20");
  expect(statusId(" 20 ")).toBe("20");
});

test("x.com・twitter.com の投稿以外は断る", () => {
  expect(() => statusId("https://example.com/jack/status/20")).toThrow("example.com");
  expect(() => statusId("https://x.com.evil.example/jack/status/20")).toThrow("x.com.evil.example");
  expect(() => statusId("https://x.com/jack")).toThrow("/status/");
  expect(() => statusId("not a url")).toThrow();
  expect(() => statusId("file:///x.com/jack/status/20")).toThrow();
});

test("API の URL は投稿 ID から組み立て、渡された URL は叩かない", async () => {
  const { fetch, calls } = fakeFetch(() =>
    json({
      code: 200,
      message: "OK",
      tweet: {
        id: "20",
        url: "https://x.com/jack/status/20",
        text: "just setting up my twttr",
        author: { screen_name: "jack", name: "jack", followers: 1 },
        created_at: "Tue Mar 21 20:50:14 +0000 2006",
        created_timestamp: 1142974214,
        likes: 1,
        retweets: 2,
        replies: 3,
        quotes: 4,
        bookmarks: 5,
        views: null,
        lang: "en",
        quote: { id: "1", url: "https://x.com/a/status/1", text: "q", author: { screen_name: "a" } },
        media: { photos: [{ url: "https://pbs.twimg.com/media/a.jpg" }], videos: [{ url: "https://video.twimg.com/a.mp4", duration: 3 }] },
        poll: { total_votes: 10, choices: [{ label: "yes", percentage: 60 }, { label: "no", percentage: 40 }] },
      },
    }),
  );
  const r = await readPost("https://x.com/someone-else/status/20?s=20", fetch, new Date("2026-12-03T00:00:00Z"));
  expect(calls).toHaveLength(1);
  expect(calls[0]!.url.href).toBe("https://api.fxtwitter.com/i/status/20");
  expect(r).toMatchObject({
    fetched_at: "2026-12-03T00:00:00.000Z",
    id: "20",
    text: "just setting up my twttr",
    author: { screen_name: "jack" },
    created_at: "2006-03-21T20:50:14.000Z",
    likes: 1,
    views: null,
    quote: { id: "1", text: "q", author: { screen_name: "a" } },
    photos: ["https://pbs.twimg.com/media/a.jpg"],
    videos: [{ url: "https://video.twimg.com/a.mp4", thumbnail_url: null, duration: 3 }],
    poll: { total_votes: 10, choices: [{ label: "yes", percentage: 60 }, { label: "no", percentage: 40 }] },
  });
});

test("JSON でない応答（消えた投稿・鍵アカウント）は読めないと返す", async () => {
  const { fetch } = fakeFetch(() => new Response("<html></html>", { status: 200, headers: { "Content-Type": "text/html" } }));
  await expect(readPost("20", fetch)).rejects.toThrow("投稿 20 は読めない");
});

test("code が 200 でなければ読めないと返す", async () => {
  const { fetch } = fakeFetch(() => json({ code: 404, message: "NOT_FOUND" }));
  await expect(readPost("20", fetch)).rejects.toThrow("投稿 20 は読めない");
});

test("API が落ちていれば HTTP の状態を返す", async () => {
  const { fetch } = fakeFetch(() => new Response("busy", { status: 503 }));
  await expect(readPost("20", fetch)).rejects.toThrow("HTTP 503");
});

const NOW = new Date("2026-12-03T00:00:00Z");
const status = (id: string, text = `post ${id}`) => ({
  id,
  url: `https://x.com/a/status/${id}`,
  text,
  author: { screen_name: "a", name: "A" },
  created_timestamp: 1764720000,
  likes: 1,
  reposts: 2,
  replies: 3,
});

test("search は v2 の /2/search を q・count・feed で叩き、{status} 包みも素の投稿も読む", async () => {
  const { fetch, calls } = fakeFetch(() =>
    json({ results: [{ status: status("1") }, status("2"), "junk"], cursor: { bottom: "next-1" } }),
  );
  const r = await searchPosts({ query: "notion 不満", feed: "top", n: 5, cursor: "c0" }, fetch, NOW);
  expect(calls).toHaveLength(1);
  const u = calls[0]!.url;
  expect(u.origin + u.pathname).toBe("https://api.fxtwitter.com/2/search");
  expect(Object.fromEntries(u.searchParams)).toEqual({ q: "notion 不満", count: "5", feed: "top", cursor: "c0" });
  expect(r).toMatchObject({
    fetched_at: "2026-12-03T00:00:00.000Z",
    feed: "top",
    next_cursor: "next-1",
    warnings: [],
    results: [
      { id: "1", text: "post 1", retweets: 2, author: { screen_name: "a" } },
      { id: "2", text: "post 2" },
    ],
  });
  expect(r.results).toHaveLength(2);
});

test("search の既定は feed=latest・count=20 で、cursor を送らない", async () => {
  const { fetch, calls } = fakeFetch(() => json({ results: [] }));
  const r = await searchPosts({ query: "x" }, fetch, NOW);
  expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({ q: "x", count: "20", feed: "latest" });
  expect(r.next_cursor).toBeNull();
  expect(r.warnings[0]).toContain("0 件");
});

test("search の 404 は索引に無い語として 0 件で返す", async () => {
  const { fetch } = fakeFetch(() => new Response("not found", { status: 404 }));
  const r = await searchPosts({ query: "x" }, fetch, NOW);
  expect(r.results).toEqual([]);
  expect(r.warnings[0]).toContain("404");
});

test("search の長い本文は 1,000 字で切る", async () => {
  const { fetch } = fakeFetch(() => json({ results: [status("1", "あ".repeat(1500))] }));
  const r = await searchPosts({ query: "x" }, fetch, NOW);
  expect([...r.results[0]!.text]).toHaveLength(1001);
});

test("search は応答の形が違えば v2 の不調と分かるエラーにする", async () => {
  await expect(searchPosts({ query: "x" }, fakeFetch(() => json({ code: 200 })).fetch)).rejects.toThrow("results が無い");
  await expect(
    searchPosts({ query: "x" }, fakeFetch(() => new Response("<html>", { status: 200 })).fetch),
  ).rejects.toThrow("JSON でない");
  await expect(searchPosts({ query: "x" }, fakeFetch(() => new Response("", { status: 503 })).fetch)).rejects.toThrow(
    "HTTP 503",
  );
  const down = (async () => {
    throw new TypeError("network");
  }) as unknown as typeof fetch;
  await expect(searchPosts({ query: "x" }, down)).rejects.toThrow("繋がらない");
});

test("replies は投稿 ID から /2/conversation/<id> を組み立て、元投稿・スレッド・返信を返す", async () => {
  const { fetch, calls } = fakeFetch(() =>
    json({
      status: status("20"),
      thread: [status("21")],
      replies: [status("30"), status("31"), status("32")],
      cursor: { bottom: "more" },
    }),
  );
  const r = await readReplies({ url: "https://twitter.com/someone/status/20?s=1", n: 2, cursor: "c1" }, fetch, NOW);
  expect(calls[0]!.url.href).toBe("https://api.fxtwitter.com/2/conversation/20?cursor=c1");
  expect(r).toMatchObject({
    post: { id: "20" },
    thread: [{ id: "21" }],
    replies: [{ id: "30" }, { id: "31" }],
    truncated: true,
    next_cursor: "more",
  });
  expect(r.warnings[0]).toContain("先頭 2 件");
});

test("replies は x.com 以外の URL を fetch せずに断る", async () => {
  const { fetch, calls } = fakeFetch(() => json({}));
  await expect(readReplies({ url: "https://example.com/a/status/1" }, fetch)).rejects.toThrow("example.com");
  expect(calls).toHaveLength(0);
});

test("replies は 404 と status の無い応答を分かるエラーにする", async () => {
  await expect(
    readReplies({ url: "20" }, fakeFetch(() => new Response("", { status: 404 })).fetch),
  ).rejects.toThrow("投稿 20 の返信は読めない");
  await expect(readReplies({ url: "20" }, fakeFetch(() => json({ replies: [] })).fetch)).rejects.toThrow(
    "status が無い",
  );
});

test("search が止まっているときは FxTwitter の message を添えて返す", async () => {
  const msg = "X/Twitter search is unavailable due to current API limitations.";
  await expect(
    searchPosts({ query: "x" }, fakeFetch(() => json({ code: 503, message: msg }, 503)).fetch),
  ).rejects.toThrow(`HTTP 503: ${msg}`);
  await expect(searchPosts({ query: "x" }, fakeFetch(() => json({ code: 503, message: msg })).fetch)).rejects.toThrow(
    `code 503: ${msg}`,
  );
});
