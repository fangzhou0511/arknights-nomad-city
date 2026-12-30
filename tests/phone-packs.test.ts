import { it, expect } from "vitest";
import {
  DatabaseSync,
  roomAdded,
  peek,
} from "../deploy/android/full/host/database.ts";
it("导入后未打开的房间也保护旧卡包，替换后释放旧引用", () => {
  const db = new DatabaseSync();
  const hash = "ab".repeat(8);
  db.exec("BEGIN");
  try {
    db.prepare("INSERT OR IGNORE INTO packs VALUES(?,?,?)").run(hash, "{}", 1);
    const tidy = db.prepare(
      `DELETE FROM packs WHERE created_at<? AND NOT EXISTS (SELECT 1 FROM rooms WHERE instr(rooms.body,'"mod-'||packs.hash||'-')>0) RETURNING hash`,
    );
    const body = JSON.stringify({ fanCards: ["mod-" + hash + "-role"] });
    roomAdded("FIRST1", false, body);
    roomAdded("OTHER2", false, body);
    expect(peek("FIRST1")).toBe(body);
    expect(tidy.all(2)).toEqual([]);
    roomAdded("OTHER2", true, "{}");
    expect(tidy.all(2)).toEqual([]);
    roomAdded("FIRST1", true, "{}");
    expect(tidy.all(2)).toEqual([{ hash }]);
  } finally {
    db.exec("ROLLBACK");
  }
});
