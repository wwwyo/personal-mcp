import { expect, test } from "vitest";
import { readPost, statusId } from "../src/fxtwitter.ts";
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
