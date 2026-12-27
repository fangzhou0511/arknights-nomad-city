// This build has no listener for other players. Reuse the original bot controls.
const copy: Record<string, string> = {
  "签下你的名字，召集同行的企业家。": "离线游玩，创建房间后即可添加人机。",
  "叫上朋友，下一站是共同的荒野。": "对局保存在此设备，可从「我的对局」继续。",
  "邀请朋友或添加人机，即可准备出发": "添加人机，即可准备出发",
  "空席位 · 点击邀请": "空席位 · 添加人机",
  邀请房间码: "本机房间码",
  私人邀约: "本机离线",
  招募设置: "人数设置",
  本桌招募设置: "本桌人数设置",
  等待朋友: "等待人机",
  已连接: "本机",
  在线: "本机",
  位企业家在线: "位企业家在桌",
  "好友联机 / v": "本机离线 / v",
  "← 返回联机大厅": "← 返回大厅",
  "PRIVATE EXPEDITION": "OFFLINE EXPEDITION",
  好友通行凭证: "本机席位",
  "开局后锁定席位，原玩家可用原浏览器打开地址继续。":
    "席位已锁定。关闭后点「返回棋桌」即可继续本局。",
  "已启程 · 原玩家可返回": "已启程 · 席位已锁定",
  "人机可与朋友混合入座，自动行动，独立计分。": "人机自动行动，独立计分。",
  "分享地址或房间码，即可入座": "只能在本机继续游玩",
};
// React keeps the toolbar mounted when switching between the table and
// room. Mark its invitation button once and refresh it on each room visit.
function updateToolbar() {
  const button = document.querySelector<HTMLButtonElement>(
    ".room-toolbar .room-code + .subtle-button",
  );
  if (
    !button ||
    !(
      button.hasAttribute("data-offline-invite") ||
      button.textContent?.includes("邀请朋友")
    )
  )
    return;
  button.dataset.offlineInvite = "";
  const label = seatsLocked() ? "查看席位 ↗" : "安排人机 ↗";
  if (button.textContent !== label) button.textContent = label;
}
function seatsLocked() {
  return !!document.querySelector(
    ".assembly-actions .primary-button:only-child",
  );
}
function update(element: Element) {
  if (element.matches(".room-toolbar,.assembly-lobby")) updateToolbar();
  if (element.matches(".room-recruitment"))
    element.setAttribute("aria-label", "本桌人数设置");
  if (element.getAttribute("aria-label") === "联机大厅")
    element.setAttribute("aria-label", "离线大厅");
  if (element.matches(".invitation-mode-tabs")) {
    element
      .querySelector<HTMLButtonElement>(
        'button:last-child[aria-pressed="false"]',
      )
      ?.click();
  }
  if (
    element instanceof HTMLButtonElement &&
    element.matches(".assembly-open-seat")
  ) {
    if (seatsLocked()) {
      element.disabled = true;
      element.setAttribute("aria-label", "空席位，已锁定");
      return;
    }
    element.setAttribute(
      "aria-label",
      element
        .getAttribute("aria-label")
        ?.replace("邀请朋友入座", "添加人机至席位") ?? "添加人机",
    );
  }
  if (element.matches("#nickname"))
    element.setAttribute("placeholder", "输入你的昵称");
  for (const child of element.childNodes) {
    if (child.nodeType !== Node.TEXT_NODE) continue;
    const text = child.nodeValue?.trim();
    if (!text) continue;
    let replacement = Object.hasOwn(copy, text) ? copy[text] : undefined;
    if (text === "邀请朋友" || text === "邀请朋友加入")
      replacement = seatsLocked() ? "查看席位" : "安排人机";
    if (
      text === "等待企业家" &&
      element.closest(".assembly-open-seat:disabled")
    )
      replacement = "空席位";
    if (replacement && text !== replacement)
      child.nodeValue = child.nodeValue!.replace(text, replacement);
  }
}
export function setupEntry() {
  // Android already presents the game in landscape without browser chrome.
  document.documentElement.dataset.windowFullscreen = "true";
  const controls = [
    '.boot-footer span,[aria-label="联机大厅"],.connection-screen button,.connection',
    ".permit-intro,.lobby-story p,.departure-permit span,#nickname",
    ".room-toolbar,.room-toolbar .eyebrow,.room-recruitment,.room-recruitment-heading > *",
    ".assembly-lobby,.assembly-open-seat,.assembly-open-seat > :is(span,strong),.assembly-signal",
    ".assembly-readiness > :is(strong,span),.dossier-invitation > *,.dossier-facts dd",
    ".invitation-mode-tabs,.invitation-bots > p,.invitation-pass-code small,.modal-heading h2",
    ".invitation-pass-heading span,.invitation-controls > p,.invitation-seats > span,.map-dock small",
  ].join(",");
  new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "characterData") {
        const element = record.target.parentElement;
        if (
          element?.matches(
            ".assembly-readiness strong,.connection,.map-dock small",
          )
        )
          update(element);
        continue;
      }
      for (const added of record.addedNodes) {
        if (!(added instanceof Element)) continue;
        if (added.matches(controls)) update(added);
        added.querySelectorAll(controls).forEach(update);
      }
    }
  }).observe(document, { childList: true, characterData: true, subtree: true });
}
