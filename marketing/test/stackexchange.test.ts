import { expect, test } from "vitest";
import { searchStackExchange } from "../src/stackexchange.ts";
import { fakeFetch, json } from "./helpers.ts";

const now = new Date("2026-12-03T00:00:00Z");

test("search/advanced を組み立て、本文を素の文字にして返す", async () => {
  const { fetch, calls } = fakeFetch(() =>
    json({
      has_more: true,
      quota_remaining: 9999,
      items: [
        {
          title: "Tool to convert PDF to Markdown that&#39;s free?",
          link: "https://softwarerecs.stackexchange.com/q/1",
          score: 3,
          answer_count: 0,
          is_answered: false,
          view_count: 40,
          tags: ["pdf"],
          creation_date: 1764547200,
          body: "<p>I need a <code>cli</code>.</p>",
          owner: { display_name: "J&amp;K" },
        },
      ],
    }),
  );
  const r = await searchStackExchange(
    { ACCESS_AUD: "x", STACKEXCHANGE_KEY: " k " },
    { query: "convert pdf", site: "SoftwareRecs", no_accepted_answer: true, since_days: 30, n: 5 },
    fetch,
    now,
  );
  const u = calls[0]!.url;
  expect(u.origin + u.pathname).toBe("https://api.stackexchange.com/2.3/search/advanced");
  expect(Object.fromEntries(u.searchParams)).toMatchObject({
    q: "convert pdf",
    site: "softwarerecs",
    accepted: "False",
    pagesize: "5",
    filter: "withbody",
    key: "k",
    fromdate: String(now.getTime() / 1000 - 30 * 86400),
  });
  expect(r.questions[0]).toMatchObject({
    title: "Tool to convert PDF to Markdown that's free?",
    author: "J&K",
    has_accepted_answer: false,
    body: "I need a cli.",
    created_at: "2025-12-01T00:00:00.000Z",
  });
  expect(r.has_more).toBe(true);
});

test("key が無ければ付けない。上限に当たったら key を勧める", async () => {
  const { fetch, calls } = fakeFetch(() =>
    json({ error_id: 502, error_name: "throttle_violation", error_message: "too many requests" }, 400),
  );
  await expect(searchStackExchange({ ACCESS_AUD: "x" }, { query: "a" }, fetch)).rejects.toThrow("STACKEXCHANGE_KEY");
  expect(calls[0]!.url.searchParams.has("key")).toBe(false);
  expect(calls[0]!.url.searchParams.get("site")).toBe("stackoverflow");
});

test("サイト名でないものは fetch せずに断る", async () => {
  const { fetch, calls } = fakeFetch(() => json({}));
  await expect(searchStackExchange({ ACCESS_AUD: "x" }, { query: "a", site: "evil.example/x?y" }, fetch)).rejects.toThrow("site");
  expect(calls).toHaveLength(0);
});
