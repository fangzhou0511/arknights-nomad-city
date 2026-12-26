/** Shared by the platform, the PC launcher and the WebView host. */
export const PLATFORM_PROTOCOL = 1;
export type PlatformBuild = {
  protocol: number;
  version: string;
  stateSync: number;
  rules: { founders: string; oripathy: string; digest: string };
  resources: { archive: string; digest: string; files: number } | null;
  fingerprint: string;
};

export type PlatformRoom = {
  id: string;
  oripathy: boolean;
  rulesVersion: string;
  fanCards: string[];
};

export type PlatformReply = { build: PlatformBuild; room?: PlatformRoom };
export const checks = [
  "客户端版本",
  "规则与同步",
  "资源文件",
  "房间模组",
] as const;
export class CheckError extends Error {
  step: number;
  constructor(step: number, message: string) {
    super(message);
    this.step = step;
  }
}

const sha = (v: unknown) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
export function checkBuild(local: PlatformBuild, remote?: PlatformBuild) {
  if (
    local?.protocol !== PLATFORM_PROTOCOL ||
    remote?.protocol !== PLATFORM_PROTOCOL ||
    !local.version ||
    remote.version !== local.version
  )
    throw new CheckError(
      0,
      remote?.version
        ? `本机 v${local.version}，平台 v${remote.version}。请使用与平台一致的版本。`
        : "平台未提供兼容的客户端接口。",
    );
  if (
    remote.stateSync !== local.stateSync ||
    !local.rules ||
    !remote.rules ||
    local.rules.founders !== remote.rules.founders ||
    local.rules.oripathy !== remote.rules.oripathy ||
    !sha(local.rules.digest) ||
    local.rules.digest !== remote.rules.digest
  )
    throw new CheckError(1, "两端规则或同步协议不同，请更新客户端。");
  const a = local.resources,
    b = remote.resources;
  if (
    !a ||
    !b ||
    !sha(a.digest) ||
    !sha(a.archive) ||
    a.files < 1 ||
    a.digest !== b.digest ||
    a.files !== b.files ||
    a.archive !== b.archive
  )
    throw new CheckError(2, "资源缺失或版本不符，请使用完整运行包。");
  if (!sha(local.fingerprint) || local.fingerprint !== remote.fingerprint)
    throw new CheckError(1, "平台构建已变化，请重新检查。");
}

export function checkRoom(
  build: PlatformBuild,
  id: string,
  room?: PlatformRoom,
) {
  if (
    !room ||
    room.id !== id ||
    !Array.isArray(room.fanCards) ||
    room.fanCards.some((v) => typeof v !== "string") ||
    typeof room.oripathy !== "boolean"
  )
    throw new CheckError(3, "房间资料不完整，请核对房间码。");
  if (
    room.rulesVersion !==
    (room.oripathy ? build.rules.oripathy : build.rules.founders)
  )
    throw new CheckError(1, "这局使用了不同的规则版本，请换一个房间。");
  return room.fanCards;
}

/** Portable file check for a packaged WebView. Read one installed asset at a time. */
export async function checkFiles(
  build: PlatformBuild,
  files: [string, string][],
  read: (path: string) => Promise<Uint8Array<ArrayBuffer>>,
) {
  const hash = async (bytes: Uint8Array<ArrayBuffer>) =>
    Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      (v) => v.toString(16).padStart(2, "0"),
    ).join("");
  const encode = (s: string) => new TextEncoder().encode(s);
  if (
    !build.resources ||
    !files.length ||
    files.length !== build.resources.files ||
    (await hash(encode(JSON.stringify(files)))) !== build.resources.digest
  )
    throw new CheckError(2, "资源目录不匹配。");
  for (const [path, wanted] of files) {
    if (
      !/^(assets|audio)\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.[a-z0-9]+$/i.test(path)
    )
      throw new CheckError(2, "无效的资源路径。");
    try {
      const raw = await read(path);
      const bytes = /\.(json|svg)$/i.test(path)
        ? encode(
            new TextDecoder("utf-8", { ignoreBOM: true })
              .decode(raw)
              .replaceAll("\r\n", "\n"),
          )
        : raw;
      if ((await hash(bytes)) !== wanted) throw Error();
    } catch {
      throw new CheckError(2, "资源缺失或内容不一致：" + path);
    }
  }
}

/** Static cards require installation. Room packs are checked with the game's
 * existing readPack/packHash implementation before their cards are registered. */
export async function checkModules(
  ids: string[],
  hooks: {
    installed: string[];
    label?: (id: string) => string;
    load: (ids: string[]) => Promise<void>;
    select: (ids: string[]) => string[];
  },
) {
  const have = new Set(hooks.installed);
  const required = ids.filter((id) => !/^mod-[0-9a-f]{16}-/.test(id));
  const missing = required.filter((id) => !have.has(id));
  if (missing.length) {
    const names = missing.slice(0, 3).map((id) => hooks.label?.(id) ?? id);
    throw new CheckError(
      3,
      "请先在模组工坊安装" +
        names.join("、") +
        (missing.length > 3 ? "等 " + missing.length + " 项" : "") +
        "。",
    );
  }
  try {
    await hooks.load(ids);
  } catch (error) {
    throw new CheckError(
      3,
      error instanceof Error ? error.message : "房间模组检查失败",
    );
  }
  const known = new Set(hooks.select(ids));
  if (ids.some((id) => !known.has(id)))
    throw new CheckError(3, "模组中缺少房间要求的卡牌或剧本。");
  return required;
}
