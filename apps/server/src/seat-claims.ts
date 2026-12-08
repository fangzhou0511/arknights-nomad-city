import { randomBytes } from "node:crypto";
import { RuleError } from "../../../packages/rules/src/engine.ts";
import { digest } from "./matchmaking.ts";
import { SecurityRejection } from "./security.ts";
import type { Room, RoomStore } from "./store.ts";

/**
 * A request to take over an offline seat of a game in progress, from a new
 * browser or device, under the same rules as matchmaking: the browser makes
 * its own credential and sends it in a header, SQLite keeps only its digest,
 * and an approved claim makes that digest the seat's credential. Nothing
 * secret is ever stored or handed back, a pending request survives a restart,
 * and the old credential stops working the moment the seat changes hands.
 */
export type Claim = {
  key: string;
  /** Public id shown to the players asked to approve. */
  id: string;
  roomId: string;
  seatId: string;
  seatName: string;
  claimant: string;
  state: "pending" | "approved" | "denied" | "cancelled" | "expired";
  since: number;
  expires: number;
  touched: number;
};
export type ClaimStatus =
  | { state: "pending"; approvers: string[]; expiresAt: number }
  | { state: "approved"; roomId: string; playerId: string }
  | { state: "denied" | "cancelled" | "expired" };

type Options = {
  online: (room: string, player: string) => boolean;
  /** Room changed hands inside a transaction; broadcast after commit. */
  changed: (room: string) => void;
  /** A pending request opened or closed; tell the room after commit. */
  opened: (claim: Claim) => void;
  closed: (claim: Claim) => void;
  maxPending: number;
  now?: () => number;
};
export const CLAIM_TTL = 120_000;
/** How long an answered request stays readable for the claimant. */
const ANSWER_TTL = 600_000;

export class SeatClaims {
  private store: RoomStore;
  private options: Options;
  private now: () => number;
  private after: (() => void)[] = [];
  constructor(store: RoomStore, options: Options) {
    this.store = store;
    this.options = options;
    this.now = options.now ?? Date.now;
  }
  private get(key: string): Claim | null {
    const row = this.store.db
      .prepare("SELECT body FROM seat_claims WHERE token_hash=?")
      .get(key) as { body: string } | undefined;
    return row ? JSON.parse(row.body) : null;
  }
  private byId(id: string): Claim | null {
    const row = this.store.db
      .prepare(
        "SELECT body FROM seat_claims WHERE status='pending' AND json_extract(body,'$.id')=?",
      )
      .get(id) as { body: string } | undefined;
    return row ? JSON.parse(row.body) : null;
  }
  private save(c: Claim) {
    c.touched = this.now();
    this.store.db
      .prepare(
        "INSERT INTO seat_claims VALUES(?,?,?,?,?) ON CONFLICT(token_hash) DO UPDATE SET body=excluded.body,updated_at=excluded.updated_at,status=excluded.status",
      )
      .run(c.key, c.roomId, JSON.stringify(c), c.touched, c.state);
  }
  private pending(roomId?: string): Claim[] {
    return (
      (roomId
        ? this.store.db
            .prepare(
              "SELECT body FROM seat_claims WHERE status='pending' AND room_id=?",
            )
            .all(roomId)
        : this.store.db
            .prepare("SELECT body FROM seat_claims WHERE status='pending'")
            .all()) as { body: string }[]
    ).map((r) => JSON.parse(r.body));
  }
  /** Runs work in one transaction, then sends what it queued. */
  private mutate<T>(work: () => T): T {
    this.after = [];
    const result = this.store.atomic(() => {
      this.expire();
      return work();
    });
    const queued = this.after;
    this.after = [];
    for (const send of queued) send();
    return result;
  }
  private close(c: Claim, state: Claim["state"]) {
    c.state = state;
    this.save(c);
    this.after.push(() => this.options.closed(c));
  }
  private expire() {
    const now = this.now();
    for (const c of this.pending())
      if (c.expires <= now) this.close(c, "expired");
    this.store.db
      .prepare(
        "DELETE FROM seat_claims WHERE status!='pending' AND updated_at<?",
      )
      .run(now - ANSWER_TTL);
  }
  private approvers(room: Room, seatId: string) {
    return room.seats.filter(
      (s) => !s.bot && s.id !== seatId && this.options.online(room.id, s.id),
    );
  }
  private handOver(room: Room, c: Claim) {
    const seat = room.seats.find((s) => s.id === c.seatId)!;
    const previous = this.store.db
      .prepare(
        "SELECT body FROM seat_claims WHERE room_id=? AND status='approved'",
      )
      .all(room.id) as { body: string }[];
    for (const row of previous) {
      const old = JSON.parse(row.body) as Claim;
      if (old.seatId === c.seatId && old.key !== c.key)
        this.close(old, "expired");
    }
    seat.tokenHash = c.key;
    room.revision++;
    room.updatedAt = new Date(this.now()).toISOString();
    this.store.save(room);
    c.state = "approved";
    this.save(c);
    this.after.push(() => this.options.changed(room.id));
  }
  private status(c: Claim): ClaimStatus {
    if (c.state === "pending") {
      const room = this.store.get(c.roomId);
      return {
        state: "pending",
        approvers: room
          ? this.approvers(room, c.seatId).map((s) => s.name)
          : [],
        expiresAt: c.expires,
      };
    }
    if (c.state === "approved") {
      const seat = this.store
        .get(c.roomId)
        ?.seats.find((s) => s.id === c.seatId);
      // A stored answer is not a permanent credential: another handover may
      // have revoked it, including one performed by an older server version.
      if (!seat || seat.bot || seat.tokenHash !== c.key) {
        this.close(c, "expired");
        return { state: "expired" };
      }
      return { state: "approved", roomId: c.roomId, playerId: c.seatId };
    }
    return { state: c.state };
  }
  /**
   * Asks for a seat. Sent again with the same credential, it reports how the
   * request stands instead of opening another.
   */
  request(token: string, roomId: string, seatId: unknown, claimant: string) {
    const key = digest(token);
    return this.mutate((): ClaimStatus => {
      const known = this.get(key);
      if (known) {
        if (known.roomId !== roomId || known.seatId !== seatId)
          throw new RuleError("这个认领凭证已用于其他席位，请重新认领");
        if (known.state !== "pending" && known.state !== "approved")
          throw new SecurityRejection(409, "这次认领已结束，请重新认领");
        return this.status(known);
      }
      const room = this.store.get(roomId);
      if (!room) throw new SecurityRejection(404, "房间不存在");
      if (!room.game)
        throw new SecurityRejection(409, "对局还没开始，请直接加入房间");
      const seat = room.seats.find((s) => !s.bot && s.id === seatId);
      if (!seat) throw new SecurityRejection(404, "席位不存在");
      if (this.options.online(room.id, seat.id))
        throw new SecurityRejection(409, "这个席位正在线上，无法认领");
      if (room.seats.some((s) => s.tokenHash === key))
        throw new SecurityRejection(409, "这个认领凭证已在使用，请重新认领");
      const claim: Claim = {
        key,
        id: randomBytes(16).toString("hex"),
        roomId,
        seatId: seat.id,
        seatName: seat.name,
        claimant,
        state: "pending",
        since: this.now(),
        expires: this.now() + CLAIM_TTL,
        touched: this.now(),
      };
      // Knowing a room code is not proof of ownership, even with no friends
      // available to approve a replacement credential.
      if (room.seats.filter((s) => !s.bot).length === 1) {
        throw new SecurityRejection(
          403,
          "单人对人机对局需要原席位凭证，请从原浏览器的“我的对局”继续",
        );
      }
      if (!this.approvers(room, seat.id).length)
        throw new SecurityRejection(
          409,
          "需要房内其他玩家在线确认，请等他们上线后再认领",
        );
      if (this.pending().length >= this.options.maxPending)
        throw new SecurityRejection(503, "认领请求较多，请稍后重试");
      // One open request per seat: a newer one replaces the older.
      for (const other of this.pending(room.id))
        if (other.seatId === seat.id) this.close(other, "cancelled");
      this.save(claim);
      this.after.push(() => this.options.opened(claim));
      return this.status(claim);
    });
  }
  poll(token: string, roomId: string): ClaimStatus {
    return this.mutate(() => {
      const c = this.get(digest(token));
      if (!c || c.roomId !== roomId) return { state: "expired" };
      return this.status(c);
    });
  }
  cancel(token: string, roomId: string): ClaimStatus {
    return this.mutate(() => {
      const c = this.get(digest(token));
      if (!c || c.roomId !== roomId) return { state: "cancelled" };
      if (c.state === "pending") this.close(c, "cancelled");
      return this.status(c);
    });
  }
  /** An online player of the room answers a request by its public id. */
  decide(roomId: string, playerId: string, id: unknown, approve: boolean) {
    return this.mutate(() => {
      const c = typeof id === "string" ? this.byId(id) : null;
      if (!c || c.roomId !== roomId || c.seatId === playerId) return false;
      const room = this.store.get(roomId);
      const seat = room?.seats.find((s) => !s.bot && s.id === c.seatId);
      if (
        approve &&
        room &&
        seat &&
        room.seats.some((s) => s.id === playerId && !s.bot) &&
        !this.options.online(roomId, seat.id)
      ) {
        this.handOver(room, c);
        this.after.push(() => this.options.closed(c));
      } else this.close(c, "denied");
      return true;
    });
  }
  /** Requests a player who just came online should be asked about. */
  open(roomId: string, playerId: string): Claim[] {
    return this.mutate(() =>
      this.pending(roomId).filter((c) => c.seatId !== playerId),
    );
  }
}
