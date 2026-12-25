import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createGameServer } from "../apps/server/src/server.ts";
import { answered } from "../apps/web/src/creator/AiWindow.tsx";
import { BLOCKS } from "../packages/rules/src/mods/blocks.ts";
import { FUNCS, PROPS, VALUES } from "../packages/rules/src/mods/library.ts";
import type { CardPack } from "../packages/rules/src/mods/pack.ts";
import {
  cardWords,
  KEPT,
  problemsOf,
  readAnswer,
  tidyPack,
  withFiles,
  withoutFiles,
} from "../packages/shared/ai-cards.ts";
import {
  findTemplates,
  mentionedTemplates,
} from "../packages/shared/card-templates.ts";
import { nameIn } from "../apps/server/src/ai-desk.ts";
import { AI_EXAMPLES } from "../packages/shared/ai-example.ts";
import {
  aiGuide,
  GUIDE_PAGES,
  wholeGuide,
} from "../packages/shared/ai-guide.ts";

const PIXEL =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const example = (kind: keyof typeof AI_EXAMPLES = "role") =>
  tidyPack(structuredClone(AI_EXAMPLES[kind]));

describe("给 AI 看的说明", () => {
  const guide = wholeGuide();
  it("写到了每种卡的每个字段", () => {
    const source = readFileSync(
      "packages/rules/src/mods/compile.ts",
      "utf8",
    ).replace(/\r/g, "");
    const missing: string[] = [];
    let types = 0;
    for (const [, name, body] of source.matchAll(
      /^export type (\w*Def) = \{\n([\s\S]*?)^\};/gm,
    )) {
      types++;
      for (const [, key] of body.matchAll(/^ {2,6}(\w+)\??:/gm))
        if (!new RegExp(`[\`"{ ,]${key}[\`",: ]`).test(guide))
          missing.push(`${name}.${key}`);
    }
    expect(types).toBeGreaterThan(12);
    expect(missing).toEqual([]);
  });
  it("写到了全部积木、数值、属性和函数", () => {
    const missing = [
      ...Object.keys(BLOCKS).filter((k) => !guide.includes(`| \`${k}\``)),
      ...[VALUES, PROPS].flatMap((all) =>
        Object.keys(all).filter((k) => !guide.includes(`\`${k}\``)),
      ),
      ...Object.keys(FUNCS).filter((k) => !guide.includes(`\`${k}(`)),
    ];
    expect(missing).toEqual([]);
  });
  it("没有漏填的地方，网页聊天用的那份不提接口", () => {
    const pages = Object.keys(GUIDE_PAGES).map((page) =>
      aiGuide({
        here: "http://127.0.0.1:3000",
        page: page as keyof typeof GUIDE_PAGES,
      }),
    );
    for (const text of [...pages, guide])
      expect(text).not.toMatch(/undefined|\[object |NaN/);
    expect(guide).not.toContain("/api/ai");
    expect(guide).not.toMatch(/见 \w+ 页/);
  });
  it.each(Object.keys(AI_EXAMPLES))("例子 %s 没有问题", (kind) => {
    const pack = example(kind as "role");
    expect(problemsOf(pack)).toEqual([]);
    expect(cardWords(pack, pack.cards[0]).length).toBeGreaterThan(1);
  });
});

describe("读 AI 的回答", () => {
  const card = JSON.stringify(AI_EXAMPLES.role, null, 2);
  it.each([
    ["裸的一张卡", card],
    ["代码块", `好的 {这样}：\n\`\`\`json\n${card}\n\`\`\`\n说明 [1]。`],
    ["卡包", `{"cards": [${card}]}`],
    ["包了一层", `{"rev": 3, "pack": {"cards": [${card}]}}`],
    [
      "前面有小例子",
      `先看 {"do": "gain", "res": {"cash": 3}}，完整的：${card}`,
    ],
  ])("%s", (_, text) => {
    const pack = readAnswer(text);
    expect(pack.cards[0].name).toBe("测绘员艾达");
    expect(problemsOf(pack)).toEqual([]);
  });
  it("说得出哪里不对", () => {
    expect(() => readAnswer("")).toThrow("还没有内容");
    expect(() => readAnswer("我不会")).toThrow("没有找到卡");
    expect(() => readAnswer(card.slice(0, 500))).toThrow("没有写完");
    expect(() =>
      readAnswer(card.replace('"kind": "role",', '"kind": "role"')),
    ).toThrow(/写错了，第 \d+ 行/);
    const pack = example();
    pack.cards[0].roles![0].strategy = [
      { do: "gain", res: { cash: "me.cahs" } },
    ];
    expect(problemsOf(pack)[0].text).toContain("是不是「cash」");
  });
  it("乱写的内容也只报问题", () => {
    for (const value of [
      { cards: [null] },
      { cards: [{ kind: "role", roles: "x" }] },
      { cards: [{ kind: "entrepreneur", expert: { dilemmas: 3 } }] },
      { cards: [{ kind: "scenario", scenario: { events: { cards: {} } } }] },
      { cards: [{}], images: 5 },
    ])
      expect(problemsOf(tidyPack(value)).length).toBeGreaterThan(0);
  });
  it("图片不用抄，漏掉的卡不会丢", () => {
    const old: CardPack = {
      ...tidyPack({ cards: [AI_EXAMPLES.role, AI_EXAMPLES.facility] }),
      images: { art: `data:image/png;base64,${PIXEL}` },
    };
    old.cards[0].roles![0].face!.art = "art";
    const seen = withoutFiles(old);
    expect(seen.images.art).toBe(KEPT);
    expect(withFiles(seen, old)).toEqual(old);
    expect(withFiles({ ...seen, images: {} }, old).images).toEqual(old.images);
    const one = structuredClone(seen.cards[0]);
    one.name = "改过的";
    const next = answered(tidyPack(one), old);
    expect(next.cards.map((c) => c.name)).toEqual([
      "改过的",
      old.cards[1].name,
    ]);
    expect(next.name).toBe(old.name);
    expect(next.images).toEqual(old.images);
  });
});

describe("官方卡的模板", () => {
  it("名字怎么说都找得到", () => {
    const ids = (name: string) => findTemplates(name).map((t) => t.id);
    expect(ids("罗德岛办事处")).toEqual(["o-rhodes-red"]);
    expect(ids("罗德岛企业办事处")).toEqual(["o-rhodes-red"]);
    expect(ids("马丁")).toEqual(["martin"]);
    expect(ids("W")).toEqual(["w"]);
    expect(ids("没有这张")).toEqual([]);
  });
  it("从玩家的话里认出提到的卡", () => {
    const ids = (text: string) => mentionedTemplates(text).map((t) => t.id);
    expect(ids("做一个效果和罗德岛办事处相似的设施")).toEqual(["o-rhodes-red"]);
    expect(ids("像凯尔希那样，再加上马丁的图纸")).toEqual([
      "kaltsit",
      "martin",
    ]);
    expect(ids("一张山地主题的角色，获得 3 金券")).toEqual([]);
  });
  it("地址里的卡名，转码过的和命令行直接送来的都认得", () => {
    const at = "/api/ai/templates/";
    const raw = (bytes: number[]) => Buffer.from(bytes).toString("latin1");
    expect(nameIn(at + encodeURIComponent("凯尔希"))).toBe("凯尔希");
    expect(nameIn(at + Buffer.from("凯尔希").toString("latin1"))).toBe(
      "凯尔希",
    );
    // The same name in the code page of a Chinese Windows console.
    const gbk = [0xbf, 0xad, 0xb6, 0xfb, 0xcf, 0xa3];
    expect(nameIn(at + raw(gbk))).toBe("凯尔希");
    expect(nameIn(`${at}martin?x=1`)).toBe("martin");
  });
});

describe("AI 的接口", () => {
  const running: { close(): Promise<unknown> }[] = [];
  afterEach(async () => {
    for (const app of running.splice(0)) await app.close();
  });
  const folder = () => join(mkdtempSync(join(tmpdir(), "ai-desk-")), "cards");
  async function start(aiDesk: string | undefined = folder()) {
    const app = createGameServer({ database: ":memory:", aiDesk });
    running.push(app);
    await new Promise<void>((r) => app.http.listen(0, "127.0.0.1", r));
    const { port } = app.http.address() as { port: number };
    const url = `http://127.0.0.1:${port}/api/ai`;
    const send = async (
      method: string,
      path: string,
      data?: unknown,
      type = "application/json",
    ) => {
      const response = await fetch(url + path, {
        method,
        ...(data === undefined
          ? {}
          : {
              headers: { "Content-Type": type },
              body: Buffer.isBuffer(data)
                ? new Uint8Array(data)
                : JSON.stringify(data),
            }),
      });
      return { status: response.status, body: await response.json() };
    };
    return { url, port, send };
  }
  /** `fetch` may not set these headers. */
  const status = (port: number, headers: Record<string, string>) =>
    new Promise<number>((resolve, reject) =>
      request(
        { host: "127.0.0.1", port, path: "/api/ai", headers },
        (response) => {
          response.resume();
          resolve(response.statusCode!);
        },
      )
        .on("error", reject)
        .end(),
    );

  it("没有打开就不存在；只答应这台电脑自己", async () => {
    const off = createGameServer({ database: ":memory:" });
    running.push(off);
    await new Promise<void>((r) => off.http.listen(0, "127.0.0.1", r));
    const { port } = off.http.address() as { port: number };
    expect(await status(port, {})).toBe(404);
    const health = await fetch(`http://127.0.0.1:${port}/api/health`);
    expect(await health.json()).not.toHaveProperty("aiDesk");

    const on = await start();
    expect(await status(on.port, {})).toBe(200);
    expect(await status(on.port, { Host: `localhost:${on.port}` })).toBe(200);
    for (const headers of [
      { Host: "evil.example" },
      { Host: "203.0.113.9:7000" },
      { Host: "abc.trycloudflare.com", "Cf-Ray": "1" },
      { "X-Forwarded-For": "1.2.3.4" },
      { "Sec-Fetch-Site": "cross-site" },
      { "Sec-Fetch-Site": "same-site" },
    ])
      expect(await status(on.port, headers as never)).toBe(404);
  });
  it("送卡、读卡、改卡，玩家改过就不能盖掉", async () => {
    const at = folder();
    const { send } = await start(at);
    const bad = example();
    bad.cards[0].roles![0].strategy = [{ do: "fly" }];
    const refused = await send("POST", "/cards", bad);
    expect(refused.status).toBe(422);
    expect(refused.body.problems[0].at).toBe("cards.0.roles.0.strategy.0");
    expect((await send("GET", "/cards")).body.cards).toEqual([]);

    const made = await send("POST", "/cards", AI_EXAMPLES.role);
    expect(made.status).toBe(201);
    expect(made.body).toMatchObject({ rev: 1, by: "ai", name: "测绘员艾达" });
    expect(made.body.effects[0].words.join()).toContain("获得 5 金券");
    const path = `/cards/${made.body.id}`;

    const { pack } = (await send("GET", path)).body;
    expect((await send("PUT", path, { pack })).status).toBe(400);
    // The player stops half way, which is allowed.
    const half = structuredClone(pack);
    half.cards[0].name = "";
    const player = { rev: 1, player: true, pack: half };
    expect((await send("PUT", path, player)).body).toMatchObject({
      rev: 2,
      by: "player",
    });
    const late = await send("PUT", path, { rev: 1, pack });
    expect(late).toMatchObject({ status: 409, body: { rev: 2, by: "player" } });
    const read = (await send("GET", path)).body;
    expect(read.problems.length).toBeGreaterThan(0);
    const fixed = { rev: 2, note: "补上名字", pack };
    expect((await send("PUT", path, fixed)).body).toMatchObject({
      rev: 3,
      by: "ai",
      note: "补上名字",
    });

    // A picture is stored once and only named from then on.
    const picture = Buffer.from(PIXEL, "base64");
    const put = `${path}/images/art`;
    expect((await send("PUT", put, picture, "image/jpeg")).status).toBe(400);
    expect((await send("PUT", put, picture, "image/png")).body.rev).toBe(4);
    pack.cards[0].roles[0].face.art = "art";
    expect((await send("PUT", path, { rev: 4, pack })).status).toBe(200);
    const last = (await send("GET", path)).body;
    expect(last.pack.images).toEqual({ art: KEPT });
    const full = (await send("GET", `${path}?full`)).body;
    expect(full.pack.images.art).toBe(`data:image/png;base64,${PIXEL}`);

    // Still there after the game was closed, and gone once deleted.
    await running.pop()!.close();
    const again = await start(at);
    expect((await again.send("GET", "/cards")).body.cards).toHaveLength(1);
    expect((await again.send("DELETE", path)).status).toBe(200);
    expect((await again.send("GET", path)).status).toBe(404);
    expect(readdirSync(at)).toEqual([]);
  });
  it("按卡名找到官方卡的模板，改一改就能送回来", async () => {
    const { send } = await start();
    const all = (await send("GET", "/templates")).body.templates;
    expect(all.length).toBeGreaterThan(70);
    const path = `/templates/${encodeURIComponent("罗德岛办事处")}`;
    const office = (await send("GET", path)).body;
    expect(office).toMatchObject({ id: "o-rhodes-red", kind: "facility" });
    expect(office.effects[0].words.join()).toContain("干员特派");
    expect((await send("GET", `/templates/${office.id}`)).body).toEqual(office);

    const [card] = office.pack.cards;
    card.id = card.facilities[0].id = "my-office";
    card.name = card.facilities[0].name = "驻外办事处";
    card.facilities[0].color = "blue";
    const made = await send("POST", "/cards", office.pack);
    expect(made.body.problems).toBeUndefined();
    expect(made).toMatchObject({ status: 201, body: { name: "驻外办事处" } });

    // Several cards have this name: they are listed to choose from.
    const several = await send(
      "GET",
      `/templates/${encodeURIComponent("城市化区域")}`,
    );
    expect(several.body.templates).toHaveLength(4);
    expect(several.body.pack).toBeUndefined();
    expect((await send("GET", "/templates/nothing")).status).toBe(404);
  });
  it("看牌面：开着的创作台来画，改过就重画", async () => {
    const { send, url } = await start();
    const made = await send("POST", "/cards", AI_EXAMPLES.role);
    const path = `/cards/${made.body.id}/faces`;
    const jpeg = Buffer.from("ffd8ffe000104a46494600", "hex");
    const image = `data:image/jpeg;base64,${jpeg.toString("base64")}`;
    const face = { key: "aida", label: "测绘员艾达", notes: ["字很小"], image };
    // 创作台先在等，AI 一问就知道
    const asked = send("GET", "/wanted");
    const seen = send("GET", path);
    expect((await asked).body.wanted).toEqual([made.body.id]);
    // 画的时候卡又改了：旧的不算
    const wrong = await send("PUT", path, { rev: 1, faces: [{ key: "../x" }] });
    expect(wrong.status).toBe(400);
    await send("PUT", path, { rev: 0, faces: [face] });
    expect((await send("GET", "/wanted")).body.wanted).toHaveLength(1);
    await send("PUT", path, { rev: 1, faces: [face] });
    const list = (await seen).body;
    expect(list.faces[0]).toMatchObject({ key: "aida", notes: ["字很小"] });
    const picture = await fetch(`${url}${path}/aida.jpg`);
    expect(picture.headers.get("content-type")).toBe("image/jpeg");
    expect(Buffer.from(await picture.arrayBuffer())).toEqual(jpeg);
    expect((await send("GET", `${path}/nobody`)).status).toBe(404);
  });
  it("排版标记写错了会说在哪", async () => {
    const { send } = await start();
    const pack = example("entrepreneur");
    pack.cards[0].expert!.dilemmas[0].face!.print!.a =
      "<size 130>大字\n<blink>闪</blink>";
    const { body } = await send("POST", "/check", pack);
    expect(body.problems.map((p: { at: string }) => p.at)).toContain(
      "cards.0.expert.dilemmas.0.face.print.a",
    );
    expect(JSON.stringify(body.problems)).toContain("<blink>");
  });
  it("挡住奇怪的请求", async () => {
    const { send, url } = await start();
    const plain = await fetch(`${url}/cards`, {
      method: "POST",
      body: JSON.stringify(AI_EXAMPLES.role),
    });
    expect(plain.status).toBe(415);
    const broken = structuredClone(AI_EXAMPLES.role);
    broken.name = "????";
    expect((await send("POST", "/check", broken)).body.error).toContain(
      "UTF-8",
    );
    for (const path of [
      "/cards/..%2f..%2fserver",
      "/cards/c1234567",
      "/nothing",
      "/examples/constructor",
      "?page=__proto__",
    ])
      expect((await send("GET", path)).status).toBe(404);
  });
  it("试跑说得出发生了什么，停不下来的也会结束", async () => {
    const { send } = await start();
    const good = await send("POST", "/try", { pack: example(), games: 2 });
    expect(good.body.ok).toBe(true);
    const [result] = good.body.results;
    expect(result).toMatchObject({ card: "测绘员艾达", finished: 2 });
    expect(result.used[0].example.join()).toContain("获得 5 金券");

    const loop = example();
    loop.cards[0].roles![0].strategy = [
      { do: "while", while: "true", body: [{ do: "gain", res: { cash: 1 } }] },
    ];
    const bad = await send("POST", "/try", { pack: loop, games: 1 });
    expect(bad.body.ok).toBe(false);
    expect(bad.body.results[0].troubles.length).toBeGreaterThan(0);
    expect((await send("POST", "/try", { pack: loop, games: 99 })).status).toBe(
      400,
    );
  }, 60_000);
});
