// Acquire before importing either host or UI: the page and service both write.
function retry(reason) {
  const root = document.querySelector(".initial-entry");
  if (!root) return;
  const button = document.createElement("button");
  button.textContent = "重新加载";
  button.onclick = () => location.reload();
  root.replaceChildren(reason, button);
  root.setAttribute("role", "alert");
}

async function start(lock) {
  if (!lock) {
    retry("此设备的另一窗口正在使用本机存档。请先关闭它再重新加载。");
    return;
  }
  const ui = document.getElementById("ipad-start").dataset.ui;
  try {
    await import("/local/page.js");
    await import(ui);
  } catch (error) {
    retry("无法载入游戏，请检查本机资源。" + String(error));
  }
  // Closing or navigating the document releases the Web Lock automatically.
  // Do not release it on backgrounding: this page still owns a live Worker.
  await new Promise(() => {});
}

navigator.locks
  ?.request("nomad-ipad-storage", { ifAvailable: true }, start)
  .catch(() => retry("无法锁定本机存档，请检查网站数据权限。"));
if (!navigator.locks) retry("请使用支持本机存档锁的新版 Safari。");
