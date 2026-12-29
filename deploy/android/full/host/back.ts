// 手机返回键：先关最上面的窗口，没有窗口可关时返回 false，由 App 问要不要退出。
const shown = (selector: string) =>
  [...document.querySelectorAll<HTMLElement>(selector)]
    .filter(
      (e) => e.getClientRects().length && !(e as HTMLButtonElement).disabled,
    )
    .at(-1);
// 从上到下依次找，点第一个看得见的。
const CLOSERS = [
  ".phone-menu .phone-menu-toggle",
  ".floating-heading .icon-button",
  ".region-influence.is-floating header button",
  ".phone-hand-dim",
  ".placement-controls .secondary-button",
  // 地图上选目的地时，和画面上的「← 返回」一样：回到主行动选择。
  ".step-back",
  ".preview65 .secondary-button",
  // 试玩台回创作台，创作台回首页。
  ".mk-leave",
  ".mk > header > button:first-child",
];
const openPopover = () =>
  [...document.querySelectorAll<HTMLElement>("[data-sheet]")].find((e) =>
    e.matches(":popover-open"),
  );
// 几个窗口叠着时，关看得见的最上面那个，不按它们在页面里的先后。
const topDialog = () => {
  const open = [
    ...document.querySelectorAll<HTMLDialogElement>("dialog[open]"),
  ];
  const top = document
    .elementsFromPoint(innerWidth / 2, innerHeight / 2)
    .map((e) => e.closest("dialog[open]"))
    .find(Boolean) as HTMLDialogElement | undefined;
  return top ?? open.at(-1);
};
/** 现在按返回会不会弹「退出游城拓荒？」，也就是没有东西可以退。 */
export const backWouldAsk = () =>
  !shown(".mk-menu-back") &&
  !openPopover() &&
  !shown(".dilemma-popover .dilemma-popover-close") &&
  !document.querySelector("dialog[open]") &&
  !CLOSERS.some(shown);
(window as any).nomadBack = () => {
  // 创作台的小菜单盖在所有东西上面，点菜单外面就是收起。
  const menu = shown(".mk-menu-back");
  if (menu) {
    menu.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    return true;
  }
  // 窗口总是盖在配件盘这类抽屉上面，先关窗口。
  const dialog = topDialog();
  if (dialog) {
    if (dialog.dispatchEvent(new Event("cancel", { cancelable: true })))
      dialog.close();
    return true;
  }
  const card = shown(".dilemma-popover .dilemma-popover-close");
  if (card) {
    card.click();
    return true;
  }
  const popover = openPopover();
  if (popover) {
    (popover as any).hidePopover();
    return true;
  }
  for (const selector of CLOSERS) {
    const button = shown(selector);
    if (!button) continue;
    button.click();
    return true;
  }
  return false;
};
/** 没有东西可退时，用游戏自己的确认窗问要不要退出（样子在 ask.css）。返回 false 就由 App 用系统的问。 */
(window as any).nomadQuit = (hosting: boolean) => {
  const shell = (window as any).nomadShell as { quit?(): void } | undefined;
  if (!shell?.quit || !document.querySelector(".app-shell")) return false;
  const dialog = document.createElement("dialog");
  dialog.className = "ask";
  dialog.setAttribute("role", "alertdialog");
  const add = (tag: string, text: string, into: Element = dialog) => {
    const e = into.appendChild(document.createElement(tag));
    e.textContent = text;
    return e as HTMLButtonElement;
  };
  dialog.setAttribute("aria-label", add("h2", "退出游城拓荒？").textContent!);
  const guests = (window as any).nomadGuests;
  add(
    "p",
    hosting
      ? (guests?.length ? guests.join("、") + " 将断开。" : "朋友会先断开。") +
          "你重新打开游戏，房间会自动开起来，大家接着打。"
      : "对局已自动保存，下次从首页继续。",
  );
  const row = add("div", "");
  add("button", "继续玩", row).onclick = () => dialog.close();
  const go = add("button", "退出", row);
  go.className = "ask-yes";
  go.onclick = () => shell.quit!();
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  return true;
};
