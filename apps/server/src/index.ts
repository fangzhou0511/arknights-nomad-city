import { dirname, join, resolve } from "node:path";
import { createGameServer } from "./server.ts";
import { platformBuild } from "./platform-build.ts";
import { desktopClient } from "./desktop.ts";
const port = Number(process.env.PORT ?? 3000);
function integer(name: string, fallback: number) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < 1)
    throw new Error("Invalid environment setting: " + name);
  return value;
}
const database =
  process.env.DATABASE_PATH ?? resolve(".data/state/nomad-city.sqlite");
const platform = platformBuild(resolve("apps/web/dist"));
const desktop =
  process.env.NOMAD_DESKTOP === "1" && process.env.HOST === "127.0.0.1"
    ? desktopClient(process.env.NOMAD_PLATFORM_URL, platform)
    : undefined;
const app = createGameServer({
  platform,
  desktop,
  resourcePackCheck: !desktop || !platform.resources,
  database,
  backupDirectory: process.env.BACKUP_DIR ?? resolve("backups"),
  allowedOrigins: process.env.ALLOWED_ORIGINS?.split(",").filter(Boolean),
  trustProxy: process.env.TRUST_PROXY === "true",
  botWorkers: integer("BOT_WORKERS", 1),
  securityLimits: {
    maxRooms: integer("MAX_ROOMS", 1000),
    maxConnections: integer("MAX_WS_CONNECTIONS", 128),
    maxPerIp: integer("MAX_WS_PER_IP", 16),
    maxRoomCommands: integer("MAX_ROOM_COMMANDS", 10000),
    maxMatching: integer("MAX_MATCHING", 1000),
    matchingPerIp: integer("MAX_MATCHING_PER_IP", 4),
  },
  backupRetention: integer("AUTO_BACKUPS_KEEP", 7),
  // Only the start scripts for one's own computer set this.
  aiDesk:
    process.env.AI_DESK === "1"
      ? join(dirname(resolve(database)), "ai-cards")
      : undefined,
});
app.http.listen(port, process.env.HOST ?? "0.0.0.0", () =>
  console.info(
    `游城拓荒：http://localhost:${port} · ${process.env.HOST ?? "0.0.0.0"} · 自动保存已启用`,
  ),
);
let closing = false;
async function stop() {
  if (closing) return;
  closing = true;
  await app.close();
}
process.on("SIGINT", () => {
  void stop();
});
process.on("SIGTERM", () => {
  void stop();
});
