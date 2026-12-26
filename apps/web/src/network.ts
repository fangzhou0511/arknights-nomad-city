import { fetchPacks, missingPacks } from "./card-packs.ts";
import { prefix, storageKey } from "./transport.ts";
import { verifyRoom, roomInventory } from "./platform-check.ts";
import { useEffect, useRef, useState } from "react";
import type {
  PlayerView,
  TableRules,
} from "../../../packages/rules/src/types.ts";
import type { PlayerCount } from "../../../packages/shared/lobby.ts";
import {
  CHAT_HISTORY,
  CHAT_WINDOW_MS,
  type ChatLine,
} from "../../../packages/shared/chat.ts";
import type {
  BotPersona,
  BotProfile,
} from "../../../packages/rules/src/bot-personas.ts";
import {
  STATE_SYNC_VERSION,
  StateReceiver,
} from "../../../packages/shared/state-sync.ts";
export type RoomView = {
  id: string;
  hostId: string;
  revision: number;
  expansion: boolean;
  oripathy?: boolean;
  expert?: boolean;
  pendingRulings?: boolean;
  /** Ids of the fan-made cards the host chose for this table. */
  fanCards?: string[];
  /** What this table plays differently from the printed rules. */
  scenario?: { name: string; rules: TableRules } | null;
  isPublic?: boolean;
  targetPlayers?: PlayerCount;
  phase: string;
  /** Current round of a game in progress; null in the lobby. */
  round?: number | null;
  me: string | null;
  rulesVersion: string;
  seats: {
    id: string;
    name: string;
    ready: boolean;
    connected: boolean;
    bot?: true;
    botProfile?: BotProfile;
    /** Persona other players may see; "random" while a random persona is hidden. */
    botStyle?: { persona: BotPersona | "random"; difficulty: string };
  }[];
  game: PlayerView | null;
  /** Set when the host ended the game before it finished. */
  ended?: { at: string; by: string } | null;
  /** Ending the game or loading a save, waiting for the other players. */
  vote?: TableVote | null;
  /** Why the host's last request did not go through. */
  voteResult?: { id: string; text: string } | null;
  /** The room's save slots, newest first; only sent to players in it. */
  saves?: SaveSummary[];
};
export type TableVote = {
  id: string;
  kind: "end" | "load";
  saveId?: string;
  label: string;
  by: string;
  voters: string[];
  approved: string[];
  expires: number;
};
export type SaveSummary = {
  id: string;
  round: number;
  phase: string;
  createdAt: string;
  by: string;
  bySeat: string;
  scores: { name: string; score: number }[];
};
export function readCredential(room: string) {
  try {
    return localStorage.getItem(storageKey(`nomad:seat:${room}`)) ?? "";
  } catch {
    return "";
  }
}
export function saveCredential(room: string, token: string) {
  localStorage.setItem(storageKey(`nomad:seat:${room}`), token);
}
/** Rooms this browser holds a seat in, newest credential last. */
export function savedRooms() {
  const rooms: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i) ?? "";
      const start = storageKey("nomad:seat:");
      if (
        key.startsWith(start) &&
        /^[A-Z0-9]{6}$/.test(key.slice(start.length))
      )
        rooms.push(key.slice(start.length));
    }
  } catch {
    /* Storage blocked: nothing to list. */
  }
  return rooms;
}
/** Someone asking to take over an offline seat of this game (see SeatClaim). */
export type SeatClaimRequest = {
  requestId: string;
  seatId: string;
  seatName: string;
  claimant: string;
  expiresAt: number;
};
/**
 * A finished game shown as it stood at one journal entry (see history.ts on
 * the server): the view while it loads is the last one shown, and a moment
 * that cannot be rebuilt says why instead of showing the present table.
 */
export type Review = {
  seq: number;
  loading: boolean;
  view: PlayerView | null;
  missing: string | null;
};
export function useRoom(roomId: string, token: string) {
  const [chat, setChat] = useState<(ChatLine & { receivedAt?: number })[]>([]);
  const [chatUntil, setChatUntil] = useState(0);
  const lastSend = useRef(-Infinity);
  const [room, setRoom] = useState<RoomView | null>(null);
  const [status, setStatus] = useState<
    "connecting" | "online" | "offline" | "replaced"
  >("connecting");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [claims, setClaims] = useState<SeatClaimRequest[]>([]);
  const [review, setReview] = useState<Review | null>(null);
  const socket = useRef<WebSocket | null>(null);
  const roomRef = useRef<RoomView | null>(null);
  const pending = useRef<Record<string, unknown> | null>(null);
  const receiptRevision = useRef<number | null>(null);
  const awaitReceipt = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!roomId || !token) return;
    let disposed = false;
    let timeout: ReturnType<typeof setTimeout>;
    let deadline: ReturnType<typeof setTimeout>;
    let attempts = 0;
    setRoom(null);
    setChat([]);
    setChatUntil(0);
    lastSend.current = -Infinity;
    setClaims([]);
    setReview(null);
    setStatus("connecting");
    setError("");
    roomRef.current = null;
    pending.current = null;
    receiptRevision.current = null;
    try {
      pending.current = JSON.parse(
        localStorage.getItem(storageKey(`nomad:pending:${roomId}`)) ?? "null",
      );
    } catch {
      pending.current = null;
    }
    setBusy(!!pending.current);
    const isCurrent = (ws: WebSocket) => !disposed && socket.current === ws;
    const finishPending = () => {
      pending.current = null;
      receiptRevision.current = null;
      clearTimeout(deadline);
      attempts = 0;
      localStorage.removeItem(storageKey(`nomad:pending:${roomId}`));
      setBusy(false);
    };
    const recover = (ws: WebSocket) => {
      if (!isCurrent(ws)) return;
      clearTimeout(deadline);
      socket.current = null;
      ws.close();
      setStatus("offline");
      timeout = setTimeout(connect, Math.min(1000 * 2 ** attempts++, 10000));
    };
    const connect = async () => {
      if (prefix) {
        try {
          await verifyRoom(roomId);
        } catch (error) {
          if (disposed) return;
          setStatus("offline");
          setError(error instanceof Error ? error.message : "房间核验失败");
          timeout = setTimeout(
            connect,
            Math.min(2000 * 2 ** attempts++, 30000),
          );
          return;
        }
      }
      if (disposed) return;
      const ws = new WebSocket(
        `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${prefix}/ws`,
      );
      socket.current = ws;
      setStatus("connecting");
      // A socket can stay OPEN through a stalled link. Reconnect with the same
      // request ID so the server can replay its receipt without executing twice.
      const armDeadline = (wait = 15000) => {
        clearTimeout(deadline);
        deadline = setTimeout(() => {
          if (!isCurrent(ws)) return;
          setError("连接响应较慢，正在重新同步；已提交的操作会自动核对。");
          recover(ws);
        }, wait);
      };
      awaitReceipt.current = () => armDeadline();
      armDeadline();
      let initialState = true;
      let states = new StateReceiver<RoomView>();
      ws.onopen = () => {
        if (isCurrent(ws))
          ws.send(
            JSON.stringify({
              type: "hello",
              installed: roomInventory(roomId),
              roomId,
              token,
              stateSync: STATE_SYNC_VERSION,
            }),
          );
      };
      // Cards the room brings along are fetched before its table is shown.
      let waiting: MessageEvent[] | null = null;
      const receive = (event: MessageEvent) => {
        if (!isCurrent(ws)) return;
        if (waiting) {
          waiting.push(event);
          return;
        }
        let message;
        let nextRoom: RoomView | null;
        try {
          message = JSON.parse(event.data);
          if (!message || typeof message.type !== "string")
            throw new Error("Invalid message");
          nextRoom = states.receive(message);
          if (nextRoom && nextRoom.id !== roomId)
            throw new Error("Unexpected room");
          const missing = missingPacks(nextRoom?.fanCards);
          if (missing.length) {
            // Read again from here once the cards are known.
            states = new StateReceiver<RoomView>();
            const queue = (waiting = [event]);
            armDeadline(65_000);
            fetchPacks(missing).then(
              () => {
                waiting = null;
                for (const item of queue) receive(item);
              },
              (reason: Error) => {
                if (!isCurrent(ws)) return;
                setError(`${reason.message}，正在重试…`);
                recover(ws);
              },
            );
            return;
          }
        } catch {
          setError(
            "同步数据需要重新核对，正在恢复连接；已提交的操作会自动核对。",
          );
          recover(ws);
          return;
        }
        if (message.type === "chat-history") setChat(message.lines);
        if (
          message.type === "chat-cooldown" ||
          message.type === "chat-history"
        ) {
          setChatUntil(performance.now() + (message.cooldownMs ?? 0));
          lastSend.current = -Infinity;
        }
        if (message.type === "chat") {
          const line = { ...message.line, receivedAt: Date.now() };
          setChat((lines) => [...lines, line].slice(-CHAT_HISTORY));
        }
        if (nextRoom) {
          setRoom(nextRoom);
          roomRef.current = nextRoom;
          // A small ACK can arrive before its state on a congested connection.
          // Keep the command pending until the UI actually has that revision.
          if (
            receiptRevision.current !== null &&
            nextRoom.revision >= receiptRevision.current
          )
            finishPending();
          setStatus("online");
          if (initialState) {
            initialState = false;
            clearTimeout(deadline);
            if (pending.current) {
              ws.send(JSON.stringify(pending.current));
              armDeadline();
            } else {
              attempts = 0;
              setError("");
            }
          }
        }
        if (
          message.type === "seat-claim" &&
          typeof message.requestId === "string"
        )
          setClaims((current) => [
            ...current.filter((c) => c.requestId !== message.requestId),
            message as SeatClaimRequest,
          ]);
        if (message.type === "review" && Number.isSafeInteger(message.seq))
          setReview((current) =>
            current?.seq === message.seq
              ? {
                  seq: message.seq,
                  loading: false,
                  view: message.view ?? null,
                  missing: message.view
                    ? null
                    : String(message.missing ?? "这条记录时的棋桌无法重建"),
                }
              : current,
          );
        if (message.type === "seat-claim-closed")
          setClaims((current) =>
            current.filter((c) => c.requestId !== message.requestId),
          );
        if (message.type === "ack" || message.type === "error") {
          if (
            message.requestId &&
            message.requestId === pending.current?.requestId
          ) {
            if (message.type === "error") finishPending();
            else {
              receiptRevision.current = message.revision;
              if (
                roomRef.current &&
                roomRef.current.revision >= message.revision
              )
                finishPending();
            }
          }
          if (message.type === "error") setError(message.message);
          else setError("");
        }
      };
      ws.onclose = (event) => {
        if (!isCurrent(ws)) return;
        clearTimeout(deadline);
        if (event.code === 4001) {
          setStatus("replaced");
          setError("此席位已在另一个标签页打开。关闭另一页后刷新即可继续。");
          return;
        }
        setStatus("offline");
        if (event.code === 1008) {
          setError("房间或席位凭证失效，请返回入口重新加入。");
          return;
        }
        recover(ws);
      };
      ws.onmessage = receive;
    };
    connect();
    return () => {
      disposed = true;
      clearTimeout(timeout);
      clearTimeout(deadline);
      awaitReceipt.current = null;
      socket.current?.close();
      socket.current = null;
    };
  }, [roomId, token]);
  function send(type: string, extra: Record<string, unknown> = {}) {
    if (
      busy ||
      status !== "online" ||
      pending.current ||
      socket.current?.readyState !== WebSocket.OPEN ||
      !roomRef.current
    )
      return;
    const message = {
      type,
      ...extra,
      requestId:
        crypto.randomUUID?.() ??
        Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) =>
          v.toString(16).padStart(2, "0"),
        ).join(""),
      revision: roomRef.current.revision,
      ...(type === "command" && roomRef.current.game?.parallel?.choiceToken
        ? { choiceToken: roomRef.current.game.parallel.choiceToken }
        : {}),
    };
    pending.current = message;
    localStorage.setItem(
      storageKey(`nomad:pending:${roomId}`),
      JSON.stringify(message),
    );
    setBusy(true);
    setError("");
    socket.current.send(JSON.stringify(message));
    awaitReceipt.current?.();
  }
  /** Answers a seat claim; it does not wait in the command queue. */
  function decideClaim(requestId: string, approve: boolean) {
    if (socket.current?.readyState !== WebSocket.OPEN) return;
    socket.current.send(
      JSON.stringify({ type: "seat-claim-decision", requestId, approve }),
    );
    setClaims((current) => current.filter((c) => c.requestId !== requestId));
  }
  /** Asks for the finished game at journal entry `seq`; read only. */
  function requestReview(seq: number) {
    if (socket.current?.readyState !== WebSocket.OPEN) return;
    setReview((current) => ({
      seq,
      loading: true,
      view: current?.view ?? null,
      missing: null,
    }));
    socket.current.send(JSON.stringify({ type: "review", seq }));
  }
  return {
    room,
    chat,
    chatUntil,
    sendChat(text: string) {
      const now = performance.now();
      if (
        now < chatUntil ||
        status !== "online" ||
        socket.current?.readyState !== WebSocket.OPEN
      )
        return false;
      socket.current.send(JSON.stringify({ type: "chat", text }));
      // Close the gap before the server's cooldown arrives on a slow connection.
      if (now - lastSend.current < CHAT_WINDOW_MS)
        setChatUntil(now + CHAT_WINDOW_MS);
      lastSend.current = now;
      return true;
    },
    status,
    error,
    busy,
    send,
    claims,
    decideClaim,
    review,
    requestReview,
    closeReview: () => setReview(null),
    clearError: () => setError(""),
  };
}
