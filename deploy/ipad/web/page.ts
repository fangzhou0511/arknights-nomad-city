import "./guest.ts";
import "../../android/full/host/page.ts";
import "./layout.ts";
import "./export.ts";
import "./migration.ts";

function failed(reason: string) {
  if (document.getElementById("ipad-failure")) return;
  const dialog = document.createElement("dialog");
  dialog.id = "ipad-failure";
  dialog.textContent = reason;
  const retry = document.createElement("button");
  retry.textContent = "重新加载已保存进度";
  retry.onclick = () => location.reload();
  dialog.append(document.createElement("br"), retry);
  document.body.append(dialog);
  dialog.showModal();
}

async function verify() {
  let bot: Worker | undefined;
  let timer = 0;
  const pending = new Set([
    "本地服务 /local/server.js",
    "人机 /local/bot.js",
    "卡图 /assets/role-1307.webp",
  ]);
  try {
    bot = new Worker("/local/bot.js");
    const [server, ai, art] = pending;
    const ready = new Promise<void>((resolve, reject) => {
      bot!.onmessage = ({ data }) => {
        if (data.t === "ipad-ready") resolve();
      };
      bot!.onerror = () => reject(Error(ai));
    });
    const card = new Image();
    card.src = "/assets/role-1307.webp";
    await Promise.race([
      Promise.all([
        ready.then(() => pending.delete(ai)),
        card.decode().then(
          () => pending.delete(art),
          () => {
            throw Error(art);
          },
        ),
        fetch("/api/health")
          .then(async (response) => {
            if (!response.ok || (await response.json()).status !== "ok")
              throw Error(server);
            pending.delete(server);
          })
          .catch(() => {
            throw Error(server);
          }),
      ]),
      new Promise((_, reject) => {
        timer = window.setTimeout(
          () => reject(Error([...pending].join("、"))),
          15000,
        );
      }),
    ]);
    document.documentElement.dataset.ipad = "ready";
  } catch (error) {
    failed("启动失败，请检查 " + String(error));
  } finally {
    clearTimeout(timer);
    bot?.terminate();
  }
}
void verify();
new MutationObserver(() => {
  if (
    document
      .querySelector(".local-notice")
      ?.textContent?.includes("无法打开本地游戏服务")
  )
    failed("本地服务 /local/server.js 已停止，请检查可用空间。");
}).observe(document.body, { childList: true });
