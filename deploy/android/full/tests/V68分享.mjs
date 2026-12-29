import { gunzipSync } from "node:zlib";
// V68 touch controls against a fresh browser, JVM host and simulated Android file bridge.
import {
  browser,
  phone as createPhone,
  send,
  until,
  wait,
  NET,
} from "./联机台.mjs";
import { rooms } from "./page-tools.mjs";
const [web, port, pic] = process.argv.slice(2);
const it = await createPhone({ web, home: "http://localhost:" + port });
await it.context.addInitScript(() => {
  const capture = (name, body) => {
    window.backup = { name, body };
    return "";
  };
  window.nomadShell = {
    cutout: () => "0,0,0,0",
    keepEdges() {},
    device: () => "{}",
    saveFile: capture,
    shareFile: capture,
  };
});
const page = await it.start();
const session = await it.context.newCDPSession(page);
const phone = {
  js: (code) => page.evaluate(code),
  rooms: () => page.evaluate(rooms, {}),
  cdp: (method, params) => session.send(method, params),
  shot: (path) => page.screenshot({ path }),
};
let bad = 0;
const ok = (name, pass, more = "") => {
  if (!pass) bad++;
  console.log(pass ? "✓" : "✗", name, pass ? "" : more);
};
let protection, room, keys, next;
try {
  await until(
    "首页",
    () => page.evaluate(`!!document.querySelector(".dusk-menu [aria-label=和朋友玩]")`),
    30000,
  );
  await wait(1500);
  keys = await phone.rooms({});
  await phone.js(
    'if(nomadTable.get().room)throw Error("已有联机房间");localStorage.removeItem("nomad:alert:2")',
  );
  const js = phone.js;
  async function tap(q) {
    const pt = await until(
      q,
      () =>
        js(
          `(()=>{const e=${q};if(!e||e.disabled)return;e.scrollIntoView({block:"nearest"});const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return e.contains(document.elementFromPoint(x,y))?[x,y]:null})()`,
        ),
      12000,
    );
    await phone.cdp("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: pt[0], y: pt[1] }],
    });
    await phone.cdp("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await wait(400);
  }
  const btn = (name) =>
    tap(
      '[...document.querySelectorAll("button")].reverse().find(b=>b.innerText?.trim()===' +
        JSON.stringify(name) +
        "&&b.offsetWidth)",
    );
  const clear = async () => {
    for (
      let i = 0;
      i < 6 && (await js("!!document.querySelector('dialog[open]')"));
      i++
    ) {
      await js("window.nomadBack()");
      await wait(380);
    }
  };
  const shot = async (name) => {
    await wait(500);
    await phone.shot(pic + name + ".png");
  };

  const state = () => js(NET + "?.room");

  await js(
    'localStorage.setItem("nomad:plans66",JSON.stringify([{auto68:2,title:"周末双人局",bots66:[{persona:"random",difficulty:"normal"}],people:1,expansion:false,fanCards:[],targetPlayers:null},{title:"四人局 · 朋友联机",bots66:[],people:4,expansion:true,fanCards:[],targetPlayers:4}]))',
  );
  await js("location.reload()").catch(() => {});
  await wait(4800);
  await btn("开局方案");
  await tap(
    '[...document.querySelectorAll("button")].find(b=>b.innerText==="按方案开房")',
  );
  await until("新房", () => js("nomadTable.get().room"), 16000);
  room = await js("nomadTable.get().room");
  await wait(1700);
  await clear();
  ok(
    "按方案带上人机",
    (await state()).seats.some((p) => p.bot),
  );
  await send(page, "ready", { ready: true });
  ok("方案保留自动开局", (await state()).auto68 === 2);
  await until("开局", async () => !!(await state())?.game);
  await send(page, "save-game");
  await until("存档", () => js(NET + ".room.saves.length"));

  await wait(1000);
  await js('nomadTable.done(nomadTable.get().room);location.href="/"').catch(
    () => {},
  );
  await wait(5000);
  await js("nomadTable.close()");
  await wait(800);
  if (keys.includes(room) || !/^[0-9A-Z]{6}$/.test(room))
    throw Error("房间异常");
  await tap('document.querySelector(".shortcut-library")');
  await wait(750);

  await clear();
  await js(
    'localStorage.setItem("nomad:favourite-hosts",JSON.stringify([{name:"周末小队",base:"http://127.0.0.1:18105"},{name:"小雪",base:"http://127.0.0.1:18106"}]))',
  );
  await tap('document.querySelector(".dusk-menu [aria-label=和朋友玩]")');
  await wait(900);
  await js(
    '(()=>{const i=document.querySelector("input[aria-label=房主的地址]");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(i,"小");i.dispatchEvent(new Event("input",{bubbles:true}))})()',
  );
  await shot("08-别名填入");
  await tap('document.querySelector(".aliases68 button")');
  ok(
    "按别名填入",
    await js(
      'document.querySelector("input[aria-label=房主的地址]").value.includes("18105")',
    ),
  );
  await btn("常用房主");
  await btn("检测全部");
  await wait(2500);
  await shot("09-批量检测");
  await tap('document.querySelector(".aliases68 button:nth-child(2)")');
  await wait(2600);
  await tap('document.querySelector(".aliases68 input")');
  ok(
    "只看在线过滤",
    await js('!document.querySelector(".fav64 .social-line")'),
  );
  await clear();
  await tap('document.querySelector(".shortcut-library")');
  await wait(850);
  await btn("备份与换机");
  await wait(1300);
  await shot("10-备份与换机");
  await btn("取消全选");
  await tap('document.querySelectorAll(".changes68 input")[3]');
  await btn("保存备份");
  await wait(750);
  const file = await js(
    "document.body.innerText.match(/游城拓荒-换机-[0-9]+[.]json[.]gz/)?.[0]",
  );
  if (!file) throw Error("无备份文件");
  const exported = await js("window.backup");
  if (exported.name !== file) throw Error("备份名称不符");
  const buf = Buffer.from(exported.body, "base64"),
    data = JSON.parse(gunzipSync(buf));
  ok(
    "分类备份无凭证",
    data.items.length > 0 &&
      data.items.every((x) => x.group === 3) &&
      !JSON.stringify(data).includes("tokenHash"),
  );
  await clear();
  await js('localStorage.removeItem("nomad:plans66")');
  await page.evaluate(
    (body) =>
      dispatchEvent(
        new CustomEvent("file67", {
          detail: new Blob([
            Uint8Array.from(atob(body), (c) => c.charCodeAt(0)),
          ]),
        }),
      ),
    exported.body,
  );
  await wait(900);
  await shot("11-选择恢复");
  await btn("恢复选中项");
  await wait(900);
  ok(
    "恢复方案",
    await js('JSON.parse(localStorage.getItem("nomad:plans66"))?.length===2'),
  );
  await btn("完成");
  await wait(950);
  ok("完成后返回", await js('!document.querySelector("dialog[open]")'));
  await clear();
  const value = await js(
    "nomadRecord.portable68(" + JSON.stringify(room) + ")",
  );
  ok("无凭证的单机记录", !value.room.seats.some((s) => s.tokenHash));
  const incoming = async (record) => {
    await js(
      "window.dispatchEvent(new CustomEvent('file67',{detail:new Blob([" +
        JSON.stringify(JSON.stringify(record)) +
        "])}))",
    );
    await wait(1250);
  };

  const base = structuredClone(value);
  base.room.createdAt = "2000-01-01";
  ok(
    "同号不同局拒绝覆盖",
    await js(
      "nomadRecord.inspect67(new Blob([" +
        JSON.stringify(JSON.stringify(base)) +
        "])).then(()=>false,e=>e.message.includes('同号'))",
    ),
  );
  value.room.updatedAt = new Date().toISOString();
  value.saves = [];
  console.log(
    "来源",
    value.format,
    await js(
      "nomadRecord.inspect67(new Blob([" +
        JSON.stringify(JSON.stringify(value)) +
        "])).then(x=>[x.had,!!x.local])",
    ),
  );
  await incoming(value);
  console.log(
    "对比窗口",
    await js(
      'Array.from(document.querySelectorAll("dialog[open]"),e=>e.innerText.slice(0,60))',
    ),
  );
  await shot("12-进度对比");
  await btn("另存新局");
  await wait(1000);
  next = (await phone.rooms({})).find((x) => !keys.includes(x) && x !== room);
  ok("文件另存", !!next);
  await clear();
  await incoming(value);
  await btn("更新进度");
  await shot("13-更新确认");
  await btn("确认保护并更新");
  await wait(1250);
  protection = (await phone.rooms({})).find(
    (x) => !keys.includes(x) && x !== room && x !== next,
  );
  await shot("14-原局保护");
  ok(
    "更新前保护副本",
    !!protection &&
      (await js(
        "nomadRecord.portable68(" +
          JSON.stringify(protection) +
          ").then(x=>x.saves.length===1)",
      )),
  );
  ok(
    "仅更新原局",
    await js(
      "nomadRecord.portable68(" +
        JSON.stringify(room) +
        ").then(x=>x.saves.length===0)",
    ),
  );
  await clear();
  await tap('document.querySelector(".shortcut-library")');
  await wait(600);
  await shot("15-副本列表");
} catch (error) {
  bad++;
  console.log("✗", error.stack);
  try {
    console.log(await phone.js("document.body.innerText.slice(-330)"));
    await phone.shot(pic + "中断.png");
  } catch {}
} finally {
  await it.kill();
  await browser.close();
}
console.log(bad ? "未通过 " + bad : "全部通过");
process.exit(bad ? 1 : 0);
