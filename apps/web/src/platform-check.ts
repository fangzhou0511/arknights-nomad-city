import {
  CheckError,
  checkBuild,
  checkModules,
  checkRoom,
  type PlatformBuild,
  type PlatformReply,
} from "../../../packages/shared/platform.ts";
import { FAN_CARDS, fanSelection } from "../../../packages/shared/fan-cards.ts";
import { fetchPacks, missingPacks } from "./card-packs.ts";
import { availableForRoom, installed } from "./diy.ts";
import { online, gameFetch, prefix, setPlatformUrl } from "./transport.ts";

export type ClientSettings = {
  build: PlatformBuild;
  origin: string;
  prefix: string;
};
export async function clientSettings(
  signal?: AbortSignal,
): Promise<ClientSettings> {
  const res = await fetch("/api/client", { cache: "no-store", signal });
  if (!res.ok) throw new CheckError(0, "请通过电脑客户端启动游戏。");
  return res.json();
}

let local: PlatformBuild | undefined;
const required = new Map<string, string[]>();
export function roomInventory(id: string) {
  if (!online) return availableForRoom();
  const have = installed();
  return (required.get(id) ?? []).filter((key) => have.includes(key));
}

async function profile(room: string, signal?: AbortSignal) {
  const res = await gameFetch(
    "/api/platform" + (room ? "/rooms/" + room : ""),
    { cache: "no-store", signal: signal ?? AbortSignal.timeout(12000) },
  );
  const reply = await res.json().catch(() => null);
  if (!res.ok || !reply)
    throw new CheckError(
      room && res.status === 404 ? 3 : 0,
      reply?.error || "未能获取平台信息，请重试。",
    );
  return reply as PlatformReply;
}

export async function verifyRoom(id: string, signal?: AbortSignal) {
  if (!online) return;
  if (!local || !/^[A-Z0-9]{6}$/.test(id))
    throw new CheckError(0, "请返回入口重新校验。");
  const reply = await profile(id, signal);
  checkBuild(local, reply.build);
  const ids = checkRoom(local, id, reply.room);
  required.set(
    id,
    await checkModules(ids, {
      installed: installed(),
      label: (id) => FAN_CARDS.find((v) => v.id === id)?.name ?? id,
      load: (ids) => fetchPacks(missingPacks(ids), signal),
      select: fanSelection,
    }),
  );
}

export async function checkConnection(
  settings: ClientSettings,
  room: string,
  signal: AbortSignal,
  onProgress: (step: number) => void,
) {
  const build = settings.build;
  if (
    !settings.origin ||
    settings.prefix !== prefix ||
    build.version !== import.meta.env.VITE_APP_VERSION
  )
    throw new CheckError(0, "平台地址或客户端版本已变化，请返回入口。");
  if (!build.resources)
    throw new CheckError(2, "本机资源不完整，请重新解压运行包并重启。");
  const remote = await profile("", signal);
  checkBuild(build, remote.build);
  signal.throwIfAborted();
  setPlatformUrl(settings.origin);
  local = build;
  onProgress(3);
  if (room) await verifyRoom(room, signal);
}
