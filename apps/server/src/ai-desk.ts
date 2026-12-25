/**
 * The desk where an AI of the player's own leaves cards for the creator and
 * picks them up again. It is there only on the player's own computer: see
 * `nearby`. Cards are data, checked like any other pack; nothing in them is
 * ever run as a program.
 */
import { randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import {
  LIMITS,
  type CardPack,
} from "../../../packages/rules/src/mods/pack.ts";
import { isRecord } from "../../../packages/rules/src/mods/draft.ts";
import {
  CARD_ID,
  mangled,
  packWords,
  problemsOf,
  tidyPack,
  withFiles,
  withoutFiles,
} from "../../../packages/shared/ai-cards.ts";
import { aiGuide, GUIDE_PAGES } from "../../../packages/shared/ai-guide.ts";
import { AI_EXAMPLES } from "../../../packages/shared/ai-example.ts";
import {
  allTemplates,
  findTemplates,
  type CardTemplate,
} from "../../../packages/shared/card-templates.ts";
import type { TrialRequest, TrialResult } from "./ai-worker.ts";

/** One card (or pack) that goes back and forth. */
type Kept = {
  id: string;
  /** Goes up by one with every change, whoever makes it. */
  rev: number;
  by: "ai" | "player";
  note: string;
  at: number;
  made: number;
  pack: CardPack;
};
export type DeskEntry = Omit<Kept, "pack"> & { name: string; cards: string[] };
const MOST = 200;
const WAITING = 3;
const GAMES = 12;
/** Cards whose pictures are kept, and how long an AI waits for new ones. */
const SHOWN = 8;
const DRAWING = 20_000;
/** An open creator asks again after so long without anything to draw. */
const RESTING = 25_000;
/** A trial must be over before the AI's own tools stop waiting. */
const TRIAL = 45_000;

class Refusal extends Error {
  status: number;
  more: Record<string, unknown>;
  constructor(
    status: number,
    message: string,
    more: Record<string, unknown> = {},
  ) {
    super(message);
    this.status = status;
    this.more = more;
  }
}
/** How a card looks, drawn by the creator that is open in the browser. */
type Shown = {
  rev: number;
  error?: string;
  faces: { key: string; label: string; notes: string[]; image?: Buffer }[];
};
const plainIp = (ip = "") => ip.replace(/^::ffff:/i, "");
const loopback = (ip: string) => ip === "::1" || /^127\./.test(ip);

/**
 * Whether a request comes from this very computer: not through a tunnel or a
 * proxy, not from another page the player has open, and not by a name that
 * somebody else may point here.
 */
export function nearby(req: IncomingMessage): boolean {
  const from = plainIp(req.socket.remoteAddress);
  if (!loopback(from) && from !== plainIp(req.socket.localAddress))
    return false;
  const sent = Object.keys(req.headers);
  if (
    sent.some(
      (key) =>
        key === "forwarded" ||
        key === "via" ||
        key === "x-real-ip" ||
        key.startsWith("x-forwarded-") ||
        key.startsWith("cf-"),
    )
  )
    return false;
  const site = req.headers["sec-fetch-site"];
  if (site && site !== "same-origin" && site !== "none") return false;
  try {
    const { hostname } = new URL(`http://${req.headers.host}`);
    const name = hostname.replace(/^\[|\]$/g, "");
    // The address of a tunnel's other end is not one of this computer's.
    return (
      name === "localhost" ||
      loopback(name) ||
      Object.values(networkInterfaces()).some((all) =>
        all?.some((v) => v.address === name),
      )
    );
  } catch {
    return false;
  }
}

/**
 * The last part of an address, which may be a card's Chinese name: escaped as
 * it should be, or the bare bytes a Windows console happens to send.
 */
export function nameIn(address: string): string {
  const last = address.split("?")[0].split("/")[4] ?? "";
  const bytes = Buffer.from(
    last.replace(/%([0-9a-f]{2})/gi, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16)),
    ),
    "latin1",
  );
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("gbk").decode(bytes);
  }
}
const listing = ({ id, name, kind, shows }: CardTemplate) => ({
  id,
  name,
  kind,
  shows,
});

export class AiDesk {
  private folder: string;
  private kept = new Map<string, DeskEntry>();
  private running: Worker | undefined;
  private line: Promise<unknown> = Promise.resolve();
  private waiting = 0;
  private closed = false;
  private shown = new Map<string, Shown>();
  /** Cards an AI wants to see. */
  private wanted = new Set<string>();
  /** Creators waiting to draw, and AIs waiting for the pictures. */
  private painters = new Set<() => void>();
  private viewers = new Set<() => void>();
  constructor(folder: string) {
    this.folder = folder;
    if (!existsSync(folder)) return;
    for (const file of readdirSync(folder)) {
      const id = file.replace(/\.json$/, "");
      if (!CARD_ID.test(id)) continue;
      try {
        this.kept.set(id, entryOf(this.read(id)));
      } catch {
        console.warn(JSON.stringify({ event: "ai-card-unreadable", id }));
      }
    }
  }
  async close() {
    this.closed = true;
    for (const wake of [...this.painters, ...this.viewers]) wake();
    await this.running?.terminate();
  }

  /** Answers anything below `/api/ai`. */
  async handle(req: IncomingMessage, res: ServerResponse, url: URL) {
    try {
      await this.route(req, res, url);
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      reply(res, error.status, { error: error.message, ...error.more });
    }
  }
  private async route(req: IncomingMessage, res: ServerResponse, url: URL) {
    const [, , , what = "", id = "", part = "", name = ""] =
      url.pathname.split("/");
    const { method } = req;
    const here = `http://${req.headers.host}`;
    if (method === "GET" && what === "") {
      const page = url.searchParams.get("page") ?? "start";
      if (!Object.hasOwn(GUIDE_PAGES, page))
        throw new Refusal(404, "没有这一页", {
          pages: Object.keys(GUIDE_PAGES),
        });
      const text = aiGuide({ here, page: page as keyof typeof GUIDE_PAGES });
      res.writeHead(200, {
        "Content-Type": "text/markdown; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(text);
      return;
    }
    if (method === "GET" && what === "examples") {
      if (!Object.hasOwn(AI_EXAMPLES, id))
        throw new Refusal(404, "没有这个例子", {
          examples: Object.keys(AI_EXAMPLES),
        });
      const card = AI_EXAMPLES[id as keyof typeof AI_EXAMPLES];
      return reply(res, 200, tidyPack({ cards: [card] }));
    }
    if (method === "GET" && what === "templates") {
      const name = nameIn(req.url ?? "").trim();
      if (!name)
        return reply(res, 200, {
          use: "读一张：GET /api/ai/templates/<编号>",
          templates: allTemplates().map(listing),
        });
      const found = findTemplates(name);
      if (!found.length)
        throw new Refusal(
          404,
          `没有叫「${name}」的官方卡模板。GET /api/ai/templates 看全部`,
        );
      if (found.length > 1)
        return reply(res, 200, {
          use: "对上了几张，按编号再读一次",
          templates: found.map(listing),
        });
      const { name: _, ...pack } = tidyPack({ cards: [found[0].card] });
      return reply(res, 200, {
        ...listing(found[0]),
        effects: packWords({ ...pack, name: "" }),
        next: "在 pack 上改：换 id、name、note，只动玩家说的地方，牌面文字和积木一起改，再把整个 pack 发到 POST /api/ai/cards",
        pack,
      });
    }
    if (method === "POST" && what === "check") {
      const { pack } = await this.brought(req, url);
      const problems = problemsOf(pack);
      return reply(res, 200, {
        ok: !problems.length,
        problems,
        ...(problems.length ? {} : { effects: packWords(pack) }),
      });
    }
    if (method === "POST" && what === "try") {
      const { pack, body } = await this.brought(req, url, true);
      const problems = problemsOf(pack);
      if (problems.length)
        throw new Refusal(422, "卡还有问题，先改好再试", { problems });
      return reply(res, 200, await this.tryOut(pack, body));
    }
    if (method === "GET" && what === "wanted") {
      if (!this.wanted.size) await this.until(this.painters, RESTING, req);
      return reply(res, 200, { wanted: [...this.wanted] });
    }
    if (what === "cards") {
      if (method === "GET" && !id)
        return reply(res, 200, { cards: this.list() });
      if (method === "POST" && !id) {
        const sent = await this.brought(req, url);
        return reply(res, 201, this.save(undefined, sent, here));
      }
      if (!this.kept.has(id))
        throw new Refusal(
          404,
          "没有这张卡，可能玩家已经在创作台删掉了。GET /api/ai/cards 看现有的卡",
        );
      if (part === "images") {
        if (method !== "PUT") throw new Refusal(405, "图片用 PUT 发送");
        return reply(res, 200, await this.picture(req, id, name));
      }
      if (part === "faces") {
        if (method === "PUT")
          return reply(res, 200, await this.takeFaces(req, id));
        if (method !== "GET") throw new Refusal(405, "看牌面用 GET");
        const shown = await this.faces(id, req);
        if (!name) return reply(res, 200, this.faceList(id, shown, here));
        const face = shown.faces.find(
          (v) => v.key === name.replace(/\.jpe?g$/, ""),
        );
        if (!face?.image)
          throw new Refusal(404, "没有这一面的图", {
            faces: shown.faces.map((v) => v.key),
          });
        res.writeHead(200, {
          "Content-Type": "image/jpeg",
          "Cache-Control": "no-store",
        });
        res.end(face.image);
        return;
      }
      if (method === "GET") {
        const kept = this.read(id);
        if (url.searchParams.has("full")) return reply(res, 200, kept);
        const problems = problemsOf(kept.pack);
        return reply(res, 200, {
          ...entryOf(kept),
          pack: withoutFiles(kept.pack),
          problems,
          effects: problems.length ? [] : packWords(kept.pack),
        });
      }
      if (method === "PUT") {
        const sent = await this.brought(req, url);
        return reply(res, 200, this.save(id, sent, here));
      }
      if (method === "DELETE") {
        rmSync(this.path(id), { force: true });
        this.kept.delete(id);
        this.shown.delete(id);
        this.wanted.delete(id);
        return reply(res, 200, { deleted: id });
      }
    }
    throw new Refusal(404, "没有这个接口，先读 GET /api/ai");
  }

  /** Waits to be woken, for some time at most. */
  private until(list: Set<() => void>, ms: number, req: IncomingMessage) {
    if (this.closed) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        list.delete(done);
        req.socket.off("close", done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      list.add(done);
      req.socket.once("close", done);
    });
  }
  /** The card as it looks now; the open creator draws it when needed. */
  private async faces(id: string, req: IncomingMessage): Promise<Shown> {
    const end = Date.now() + DRAWING;
    for (;;) {
      const entry = this.kept.get(id);
      if (!entry) throw new Refusal(404, "没有这张卡");
      const shown = this.shown.get(id);
      if (shown?.rev === entry.rev) {
        if (shown.error) throw new Refusal(422, `牌面画不出来：${shown.error}`);
        return shown;
      }
      const left = end - Date.now();
      if (left <= 0 || this.closed || req.socket.destroyed) {
        this.wanted.delete(id);
        throw new Refusal(
          503,
          "牌面要由创作台来画，现在没有开着。请玩家在这台电脑上打开游戏 → 模组工坊 → 创作台，再试一次；看不了也不影响卡的效果",
        );
      }
      this.wanted.add(id);
      for (const wake of [...this.painters]) wake();
      await this.until(this.viewers, left, req);
    }
  }
  private faceList(id: string, { rev, faces }: Shown, here: string) {
    const crowded = faces.some((v) => v.notes.length);
    return {
      id,
      rev,
      faces: faces.map(({ key, label, notes, image }) => ({
        key,
        label,
        notes,
        ...(image
          ? { picture: `${here}/api/ai/cards/${id}/faces/${key}.jpg` }
          : {}),
      })),
      next: `${
        crowded ? "先改 notes 里说的问题。" : ""
      }把 picture 存成文件再打开看，例如 curl.exe -s "<picture>" -o face.jpg。要改样子只动 face，见 GET ${here}/api/ai?page=face`,
    };
  }
  private async takeFaces(req: IncomingMessage, id: string) {
    if (!/^application\/json\b/i.test(req.headers["content-type"] ?? ""))
      throw new Refusal(415, "内容应为 JSON");
    let body: any;
    try {
      body = JSON.parse((await bodyOf(req, LIMITS.bytes * 2)).toString("utf8"));
    } catch (error) {
      if (error instanceof Refusal) throw error;
      throw new Refusal(400, "JSON 读不出来");
    }
    if (
      !isRecord(body) ||
      !Number.isInteger(body.rev) ||
      !Array.isArray(body.faces) ||
      body.faces.length > 60
    )
      throw new Refusal(400, "牌面写得不对");
    const faces = body.faces.map((v: any) => {
      const [, data] =
        /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(v?.image ?? "") ??
        [];
      const image = data ? Buffer.from(data, "base64") : undefined;
      if (
        typeof v?.key !== "string" ||
        !/^[\w-]{1,80}$/.test(v.key) ||
        (v.image !== undefined && !(image && looksLike("jpeg", image)))
      )
        throw new Refusal(400, "牌面写得不对");
      return {
        key: v.key,
        label: String(v.label ?? "").slice(0, 80),
        notes: (Array.isArray(v.notes) ? v.notes : [])
          .slice(0, 20)
          .map((n: unknown) => String(n).slice(0, 200)),
        ...(image ? { image } : {}),
      };
    });
    this.shown.delete(id);
    this.shown.set(id, {
      rev: body.rev,
      faces,
      ...(typeof body.error === "string"
        ? { error: body.error.slice(0, 200) }
        : {}),
    });
    if (this.shown.size > SHOWN)
      this.shown.delete(this.shown.keys().next().value!);
    // Changed while it was drawn: it is wanted once more.
    if (this.kept.get(id)?.rev === body.rev) this.wanted.delete(id);
    for (const wake of [...this.viewers]) wake();
    return { id, rev: body.rev };
  }

  private list() {
    return [...this.kept.values()].sort((a, b) => b.at - a.at);
  }
  private path(id: string) {
    return join(this.folder, `${id}.json`);
  }
  private read(id: string): Kept {
    return JSON.parse(readFileSync(this.path(id), "utf8")) as Kept;
  }
  private write(kept: Kept) {
    mkdirSync(this.folder, { recursive: true });
    const path = this.path(kept.id);
    writeFileSync(`${path}.new`, JSON.stringify(kept));
    renameSync(`${path}.new`, path);
    this.kept.set(kept.id, entryOf(kept));
    return kept;
  }

  /** Reads what was sent: a pack alone, or one with a word about it. */
  private async brought(req: IncomingMessage, url: URL, byId = false) {
    // A page elsewhere cannot send this type without being refused first.
    if (!/^application\/json\b/i.test(req.headers["content-type"] ?? ""))
      throw new Refusal(
        415,
        "请加上请求头 Content-Type: application/json，内容是 UTF-8 的 JSON",
      );
    const text = (await bodyOf(req, LIMITS.bytes * 1.4)).toString("utf8");
    let value: unknown;
    try {
      value = JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch (error) {
      throw new Refusal(
        400,
        `JSON 读不出来：${error instanceof Error ? error.message : error}`,
      );
    }
    const body: Record<string, any> = isRecord(value) ? value : {};
    if (byId && typeof body.id === "string" && !body.cards && !body.pack) {
      if (!this.kept.has(body.id)) throw new Refusal(404, "没有这张卡");
      return { pack: this.read(body.id).pack, body };
    }
    let pack: CardPack;
    try {
      pack = tidyPack(value);
    } catch (error) {
      throw new Refusal(400, (error as Error).message);
    }
    if (mangled(pack))
      throw new Refusal(
        400,
        "中文变成了问号或乱码。把 JSON 存成 UTF-8 文件，再用 curl.exe --data-binary @文件名 发送",
      );
    const rev = body.pack ? body.rev : url.searchParams.get("rev");
    const note = body.pack ? body.note : url.searchParams.get("note");
    return {
      pack,
      body,
      rev: rev === null || rev === undefined ? undefined : Number(rev),
      note: typeof note === "string" ? note.slice(0, 300) : "",
      player: body.player === true,
    };
  }
  private save(
    id: string | undefined,
    sent: { pack: CardPack; rev?: number; note?: string; player?: boolean },
    here: string,
  ) {
    const old = id ? this.read(id) : undefined;
    if (!old && this.kept.size >= MOST)
      throw new Refusal(409, `已经有 ${MOST} 张卡了，请玩家先删掉一些`);
    if (old && sent.rev !== old.rev)
      throw new Refusal(
        sent.rev === undefined ? 400 : 409,
        sent.rev === undefined
          ? "要写上你改的是哪一版：rev 用 GET 读到的数"
          : "你读过以后玩家又改过这张卡。先 GET 最新的内容，把你的修改加上去再送",
        { rev: old.rev, by: old.by, note: old.note },
      );
    const pack = old ? withFiles(sent.pack, old.pack) : sent.pack;
    const problems = problemsOf(pack);
    // A player may stop half way; an AI is told at once and can go on.
    if (problems.length && !sent.player)
      throw new Refusal(422, "没有保存：还有问题要改", { problems });
    const now = Date.now();
    const kept = this.write({
      id: old?.id ?? `c${randomBytes(4).toString("hex")}`,
      rev: (old?.rev ?? 0) + 1,
      by: sent.player ? "player" : "ai",
      note: sent.note ?? "",
      at: now,
      made: old?.made ?? now,
      pack,
    });
    if (sent.player) return entryOf(kept);
    return {
      ...entryOf(kept),
      effects: packWords(pack),
      next: [
        "把 effects 和玩家要的效果逐句对一遍，不一样就改",
        `再用 POST ${here}/api/ai/try 发送 {"id":"${kept.id}"} 试跑几局`,
        `用 GET ${here}/api/ai/cards/${kept.id}/faces 看牌面画出来的样子，不好看就只改 face（?page=face）`,
        "没问题就告诉玩家：打开游戏 → 模组工坊 → 创作台，这张卡已经在里面了",
      ],
    };
  }
  private async picture(req: IncomingMessage, id: string, name: string) {
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(name))
      throw new Refusal(400, "图片名只能用字母、数字、- 和 _");
    const type = /^image\/(webp|png|jpeg)$/i
      .exec(req.headers["content-type"] ?? "")?.[1]
      .toLowerCase();
    if (!type)
      throw new Refusal(
        415,
        "请求头 Content-Type 应为 image/png、image/jpeg 或 image/webp",
      );
    const data = await bodyOf(req, LIMITS.image);
    if (!looksLike(type, data))
      throw new Refusal(400, `内容不是 ${type.toUpperCase()} 图片`);
    const old = this.read(id);
    const pack: CardPack = {
      ...old.pack,
      images: {
        ...old.pack.images,
        [name]: `data:image/${type};base64,${data.toString("base64")}`,
      },
    };
    const size = JSON.stringify(pack).length;
    if (size > LIMITS.bytes) throw new Refusal(413, "整个卡包超过 8 MB 了");
    const kept = this.write({
      ...old,
      pack,
      rev: old.rev + 1,
      by: "ai",
      note: `加了图片 ${name}`,
      at: Date.now(),
    });
    return {
      id,
      rev: kept.rev,
      image: name,
      next: `图片存好了。要用它当插画，把卡里的 face.art 写成 "${name}" 再 PUT（rev ${kept.rev}）`,
    };
  }

  private async tryOut(pack: CardPack, body: Record<string, any>) {
    const all = pack.cards.map((_, i) => i);
    const cards =
      body.card === undefined
        ? all
        : all.filter((i) => i === body.card || pack.cards[i].id === body.card);
    if (!cards.length) throw new Refusal(400, "没有 card 说的那张卡");
    const games = Number(
      body.games ?? (cards.some((i) => pack.cards[i].expert) ? 4 : 3),
    );
    const seed = Number(body.seed ?? 1);
    if (!Number.isInteger(games) || games < 1 || games > GAMES)
      throw new Refusal(400, `games 应为 1 到 ${GAMES}`);
    if (!Number.isInteger(seed) || seed < 0 || seed > 1e6)
      throw new Refusal(400, "seed 应为 0 到 1000000 的整数");
    if (this.waiting >= WAITING)
      throw new Refusal(429, "前面还有几次试跑没有做完，稍等再来");
    this.waiting++;
    const work = () =>
      this.trial({ pack, cards, games, seed, milliseconds: TRIAL });
    const next = this.line.then(work, work);
    this.line = next.catch(() => {});
    try {
      const results = await next;
      const bad = results.some((v) => v.troubles.length || v.stuck.length);
      return {
        ok: !bad,
        results,
        reading:
          "used 是牌桌上真的发生过的事，example 是第一次时对局记录里的话，拿它和牌面对一遍；average 是用一次平均赚到什么，用来看强弱；untried 是这几局没有遇到的，可以多跑几局或换 seed（抉择会按 A、B 不同的搭配轮着试）；troubles 和 stuck 不是空的就要改。",
      };
    } finally {
      this.waiting--;
    }
  }
  private trial(request: TrialRequest): Promise<TrialResult[]> {
    if (this.closed) return Promise.reject(new Refusal(503, "游戏正在关闭"));
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL("./ai-worker.ts", import.meta.url), {
        workerData: request,
        execArgv: [],
        resourceLimits: { maxOldGenerationSizeMb: 512 },
      });
      this.running = worker;
      // Stuck inside a single move, which the worker itself cannot notice.
      const timer = setTimeout(() => {
        reject(new Refusal(504, "试跑太久没有结束，看看有没有停不下来的重复"));
        void worker.terminate();
      }, request.milliseconds + 15_000);
      worker.once("message", (results: TrialResult[]) => {
        resolve(results);
        void worker.terminate();
      });
      worker.once("error", (error) =>
        reject(new Refusal(500, `试跑出错：${error.message}`)),
      );
      worker.once("exit", () => {
        clearTimeout(timer);
        if (this.running === worker) this.running = undefined;
        reject(new Refusal(503, "试跑中断了"));
      });
    });
  }
}
const entryOf = ({ pack, ...rest }: Kept): DeskEntry => ({
  ...rest,
  name: pack.name,
  cards: (pack.cards ?? []).map((c) => c?.name ?? ""),
});
function reply(res: ServerResponse, status: number, value: unknown) {
  if (res.destroyed || res.writableEnded) return;
  if (status === 429) res.setHeader("Retry-After", "10");
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  // Line by line: it is read in a terminal as often as by a program.
  res.end(JSON.stringify(value, null, 1));
}
async function bodyOf(req: IncomingMessage, most: number) {
  const chunks: Buffer[] = [];
  let size = 0;
  if (Number(req.headers["content-length"] ?? 0) > most)
    throw new Refusal(413, "内容太大");
  for await (const part of req) {
    size += part.length;
    if (size > most) throw new Refusal(413, "内容太大");
    chunks.push(Buffer.from(part));
  }
  return Buffer.concat(chunks);
}
function looksLike(type: string, data: Buffer) {
  const start = data.subarray(0, 12).toString("latin1");
  return type === "png"
    ? start.startsWith("\x89PNG")
    : type === "jpeg"
      ? start.startsWith("\xff\xd8\xff")
      : start.startsWith("RIFF") && start.endsWith("WEBP");
}
