// 两个独立 WebView 模拟页通过 Table.java 实际通信，检查收藏、转移授权与原席位。可选 --device 仅连接V71 增强版 APK。
// node deploy/android/full/tests/V68客人.mjs <网页目录> <端口> <截图目录/>

import { NET, browser, phone, until, wait } from "./联机台.mjs";
const [web, port, pic] = process.argv.slice(2);
const onDevice = process.argv.includes("--device");
const home = `http://localhost:${port}`;
let bad = 0;
const ok = (name, pass, more = "") => {
  if (!pass) bad++;
  console.log(pass ? "✓" : "✗", name, pass ? "" : more);
};
const shot = (page, name) =>
  pic && page.screenshot({ path: `${pic}${name}.png` });
const button = (page, name) => page.getByRole("button", { name, exact: true });
const open = async (it, name) => {
  await it.page
    .getByRole("button", { name: /和朋友玩/ })
    .tap({ timeout: 20000 });
  if (name) await it.page.locator(".together-name input").fill(name);
};

import { adb, connect } from "./mumu.mjs";
import { writeFileSync } from "node:fs";
let room,
  js,
  device,
  ep,
  backup,
  guest,
  reversed = false;
try {
  const host = await phone({ web, home });
  await host.start();
  await host.page.evaluate(() => {
    const orig = window.nomadHeard;
    window.nomadHeard = (w, i, a, b, c) =>
      orig(w, i, w === "hosting" ? "127.0.0.1" : a, b, c);
  });
  await open(host, "周末房主");
  await host.page.getByRole("tab", { name: "开房" }).tap();
  await button(host.page, "开房").tap();
  await host.page.locator(".qr-code").waitFor();
  await wait(750);
  ep = "tcp:" + host.heard.find((x) => x[0] === "hosting")[1];
  if (onDevice) {
    device = await connect();
    adb("reverse", "--no-rebind", ep, ep);
    reversed = true;
  } else {
    guest = await phone({ web, home });
    const page = await guest.start();
    const cdp = await guest.context.newCDPSession(page);
    await page.locator(".dusk-menu [aria-label=和朋友玩]").waitFor();
    device = {
      js: (code) => page.evaluate(code),
      cdp: (method) => cdp.send(method),
      close: () => guest.kill(),
    };
  }
  js = async (exp) =>
    Promise.race([
      device.js(exp),
      wait(8000).then(() => {
        throw Error("页面未响应");
      }),
    ]);
  backup = await js(
    'Object.fromEntries(["nomad:favourite-hosts","nomad:names67","nomad:last-room","nomad:recent-tables","nomad:nickname"].map(k=>[k,localStorage.getItem(k)]))',
  );
  const snap = async (name) => {
    await wait(650);
    writeFileSync(
      pic + name + ".png",
      Buffer.from((await device.cdp("Page.captureScreenshot")).data, "base64"),
    );
  };
  const click = async (text) => {
    await until(
      text,
      () =>
        js(
          '(()=>{const b=[...document.querySelectorAll("button")].find(b=>b.offsetWidth&&b.innerText.trim()===' +
            JSON.stringify(text) +
            "&&!b.disabled);if(b){b.click();return true}})()",
        ),
      12000,
    );
    await wait(450);
  };

  room = await host.page.evaluate("nomadTable.get().room");
  if (
    !room ||
    (await js(
      '!!nomadTable.get().room||!!localStorage.getItem("nomad:seat:' +
        room +
        '")',
    ))
  )
    throw Error("已有房间");
  await js(
    'localStorage.setItem("nomad:nickname","来访朋友");location.reload()',
  ).catch(() => {});
  await wait(4200);

  const base = "http://127.0.0.1:" + ep.slice(4);
  await js(
    'localStorage.setItem("nomad:favourite-hosts",' +
      JSON.stringify(
        JSON.stringify([
          { base, name: "周末房主" },
          { name: "小雪", base: "http://127.0.0.1:8199" },
        ]),
      ) +
      ');document.querySelector(".dusk-menu [aria-label=和朋友玩]").click()',
  );
  await wait(1200);
  await click("常用房主");
  await click("检测全部");
  await until(
    "在线检测",
    () => js('document.querySelector(".fav64").innerText.includes(" ms")'),
    18000,
  );
  await snap("03-在线检测");
  await js('document.querySelector(".aliases68 input").click()');
  await wait(800);
  ok(
    "只看在线保留在线桌",
    await js('document.querySelectorAll(".fav64 .social-line").length===1'),
  );
  await snap("04-只看在线");
  await js("nomadBack()");
  await wait(700);
  const req = async (name, token) => {
    const r = await fetch(base + "/api/rooms/" + room + "/join", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: JSON.stringify({ name, installed: [], issue68: !!token }),
    });
    return r.json();
  };
  const joined = await req("小雪");
  if (!joined.token) throw Error(joined.error || "入座失败");
  const seat = joined.room.me;
  const issue = async () => {
    const { ticket68 } = await req("小雪", joined.token);
    if (!ticket68) throw Error("授权失败");
    const link =
      "nomadcity105://join?at=127.0.0.1:" +
      ep.slice(4) +
      "&room=" +
      room +
      "&move=" +
      ticket68;
    if (onDevice)
      adb(
        "shell",
        "am start -n cn.nomadcity.expedition/cn.nomadcity.v71preview.MainActivity -a android.intent.action.VIEW -d '" +
          link +
          "'",
      );
    if (!onDevice)
      await guest.page.evaluate((link) => {
        sessionStorage.setItem("test:invited", link);
        window.nomadInvited();
      }, link);
    await wait(800);
  };
  await issue();
  await snap("01-确认转入");
  await click("取消");
  ok("取消保留浏览器", !!(await req("小雪", joined.token)).ticket68);
  await issue();
  await click("确认转入");
  await wait(1800);
  await until("同步", () => js(NET + '?.room?.id==="' + room + '"'), 15000);
  await snap("02-原席继续");
  ok("转入身份一致", await js(NET + '.room.me==="' + seat + '"'));
  ok("浏览器凭证失效", !!(await req("小雪", joined.token)).error);
  await js(NET + '.send("ready",{ready:true})');
  await wait(800);
  ok("转入后能操作", await host.page.evaluate(NET + ".room.seats[1].ready"));
} catch (e) {
  bad++;
  console.log(e.message);
  if (js)
    console.log(
      await js("document.body.innerText.slice(-220)").catch(() => null),
    );
} finally {
  if (room && backup && !backup["nomad:seat:" + room] && js)
    await js(
      'if(nomadTable.awayOf("' +
        room +
        '")){nomadTable.forget("' +
        room +
        '");localStorage.removeItem("nomad:seat:' +
        room +
        '");history.replaceState({},"","/")}',
    ).catch(() => {});
  if (backup)
    await js(
      "Object.entries(" +
        JSON.stringify(backup) +
        ").forEach(([k,v])=>v==null?localStorage.removeItem(k):localStorage.setItem(k,v))",
    ).catch(() => {});
  if (js) {
    await js("location.href='/'").catch(() => {});
    await wait(4200);
  }
  if (reversed) adb("reverse", "--remove", ep);
  await device?.close();
  await browser.close();
}
process.exit(bad ? 1 : 0);
