import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Only edit the build's temporary source tree. A short Mac window still has
// a pointer and should never acquire the phone's touch-only layout.
export function adaptMac(work) {
  function change(path, edits) {
    const file = join(work, "apps/web/src", path);
    let code = readFileSync(file, "utf8");
    for (const [pattern, value] of edits) {
      const next = code.replace(pattern, value);
      if (next === code) throw Error("Mac 适配位置已变更 " + path);
      code = next;
    }
    writeFileSync(file, code);
  }
  change("display-mode.ts", [
    [
      /export function isPhone\(\) \{[^}]+\}/,
      "export function isPhone() { return false; }",
    ],
  ]);
  // A native window already has a full-screen button. Start in the saved size.
  change("components/FullscreenWelcome.tsx", [
    [
      'import.meta.env.MODE === "android"',
      'document.documentElement.dataset.client === "mac"',
    ],
  ]);
  change("components/RecordExport.tsx", [["存到「文件」", "另存为…"]]);
  change("components/TogetherWindow.tsx", [
    ["切到后台会关闭房间", "最小化、隐藏或休眠会关闭房间"],
    ["房主须保持应用在前台。", "请保持房主窗口打开，避免最小化或休眠。"],
    [/同一可信 Wi-Fi/g, "同一可信局域网"],
  ]);
  change("components/HostPanel.tsx", [
    ["切到后台会关房", "最小化、隐藏或休眠会关房"],
    ["同一可信 Wi-Fi", "同一可信局域网"],
    [/同一个 Wi-Fi/g, "同一个局域网"],
    ["牌局在你的手机里运行", "牌局在这台 Mac 上运行"],
    ["请连接 Wi-Fi 后重新开房", "请连接局域网后重新开房"],
  ]);
  change("components/GameLibrary.tsx", [
    ["已经在这台手机里", "已保存在这台 Mac 上"],
  ]);
  change("components/LinkNotice.tsx", [
    [
      "{table() && (",
      "{table() && !document.documentElement.dataset.ipadGuest && (",
    ],
    ['url(e.update || "");', 'url("");'],
  ]);
  change("components/DisplaySettings.tsx", [
    ["{ROWS.map(", '{ROWS.filter(row => row.key === "motion").map('],
    [/<section aria-label="震动">[\s\S]*?<\/section>/, ""],
  ]);
  const zoomHint =
    "按住 ⌘ 并滚动鼠标或触控板缩放棋盘，拖动空白处平移，按 ⌘0 复位。";
  change("components/guide-content.ts", [
    ["手势一览", "Mac 键鼠操作"],
    [
      "手势 触摸 滑动 拖 双指 捏 双击 快捷 操作",
      "Mac 键盘 鼠标 触控板 拖动 缩放 快捷键 日志",
    ],
    [
      /点：选中、打开。[^"]+只关最上面一层。/,
      zoomHint + "按 ⌘L 打开拓荒日志。按 Esc 取消预览或关闭窗口。",
    ],
    ["手机返回键或侧滑返回会先处理最上层窗口。", "按 Esc 关闭最上层窗口。"],
    ["点「放大」或双指张开，单指拖动地图。点「全图」还原。", zoomHint],
    [/双指捏合、双击空白处[^"]+?点「全图」还原。/, zoomHint],
    ["双指捏合或双击空白处放大地图，点「全图」还原。", zoomHint],
    ["手机上要多等几秒", "可能需要多等几秒"],
    ["六个手势", "操作与快捷键"],
    ["整局只用这六个手势。看右边的手指怎么动。", zoomHint],
    [
      "左右滑：换人、换企业、换大图，也能换这里的课程。",
      "按 ⌘L 查看拓荒日志。",
    ],
    ["返回键或侧滑返回，一次只关一层。", "按 Esc 取消预览或关闭最上层窗口。"],
    [
      /角色牌分两块：[^"]+?建设时也一样：/,
      "展开角色手牌，悬停看牌，点击预选，再点「确认盖放」。建设时，",
    ],
    [
      /点左下角「角色手牌」展开，或按住[^"]+?之前可以换。/,
      "点击「角色手牌」展开或收起。点击角色牌预选，再点「确认盖放」。确认前可换牌。",
    ],
    [
      "角色牌分上下两块，点的地方不同，结果不同。在右边的牌上试试。",
      "展开「角色手牌」，悬停看牌，点击预选。",
    ],
    [/上半张（画）：[^"]+关掉。/, "查看牌面和技能后再决定。"],
    ["下半张（技能文字和名字）：选中，或打开技能。", "点击另一张牌可以改选。"],
    [
      /"上半张", "看大图", "[^"]+"/,
      '"悬停", "看牌", "将指针移到想看的角色牌上。"',
    ],
    [
      /"下半张", "选中", "[^"]+"/,
      '"单击", "预选", "展开「角色手牌」，点击要盖放的角色牌。"',
    ],
    ["手牌往下拉可以收起", "再次点击「角色手牌」可以收起"],
  ]);
  // Don't fan out a resting hand over the map when resizing or passing
  // over its thumbnails. A click still opens it, and picking keeps hover.
  change("components/RoleHand.tsx", [
    [
      "cancelFold();\n            onExpand(true);",
      "cancelFold();\n            if (picking || multi) onExpand(true);",
    ],
  ]);
  change("PadTable.tsx", [
    ["key={offer.instance}", "key={offer.instance} title={offer.name}"],
  ]);
  change("GameRoom.tsx", [
    [
      "aria-expanded={journalOpen}",
      'aria-expanded={journalOpen} data-open-journal title="拓荒日志 (⌘L)"',
    ],
    ['aria-label="缩小棋盘"', 'aria-label="缩小棋盘" title="缩小棋盘 (⌘−)"'],
    [
      'aria-label="放大棋盘"',
      'aria-label="放大棋盘" title="放大棋盘 (⌘=) · 按住 ⌘ 滚动"',
    ],
    [
      "<button onClick={() => setZoom(1)}>复位",
      '<button title="显示完整棋盘 (⌘0)" data-fit-map onClick={() => setZoom(1)}>复位',
    ],
    [
      "浏览器未允许全屏，可按 F11 放大游戏窗口。",
      "请用窗口左上角的绿色按钮进入全屏。",
    ],
  ]);
}
