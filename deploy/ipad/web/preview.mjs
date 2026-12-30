import { join } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";

// Keep the Android host UI for the Java protocol harness. Expose only
// functions available through the real iPad bridge in the native preview.
export function preview(work) {
  const dir = join(work, "apps/web/src/components");
  const main = join(dir, "../main.tsx");
  const source = readFileSync(main, "utf8");
  const patched = source.replace(
    "display.phone && table() ?",
    '(display.phone || document.documentElement.dataset.ipadGuest === "true") && table() ?',
  );
  if (patched === source) throw Error("未找到大屏联机入口");
  writeFileSync(main, patched);
  const file = join(dir, "TogetherWindow.tsx");
  let text = readFileSync(file, "utf8");
  const edits = [
    [
      "房间开在你的手机里，2–4 人，空位可以放人机。",
      "房间开在本机，2–4 人，空位可以放人机。",
    ],
    [
      "你切出去时房间会尽量撑住；就算被系统停掉，重新打开游戏，大家也会自动接回来。",
      "仅在可信的局域网开房。切到后台会关闭房间，回来后请重新开放并让来宾重连。",
    ],
    [
      "const [tab, setTab]",
      'const manual = document.documentElement.dataset.ipadGuest === "true";\n  const canHost = document.documentElement.dataset.ipadHost === "true";\n  const [tab, setTab]',
    ],
    ['if (tab !== "join") return;', 'if (manual || tab !== "join") return;'],
    [
      "as const).map((key)",
      'as const).filter(key => !manual || ((canHost || key !== "open") && key !== "alerts")).map((key)',
    ],
    [
      '<section aria-label="附近的房间">',
      '{manual ? <section aria-label="连接说明"><h3>局域网加入</h3><p>请与房主连接同一可信 Wi-Fi。填写局域网 IPv4 地址及端口，或粘贴邀请链接。电脑版还需 6 位房间码。</p><p>连接使用明文 HTTP。若连接失败，请在系统设置中检查本地网络权限。{canHost ? "房主须保持应用在前台。" : "本版暂不支持在本机开房。"}</p></section> : <section aria-label="附近的房间">',
    ],
    ["</section>\n            <form", "</section>}\n            <form"],
    [
      'className="secondary-button together-scan"',
      'style={manual ? {display:"none"} : undefined} className="secondary-button together-scan"',
    ],
    [
      "update: (error as { update?: string }).update,",
      "update: manual ? undefined : (error as { update?: string }).update,",
    ],
  ];
  for (const [from, to] of edits) {
    if (!text.includes(from)) throw Error("联机入口已变更 " + from);
    text = text.replace(from, to);
  }
  writeFileSync(file, text);
  const reopen = join(dir, "../phone/open-table.ts");
  const effect = readFileSync(reopen, "utf8");
  const gated = effect.replace(
    "if (missing && mayReopen",
    "if (!document.documentElement.dataset.ipadGuest && missing && mayReopen",
  );
  if (effect === gated) throw Error("无法关闭自动恢复联机");
  writeFileSync(reopen, gated);
  const panel = join(dir, "HostPanel.tsx");
  const host = readFileSync(panel, "utf8")
    .replace(
      /<ol className="how66">[\s\S]*?<\/ol>/,
      '<ol className="how66"><li>在同一可信 Wi-Fi 中，通过兼容客户端的「和朋友玩」填写下方地址。</li><li>专属房间请分享完整邀请链接。切到后台会关房。</li></ol>',
    )
    .replace(
      "这台手机没连 Wi-Fi。连上，或者打开热点让朋友连进来",
      "请连接 Wi-Fi 后重新开房",
    )
    .replace(
      "进度保留，重新开放后朋友会自动接回。临时代打会停止。",
      "进度保留。重新开放后请朋友重连。",
    )
    .replace("再打开：", "在客户端加入 ");
  writeFileSync(panel, host);
  const record = join(dir, "RecordExport.tsx");
  writeFileSync(
    record,
    readFileSync(record, "utf8").replace("存到手机", "存到「文件」"),
  );
}
