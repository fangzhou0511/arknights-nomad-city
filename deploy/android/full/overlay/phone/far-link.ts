import type { PlayerView } from "../../../../packages/rules/src/types.ts";
import { roomInventory } from "../platform-check.ts";
import {
  STATE_SYNC_VERSION,
  StateReceiver,
} from "../../../../packages/shared/state-sync.ts";
import type { RoomView } from "../network.ts";
import { table } from "./table-link.ts";
import type { Spare, Worlds } from "./turn-guess.ts";

/**
 * The line to a table kept on another phone. Wi-Fi drops for a few seconds
 * all the time, so a short break is not shown: within this seat's own turn
 * play goes on from a table worked out here (turn-guess.ts), every step is
 * kept, and once the line is back they go to the host one by one. The host
 * has the last word: a step is sent only while the host's table still looks
 * as it did when the step was made.
 */
export type Away = {
  since: number;
  /** Steps waiting for the host. */
  kept: number;
  attempts:number;
  /** Nothing more to do here until the line is back. */
  stuck: boolean;
  /** The host closed the table. */
  closed: boolean;
};
type Step = {
  message: Record<string, unknown> & { requestId: string; revision: number };
  before: string;
  /** Went out at least once: the host may already have done it. */
  sent?: boolean;
  tries?: number;
};
type Ui = {
  room(room: RoomView): void;
  status(status: "connecting" | "online" | "offline" | "replaced"): void;
  error(text: string): void;
  busy(busy: boolean): void;
  away(away: Away | null): void;
  /** Back after a break that was shown, with this many steps handed in. */
  back(steps: number): void;
  socket(ws: WebSocket | null): void;
  other(message: Record<string, any>): void;
};
/** A break shorter than this is not mentioned. */
const HIDDEN = 8000;
/** Unless something was tapped that cannot go on without the host. */
const HIDDEN_STUCK = 2500;
/** No answer to a step for this long: go on as if the line were down. */
const PATIENCE = 1200;
const RETRY = [150, 500, 1000, 1500];

export const keptKey = (room: string) => `nomad:kept:${room}`;

export class FarLink {
  private ws: WebSocket | null = null;
  private states = new StateReceiver<RoomView>();
  private truth: RoomView | null = null;
  private steps: Step[] = [];
  /** The first step is on its way; the answer's revision once it came. */
  private flying = false;
  private answered: number | null = null;
  private spare: Spare | null = null;
  private worlds: Worlds | null = null;
  private guessed: PlayerView | null = null;
  private locked = false;
  private up = false;
  private over = false;
  private closed = false;
  private downAt = performance.now();
  private told = false;
  private handed = 0;
  private attempts = 0;
  private beats = false;
  private heardAt = 0;
  private retry = 0;
  private limit = 0;
  private patience = 0;
  private clock = 0;
  private guesser: typeof import("./turn-guess.ts") | null = null;
  private room: string;
  private token: string;
  private ui: Ui;

  constructor(room: string, token: string, ui: Ui) {
    this.room = room;
    this.token = token;
    this.ui = ui;
    try {
      this.steps = JSON.parse(localStorage.getItem(keptKey(room)) ?? "[]");
    } catch {
      this.steps = [];
    }
    // Fetched while the line is still there: it is needed when it is not.
    void import("./turn-guess.ts").then((m) => (this.guesser = m));
    ui.status("connecting");
    ui.busy(this.steps.length > 0);
    this.clock = window.setInterval(this.tick, 500);
    window.addEventListener("nomad-reconnect", this.reconnect);
    document.addEventListener("visibilitychange", this.wake);
    window.addEventListener("online", this.wake);
    window.addEventListener("pageshow", this.wake);
    this.connect();
  }

  close() {
    this.over = true;
    clearInterval(this.clock);
    clearTimeout(this.retry);
    clearTimeout(this.limit);
    clearTimeout(this.patience);
    window.removeEventListener("nomad-reconnect", this.reconnect);
    document.removeEventListener("visibilitychange", this.wake);
    window.removeEventListener("online", this.wake);
    window.removeEventListener("pageshow", this.wake);
    this.ws?.close();
    this.ws = null;
    this.ui.socket(null);
  }

  private reconnect = () => {
    if (this.over || this.up) return;
    if (this.ws) this.lost();
    this.wake();
  };
  private wake = () => {
    if (document.hidden || this.over) return;
    if (!this.up) {
      // Asked again at once rather than when the next try is due.
      if (this.ws) return;
      clearTimeout(this.retry);
      this.connect();
    } else if (this.beats && performance.now() - this.heardAt > 4000)
      this.lost();
  };
  private tick = () => {
    if (this.up && this.beats && performance.now() - this.heardAt > 7000)
      this.lost();
    else if (!this.up) this.show();
  };

  private connect() {
    const ws = new WebSocket(
      `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws?room=${this.room}`,
    );
    this.ws = ws;
    this.states = new StateReceiver<RoomView>();
    this.beats = false;
    const wait = (ms: number) => {
      clearTimeout(this.limit);
      this.limit = window.setTimeout(() => this.ws === ws && this.lost(), ms);
    };
    wait(5000);
    ws.onopen = () => {
      if (this.ws !== ws) return;
      wait(8000);
      ws.send(
        JSON.stringify({
          type: "hello",
          roomId: this.room,
          token: this.token,
          stateSync: STATE_SYNC_VERSION,
          installed: roomInventory(this.room),
        }),
      );
    };
    ws.onmessage = (event) => {
      if (this.ws !== ws) return;
      this.heardAt = performance.now();
      try {
        this.heard(JSON.parse(event.data));
      } catch {
        this.lost();
      }
    };
    ws.onclose = (event) => {
      if (this.ws !== ws) return;
      if (event.code === 4001 || event.code === 1008) {
        this.ws = null;
        this.up = false;
        clearTimeout(this.limit);
        this.over = true;
        this.ui.socket(null);
        this.ui.away(null);
        this.ui.status(event.code === 4001 ? "replaced" : "offline");
        this.ui.error(
          event.code === 4001
            ? "此席位已在另一个标签页打开。关闭另一页后刷新即可继续。"
            : "房间或席位凭证失效，请返回入口重新加入。",
        );
        return;
      }
      this.closed = event.code === 4010;
      this.lost();
    };
  }

  private lost() {
    clearTimeout(this.limit);
    clearTimeout(this.patience);
    const ws = this.ws;
    this.ws = null;
    this.ui.socket(null);
    ws?.close();
    this.flying = false;
    this.answered = null;
    if (this.up) {
      this.up = false;
      this.downAt = performance.now();
      this.attempts = 0;
      this.handed = 0;
      // A step the host never answered: go on from here meanwhile.
      if (this.steps.length && !this.guessed) this.think(this.steps[0]);
    }
    const turn = this.attempts++;
    // The host may have changed to another Wi-Fi and so to another address.
    if (turn > 2 && turn % 3 === 0) void table()?.follow(this.room);
    clearTimeout(this.retry);
    this.retry = window.setTimeout(
      () => !this.over && this.connect(),
      this.closed ? 4000 : RETRY[Math.min(turn, RETRY.length - 1)],
    );
    this.show();
  }

  private heard(message: Record<string, any>) {
    if (message.type === "beat") {
      this.beats = true;
      return;
    }
    if (message.type === "spare") {
      this.spare = message as unknown as Spare;
      return;
    }
    const room = this.states.receive(message);
    if (room) {
      if (room.id !== this.room) throw new Error("Unexpected room");
      const first = !this.up;
      this.truth = room;
      if (first) this.arrived();
      this.settle();
      this.show();
      return;
    }
    if (message.type === "ack" || message.type === "error") {
      const head = this.steps[0];
      if (message.requestId && message.requestId === head?.message.requestId) {
        clearTimeout(this.patience);
        clearTimeout(this.limit);
        if (message.type === "ack") this.answered = message.revision;
        else return this.refused(message.message);
        this.settle();
        this.show();
      } else if (message.type === "error" && !message.fatal)
        this.ui.error(message.message);
      return;
    }
    this.ui.other(message);
  }
  private arrived() {
    this.up = true;
    this.closed = false;
    this.attempts = 0;
    clearTimeout(this.limit);
    this.ui.socket(this.ws);
    if (!this.steps.length) this.ui.error("");
  }

  /** Steps the host has done leave the list; the next one goes out. */
  private settle() {
    const truth = this.truth!;
    if (this.answered !== null && truth.revision >= this.answered) {
      this.steps.shift();
      this.handed++;
      this.answered = null;
      this.flying = false;
      this.save();
    }
    const head = this.steps[0];
    if (!head) {
      this.forget();
      if (this.told) {
        this.told = false;
        this.ui.back(this.handed);
      }
      return;
    }
    if (!this.up || this.flying) return;
    if (!head.sent && head.message.revision !== truth.revision) {
      if (!this.fits(head)) return this.dropped("房主那边的局面已经变了");
      this.renew(head);
    }
    this.fly(head);
  }
  private fits(step: Step) {
    return this.guesser
      ? this.guesser.print(this.truth!.game) === step.before
      : step.before === "";
  }
  private renew(step: Step) {
    step.message.revision = this.truth!.revision;
    const token = this.truth!.game?.parallel?.choiceToken;
    if (step.message.type === "command" && token)
      step.message.choiceToken = token;
    else delete step.message.choiceToken;
  }
  private fly(step: Step) {
    step.sent = true;
    this.flying = true;
    this.save();
    this.ws!.send(JSON.stringify(step.message));
    clearTimeout(this.patience);
    this.patience = window.setTimeout(() => {
      if (this.steps[0] !== step || this.guessed) return;
      this.think(step);
      this.show();
    }, PATIENCE);
    const ws = this.ws;
    clearTimeout(this.limit);
    this.limit = window.setTimeout(
      () => this.ws === ws && this.flying && this.lost(),
      10000,
    );
  }
  private refused(reason: string) {
    const head = this.steps[0];
    this.flying = false;
    // Only the room's count moved on, not the table this step was made for.
    if (
      /状态已更新/.test(reason) &&
      (head.tries = (head.tries ?? 0) + 1) < 4 &&
      this.fits(head)
    ) {
      this.renew(head);
      this.fly(head);
      return;
    }
    this.dropped(reason);
  }
  private dropped(reason: string) {
    const lost = this.steps.length;
    const shown = this.guessed || lost > 1;
    this.steps = [];
    this.save();
    this.forget();
    this.told = false;
    this.ui.error(
      shown
        ? `信号断开时走的 ${lost} 步没补上：${reason}。请照现在的局面重新走`
        : reason,
    );
    this.show();
  }
  private forget() {
    this.worlds = null;
    this.guessed = null;
    this.locked = false;
  }
  private save() {
    try {
      if (this.steps.length)
        localStorage.setItem(keptKey(this.room), JSON.stringify(this.steps));
      else localStorage.removeItem(keptKey(this.room));
    } catch {
      /* Storage full: the steps still live in this page. */
    }
  }

  send(type: string, extra: Record<string, unknown> = {}) {
    if (!this.truth || this.locked || this.over) return;
    if (this.steps.length && !this.guessed) return;
    const game = this.guessed ?? this.truth.game;
    const token = this.truth.game?.parallel?.choiceToken;
    const step: Step = {
      message: {
        type,
        ...extra,
        requestId:
          crypto.randomUUID?.() ??
          Array.from(crypto.getRandomValues(new Uint8Array(16)), (v) =>
            v.toString(16).padStart(2, "0"),
          ).join(""),
        revision: this.guessed ? -1 : this.truth.revision,
        ...(type === "command" && token ? { choiceToken: token } : {}),
      },
      before: this.guesser?.print(game) ?? "",
    };
    this.steps.push(step);
    this.save();
    this.ui.error("");
    if (this.up && this.steps.length === 1) this.fly(step);
    else this.think(step);
    this.show();
  }

  /** Works out where the newest step leads, or waits for the host. */
  private think(step: Step) {
    this.locked = true;
    const truth = this.truth,
      base = this.guessed ?? truth?.game;
    const m = this.guesser;
    if (!m || !truth || !base || step.message.type !== "command") return;
    if (!this.worlds && this.spare?.revision === truth.revision && truth.game)
      this.worlds = m.worldsFor(this.spare, truth.game);
    const next =
      this.worlds &&
      m.guess(this.worlds, base.me, step.message.command as never);
    if (!next) return;
    this.worlds = next.worlds;
    this.guessed = next.view;
    // Steps are kept within one turn only: past it, others act as well.
    this.locked = !m.sameTurn(base, next.view);
  }

  private canGoOn() {
    if (this.guessed) return !this.locked;
    const { truth, spare } = this;
    return !this.steps.length && !!truth && spare?.revision === truth.revision;
  }
  private lastRoom: RoomView | null = null;
  private lastGuess: PlayerView | null = null;
  /** Tells the page what to show, all of it from here. */
  private show() {
    if (this.over) return;
    const { truth, guessed } = this;
    if (truth && (truth !== this.lastRoom || guessed !== this.lastGuess)) {
      this.lastRoom = truth;
      this.lastGuess = guessed;
      this.ui.room(guessed ? { ...truth, game: guessed } : truth);
    }
    this.ui.busy(this.steps.length > 0 && (!guessed || this.locked));
    if (this.up) {
      this.ui.status("online");
      this.ui.away(null);
      return;
    }
    if (!truth) {
      this.ui.status("connecting");
      const elapsed=performance.now()-this.downAt;
      if(elapsed>=15000) this.ui.away({since:Date.now()-elapsed,kept:this.steps.length,attempts:this.attempts,closed:this.closed,stuck:true});
      return;
    }
    const down = performance.now() - this.downAt;
    const stuck = this.locked || !this.canGoOn();
    const quiet = !this.closed && down < (this.locked ? HIDDEN_STUCK : HIDDEN);
    if (!quiet) this.told = true;
    this.ui.status(quiet || this.canGoOn() ? "online" : "offline");
    this.ui.away(
      quiet
        ? null
        : {
            since: Date.now() - Math.round(down / 1000) * 1000,
            kept: this.steps.length,
            attempts:this.attempts,
            stuck,
            closed: this.closed,
          },
    );
  }
}
