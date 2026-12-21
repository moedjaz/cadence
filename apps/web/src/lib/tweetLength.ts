const URL_RE = /https?:\/\/[^\s]+/g;

function isWideCodePoint(cp: number): boolean {
  return (
    (cp >= 0x1100 && cp <= 0x115f) ||
    (cp >= 0x2e80 && cp <= 0xa4cf) ||
    (cp >= 0xac00 && cp <= 0xd7a3) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe6f) ||
    (cp >= 0xff00 && cp <= 0xff60) ||
    (cp >= 0xffe0 && cp <= 0xffe6) ||
    (cp >= 0x1f000 && cp <= 0x1faff) ||
    (cp >= 0x2600 && cp <= 0x27bf) ||
    cp > 0xffff
  );
}

/** Approximate X's weighted character count (URLs = 23, wide/emoji code points = 2). */
export function estimateTweetLength(text: string): number {
  let length = 0;
  let index = 0;
  const urlRe = new RegExp(URL_RE.source, "g");
  for (const match of text.matchAll(urlRe)) {
    if (match.index === undefined) continue;
    if (match.index > index) length += plainLength(text.slice(index, match.index));
    length += 23;
    index = match.index + match[0].length;
  }
  if (index < text.length) length += plainLength(text.slice(index));
  return length;
}

function plainLength(segment: string): number {
  let total = 0;
  for (const char of segment) {
    const cp = char.codePointAt(0) ?? 0;
    total += isWideCodePoint(cp) ? 2 : 1;
  }
  return total;
}
