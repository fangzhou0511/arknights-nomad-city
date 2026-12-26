import { gameFetch, storageKey as scoped } from "../transport.ts";
import { roomInventory, verifyRoom } from "../platform-check.ts";
import { useEffect, useRef, useState } from "react";
import type { RoomView, SeatClaimRequest } from "../network.ts";
import { Modal } from "./Modal.tsx";

type Claimed = { room: RoomView; token: string };
type Reply = {
  state: "pending" | "approved" | "denied" | "cancelled" | "expired";
  approvers?: string[];
  expiresAt?: number;
  room?: RoomView;
  error?: string;
};
type Pending = { seatId: string; token: string };

const storageKey = (roomId: string) => scoped(`nomad:claim:${roomId}`);
function remembered(roomId: string): Pending | null {
  try {
    return JSON.parse(sessionStorage.getItem(storageKey(roomId)) ?? "null");
  } catch {
    return null;
  }
}
function remember(roomId: string, pending: Pending | null) {
  try {
    if (pending)
      sessionStorage.setItem(storageKey(roomId), JSON.stringify(pending));
    else sessionStorage.removeItem(storageKey(roomId));
  } catch {
    /* Keep this tab usable when storage is unavailable. */
  }
}
/** A claim credential, made in the browser like a match credential. */
function newToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
}
async function call(
  roomId: string,
  token: string,
  method: "POST" | "GET" | "DELETE",
  body?: unknown,
) {
  if (method === "POST") await verifyRoom(roomId);
  const response = await gameFetch(`/api/rooms/${roomId}/claim`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body
      ? JSON.stringify({ ...body, installed: roomInventory(roomId) })
      : undefined,
    signal: AbortSignal.timeout(10_000),
  });
  const reply = (await response.json()) as Reply;
  if (!response.ok && response.status !== 202)
    throw new Error(reply.error ?? "认领席位失败");
  return reply;
}
const ENDED: Record<string, string> = {
  denied: "房内玩家没有同意这次认领。",
  expired: "认领已超时，请重新认领。",
  cancelled: "这次认领已取消。",
};

/**
 * Taking an offline seat of a game in progress back from a new browser, with
 * a new name if need be, the way matchmaking hands out a seat: this browser
 * makes the credential, the server keeps only its digest, and a player still
 * at the table approves it. The request survives a refresh of either side,
 * and the old credential stops working, so the seat never has two owners.
 */
export function SeatClaimDialog({
  roomId,
  seats,
  name,
  onClaimed,
  onClose,
}: {
  roomId: string;
  seats: { id: string; name: string }[];
  name: string;
  onClaimed: (result: Claimed) => void;
  onClose: () => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<{
    seat: string;
    approvers: string[];
    expiresAt: number;
  } | null>(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(Date.now());
  const poll = useRef<ReturnType<typeof setInterval> | null>(null);
  const pending = useRef<Pending | null>(null);
  const stop = () => {
    if (poll.current) clearInterval(poll.current);
    poll.current = null;
  };
  useEffect(() => stop, []);
  useEffect(() => {
    if (!waiting) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [waiting]);
  // A request still open from before a refresh picks up where it was.
  useEffect(() => {
    const before = remembered(roomId);
    if (before && seats.some((s) => s.id === before.seatId))
      void claim(before.seatId);
  }, []);

  function settle(reply: Reply, claim: Pending) {
    const seat = seats.find((s) => s.id === claim.seatId)?.name ?? "";
    if (reply.state === "approved" && reply.room) {
      stop();
      remember(roomId, null);
      onClaimed({ room: reply.room, token: claim.token });
      return;
    }
    if (reply.state === "pending") {
      setWaiting({
        seat,
        approvers: reply.approvers ?? [],
        expiresAt: reply.expiresAt ?? Date.now(),
      });
      return;
    }
    stop();
    remember(roomId, null);
    pending.current = null;
    setWaiting(null);
    setPicked(null);
    setError(ENDED[reply.state] ?? "认领没有成功");
  }

  async function claim(seatId: string) {
    setPicked(seatId);
    setError("");
    const before = remembered(roomId);
    const claim =
      before?.seatId === seatId ? before : { seatId, token: newToken() };
    remember(roomId, claim);
    pending.current = claim;
    try {
      const reply = await call(roomId, claim.token, "POST", { name, seatId });
      settle(reply, claim);
      if (reply.state !== "pending" || poll.current) return;
      poll.current = setInterval(async () => {
        try {
          settle(await call(roomId, claim.token, "GET"), claim);
        } catch {
          /* A dropped poll is retried on the next tick. */
        }
      }, 2000);
    } catch (reason) {
      remember(roomId, null);
      pending.current = null;
      setPicked(null);
      setError(reason instanceof Error ? reason.message : "认领席位失败");
    }
  }
  function close() {
    stop();
    const claim = pending.current;
    remember(roomId, null);
    if (claim && waiting)
      void call(roomId, claim.token, "DELETE").catch(() => undefined);
    onClose();
  }

  return (
    <Modal title="继续上次的对局" className="seat-claim" onClose={close}>
      {waiting ? (
        <div className="seat-claim-body" role="status">
          <p>
            正在请 <b>{waiting.approvers.join("、") || "房内玩家"}</b>{" "}
            确认：由你接管「
            {waiting.seat}」的席位。
          </p>
          <p className="seat-claim-note">
            对方同意后会自动进入对局；刷新页面不会中断这次认领。还剩{" "}
            {Math.max(0, Math.ceil((waiting.expiresAt - now) / 1000))} 秒。
          </p>
        </div>
      ) : (
        <div className="seat-claim-body">
          <p>
            这局已经开始。如果你之前就在这局里，只是换了浏览器、设备或名字，请选出你上次的席位。
          </p>
          {seats.length ? (
            <ul className="seat-claim-seats">
              {seats.map((seat) => (
                <li key={seat.id}>
                  <button
                    className="secondary-button"
                    disabled={!!picked}
                    onClick={() => void claim(seat.id)}
                  >
                    {seat.name}
                    <small>{picked === seat.id ? "正在提交…" : "这是我"}</small>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p>所有席位都在线，没有可以接管的席位。</p>
          )}
          <p className="seat-claim-note">
            需要房内另一位真人玩家在线同意；单人对人机请从原浏览器的“我的对局”继续。接管后，原来的浏览器不能再进入这个席位。
          </p>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </Modal>
  );
}

/** Asks a player at the table whether someone may take over an offline seat. */
export function SeatClaimPrompt({
  claim,
  onDecide,
}: {
  claim: SeatClaimRequest;
  onDecide: (approve: boolean) => void;
}) {
  return (
    <Modal
      title="有人要接管席位"
      className="seat-claim"
      paged={false}
      onClose={() => onDecide(false)}
    >
      <div className="seat-claim-body">
        <p>
          <b>{claim.claimant}</b> 说「{claim.seatName}
          」是自己上次的席位，请求从新的浏览器接管。
        </p>
        <p className="seat-claim-note">
          确认是同一位玩家再同意。同意后，原来的浏览器不能再进入这个席位；关闭即拒绝。
        </p>
        <div className="seat-claim-actions">
          <button className="secondary-button" onClick={() => onDecide(false)}>
            拒绝
          </button>
          <button className="primary-button" onClick={() => onDecide(true)}>
            同意接管
          </button>
        </div>
      </div>
    </Modal>
  );
}
