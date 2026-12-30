// Install before the shared page reads nomadWire. Native handles only explicit
// local game requests. Browser tests can supply their own loopback transport.
type Packet = { action: string; id: number; a: string; b: string; c: string };
type Response = { status: number; body: string; code: number };
type Client = Window & {
  webkit?: {
    messageHandlers?: {
      nomadHost?: { postMessage(packet: Packet): Promise<unknown> };
      nomadGuest?: {
        postMessage(packet: Packet): Promise<Response | string | boolean>;
      };
    };
  };
  nomadHeard(
    action: string,
    id: number,
    a?: string,
    b?: string,
    c?: string,
  ): void;
  nomadWire?: {
    share: (text: string) => void;
    send: (action: string, id: number, a: string, b: string, c: string) => void;
  };
  nomadTable?: { close(): void; get(): { room: string | null } };
};
const client = window as unknown as Client;
const bridge = client.webkit?.messageHandlers?.nomadGuest;
if (bridge && !client.nomadWire) {
  const host = client.webkit?.messageHandlers?.nomadHost;
  // The shared phone build otherwise reopens a listener on cold start.
  localStorage.removeItem("nomad:hosting");
  if (host) document.documentElement.dataset.ipadHost = "true";
  const live = new Set<number>();
  const post = (action: string, id: number, a = "", b = "", c = "") =>
    bridge.postMessage({ action, id, a, b, c });
  const drop = (id: number, code = 1006) => {
    if (!live.delete(id)) return;
    void post("drop", id).catch(() => {});
    client.nomadHeard("closed", id, String(code), "");
  };
  async function dial(id: number, url: string) {
    live.add(id);
    try {
      await post("dial", id, url);
      if (!live.has(id)) return;
      client.nomadHeard("dialed", id);
      while (live.has(id)) {
        const data = await post("receive", id);
        if (typeof data !== "string")
          return drop(id, typeof data === "object" ? data.code : 1006);
        if (live.has(id)) client.nomadHeard("heard", id, data);
      }
    } catch {
      drop(id);
    }
  }
  client.nomadWire = {
    share(text) {
      const result = navigator.share
        ? navigator.share({ text })
        : navigator.clipboard?.writeText(text);
      void result?.catch(() => {
        /* user dismissed the system sheet */
      });
    },
    send(action, id, a, b, c) {
      if (
        host &&
        ["host", "unhost", "answer", "say", "hang", "where"].includes(action)
      ) {
        void host.postMessage({ action, id, a, b, c }).catch(() => {
          if (action === "host")
            client.nomadHeard(
              "host-failed",
              0,
              "无法开房，请检查 Wi-Fi 和本地网络权限。",
            );
        });
        return;
      }
      switch (action) {
        case "fetch":
          void post(action, id, a, b, c)
            .then((result) => {
              if (typeof result !== "object") throw Error();
              client.nomadHeard(
                "fetched",
                id,
                String(result.status),
                result.body,
              );
            })
            .catch(() => client.nomadHeard("fetched", id, "0", ""));
          break;
        case "dial":
          void dial(id, a);
          break;
        case "tell":
          void post(action, id, a).then(
            (result) => {
              if (result !== true) drop(id);
            },
            () => drop(id),
          );
          break;
        case "drop":
          drop(id, 1000);
          break;
        case "look":
          queueMicrotask(() => client.nomadHeard("looked", 0));
          break;
        case "host":
          queueMicrotask(() => {
            client.nomadTable?.close();
            client.nomadHeard("host-failed", 0, "此预览版仅支持手动加入房间。");
          });
      }
    },
  };
  window.addEventListener("nomad-background", () => {
    if (!client.nomadTable?.get().room) return;
    client.nomadTable.close();
    const notice = document.createElement("button");
    notice.className = "local-notice";
    notice.textContent =
      "切入后台已停止开房，进度保留。请重新开给朋友，并让来宾重连。轻点关闭提示。";
    notice.onclick = () => notice.remove();
    document.body.append(notice);
  });
  document.documentElement.dataset.ipadGuest = "true";
}
export {};
