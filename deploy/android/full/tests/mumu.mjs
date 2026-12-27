// Attach only to the explicit test device and running full preview. No installation,
// display changes, saved-game removal or discovery of unrelated WebViews.
import { execFileSync } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";
import { play, rooms } from "./page-tools.mjs";

const app = "cn.nomadcity.fullpreview";
const home = "https://appassets.androidplatform.net";
export function adb(...args) {
  const serial = process.env.MUMU_SERIAL;
  if (!serial || !/^[a-zA-Z0-9._:-]+$/.test(serial))
    throw Error("Set MUMU_SERIAL to an isolated test device running " + app);
  return execFileSync(process.env.ADB || "adb", ["-s", serial, ...args], {
    timeout: 20000,
    encoding: "utf8",
  }).trim();
}
export async function connect() {
  const pid = adb("shell", "pidof", app);
  if (!/^\d+$/.test(pid)) throw Error("Open " + app + " first");
  const port = adb(
    "forward",
    "tcp:0",
    "localabstract:webview_devtools_remote_" + pid,
  );
  if (!/^\d+$/.test(port)) throw Error("Missing preview debug port");
  let socket,
    closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    socket?.close();
    adb("forward", "--remove", "tcp:" + port);
  };
  try {
    const pages = await (
      await fetch("http://127.0.0.1:" + port + "/json", {
        signal: AbortSignal.timeout(6000),
      })
    ).json();
    const page = pages.find((p) => p.url?.startsWith(home + "/"));
    if (!page || adb("shell", "pidof", app) !== pid)
      throw Error("Full preview WebView unavailable");
    const endpoint = new URL(page.webSocketDebuggerUrl);
    if (
      !["127.0.0.1", "localhost"].includes(endpoint.hostname) ||
      endpoint.port !== port ||
      endpoint.protocol !== "ws:"
    )
      throw Error("Unexpected WebView endpoint");
    socket = new WebSocket(endpoint);
    await new Promise((ok, no) => {
      socket.onopen = ok;
      socket.onerror = () => no(Error("Cannot reach preview WebView"));
    });
    let n = 0;
    const waiting = new Map();
    socket.onmessage = (e) => {
      const m = JSON.parse(e.data);
      waiting.get(m.id)?.(m);
      waiting.delete(m.id);
    };
    const cdp = (method, params = {}) =>
      new Promise((ok, no) => {
        const id = ++n;
        const timer = setTimeout(() => {
          waiting.delete(id);
          no(Error("Timed out: " + method));
        }, 190000);
        waiting.set(id, (m) => {
          clearTimeout(timer);
          if (m.error) no(Error(m.error.message));
          else ok(m.result);
        });
        socket.send(JSON.stringify({ id, method, params }));
      });
    const js = async (expression) => {
      const { result, exceptionDetails: bad } = await cdp("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (bad) throw Error(bad.exception?.description ?? bad.text);
      return result.value;
    };
    if (
      !(await js(
        "!!window.nomadRecord && !!window.nomadWire && !!window.nomadTable",
      ))
    )
      throw Error("Expected full Android host");
    const call = (fn, args) => js("(" + fn + ")(" + JSON.stringify(args) + ")");
    return {
      js,
      cdp,
      wait,
      close,
      visit: async (id) => {
        if (!/^[A-Z0-9]{6}$/.test(id)) throw Error("Invalid room");
        await cdp("Page.navigate", { url: home + "/room/" + id });
        await wait(4000);
      },
      rooms: () => call(rooms, {}),
      play: (o) =>
        call(play, {
          ...o,
          until: String(o.until),
          prefer: String(o.prefer ?? null),
        }),
    };
  } catch (error) {
    close();
    throw error;
  }
}
