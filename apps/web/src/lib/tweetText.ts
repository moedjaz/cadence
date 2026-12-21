export type TweetToken =
  | { type: "text"; value: string }
  | { type: "url"; value: string; href: string }
  | { type: "hashtag"; value: string }
  | { type: "mention"; value: string }
  | { type: "cashtag"; value: string };

const TOKEN_RE = /(https?:\/\/[^\s]+)|(^|\s)([#＄$][\w]+)/g;

export function tokenizeTweet(text: string): TweetToken[] {
  const tokens: TweetToken[] = [];
  let lastIndex = 0;
  const urlRe = /https?:\/\/[^\s]+/g;
  const parts: Array<{ start: number; end: number; value: string; kind: "url" }> = [];
  for (const match of text.matchAll(urlRe)) {
    if (match.index === undefined) continue;
    // Trim trailing punctuation that is unlikely to be part of the URL.
    let value = match[0];
    while (/[.,;:!?)]$/.test(value) && !/https?:\/\/\S*\([^)]*$/.test(value)) {
      value = value.slice(0, -1);
    }
    parts.push({ start: match.index, end: match.index + value.length, value, kind: "url" });
  }
  for (const part of parts) {
    if (part.start > lastIndex) {
      tokens.push(...tokenizePlain(text.slice(lastIndex, part.start)));
    }
    tokens.push({ type: "url", value: part.value, href: part.value });
    lastIndex = part.end;
  }
  if (lastIndex < text.length) tokens.push(...tokenizePlain(text.slice(lastIndex)));
  return tokens;
}

function tokenizePlain(segment: string): TweetToken[] {
  const tokens: TweetToken[] = [];
  const plainRe = /([#＄$][\p{L}\p{N}_]+|@[A-Za-z0-9_]{1,15})/gu;
  let lastIndex = 0;
  for (const match of segment.matchAll(plainRe)) {
    if (match.index === undefined) continue;
    const value = match[0];
    const precededByWord = match.index > 0 && /[\p{L}\p{N}_]/u.test(segment[match.index - 1] ?? "");
    const atStart = match.index === 0;
    const precededBySpace = atStart || /\s/.test(segment[match.index - 1] ?? "");
    if (match.index > lastIndex) tokens.push({ type: "text", value: segment.slice(lastIndex, match.index) });
    if (precededByWord) {
      tokens.push({ type: "text", value });
    } else if (value.startsWith("@") && /^@[A-Za-z0-9_]{1,15}$/.test(value)) {
      tokens.push({ type: "mention", value });
    } else if ((value.startsWith("#") || value.startsWith("＄") || value.startsWith("$")) && precededBySpace) {
      tokens.push({ type: value.startsWith("#") ? "hashtag" : "cashtag", value });
    } else {
      tokens.push({ type: "text", value });
    }
    lastIndex = match.index + value.length;
  }
  if (lastIndex < segment.length) tokens.push({ type: "text", value: segment.slice(lastIndex) });
  return tokens;
}
