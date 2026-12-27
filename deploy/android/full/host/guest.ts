// 朋友用浏览器进房时，代替 page.ts：游戏在房主手机里跑，这边只有界面。
import "./old-webview.ts";
import "./media.ts";
import "./keyboard.ts";
import "./pictures.ts";
import "./power.ts";

declare const __BUILD__: object;
(window as any).nomadGuest = { build: __BUILD__ };
// 只输了地址没带房间码：问一声房主开的是哪间。
if (location.pathname === "/")
  void fetch("/api/table")
    .then((r) => r.json())
    .then((card) => {
      if (/^[A-Z0-9]{6}$/.test(card.room))
        location.replace("/room/" + card.room);
    })
    .catch(() => {});
