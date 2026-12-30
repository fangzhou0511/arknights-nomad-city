import { unzipSync } from "fflate";

// See Migration.cs and RoomBackup in Saves.cs. Keep the iPad memory ceiling
// lower than the Windows one. No extraction to paths and no SQLite execution.
const limit = 30_000_000;
const sections: Record<string, string> = {
  rooms: "对局",
  player: "玩家与身份",
  creator: "工坊",
  mods: "模组与战役",
  settings: "偏好",
  memos: "备注",
  startup: "启动设置",
  favorites: "收藏主机",
  pin: "置顶",
  assist: "辅助",
};
const decoder = new TextDecoder("utf-8", { fatal: true });
function check(valid: unknown): asserts valid {
  if (!valid) throw Error("电脑换机包损坏、超限或版本不兼容");
}
function unpack(data: Uint8Array, names: Set<string>) {
  const lengths = new Map<string, number>();
  let total = 0;
  check(
    data.length >= 22 &&
      data.length <= limit &&
      data[0] === 80 &&
      data[1] === 75,
  );
  const files = unzipSync(data, {
    filter({ name, size, originalSize, compression }) {
      check(names.has(name) && !lengths.has(name));
      check(compression === 8 || (compression === 0 && size === originalSize));
      total += originalSize;
      check(total <= limit && size <= data.byteLength);
      lengths.set(name, originalSize);
      return true;
    },
  });
  for (const [name, length] of lengths) check(files[name]?.length === length);
  return files;
}
async function digest(bytes: Uint8Array) {
  return new Uint8Array(
    await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)),
  );
}
async function verifyRooms(bytes: Uint8Array) {
  const files = unpack(
    bytes,
    new Set(["nomad-city.sqlite", "sha256.txt", "description-v1.txt"]),
  );
  const db = files["nomad-city.sqlite"];
  check(
    db?.length >= 512 &&
      decoder.decode(db.subarray(0, 16)) === "SQLite format 3\0",
  );
  const hex = Array.from(await digest(db), (n) =>
    n.toString(16).padStart(2, "0"),
  )
    .join("")
    .toUpperCase();
  check(decoder.decode(files["sha256.txt"]) === hex);
}
export async function previewDesktop(file: Blob) {
  check(file.size <= limit);
  const keys = Object.keys(sections);
  const names = new Set([
    "format",
    "version",
    ...keys,
    ...keys.map((k) => k + ".sha256"),
  ]);
  const files = unpack(new Uint8Array(await file.arrayBuffer()), names);
  check(decoder.decode(files.format) === "nomad-desktop-move/1");
  const version = files.version
    ? decoder.decode(files.version)
    : "旧版未标注版本";
  check(
    version.length &&
      !/[\p{Cc}\p{Cf}]/u.test(version) &&
      (files.version?.length ?? 0) <= 180,
  );
  const labels: string[] = [];
  for (const key of keys) {
    const bytes = files[key],
      sum = files[key + ".sha256"];
    if (!bytes && !sum) continue;
    check(
      bytes &&
        sum?.length === 44 &&
        (bytes.length || ["favorites", "pin"].includes(key)),
    );
    check(
      btoa(String.fromCharCode(...(await digest(bytes)))) ===
        decoder.decode(sum),
    );
    if (key === "rooms") await verifyRooms(bytes);
    else if (["player", "creator", "mods", "settings"].includes(key)) {
      const profile = JSON.parse(decoder.decode(bytes));
      check(Array.isArray(profile?.local));
    }
    labels.push(sections[key]);
  }
  check(labels.length);
  return { version, labels };
}
