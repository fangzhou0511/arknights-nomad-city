import { useEffect, useRef, useState } from "react";
import type { RoomView, SeatClaimRequest } from "../network.ts";
import { Modal } from "./Modal.tsx";

type Claimed = { room: RoomView; token: string };

async function request(url: string, body: unknown) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

/**
 * Taking an offline seat of a game in progress back from a new browser, with
 * a new name if need be. The players still online approve it; with nobody
 * else online the seat is handed over at once. The old credential stops
 * working, so the seat never has two owners.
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
  useEffect(
    () => () => {
      if (poll.current) clearInterval(poll.current);
    },
    [],
  );
  useEffect(() => {
    if (!waiting) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [waiting]);

  async function claim(seatId: string) {
    setPicked(seatId);
    setError("");
    try {
      const asked = await request(`/api/rooms/${roomId}/claim`, {
        name,
        seatId,
      });
      if (asked.status === 200) return onClaimed(asked.body);
      if (asked.status !== 202) throw new Error(asked.body.error);
      const seat = seats.find((s) => s.id === seatId)?.name ?? "";
      setWaiting({
        seat,
        approvers: asked.body.approvers,
        expiresAt: asked.body.expiresAt,
      });
      poll.current = setInterval(async () => {
        try {
          const answer = await request(
            `/api/rooms/${roomId}/claim/${asked.body.requestId}`,
            { secret: asked.body.secret },
          );
          if (answer.status === 202) return;
          if (poll.current) clearInterval(poll.current);
          poll.current = null;
          if (answer.status === 200) onClaimed(answer.body);
          else {
            setWaiting(null);
            setPicked(null);
            setError(answer.body.error ?? "认领没有成功");
          }
        } catch {
          /* A dropped poll is retried on the next tick. */
        }
      }, 2000);
    } catch (reason) {
      setPicked(null);
      setError(reason instanceof Error ? reason.message : "认领席位失败");
    }
  }

  return (
    <Modal title="继续上次的对局" className="seat-claim" onClose={onClose}>
      {waiting ? (
        <div className="seat-claim-body" role="status">
          <p>
            正在请 <b>{waiting.approvers.join("、")}</b> 确认：由你接管「
            {waiting.seat}」的席位。
          </p>
          <p className="seat-claim-note">
            对方同意后会自动进入对局。还剩{" "}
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
            房里有其他玩家在线时，需要他们同意；没人在线时直接接管。接管后，原来的浏览器不能再进入这个席位。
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
