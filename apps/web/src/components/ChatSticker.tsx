/** Text tokens remain legible on older clients. Only local artwork is rendered. */
export const stickers = [
  "挥手",
  "收到",
  "大笑",
  "疑惑",
  "惊讶",
  "冒汗",
  "喜欢",
  "晚安",
] as const;
type Sticker = (typeof stickers)[number];
export const stickerText = (name: Sticker) => `[拓荒·${name}]`;

export function ChatContent({ text }: { text: string }) {
  const name = stickers.find((s) => stickerText(s) === text);
  return name ? <ChatSticker name={name} /> : <span>{text}</span>;
}

// Original brass survey rover, drawn on a 96-unit sticker sheet.
export function ChatSticker({ name: n }: { name: Sticker }) {
  const happy = n === "挥手" || n === "收到" || n === "大笑";
  const surprised = n === "疑惑" || n === "惊讶";
  const tilt = n === "疑惑" ? -13 : n === "大笑" ? 10 : n === "晚安" ? 9 : -4;
  const glow = "#fff6ba";
  const brass = "#ffa830";
  return (
    <svg
      role="img"
      aria-label={n}
      className="chat-sticker"
      viewBox="0 0 96 96"
      fill="none"
      stroke="#352521"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <g transform={`rotate(${tilt} 45 53)`}>
        <path
          d="M18 81 Q18 65 35 64 H54 Q70 66 71 81 L66 87 H23Z"
          fill="#91512e"
        />
        <path d="M28 75 H61 L58 85 H31Z" fill={brass} />
        <path d="M37 79 H50" strokeWidth="4" />
        <path d="M38 26 L29 12" strokeWidth="5" />
        <circle cx="28" cy="11" r="6" fill="#fa5740" />
        <path
          d="M10 47 Q10 22 34 21 H53 Q76 22 76 46 V59 Q76 74 59 75 H27 Q10 74 10 58Z"
          fill={brass}
        />
        <path d="M18 38 Q21 26 37 26 H49" stroke="#fff1b7" strokeWidth="5" />
        <path
          d="M11 59 Q12 73 29 74 H59 Q75 73 75 56"
          fill="#c96422"
          stroke="none"
        />
        <rect x="4" y="43" width="10" height="20" rx="4" fill="#bd6c37" />
        <rect x="73" y="43" width="9" height="20" rx="4" fill="#bd6c37" />
        <rect x="16" y="37" width="55" height="32" rx="13" fill="#25363a" />
        <path d="M22 45 Q24 41 32 41 H44" stroke="#65777a" strokeWidth="2" />
        {[31, 55].map((x, i) => (
          <g
            key={x}
            transform={`translate(${x} 51)`}
            stroke={glow}
            strokeWidth="3.6"
          >
            {happy ? (
              <path d="M-5 1 Q0 -8 5 1" />
            ) : n === "喜欢" ? (
              <path
                d="M0 7 C-15 -1 -7 -11 0 -5 C7 -11 15 -1 0 7Z"
                fill="#ff715e"
                stroke="#ffa681"
                strokeWidth="1.4"
              />
            ) : n === "晚安" ? (
              <path d="M-5 0 Q0 5 5 0" />
            ) : n === "冒汗" ? (
              <path d={i ? "M5 -4 -4 0 5 3" : "M-5 -4 4 0 -5 3"} />
            ) : (
              <ellipse
                rx={i && n === "疑惑" ? 2 : 4}
                ry="5"
                fill={glow}
                stroke="none"
              />
            )}
            <path d="M-4 8 h6" stroke="#ec8061" strokeWidth="2.5" />
          </g>
        ))}
        {surprised ? (
          <circle
            cx="43"
            cy="59"
            r="3.6"
            fill="#ffb99c"
            stroke={glow}
            strokeWidth="1.5"
          />
        ) : n === "大笑" ? (
          <path
            d="M36 55 H50 Q43 74 36 55"
            fill="#fd7961"
            stroke={glow}
            strokeWidth="1.6"
          />
        ) : (
          <path
            d={n === "冒汗" ? "M38 61 Q43 56 48 61" : "M39 57 Q43 62 47 57"}
            stroke={glow}
            strokeWidth="2.6"
          />
        )}
      </g>
      {n === "挥手" && (
        <>
          <path
            d="M72 82 Q60 66 66 61 L72 66 L73 53 Q78 48 79 57 L80 62 L86 53 Q91 52 89 59 L85 67 Q95 59 92 69 L85 81 Q81 87 72 82"
            fill="#fff1ce"
          />
          <path d="M81 37 Q90 40 92 48 M84 30 L91 35" stroke="#b75026" />
        </>
      )}
      {n === "收到" && (
        <path
          d="M60 67 Q69 62 72 51 Q80 46 80 59 L79 63 Q93 60 91 70 L87 81 Q85 87 63 83Z"
          fill="#fff1ce"
        />
      )}
      {n === "大笑" && (
        <path
          d="M76 30 L87 18 M78 37 L92 32 M68 21 L71 11"
          stroke="#e46b29"
          strokeWidth="5"
        />
      )}
      {n === "疑惑" && (
        <path
          d="M69 15 C68 2 93 3 88 17 C86 23 77 22 78 30 M78 37 v1"
          stroke="#328b9e"
          strokeWidth="7"
        />
      )}
      {n === "惊讶" && (
        <path
          d="M71 28 L68 5 80 7 76 28Z M84 30 L87 14 94 17 89 32Z"
          fill="#ff663f"
        />
      )}
      {n === "冒汗" && (
        <path d="M75 8 C71 21 54 35 73 41 C92 42 82 25 75 8Z" fill="#75dbed" />
      )}
      {n === "喜欢" && (
        <path
          d="M74 35 C38 17 62 -2 72 12 C86 -5 104 19 74 35Z"
          fill="#ff614c"
        />
      )}
      {n === "晚安" && (
        <path
          d="M57 25 h12 l-12 10 h12 M74 7 h15 L75 21 h15"
          stroke="#5880ad"
          strokeWidth="4"
        />
      )}
    </svg>
  );
}
