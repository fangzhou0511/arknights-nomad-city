import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const [major, minor] = process.versions.node.split(".").map(Number);
if (major !== 24 || minor < 14) {
  console.error(
    "需要 Node.js 24.14 或更新的 24.x：https://nodejs.org/en/download",
  );
  process.exit(1);
}
const base = new URL(
  process.argv.includes("--source") ? "../../" : "./",
  import.meta.url,
);
const root = fileURLToPath(base);
process.chdir(root);
if (
  !existsSync("apps/web/dist/index.html") ||
  !existsSync("node_modules/ws/package.json")
) {
  console.error("请完整解压 Windows 运行包后再启动。");
  process.exit(1);
}
const lan = process.argv.includes("--lan");
const client = process.argv.includes("--client") && !lan;
if (client) process.env.NOMAD_DESKTOP = "1";
process.env.HOST = lan ? "0.0.0.0" : "127.0.0.1";
// Forwarded addresses are trusted only on the local tunnel endpoint.
process.env.TRUST_PROXY = lan || client ? "false" : "true";
process.env.PORT ??= "3000";
if (client && process.argv.includes("--demo")) {
  // A second room service, with its own saves, reachable only on this PC.
  const { createGameServer } = await import(
    new URL("apps/server/src/server.ts", base).href
  );
  const { platformBuild } = await import(
    new URL("apps/server/src/platform-build.ts", base).href
  );
  const demoPort = Number(process.env.PORT) + 1;
  const demo = createGameServer({
    database: ".data/demo/rooms.sqlite",
    backupDirectory: "backups/demo",
    platform: platformBuild("apps/web/dist"),
    resourcePackCheck: false,
    botWorkers: 1,
  });
  await new Promise((ok, fail) =>
    demo.http.once("error", fail).listen(demoPort, "127.0.0.1", ok),
  );
  process.env.NOMAD_PLATFORM_URL = "http://127.0.0.1:" + demoPort;
  console.info("本机联调平台（仅本机可用） " + process.env.NOMAD_PLATFORM_URL);
  const close = () => {
    void demo.close();
  };
  process.once("SIGINT", close);
  process.once("SIGTERM", close);
}
// An AI on this computer may bring cards to the creator; nobody else can.
process.env.AI_DESK ??= "1";
console.info(
  client
    ? `电脑客户端：http://127.0.0.1:${process.env.PORT}/client`
    : lan
      ? `局域网模式：朋友访问 http://本机局域网IP:${process.env.PORT}`
      : `隧道模式：本机访问 http://127.0.0.1:${process.env.PORT}`,
);
console.info(
  `存档位于 ${process.env.DATABASE_PATH ?? ".data/state"}，备份位于 ${process.env.BACKUP_DIR ?? "backups"}。按 Ctrl+C 停止服务。`,
);
await import(new URL("apps/server/src/index.ts", base).href);
