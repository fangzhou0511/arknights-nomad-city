import type { DatabaseSync } from "node:sqlite";
import { PackError } from "../../../packages/rules/src/mods/formula.ts";
import {
  LIMITS,
  packHash,
  readPack,
  type CardPack,
} from "../../../packages/rules/src/mods/pack.ts";
import {
  loadedPack,
  packOf,
  packsOf,
  registerServerPack,
  releaseServerPacks,
} from "../../../packages/rules/src/mods/register.ts";
import { RuleError } from "../../../packages/rules/src/engine.ts";
import {
  FAN_CARDS,
  syncPackCards,
} from "../../../packages/shared/fan-cards.ts";

/** Packs kept before unused ones make room for new ones. */
const SHELF = 200;
const DAY = 24 * 60 * 60 * 1000;
export const PACK_BYTES = LIMITS.bytes;
/** `/assets/fan/mod-<hash>-<picture>.webp`, whatever the picture really is. */
export const PACK_PICTURE =
  /^\/assets\/fan\/mod-([0-9a-f]{16})-([A-Za-z0-9_-]{1,40})\.webp$/;

/**
 * Card packs, kept with the rooms that use them. A pack is known by its
 * contents, so a room, its saves and its history always find the same cards
 * again, also after a restart and in a backup.
 */
export class PackShelf {
  private db: DatabaseSync;
  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec(
      "CREATE TABLE IF NOT EXISTS packs(hash TEXT PRIMARY KEY,body TEXT NOT NULL,created_at INTEGER NOT NULL)",
    );
  }
  /** Checks an uploaded pack and puts its cards into the tables. */
  add(text: string): { hash: string; pack: CardPack } {
    let pack: CardPack;
    try {
      pack = readPack(text);
    } catch (error) {
      if (error instanceof PackError) throw new RuleError(error.message);
      throw new RuleError("卡包文件读不出来");
    }
    const hash = packHash(pack);
    if (!this.has(hash)) {
      this.tidy();
      this.db
        .prepare("INSERT OR IGNORE INTO packs VALUES(?,?,?)")
        .run(hash, JSON.stringify(pack), Date.now());
    }
    registerServerPack(hash, pack);
    syncPackCards();
    return { hash, pack };
  }
  /** Reserve existing packs while their missing companions are being uploaded. */
  missing(hashes: string[]) {
    const touch = this.db.prepare(
      "UPDATE packs SET created_at=? WHERE hash=? AND created_at<?",
    );
    const now = Date.now();
    return hashes.filter((hash) => {
      if (!this.has(hash)) return true;
      touch.run(now, hash, now - DAY / 2);
      return false;
    });
  }
  has(hash: string) {
    return !!this.db.prepare("SELECT 1 FROM packs WHERE hash=?").get(hash);
  }
  body(hash: string): string | undefined {
    const row = this.db
      .prepare("SELECT body FROM packs WHERE hash=?")
      .get(hash) as { body: string } | undefined;
    return row?.body;
  }
  /** Makes sure the cards a room uses can be played here. */
  ready(ids: readonly string[] | undefined) {
    if (!ids?.some(packOf)) return;
    let fresh = false;
    for (const hash of packsOf(ids)) {
      if (loadedPack(hash)) continue;
      const body = this.body(hash);
      if (!body) continue;
      registerServerPack(hash, JSON.parse(body) as CardPack);
      fresh = true;
    }
    if (fresh) syncPackCards();
  }
  picture(hash: string, key: string) {
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(key)) return;
    const row = this.db
      .prepare("SELECT json_extract(body, ?) AS data FROM packs WHERE hash=?")
      .get("$.images." + key, hash) as { data: string | null } | undefined;
    const data = row?.data;
    const found = /^data:(image\/(?:webp|png|jpeg));base64,(.+)$/.exec(
      data ?? "",
    );
    return found
      ? { type: found[1], body: Buffer.from(found[2], "base64") }
      : undefined;
  }
  /** Drops packs no room uses once the shelf is full. */
  private tidy() {
    const { n } = this.db.prepare("SELECT COUNT(*) AS n FROM packs").get() as {
      n: number;
    };
    if (n < SHELF) return;
    const removed = this.db
      .prepare(
        `DELETE FROM packs WHERE created_at<? AND NOT EXISTS
         (SELECT 1 FROM rooms WHERE instr(rooms.body,'"mod-'||packs.hash||'-')>0) RETURNING hash`,
      )
      .all(Date.now() - DAY) as { hash: string }[];
    if (removed.length) {
      const expired = new Set(removed.map((row) => row.hash));
      for (let i = FAN_CARDS.length - 1; i >= 0; i--)
        if (expired.has(packOf(FAN_CARDS[i].id) ?? "")) FAN_CARDS.splice(i, 1);
      releaseServerPacks(expired);
    }
    const left = this.db.prepare("SELECT COUNT(*) AS n FROM packs").get() as {
      n: number;
    };
    if (left.n >= SHELF * 2)
      throw new RuleError("服务器上的卡包太多，请稍后再试");
  }
}
