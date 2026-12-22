import { useMemo } from "react";
import { cx } from "../lib/format";
import { tokenizeTweet } from "../lib/tweetText";

export function TweetText({ text, className }: { text: string; className?: string }) {
  const tokens = useMemo(() => tokenizeTweet(text), [text]);
  return (
    <p className={cx("whitespace-pre-wrap break-words text-[15px] leading-[1.62] text-ink", className)}>
      {tokens.map((token, index) => {
        if (token.type === "url") {
          return (
            <a
              key={index}
              href={token.href}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="text-flame-ink underline decoration-flame/40 underline-offset-2 transition hover:decoration-flame"
            >
              {token.value}
            </a>
          );
        }
        if (token.type === "hashtag" || token.type === "mention" || token.type === "cashtag") {
          return (
            <span key={index} className="font-medium text-ink">
              {token.value}
            </span>
          );
        }
        return <span key={index}>{token.value}</span>;
      })}
    </p>
  );
}
