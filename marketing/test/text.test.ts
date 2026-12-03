import { expect, test } from "vitest";
import { clip, decodeEntities, stripHtml } from "../src/text.ts";

test("文字参照を戻し、HTML を素の文字にする", () => {
  expect(decodeEntities("it&#39;s &amp; &quot;x&quot; &#x2F; &unknown;")).toBe(`it's & "x" / &unknown;`);
  expect(stripHtml("<p>Is there a <b>tool</b> that&#39;s free?</p>\n<p>Thanks</p>")).toBe("Is there a tool that's free? Thanks");
  expect(stripHtml("a <<b>script>x</script> b")).not.toContain("<");
});

test("長い文字は切って … を付ける（サロゲートペアを割らない）", () => {
  expect(clip("abc", 3)).toBe("abc");
  expect(clip("abcd", 3)).toBe("abc…");
  expect(clip("😀😀😀", 2)).toBe("😀😀…");
});
