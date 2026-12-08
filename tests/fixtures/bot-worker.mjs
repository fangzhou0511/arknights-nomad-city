import { parentPort } from "node:worker_threads";
parentPort.on("message", ({ id, request }) => {
  const end = performance.now() + Number(request.roomId);
  while (performance.now() < end) {
    /* deliberately CPU-bound worker */
  }
  parentPort.postMessage({
    id,
    plan: { action: null, memory: {}, remarks: [request.roomId] },
  });
});
