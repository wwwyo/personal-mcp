// 他人が書いた本文を返すための小さな整形。HTML を素の文字にして、長さを切る。
// どの API も本文は未検証の入力なので、ここでは意味を変えずに読みやすくするだけにする。

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** HTML の文字参照（&amp; &#39; &#x2F; など）を文字に戻す */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, ref: string) => {
    if (ref[0] === "#") {
      const code = ref[1] === "x" || ref[1] === "X" ? Number.parseInt(ref.slice(2), 16) : Number(ref.slice(1));
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[ref.toLowerCase()] ?? m;
  });
}

/** HTML を素の文字にする（段落・改行は空白 1 つ、タグは消す） */
export function stripHtml(html: string): string {
  let text = html.replace(/<(br|\/p|\/li|\/pre)[^>]*>/gi, " ");
  // 1 回で消すと "<scr<b>ipt>" のような入れ子から新しいタグが残るので、変わらなくなるまで消す。
  // 返す先は HTML ではないが、本文がそのままどこかに描かれても要素にならないようにしておく。
  let prev: string;
  do {
    prev = text;
    text = text.replace(/<[^>]*>/g, "");
  } while (text !== prev);
  return decodeEntities(text).replace(/\s+/g, " ").trim();
}

/** max 文字で切り、切ったら末尾に … を付ける */
export function clip(s: string, max: number): string {
  const chars = [...s];
  return chars.length <= max ? s : `${chars.slice(0, max).join("")}…`;
}
