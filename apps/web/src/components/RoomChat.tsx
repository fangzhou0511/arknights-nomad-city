import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  PLAYER_COLORS,
  PLAYER_SYMBOLS,
} from "../../../../packages/rules/src/data.ts";
import { CHAT_LIMIT } from "../../../../packages/shared/chat.ts";
import type { useRoom } from "../network.ts";
import {
  ChatSticker,
  ChatContent,
  stickers,
  stickerText,
} from "./ChatSticker.tsx";
import "../room-chat.css";

type ChatNetwork = Pick<
  ReturnType<typeof useRoom>,
  "room" | "chat" | "sendChat" | "status" | "chatUntil"
>;

export function RoomChat({
  net,
  compact,
  phone,
}: {
  net: ChatNetwork;
  compact: boolean;
  phone: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  const pickerButton = useRef<HTMLButtonElement>(null);
  function closePicker() {
    setPicking(false);
    pickerButton.current?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!picking) return;
    const outside = (e: PointerEvent) => {
      if (e.target instanceof Node && !layer.current?.contains(e.target))
        setPicking(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [picking]);
  const [draft, setDraft] = useState("");
  const [seconds, setSeconds] = useState(0);
  useLayoutEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function tick() {
      const remaining = Math.max(0, net.chatUntil - performance.now());
      setSeconds(Math.ceil(remaining / 1000));
      if (remaining > 0) timer = setTimeout(tick, remaining % 1000 || 1000);
    }
    tick();
    return () => clearTimeout(timer);
  }, [net.chatUntil]);
  const [seen, setSeen] = useState(net.chat.at(-1)?.id);
  const layer = useRef<HTMLDivElement>(null);
  const history = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const follow = useRef(true);
  const players = net.room!.game!.players;
  const last = net.chat.at(-1);
  const unread =
    !open &&
    last?.receivedAt != null &&
    last.id !== seen &&
    last.playerId !== net.room!.me;
  const expanded = open || !compact;
  const [anchors, setAnchors] = useState<Record<string, number>>({});
  // The sidebar scrolls independently of the map and can resize mid-turn.
  useLayoutEffect(() => {
    if (phone) return;
    const container = layer.current!;
    const sidebar = container
      .closest(".game-layout")!
      .querySelector(".game-sidebar")!;
    const rows = sidebar.querySelectorAll<HTMLElement>("[data-chat-seat]");
    function align() {
      const bounds = container.getBoundingClientRect();
      const positions: Record<string, number> = {};
      for (const row of rows) {
        const rect = row
          .querySelector(".entrepreneur-portrait")!
          .getBoundingClientRect();
        positions[row.dataset.chatSeat!] = Math.max(
          60,
          Math.min(bounds.height - 78, rect.top + rect.height / 2 - bounds.top),
        );
      }
      setAnchors(positions);
    }
    const observer = new ResizeObserver(align);
    observer.observe(container);
    rows.forEach((row) => observer.observe(row));
    sidebar.addEventListener("scroll", align);
    align();
    return () => {
      observer.disconnect();
      sidebar.removeEventListener("scroll", align);
    };
  }, [phone, players.length]);
  useLayoutEffect(() => {
    const panel = history.current;
    if (!open || !panel) return;
    if (follow.current || last?.playerId === net.room!.me)
      panel.scrollTop = panel.scrollHeight;
    setSeen(last?.id);
  }, [last, open, net.room!.me, picking]);
  useEffect(() => {
    if (open && !phone) field.current?.focus();
  }, [open, phone]);
  const color = (seat: number) =>
    ({ "--speaker": PLAYER_COLORS[seat] }) as CSSProperties;
  return (
    <div className="chat-layer" ref={layer}>
      {!open &&
        players.map((player) => {
          const line = net.chat.findLast((m) => m.playerId === player.id);
          if (!line?.receivedAt || (phone && line !== last)) return null;
          return (
            <Speech
              key={line.id}
              line={line}
              top={phone ? undefined : anchors[player.id]}
              style={color(player.seat)}
            />
          );
        })}
      <section
        aria-label="房间聊天"
        className={`room-chat ${compact ? "compact" : ""} ${open ? "open" : ""}`}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Escape") {
            if (picking) closePicker();
            else setOpen(false);
          }
        }}
      >
        {picking && (
          <div
            className="chat-paper sticker-picker"
            role="group"
            aria-label="拓荒表情"
          >
            <header>
              <strong>{seconds > 0 ? `冷却 ${seconds} 秒` : "点按发送"}</strong>
              <button type="button" aria-label="收起表情" onClick={closePicker}>
                收起 ▾
              </button>
            </header>
            <div className="sticker-grid">
              {stickers.map((name) => (
                <button
                  type="button"
                  key={name}
                  aria-label={`发送表情：${name}`}
                  disabled={seconds > 0 || net.status !== "online"}
                  onClick={() => {
                    if (net.sendChat(stickerText(name))) {
                      closePicker();
                      setOpen(false);
                    }
                  }}
                >
                  <ChatSticker name={name} />
                  <span>{name}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {open && !picking && (
          <div className="chat-paper">
            <header>
              <strong>房间通讯</strong>
              <button
                type="button"
                aria-label="收起聊天记录"
                onClick={() => setOpen(false)}
              >
                收起 ▾
              </button>
            </header>
            <div
              className="chat-lines"
              ref={history}
              role="log"
              aria-label="聊天记录"
              onScroll={(e) => {
                const el = e.currentTarget;
                follow.current =
                  el.scrollHeight - el.scrollTop - el.clientHeight < 24;
              }}
            >
              {!last && <p className="chat-empty">还没有消息</p>}
              {net.chat.map((line) => {
                const seat =
                  players.find((p) => p.id === line.playerId)?.seat ?? 0;
                return (
                  <article key={line.id} style={color(seat)}>
                    <b>
                      <i>{PLAYER_SYMBOLS[seat]}</i> {line.name}
                    </b>
                    <time>
                      {new Date(line.at).toLocaleTimeString("zh-CN", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </time>
                    <p>
                      <ChatContent text={line.text} />
                    </p>
                  </article>
                );
              })}
            </div>
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim() && net.sendChat(draft.trim())) {
              setDraft("");
              setPicking(false);
              if (compact) setOpen(false);
            }
          }}
        >
          <button
            type="button"
            className="chat-toggle"
            aria-label="聊天记录"
            aria-expanded={open}
            onClick={() => {
              follow.current = true;
              setPicking(false);
              setOpen(picking || !open);
            }}
          >
            <svg
              width="19"
              height="18"
              viewBox="0 0 20 18"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.45"
              aria-hidden="true"
            >
              <path d="M2 2h16v11H9l-5 3v-3H2zM5 6h10M5 9h7" />
            </svg>
            {unread && <i />}
          </button>
          {expanded && (
            <>
              <input
                ref={field}
                value={draft}
                maxLength={CHAT_LIMIT}
                autoComplete="off"
                aria-label="房间消息"
                placeholder={
                  net.status === "online" ? "在房间发言…" : "等待连接"
                }
                onChange={(e) => setDraft(e.target.value)}
              />
              <button
                type="button"
                ref={pickerButton}
                className="sticker-toggle"
                aria-label="表情包"
                aria-expanded={picking}
                title="表情包"
                onClick={() => setPicking(!picking)}
              >
                <svg
                  width="19"
                  height="19"
                  viewBox="0 0 22 22"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <rect x="2" y="5" width="18" height="15" rx="5" />
                  <path d="M11 5V2M9 2h4M7 11v-1m8 1v-1M8 14q3 4 6 0" />
                </svg>
              </button>
              <button
                type="submit"
                disabled={
                  seconds > 0 || !draft.trim() || net.status !== "online"
                }
                title={seconds > 0 ? `连续发言，请等 ${seconds} 秒` : undefined}
              >
                {seconds > 0 ? `${seconds} 秒` : "发送"}
              </button>
            </>
          )}
        </form>
      </section>
    </div>
  );
}

function Speech({
  line,
  top,
  style,
}: {
  line: ChatNetwork["chat"][number];
  top?: number;
  style: CSSProperties;
}) {
  const [visible, setVisible] = useState(true);
  const expires = line.receivedAt! + 6000;
  useEffect(() => {
    const timer = setTimeout(
      () => setVisible(false),
      Math.max(0, expires - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [expires]);
  if (!visible || expires <= Date.now()) return null;
  return (
    <div className="seat-speech" role="status" style={{ ...style, top }}>
      <b>{line.name}</b>
      <ChatContent text={line.text} />
    </div>
  );
}
