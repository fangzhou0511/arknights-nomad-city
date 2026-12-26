import { afterEach, describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { WebSocket } from "ws";
import { platformOrigin, desktopClient } from "../apps/server/src/desktop.ts";
import { resourceIdentity } from "../apps/server/src/platform-build.ts";
import {
  createGameServer,
  type ServerOptions,
} from "../apps/server/src/server.ts";
import {
  checkBuild,
  checkFiles,
  checkModules,
  checkRoom,
  type PlatformBuild,
} from "../packages/shared/platform.ts";
import { RULES_VERSION } from "../packages/rules/src/data.ts";
import { ORIPATHY_RULES_VERSION } from "../packages/rules/src/oripathy-data.ts";
import { FAN_CARDS } from "../packages/shared/fan-cards.ts";
import { RoomClient } from "./fixtures/room-client.ts";
const build: PlatformBuild = {
  protocol: 1,
  stateSync: 1,
  version: "0.36.0",
  rules: {
    founders: RULES_VERSION,
    oripathy: ORIPATHY_RULES_VERSION,
    digest: "a".repeat(64),
  },
  resources: { archive: "b".repeat(64), files: 1, digest: "c".repeat(64) },
  fingerprint: "d".repeat(64),
};
const running: ReturnType<typeof createGameServer>[] = [];
afterEach(async () => {
  for (const app of running.splice(0).reverse()) await app.close();
});
async function listen(options: ServerOptions = {}) {
  const app = createGameServer({
    database: ":memory:",
    platform: build,
    ...options,
  });
  running.push(app);
  await new Promise<void>((done) => app.http.listen(0, "127.0.0.1", done));
  return "http://127.0.0.1:" + (app.http.address() as { port: number }).port;
}
const post = (url: string, obj: unknown) =>
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(obj),
  });

describe("电脑与安卓共用的联机校验", () => {
  it("WebView 逐个校验同一份目录，拒绝残缺或被替换的内容", async () => {
    const digest = (text: string) =>
      createHash("sha256").update(text).digest("hex");
    const files: [string, string][] = [["audio/music.json", digest("[]\n")]];
    const local = {
      ...build,
      resources: { ...build.resources!, digest: digest(JSON.stringify(files)) },
    };
    const read = async () => new TextEncoder().encode("[]\r\n");
    await checkFiles(local, files, read);
    await expect(checkFiles(local, [], read)).rejects.toThrow(/目录/);
    await expect(
      checkFiles(local, files, async () => new Uint8Array()),
    ).rejects.toThrow(/资源缺失/);
  });
  it("仅报告本房间要求的清单，自制卡包检验失败时不继续", async () => {
    const module = "mod-0123456789abcdef-1";
    const ids = ["static", module];
    const hooks = {
      installed: ["other", "static"],
      load: async () => {},
      select: () => ids,
    };
    expect(await checkModules(ids, hooks)).toEqual(["static"]);
    await expect(
      checkModules(ids, { ...hooks, installed: [] }),
    ).rejects.toThrow(/安装static/);
    await expect(
      checkModules(ids, {
        ...hooks,
        load: async () => {
          throw Error("摘要不符");
        },
      }),
    ).rejects.toThrow("摘要不符");
    await expect(
      checkModules(ids, { ...hooks, select: () => ["static"] }),
    ).rejects.toThrow("缺少房间");
  });
  it("版本相同也逐项比对规则、同步协议、ZIP 和文件目录", () => {
    expect(() => checkBuild(build, structuredClone(build))).not.toThrow();
    for (const mismatch of [
      { version: "0.34.0" },
      { protocol: 0 },
      { stateSync: 2 },
      { resources: null },
      { resources: { ...build.resources!, archive: "e".repeat(64) } },
      { resources: { ...build.resources!, digest: "e".repeat(64) } },
      { resources: { ...build.resources!, files: 0 } },
      { rules: { ...build.rules, oripathy: "old" } },
      { rules: { ...build.rules, digest: "1".repeat(64) } },
      { fingerprint: "2".repeat(64) },
    ])
      expect(() => checkBuild(build, { ...build, ...mismatch })).toThrow();
    expect(() =>
      checkBuild({ ...build, resources: null }, { ...build, resources: null }),
    ).toThrow();
    expect(() =>
      checkRoom(build, "ABC123", {
        id: "ABC123",
        oripathy: true,
        rulesVersion: RULES_VERSION,
        fanCards: [],
      }),
    ).toThrow(/规则版本/);
  });
  it("解压后文件丢失或被替换会使校验失败，换行格式不影响内容", () => {
    const root = mkdtempSync(join(tmpdir(), "client-check-"));
    const path = join(root, "audio/music.json");
    const write = (name: string, data: unknown) =>
      writeFileSync(join(root, "resource-packs", name), JSON.stringify(data));
    mkdirSync(join(root, "audio"));
    mkdirSync(join(root, "resource-packs"));
    write("current.json", { version: build.resources!.archive });
    write("contents.json", [
      ["audio/music.json", createHash("sha256").update("[]\n").digest("hex")],
    ]);
    expect(resourceIdentity(root)).toBeNull();
    writeFileSync(path, "[]\r\n");
    expect(resourceIdentity(root)?.files).toBe(1);
    writeFileSync(path, "{}\n");
    expect(resourceIdentity(root)).toBeNull();
  });
  it("只接入启动时选定的平台，不从网页接受转发地址", () => {
    for (const bad of [
      "http://example.org",
      "https://user:password@example.org",
      "https://example.org/path",
      "https://example.org/?next=here",
      "file:///path",
    ])
      expect(() => platformOrigin(bad)).toThrow();
    expect(platformOrigin("https://games.example.org/")).toBe(
      "https://games.example.org",
    );
    expect(platformOrigin("http://127.0.0.1:3037")).toBe(
      "http://127.0.0.1:3037",
    );
  });
  it("校验只给出房间需求，不占座也不暴露存档、昵称或手牌，缺模组拒绝加入", async () => {
    const server = await listen();
    const id = FAN_CARDS.find((c) => !c.pack)!.id;
    const { room } = await (
      await post(server + "/api/rooms", {
        name: "本机",
        fanCards: [id],
        oripathy: true,
      })
    ).json();
    expect(room.fanCards).toContain(id);
    const result = await (
      await fetch(server + "/api/platform/rooms/" + room.id)
    ).json();
    expect(Object.keys(result.room).sort()).toEqual([
      "fanCards",
      "id",
      "oripathy",
      "rulesVersion",
    ]);
    expect(checkRoom(result.build, room.id, result.room)).toEqual([id]);
    const path = server + "/api/rooms/" + room.id;
    expect(
      (await post(path + "/join", { name: "二号", installed: [] })).status,
    ).toBe(400);
    const fresh = await (await fetch(path)).json();
    expect(fresh.seats).toHaveLength(1);
    expect(fresh.revision).toBe(room.revision);
    expect(
      (await post(path + "/join", { name: "二号", installed: [id] })).status,
    ).toBe(201);
    expect((await fetch(server + "/api/platform/rooms/ZZZZZZ")).status).toBe(
      404,
    );
  });
  it("联网后平台更新，旧构建的请求与重连不能继续，网页原有入口保留", async () => {
    const server = await listen();
    const headers = { "X-Nomad-Client": "0".repeat(64) };
    expect((await fetch(server + "/api/lobby", { headers })).status).toBe(409);
    expect((await fetch(server + "/api/lobby")).status).toBe(200);
    const socket = new WebSocket(server.replace("http", "ws") + "/ws", {
      headers,
    });
    socket.on("error", () => {});
    const [, res] = await once(socket, "unexpected-response");
    expect(res.statusCode).toBe(403);
    res.destroy();
    socket.terminate();
    expect((await fetch(server + "/api/client")).status).toBe(404);
  });
  it("两个独立服务联调，电脑进大厅、开房、浏览器入座，断线复连到原席位", async () => {
    const server = await listen();
    const client = desktopClient(server, build);
    const local = await listen({ desktop: client });
    const config = await (await fetch(local + "/api/client")).json();
    const remote = local + config.prefix;
    const profile = await (await fetch(remote + "/api/platform")).json();
    checkBuild(config.build, profile.build);
    expect((await fetch(remote + "/api/ai/cards")).status).toBe(404);
    expect(
      (
        await fetch(remote + "/api/lobby", {
          headers: { origin: "https://example.org" },
        })
      ).status,
    ).toBe(403);
    expect((await fetch(remote + "/api/lobby")).status).toBe(200);
    const host = await (
      await post(remote + "/api/rooms", { name: "电脑房主" })
    ).json();
    const { id } = host.room;
    expect((await fetch(local + "/api/rooms/" + id)).status).toBe(404);
    const a = new RoomClient(remote, id, host.token);
    try {
      await a.until((r) => r.me === host.room.me);
      expect(
        (
          await post(server + "/api/rooms/" + id + "/join", {
            name: "直连玩家",
          })
        ).status,
      ).toBe(201);
      await a.until((r) => r.seats.length === 2);
    } finally {
      a.close();
    }
    const b = new RoomClient(remote, id, host.token);
    try {
      await b.until((r) => r.me === host.room.me && r.seats.length === 2);
    } finally {
      b.close();
    }
  });
});
