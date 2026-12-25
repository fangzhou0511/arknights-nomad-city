import { DatabaseSync, backup } from "node:sqlite";
import { mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { GameState } from "../../../packages/rules/src/types.ts";
import type { Scenario } from "../../../packages/rules/src/scenario.ts";
import type { HistoryRow } from "./history.ts";
import { PackShelf } from "./packs.ts";
import { chosenScenario } from "../../../packages/shared/fan-cards.ts";
import type {
  BotMemory,
  BotProfile,
} from "../../../packages/rules/src/bot-personas.ts";
import {
  capacity,
  modeFor,
  type PlayerCount,
  type PublicRoom,
} from "../../../packages/shared/lobby.ts";
export type Seat = {
  id: string;
  name: string;
  tokenHash: string;
  ready: boolean;
  bot?: true;
  /** Host's choice for a bot seat; missing in older rooms means the standard bot. */
  botProfile?: BotProfile;
  /** Private plan state of a bot seat; never sent to clients. */
  botMemory?: BotMemory;
};
export type Room = {
  id: string;
  hostId: string;
  expansion: boolean;
  oripathy?: boolean;
  expert?: boolean;
  /** Trial rulings for three Oripathy roles (see pendingRulings in the rules). */
  pendingRulings?: boolean;
  /** Fan-made cards the host chose; see packages/shared/fan-cards.ts. */
  fanCards?: string[];
  /** What this table plays differently from the printed rules. */
  scenario?: Pick<Scenario, "name" | "rules">;
  /** Missing fields in existing invitation rooms remain private/unrestricted. */
  isPublic?: boolean;
  targetPlayers?: PlayerCount;
  revision: number;
  seats: Seat[];
  game: GameState | null;
  /** Ended by the host before it finished: still readable, and a save brings it back. */
  ended?: { at: string; by: string } | null;
  /** A host request that the other players at the table must agree to. */
  vote?: TableVote | null;
  /** Why the last request did not go through, for the host. */
  voteResult?: { id: string; text: string } | null;
  createdAt: string;
  updatedAt: string;
};
/** Ending the game or loading a save, waiting for the other players online. */
export type TableVote = {
  id: string;
  kind: "end" | "load";
  saveId?: string;
  /** What is being asked, for the prompt: "结束本局" or the save's label. */
  label: string;
  by: string;
  voters: string[];
  approved: string[];
  expires: number;
};
/** A save slot as the save screen lists it. */
export type SaveSummary = {
  id: string;
  round: number;
  phase: string;
  createdAt: string;
  by: string;
  bySeat: string;
  scores: { name: string; score: number }[];
};
/** The full slot: the game at that moment and each seat's own memory. */
export type SaveSlot = SaveSummary & {
  game: GameState;
  seats: Record<string, Record<string, unknown>>;
};
export const MAX_SAVES = 12;
export class RoomStore {
  db: DatabaseSync;
  packs: PackShelf;
  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db
      .exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
 CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY, revision INTEGER NOT NULL, body TEXT NOT NULL, updated_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS feedback(id TEXT PRIMARY KEY, kind TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
 CREATE TABLE IF NOT EXISTS commands(room_id TEXT NOT NULL REFERENCES rooms(id), player_id TEXT NOT NULL, command_id TEXT NOT NULL, response TEXT NOT NULL, PRIMARY KEY(room_id,player_id,command_id));
 CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL); INSERT OR IGNORE INTO metadata VALUES('schema','1');
 CREATE TABLE IF NOT EXISTS public_rooms(id TEXT PRIMARY KEY REFERENCES rooms(id),body TEXT NOT NULL,created_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS match_tickets(token_hash TEXT PRIMARY KEY,body TEXT NOT NULL,updated_at INTEGER NOT NULL,status TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS match_tickets_updated ON match_tickets(status,updated_at);
 CREATE TABLE IF NOT EXISTS room_saves(id TEXT PRIMARY KEY,room_id TEXT NOT NULL REFERENCES rooms(id),created_at TEXT NOT NULL,summary TEXT NOT NULL,body TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS room_saves_room ON room_saves(room_id,created_at);
 CREATE TABLE IF NOT EXISTS seat_claims(token_hash TEXT PRIMARY KEY,room_id TEXT NOT NULL,body TEXT NOT NULL,updated_at INTEGER NOT NULL,status TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS seat_claims_room ON seat_claims(status,room_id);
 CREATE TABLE IF NOT EXISTS room_history(room_id TEXT NOT NULL REFERENCES rooms(id),seq INTEGER NOT NULL,kind TEXT NOT NULL,log_length INTEGER NOT NULL,body TEXT NOT NULL,PRIMARY KEY(room_id,seq));`);
    this.packs = new PackShelf(this.db);
  }
  get(id: string): Room | null {
    const row = this.db.prepare("SELECT body FROM rooms WHERE id=?").get(id) as
      { body: string } | undefined;
    if (!row) return null;
    const room = JSON.parse(row.body) as Room;
    this.packs.ready(room.fanCards);
    return room;
  }
  replay(roomId: string, playerId: string, commandId: string) {
    const row = this.db
      .prepare(
        "SELECT response FROM commands WHERE room_id=? AND player_id=? AND command_id=?",
      )
      .get(roomId, playerId, commandId) as { response: string } | undefined;
    return row ? JSON.parse(row.response) : null;
  }
  save(
    room: Room,
    command?: { playerId: string; id: string; response: unknown },
  ) {
    this.atomic(() => {
      this.db
        .prepare(
          "INSERT INTO rooms VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,body=excluded.body,updated_at=excluded.updated_at",
        )
        .run(room.id, room.revision, JSON.stringify(room), room.updatedAt);
      if (command)
        this.db
          .prepare("INSERT INTO commands VALUES(?,?,?,?)")
          .run(
            room.id,
            command.playerId,
            command.id,
            JSON.stringify(command.response),
          );
      if (room.isPublic && !room.game && room.seats.length) {
        const script =
          chosenScenario(room.fanCards)?.name ?? room.scenario?.name;
        const summary: PublicRoom & { hostId: string } = {
          id: room.id,
          hostId: room.hostId,
          hostName:
            room.seats.find((v) => v.id === room.hostId)?.name ?? "企业家",
          seated: room.seats.length,
          ready: room.seats.filter((v) => v.ready).length,
          targetPlayers: room.targetPlayers ?? null,
          capacity: capacity(room),
          ...(room.fanCards?.length ? { modded: true } : {}),
          ...(script ? { scenario: script } : {}),
          mode: modeFor(room),
          createdAt: room.createdAt,
        };
        this.db
          .prepare(
            "INSERT INTO public_rooms VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body",
          )
          .run(room.id, JSON.stringify(summary), room.createdAt);
      } else
        this.db.prepare("DELETE FROM public_rooms WHERE id=?").run(room.id);
    });
  }
  /** Append to how the room's game came to be; see history.ts. */
  record(roomId: string, rows: Omit<HistoryRow, "seq">[]) {
    if (!rows.length) return;
    this.atomic(() => {
      const last = this.db
        .prepare("SELECT MAX(seq) AS seq FROM room_history WHERE room_id=?")
        .get(roomId) as { seq: number | null };
      let seq = Number(last.seq ?? 0);
      const insert = this.db.prepare(
        "INSERT INTO room_history VALUES(?,?,?,?,?)",
      );
      for (const row of rows)
        insert.run(roomId, ++seq, row.kind, row.logLength, row.body);
    });
  }
  history(roomId: string): HistoryRow[] {
    return (
      this.db
        .prepare(
          "SELECT seq,kind,log_length AS logLength,body FROM room_history WHERE room_id=? ORDER BY seq",
        )
        .all(roomId) as HistoryRow[]
    ).map((r) => ({
      ...r,
      seq: Number(r.seq),
      logLength: Number(r.logLength),
    }));
  }
  /** Save slots of a room, newest first. */
  saves(roomId: string): SaveSummary[] {
    return (
      this.db
        .prepare(
          "SELECT summary FROM room_saves WHERE room_id=? ORDER BY created_at DESC,id",
        )
        .all(roomId) as { summary: string }[]
    ).map((r) => JSON.parse(r.summary));
  }
  countSaves(roomId: string): number {
    return Number(
      (
        this.db
          .prepare("SELECT COUNT(*) AS n FROM room_saves WHERE room_id=?")
          .get(roomId) as { n: number }
      ).n,
    );
  }
  getSave(roomId: string, id: string): SaveSlot | null {
    const row = this.db
      .prepare("SELECT body FROM room_saves WHERE room_id=? AND id=?")
      .get(roomId, id) as { body: string } | undefined;
    return row ? JSON.parse(row.body) : null;
  }
  addSave(roomId: string, slot: SaveSlot) {
    const { game: _, seats: __, ...summary } = slot;
    this.db
      .prepare("INSERT INTO room_saves VALUES(?,?,?,?,?)")
      .run(
        slot.id,
        roomId,
        slot.createdAt,
        JSON.stringify(summary),
        JSON.stringify(slot),
      );
  }
  deleteSave(roomId: string, id: string): boolean {
    return (
      this.db
        .prepare("DELETE FROM room_saves WHERE room_id=? AND id=?")
        .run(roomId, id).changes > 0
    );
  }
  atomic<T>(work: () => T): T {
    const nested = this.db.isTransaction;
    if (!nested) this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      if (!nested) this.db.exec("COMMIT");
      return result;
    } catch (error) {
      if (!nested) this.db.exec("ROLLBACK");
      throw error;
    }
  }
  openRooms(): (PublicRoom & { hostId: string })[] {
    return (
      this.db
        .prepare(
          "SELECT body FROM public_rooms ORDER BY created_at,id LIMIT 1000",
        )
        .all() as { body: string }[]
    ).map((v) => JSON.parse(v.body));
  }
  count(): number {
    return Number(
      (
        this.db.prepare("SELECT count(*) AS total FROM rooms").get() as {
          total: number;
        }
      ).total,
    );
  }
  countCommands(roomId: string): number {
    return Number(
      (
        this.db
          .prepare("SELECT COUNT(*) AS n FROM commands WHERE room_id=?")
          .get(roomId) as { n: number }
      ).n,
    );
  }
  async backup(
    directory: string,
    options: { automatic?: boolean; keep?: number } = {},
  ) {
    const keep = options.keep ?? 7;
    if (!Number.isSafeInteger(keep) || keep < 1)
      throw new Error("Invalid backup retention");
    mkdirSync(directory, { recursive: true });
    const stamp = new Date().toISOString().replaceAll(":", "-");
    const path = resolve(
      directory,
      (options.automatic ? "auto-" : "") + "nomad-city-" + stamp + ".sqlite",
    );
    await backup(this.db, path);
    if (options.automatic) {
      const root = resolve(directory);
      const automatic = readdirSync(root, { withFileTypes: true })
        .filter(
          (entry) =>
            entry.isFile() &&
            /^auto-nomad-city-\d{4}-\d{2}-\d{2}T[\d.-]+Z\.sqlite$/.test(
              entry.name,
            ),
        )
        .map((entry) => entry.name)
        .sort();
      for (const name of automatic.slice(
        0,
        Math.max(0, automatic.length - keep),
      )) {
        const target = resolve(root, name);
        if (dirname(target) !== root)
          throw new Error("Backup path escaped directory");
        unlinkSync(target);
      }
    }
    return path;
  }
  close() {
    this.db.close();
  }
}
