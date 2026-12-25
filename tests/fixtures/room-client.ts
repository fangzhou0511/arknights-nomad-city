import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import type { RoomView } from "../../apps/web/src/network.ts";

/** One seat's connection to a test server: sends, and waits for a state. */
export class RoomClient {
  room: RoomView | null = null;
  #ws: WebSocket;
  #heard: (() => void)[] = [];
  #errors: string[] = [];
  constructor(url: string, roomId: string, token: string) {
    this.#ws = new WebSocket(url.replace("http", "ws") + "/ws");
    this.#ws.on("open", () =>
      this.#ws.send(JSON.stringify({ type: "hello", roomId, token })),
    );
    this.#ws.on("message", (raw) => {
      const message = JSON.parse(raw.toString());
      if (message.type === "state") this.room = message.room;
      if (message.type === "error") this.#errors.push(message.message);
      for (const wake of this.#heard.splice(0)) wake();
    });
  }
  async until(ready: (room: RoomView) => boolean): Promise<RoomView> {
    const end = Date.now() + 8000;
    while (!this.room || !ready(this.room)) {
      if (Date.now() > end)
        throw new Error("没有等到：" + this.#errors.join("；"));
      await Promise.race([
        new Promise<void>((done) => this.#heard.push(done)),
        new Promise((done) => setTimeout(done, 200)),
      ]);
    }
    return this.room;
  }
  send(message: Record<string, unknown>) {
    this.#ws.send(
      JSON.stringify({
        ...message,
        requestId: randomUUID(),
        revision: this.room!.revision,
      }),
    );
  }
  close() {
    this.#ws.close();
  }
}
