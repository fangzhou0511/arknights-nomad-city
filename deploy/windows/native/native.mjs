import { randomUUID } from "node:crypto";
import { channel } from "node:diagnostics_channel";

// Keep the normal launcher's --client mode and its shutdown handlers.
await import("./launcher.mjs");
process.stdin.once("end", () => process.emit("SIGTERM"));
process.stdin.resume();

// The port may have been taken between the desktop's probe and listen().
// Only acknowledge a request actually served in this process.
const nonce = randomUUID();
let owned = false;
function observe({ request, response }) {
  if (
    request.url === "/api/health" &&
    request.headers["x-nomad-probe"] === nonce &&
    response.statusCode === 200
  )
    owned = true;
}
const completed = channel("http.server.response.finish");
completed.subscribe(observe);
const health = await fetch(
  "http://127.0.0.1:" + process.env.PORT + "/api/health",
  {
    headers: { "X-Nomad-Probe": nonce },
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  },
);
const body = await health.json();
completed.unsubscribe(observe);
if (!owned || body.status !== "ok") throw Error("Local service unavailable");
console.log("NOMAD_NATIVE_READY");
