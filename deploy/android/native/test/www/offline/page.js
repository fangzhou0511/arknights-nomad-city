const result = document.querySelector("#result");
document.querySelector("#full").onclick = () =>
  document.documentElement.requestFullscreen();

async function run() {
  const worker = new Worker("/offline/server.js");
  try {
    const count = await new Promise((resolve, reject) => {
      worker.onmessage = (event) => resolve(event.data);
      worker.onerror = (event) => reject(Error(event.message || "Worker"));
      worker.postMessage("check");
    });
    if (typeof count !== "number") throw Error(count);
    result.textContent =
      "通过 · " +
      location.pathname +
      " · Worker · IndexedDB 访问 " +
      count +
      " 次";
  } finally {
    worker.terminate();
  }
}
run().catch((error) => {
  result.textContent = "失败 · " + error.message;
});
