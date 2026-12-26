import { createHash } from "node:crypto";
import {
  request as httpRequest,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { request as httpsRequest } from "node:https";
import type { Duplex } from "node:stream";
import { pipeline } from "node:stream";
import { nearby } from "./ai-desk.ts";
import type { PlatformBuild } from "../../../packages/shared/platform.ts";

const endpoint =
  /^\/api\/(?:platform(?:\/rooms\/[A-Z0-9]{6})?|games|feedback|lobby|matchmaking|rooms(?:\/[A-Z0-9]{6}(?:\/(?:join|leave|claim))?)?|packs(?:\/(?:check|[0-9a-f]{16}))?)$/;

/** Only the owner of the installed application chooses the platform at launch. */
export function platformOrigin(value: string) {
  const url = new URL(value);
  if (
    url.href !== url.origin + "/" ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      ))
  )
    throw Error("平台须使用 HTTPS 根地址，HTTP 仅用于本机联调。");
  return url.origin;
}

export function desktopClient(value: string | undefined, build: PlatformBuild) {
  const origin = value ? platformOrigin(value) : "";
  const id = createHash("sha256").update(origin).digest("hex").slice(0, 16);
  const prefix = "/online/" + id;
  const request = origin.startsWith("https:") ? httpsRequest : httpRequest;
  function local(req: IncomingMessage) {
    return (
      req.socket.remoteAddress === "127.0.0.1" &&
      nearby(req) &&
      ["127.0.0.1", "localhost"].some(
        (h) => req.headers.host === h + ":" + req.socket.localPort,
      ) &&
      (!req.headers.origin ||
        req.headers.origin === "http://" + req.headers.host)
    );
  }
  function fail(
    res: ServerResponse,
    status = 502,
    message = "连接平台失败，请检查网络后重试。",
  ) {
    if (res.headersSent) return res.destroy();
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify({ error: message }));
  }
  function http(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (
      !local(req) ||
      !origin ||
      !build.resources ||
      !url.pathname.startsWith(prefix + "/") ||
      !["GET", "POST", "DELETE"].includes(req.method ?? "")
    )
      return fail(res, 403, "客户端配置无效，请返回入口。");
    const path = url.pathname.slice(prefix.length);
    if (!endpoint.test(path)) return fail(res, 404, "不支持此接口");
    const relay = request(
      origin,
      {
        path: path + url.search,
        method: req.method,
        headers: {
          ...(path === "/api/platform" || path.startsWith("/api/platform/")
            ? {}
            : { "X-Nomad-Client": build.fingerprint }),
          ...(req.headers.authorization
            ? { authorization: req.headers.authorization }
            : {}),
          ...(req.headers["content-type"]
            ? { "content-type": req.headers["content-type"] }
            : {}),
          ...(req.headers["content-length"]
            ? { "content-length": req.headers["content-length"] }
            : {}),
        },
      },
      (up) => {
        // Only game JSON, never cookies, executable content or redirects.
        if (
          !/^application\/json(?:;|$)/i.test(
            up.headers["content-type"] ?? "",
          ) ||
          (up.statusCode! >= 300 && up.statusCode! < 400)
        ) {
          up.resume();
          fail(res, 502, "平台未提供可用的联网接口。");
          return;
        }
        res.writeHead(up.statusCode!, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        });
        pipeline(up, res, () => {});
      },
    );
    relay.setTimeout(path === "/api/packs" ? 60000 : 15000, () =>
      relay.destroy(),
    );
    relay.on("error", () => fail(res));
    res.once("close", () => relay.destroy());
    req.once("error", () => relay.destroy());
    req.pipe(relay);
  }
  function upgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    if (
      !local(req) ||
      !origin ||
      !build.resources ||
      req.url !== prefix + "/ws" ||
      req.headers.upgrade?.toLowerCase() !== "websocket" ||
      !req.headers["sec-websocket-key"]
    ) {
      socket.destroy();
      return;
    }
    const relay = request(origin, {
      path: "/ws",
      headers: {
        "X-Nomad-Client": build.fingerprint,
        connection: "Upgrade",
        upgrade: "websocket",
        "Sec-WebSocket-Key": req.headers["sec-websocket-key"],
        "Sec-WebSocket-Version": "13",
        ...(req.headers["sec-websocket-extensions"]
          ? {
              "Sec-WebSocket-Extensions":
                req.headers["sec-websocket-extensions"],
            }
          : {}),
      },
    });
    const timer = setTimeout(() => relay.destroy(), 10000);
    relay.on("error", () => socket.destroy());
    relay.on("response", (up) => {
      up.destroy();
      socket.destroy();
    });
    socket.on("error", () => socket.destroy());
    socket.once("close", () => {
      clearTimeout(timer);
      relay.destroy();
    });
    relay.on("upgrade", (res, peer, first) => {
      clearTimeout(timer);
      const accept = res.headers["sec-websocket-accept"],
        extensions = res.headers["sec-websocket-extensions"];
      if (socket.destroyed || res.statusCode !== 101 || !accept) {
        peer.destroy();
        socket.destroy();
        return;
      }
      socket.write(
        "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: " +
          accept +
          "\r\n" +
          (extensions
            ? "Sec-WebSocket-Extensions: " + extensions + "\r\n"
            : "") +
          "\r\n",
      );
      if (head.length) peer.write(head);
      if (first.length) socket.write(first);
      peer.on("error", () => socket.destroy());
      peer.once("close", () => socket.destroy());
      socket.once("close", () => peer.destroy());
      socket.pipe(peer).pipe(socket);
    });
    relay.end();
  }
  return { settings: { origin, prefix, build }, local, http, upgrade };
}
export type DesktopClient = ReturnType<typeof desktopClient>;
