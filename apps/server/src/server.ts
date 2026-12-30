import { ORIPATHY_RULES_VERSION } from "../../../packages/rules/src/oripathy-data.ts";
import type { PlatformBuild } from "../../../packages/shared/platform.ts";
import type { DesktopClient } from "./desktop.ts";
import { createServer } from "node:http";
import type { IncomingMessage } from "node:http";
import { setTimeout as waitForTurn } from "node:timers/promises";
import { isIP } from "node:net";
import { createReadStream, existsSync, statSync } from "node:fs";
import { mediaRange } from "./media-range.ts";
import { resolve, sep, extname } from "node:path";
import {
  randomBytes,
  randomInt,
  randomUUID,
  createHash,
  timingSafeEqual,
} from "node:crypto";
import { WebSocketServer, WebSocket } from "ws";
import {
  applyCommand,
  rankedScores,
  getParallelChoiceToken,
  createGame,
  projectView,
  RuleError,
} from "../../../packages/rules/src/engine.ts";
import type { LegalAction } from "../../../packages/rules/src/types.ts";
import { lastRound, RULES_VERSION } from "../../../packages/rules/src/data.ts";
import { PackError } from "../../../packages/rules/src/mods/formula.ts";
import {
  readScenario,
  seatsOf,
  seatTrouble,
  tableShortages,
  tidyRules,
} from "../../../packages/rules/src/scenario.ts";
import {
  BotPool,
  BotQueueFullError,
  type BotExecutor,
  type BotPlan,
} from "./bot-pool.ts";
import {
  BOT_DIFFICULTIES,
  personasFor,
  DEFAULT_BOT_PROFILE,
  switchNotice,
  type BotMemory,
  type BotPersona,
  type BotProfile,
} from "../../../packages/rules/src/bot-personas.ts";
import type { Command } from "../../../packages/rules/src/types.ts";
import {
  loadedPack,
  packOf,
  packsOf,
} from "../../../packages/rules/src/mods/register.ts";
import { RoomStore } from "./store.ts";
import { PACK_BYTES, PACK_PICTURE } from "./packs.ts";
import {
  commandRows,
  rebuild,
  reviewView,
  snapshotRow,
  type HistoryRow,
} from "./history.ts";
import { AiDesk, nearby } from "./ai-desk.ts";
import type { Room, Seat } from "./store.ts";
import { Matchmaker, lobbyFilters, playerCount } from "./matchmaking.ts";
import { SeatClaims, type Claim, type ClaimStatus } from "./seat-claims.ts";
import { TABLE_ACTIONS, activeVote, tableAction } from "./table-actions.ts";
import { capacity, modeFor } from "../../../packages/shared/lobby.ts";
import {
  chosenScenario,
  FAN_CARDS,
  fanMode,
  fanSelection,
} from "../../../packages/shared/fan-cards.ts";
import {
  CHAT_HISTORY,
  CHAT_LIMIT,
  chatCooldown,
  type ChatLine,
} from "../../../packages/shared/chat.ts";
import { RESOURCE_PACK_MANIFEST } from "../../../packages/shared/resource-pack.ts";
import {
  feedbackKinds,
  feedbackLimit,
} from "../../../packages/shared/feedback.ts";
import {
  STATE_SYNC_VERSION,
  StateSender,
} from "../../../packages/shared/state-sync.ts";
import {
  SecurityGate,
  SecurityRejection,
  SECURITY_HEADERS,
  type SecurityLimits,
} from "./security.ts";

const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
function validToken(token: string, stored: string) {
  // A seat of an imported game has no credential until somebody claims it.
  if (stored.length !== 64) return false;
  const candidate = hash(token);
  return timingSafeEqual(
    Buffer.from(candidate, "hex"),
    Buffer.from(stored, "hex"),
  );
}
/** Seats one 我的对局 request may ask about: every room is read whole. */
const OWN_GAMES_LIMIT = 20;
function nickname(value: unknown): string {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.trim().length > 20 ||
    /[\u0000-\u001f]/.test(value)
  )
    throw new RuleError("昵称需要 1–20 个可见字符");
  return value.trim();
}
function scenarioOf(value: unknown) {
  try {
    return readScenario(value);
  } catch (error) {
    if (error instanceof PackError) throw new RuleError(error.message);
    throw error;
  }
}
function credential(name: string): { seat: Seat; token: string } {
  const token = randomBytes(32).toString("base64url");
  return {
    seat: { id: randomUUID(), name, ready: false, tokenHash: hash(token) },
    token,
  };
}
type Client = {
  roomId: string;
  playerId: string;
  alive: boolean;
  state?: StateSender;
};
export type ServerOptions = {
  platform?: PlatformBuild;
  desktop?: DesktopClient;
  resourcePackCheck?: boolean;
  database?: string;
  webRoot?: string;
  allowedOrigins?: string[];
  backupDirectory?: string;
  backupIntervalMs?: number;
  /** Enable only when this server is reachable exclusively through a trusted proxy. */
  trustProxy?: boolean;
  /** Decision pacing; tests use a short interval with the same rule policy. */
  botDelayMs?: number;
  /** Rooms whose recent chat is kept in memory; see publishChat. */
  chatRooms?: number;
  botWorkers?: number;
  /** A local executor may be supplied by integration tests. */
  botExecutor?: BotExecutor;
  securityLimits?: Partial<SecurityLimits>;
  backupRetention?: number;
  /**
   * Folder for cards an AI on this computer sends to the creator; without it
   * there is no such interface. Never for a server others can reach by name.
   */
  aiDesk?: string;
};

export function createGameServer(options: ServerOptions = {}) {
  const { platform, desktop } = options;
  const compatible = (req: IncomingMessage) => {
    const id = req.headers["x-nomad-client"];
    return (
      id === undefined || (!!platform?.resources && id === platform.fingerprint)
    );
  };
  const gate = new SecurityGate(options.securityLimits);
  if (
    options.backupRetention !== undefined &&
    (!Number.isSafeInteger(options.backupRetention) ||
      options.backupRetention < 1)
  )
    throw new Error("Invalid backup retention");
  const store = new RoomStore(
    options.database ?? resolve(".data/state/nomad-city.sqlite"),
  );
  const root = resolve(options.webRoot ?? "apps/web/dist");
  const desk = options.aiDesk ? new AiDesk(options.aiDesk) : undefined;
  const clients = new Map<WebSocket, Client>();
  // Ephemeral room conversation stays outside saved games and replay logs.
  const chats = new Map<string, ChatLine[]>();
  const greetings = new Set<ReturnType<typeof setTimeout>>();
  function publishChat(roomId: string, seat: Seat, text: string, at: number) {
    const lines = chats.get(roomId) ?? [];
    const line: ChatLine = {
      id: randomUUID(),
      playerId: seat.id,
      name: seat.name,
      text,
      at,
    };
    lines.push(line);
    if (lines.length > CHAT_HISTORY) lines.shift();
    // Set again so the rooms that spoke last come last.
    chats.delete(roomId);
    chats.set(roomId, lines);
    const most = options.chatRooms ?? 500;
    if (chats.size > most) {
      // Rooms are never closed for good, so the longest silent ones nobody is
      // connected to make way.
      const open = new Set([...clients.values()].map((c) => c.roomId));
      for (const id of chats.keys()) {
        if (chats.size <= most) break;
        if (id !== roomId && !open.has(id)) chats.delete(id);
      }
    }
    for (const [peer, other] of clients)
      if (other.roomId === roomId) send(peer, { type: "chat", line });
    return lines;
  }

  function greetOnce(room: Room, text: string) {
    if (closing || !/^(?:你好|hello)[\s!！。.,，~～?？]*$/i.test(text)) return;
    const bots = room.seats.filter((s) => s.bot);
    if (!bots.length) return;
    // Reserve the entire welcome before scheduling, even for simultaneous greetings.
    // Only a one-bit marker survives a restart, never the conversation.
    const claimed = store.db
      .prepare("INSERT OR IGNORE INTO metadata(key,value) VALUES(?, '1')")
      .run("chat:greeted:" + room.id);
    if (!claimed.changes) return;
    const replies = /^hello/i.test(text)
      ? ["Hello！很高兴同桌。", "嗨，祝你开局顺利！", "你好呀，一起拓荒吧！"]
      : ["你好呀！", "嗨，祝你开局顺利！", "你好，一起拓荒吧！"];
    let delay = 0;
    const roomId = room.id;
    bots.forEach(({ id }, i) => {
      delay += 850 + Math.floor(Math.random() * 550);
      const timer = setTimeout(() => {
        greetings.delete(timer);
        if (closing) return;
        const current = store.get(roomId);
        const bot = current?.seats.find((s) => s.id === id && s.bot);
        if (current?.game && bot)
          publishChat(roomId, bot, replies[i], Date.now());
      }, delay);
      greetings.add(timer);
    });
  }
  const queues = new Map<string, Promise<void>>();
  const queued = new Map<string, number>();
  const botTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const botJobs = new Map<
    string,
    { revision: number; controller: AbortController }
  >();
  /** Seats with no move the rules accept: not asked again until the game moves on. */
  const stuckBots = new Map<string, { revision: number; seats: Set<string> }>();
  const askable = (room: Room) => {
    const stuck = stuckBots.get(room.id);
    if (stuck?.revision === room.revision)
      return room.seats.filter((seat) => !stuck.seats.has(seat.id));
    stuckBots.delete(room.id);
    return room.seats;
  };
  const botExecutor =
    options.botExecutor ?? new BotPool({ size: options.botWorkers });
  let closing = false;
  function clientAddress(req: IncomingMessage) {
    const forwarded = req.headers["x-forwarded-for"];
    // A single trusted proxy replaces or appends the directly connected client IP.
    // The rightmost address cannot be chosen by the original browser.
    const address =
      options.trustProxy && typeof forwarded === "string"
        ? forwarded.split(",").at(-1)?.trim()
        : undefined;
    const ip =
      address && isIP(address)
        ? address
        : (req.socket.remoteAddress ?? "unknown");
    return ip.startsWith("::ffff:") && isIP(ip.slice(7)) === 4
      ? ip.slice(7)
      : ip;
  }
  function serial(room: string, work: () => void | Promise<void>) {
    if ((queued.get(room) ?? 0) >= gate.limits.maxQueuedPerRoom) return false;
    queued.set(room, (queued.get(room) ?? 0) + 1);
    const last = queues.get(room) ?? Promise.resolve();
    const next = last.then(work).catch((err) =>
      console.error(
        JSON.stringify({
          event: "room-command-failed",
          room,
          message: err instanceof Error ? err.message : String(err),
        }),
      ),
    );
    queues.set(room, next);
    void next.finally(() => {
      const remaining = (queued.get(room) ?? 1) - 1;
      if (remaining) queued.set(room, remaining);
      else queued.delete(room);
      if (queues.get(room) === next) queues.delete(room);
    });
    return true;
  }
  function originAllowed(origin: string | undefined, host: string | undefined) {
    if (!origin) return true;
    try {
      if (options.allowedOrigins?.length)
        return options.allowedOrigins.includes(origin);
      return (
        options.allowedOrigins?.includes(origin) ||
        new URL(origin).hostname === new URL(`http://${host}`).hostname
      );
    } catch {
      return false;
    }
  }
  function json(
    res: import("node:http").ServerResponse,
    status: number,
    value: unknown,
  ) {
    if (res.destroyed || res.writableEnded) return;
    if (res.headersSent) {
      res.destroy();
      return;
    }
    if (status === 429) res.setHeader("Retry-After", "60");
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(JSON.stringify(value));
  }
  function online(roomId: string, playerId: string) {
    return [...clients].some(
      ([ws, c]) =>
        ws.readyState === WebSocket.OPEN &&
        c.roomId === roomId &&
        c.playerId === playerId,
    );
  }
  const matching = new Matchmaker(store, {
    online,
    changed: (id) => broadcast(id),
    maxRooms: gate.limits.maxRooms,
    maxMatching: gate.limits.maxMatching,
    matchingPerIp: gate.limits.matchingPerIp,
  });
  function requireMods(ids: string[] | undefined, value: unknown) {
    if (!ids?.length) return;
    // This is an inventory, not a selection for one game. It may contain multiple scenarios.
    const have = new Set(Array.isArray(value) ? value : []);
    // Cards from a pack travel with the room, so nobody installs them first.
    const missing = ids.filter((id) => !have.has(id) && !packOf(id));
    if (missing.length)
      throw new RuleError(
        "MOD 房间需先在首页「模组工坊」安装合集或对应清单，缺少：" +
          missing
            .slice(0, 3)
            .map((id) => FAN_CARDS.find((c) => c.id === id)?.name ?? id)
            .join("、"),
      );
  }
  const claims = new SeatClaims(store, {
    online,
    changed: (id) => broadcast(id),
    opened: (claim) => {
      for (const [ws, c] of clients)
        if (c.roomId === claim.roomId && c.playerId !== claim.seatId)
          send(ws, claimPrompt(claim));
    },
    closed: (claim) => {
      for (const [ws, c] of clients)
        if (c.roomId === claim.roomId)
          send(ws, { type: "seat-claim-closed", requestId: claim.id });
    },
    maxPending: gate.limits.maxMatching,
  });
  function claimPrompt(claim: Claim) {
    return {
      type: "seat-claim",
      requestId: claim.id,
      seatId: claim.seatId,
      seatName: claim.seatName,
      claimant: claim.claimant,
      expiresAt: claim.expires,
    };
  }
  /** A claim credential, made by the browser like a match credential. */
  function claimToken(req: IncomingMessage) {
    const token = /^Bearer ([a-f0-9]{64})$/.exec(
      req.headers.authorization ?? "",
    )?.[1];
    if (!token) throw new SecurityRejection(401, "认领凭证无效，请重新认领");
    return token;
  }
  /** Approved claims carry the room as the claimed seat now sees it. */
  function claimReply(status: ClaimStatus) {
    if (status.state !== "approved") return status;
    const room = store.get(status.roomId);
    return room
      ? { ...status, room: view(room, status.playerId) }
      : { state: "expired" as const };
  }
  function matchToken(req: IncomingMessage) {
    const token = /^Bearer ([a-f0-9]{64})$/.exec(
      req.headers.authorization ?? "",
    )?.[1];
    if (!token)
      throw new SecurityRejection(401, "匹配凭证无效，请重新开始匹配");
    return token;
  }
  /**
   * How many of the recall rewards that follow one another are still to be
   * answered, so they can be shared out in one go. Nothing after another
   * effect is counted: that would give away what has yet to be settled.
   */
  function recallRewards(state: NonNullable<Room["game"]>, id: string) {
    const d = state.decision;
    if (state.parallel || d?.kind !== "recall" || d.playerId !== id) return 0;
    const [cash, move, more] = d.options;
    const [gain] = cash?.steps ?? [];
    const [shift] = move?.steps ?? [];
    if (
      more ||
      cash?.id !== "cash" ||
      move?.id !== "shift" ||
      cash.steps.length !== 1 ||
      move.steps.length !== 1 ||
      gain.kind !== "gain" ||
      gain.actor !== id ||
      (gain.data?.reward as { cash?: number } | undefined)?.cash !== 5 ||
      shift.kind !== "shift" ||
      shift.actor !== id ||
      shift.data?.count !== 1
    )
      return 0;
    const rest = state.queue.findIndex(
      (step) => step.kind !== "recall-reward" || step.actor !== id,
    );
    return 1 + (rest < 0 ? state.queue.length : rest);
  }
  /**
   * Which action a question comes from, for the player who answers it. Left
   * out while players choose side by side, and for a plain main action of
   * their own, which they have only just picked.
   */
  function gameView(state: NonNullable<Room["game"]>, id: string) {
    const projected = projectView(state, id);
    const recallCount = recallRewards(state, id);
    const shown =
      recallCount && projected.decision
        ? { ...projected, decision: { ...projected.decision, recallCount } }
        : projected;
    const cause = state.phase === "actions" ? state.cause : null;
    if (
      !cause ||
      state.parallel ||
      shown.decision?.playerId !== id ||
      (cause.actor === id && !cause.text.includes(" · "))
    )
      return shown;
    const owner = state.players.find((p) => p.id === cause.actor);
    return {
      ...shown,
      decision: {
        ...shown.decision,
        source: {
          text: cause.text,
          ...(owner && owner.id !== id ? { owner: owner.name } : {}),
        },
      },
    };
  }
  function view(room: Room, playerId?: string) {
    return {
      id: room.id,
      hostId: room.hostId,
      expansion: room.expansion,
      oripathy: !!room.oripathy,
      expert: !!room.expert,
      pendingRulings: !!room.pendingRulings,
      fanCards: room.fanCards ?? [],
      scenario: room.scenario ?? null,
      isPublic: !!room.isPublic,
      targetPlayers: room.targetPlayers ?? null,
      revision: room.revision,
      phase: room.game?.phase ?? "lobby",
      round: room.game?.round ?? null,
      rulesVersion:
        room.game?.rulesVersion ??
        (room.oripathy ? ORIPATHY_RULES_VERSION : RULES_VERSION),
      seats: room.seats.map(({ tokenHash, botMemory, ...seat }) => ({
        ...seat,
        ...(seat.bot
          ? { botStyle: publicBotStyle(seat, botMemory, room) }
          : {}),
        connected: seat.bot === true || online(room.id, seat.id),
      })),
      game: room.game && playerId ? gameView(room.game, playerId) : null,
      me: playerId ?? null,
      ended: room.ended ?? null,
      ...(playerId
        ? {
            vote: activeVote(room, Date.now()),
            voteResult: room.voteResult ?? null,
            saves: store.saves(room.id),
          }
        : {}),
    };
  }
  /**
   * The games behind the seat credentials a browser holds, finished ones and
   * their save counts included. A wrong credential is left out, so the list
   * says nothing about a room its asker has no seat in.
   */
  function ownGames(seats: unknown) {
    if (!Array.isArray(seats) || seats.length > OWN_GAMES_LIMIT)
      throw new RuleError(`一次最多查询 ${OWN_GAMES_LIMIT} 个对局`);
    return seats.flatMap((entry) => {
      const { id, token } = (entry ?? {}) as Record<string, unknown>;
      if (typeof id !== "string" || !/^[A-Z0-9]{6}$/.test(id)) return [];
      if (typeof token !== "string") return [];
      const room = store.get(id);
      const seat = room?.seats.find(
        (s) => !s.bot && validToken(token, s.tokenHash),
      );
      if (!room || !seat) return [];
      const name = (playerId: string) =>
        room.seats.find((s) => s.id === playerId)?.name ?? "";
      return [
        {
          id,
          phase: room.game?.phase ?? "lobby",
          round: room.game?.round ?? null,
          rounds: lastRound(room.game ?? {}),
          ended: room.ended ?? null,
          expansion: room.expansion,
          oripathy: !!room.oripathy,
          expert: !!room.expert,
          updatedAt: room.updatedAt,
          seats: room.seats.map((s) => ({ name: s.name })),
          entrepreneur:
            room.game?.players.find((p) => p.id === seat.id)?.oripathy
              ?.entrepreneur ?? null,
          saves: store.countSaves(id),
          scores: (room.game?.phase === "finished"
            ? rankedScores(room.game)
            : []
          ).map((line) => ({
            name: name(line.playerId),
            mine: line.playerId === seat.id,
            total: line.total,
            rank: line.rank,
          })),
        },
      ];
    });
  }
  function send(
    ws: WebSocket,
    value: unknown,
    state?: {
      room: string;
      revision: number;
      stateType?: "state" | "state-delta";
    },
  ) {
    if (ws.bufferedAmount > gate.limits.maxBufferedBytes) {
      ws.terminate();
      return;
    }
    if (ws.readyState !== WebSocket.OPEN) return;
    const payload = JSON.stringify(value);
    const started = performance.now();
    ws.send(payload, (error) => {
      if (error) {
        ws.terminate();
        return;
      }
      const durationMs = Math.round(performance.now() - started);
      // This measures the local sender/compression queue, not remote receipt.
      if (state && durationMs >= 500)
        console.warn(
          JSON.stringify({
            event: "slow-state-write",
            ...state,
            durationMs,
            jsonBytes: Buffer.byteLength(payload),
            compressed: ws.extensions.includes("permessage-deflate"),
          }),
        );
    });
  }
  function sendState(ws: WebSocket, room: Room, client: Client) {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (ws.bufferedAmount > gate.limits.maxBufferedBytes) {
      ws.terminate();
      return;
    }
    // Always project for this seat before computing a connection-local delta.
    const projected = view(room, client.playerId);
    const frame = client.state
      ? client.state.encode(projected)
      : { type: "state" as const, room: projected };
    if (frame)
      send(ws, frame, {
        room: room.id,
        revision: room.revision,
        stateType: frame.type,
      });
  }
  function broadcast(roomId: string) {
    const started = performance.now();
    const room = store.get(roomId);
    if (room)
      for (const [ws, c] of clients)
        if (c.roomId === roomId) sendState(ws, room, c);
    scheduleBot(roomId);
    const durationMs = Math.round(performance.now() - started);
    if (durationMs >= 100)
      console.warn(
        JSON.stringify({
          event: "slow-room-broadcast",
          room: roomId,
          revision: room?.revision,
          durationMs,
        }),
      );
  }
  /** Lobby choice for a new bot seat; anything unrecognised is refused. */
  function botProfile(
    message: Record<string, unknown>,
    expansion: boolean,
  ): BotProfile {
    const persona = message.persona ?? DEFAULT_BOT_PROFILE.persona;
    const difficulty = message.difficulty ?? DEFAULT_BOT_PROFILE.difficulty;
    if (
      ![...personasFor(expansion), "random"].includes(persona as string) ||
      ![...BOT_DIFFICULTIES, "random"].includes(difficulty as string)
    )
      throw new RuleError("人机风格无效");
    return { persona, difficulty } as BotProfile;
  }
  /**
   * The persona other players may see: a chosen persona and its public course
   * changes; a random persona stays hidden until it changes course or the game ends.
   */
  function publicBotStyle(
    seat: Pick<Seat, "botProfile">,
    memory: BotMemory | undefined,
    room: Room,
  ): { persona: BotPersona | "random"; difficulty: string } {
    const profile = seat.botProfile ?? DEFAULT_BOT_PROFILE;
    const revealed =
      !!memory &&
      (profile.persona !== "random" ||
        memory.switches.length > 0 ||
        room.game?.phase === "finished");
    return {
      persona: revealed ? memory!.persona : profile.persona,
      difficulty:
        memory && room.game?.phase === "finished"
          ? memory.difficulty
          : profile.difficulty,
    };
  }
  function scheduleBot(roomId: string) {
    const room = store.get(roomId);
    if (
      closing ||
      !room?.game ||
      room.game.phase === "finished" ||
      room.ended ||
      !room.seats.some((s) => !s.bot && online(roomId, s.id))
    ) {
      clearTimeout(botTimers.get(roomId));
      botTimers.delete(roomId);
      botJobs.get(roomId)?.controller.abort();
      botJobs.delete(roomId);
      stuckBots.delete(roomId);
      return;
    }
    const job = botJobs.get(roomId);
    if (job && job.revision !== room.revision) {
      job.controller.abort();
      botJobs.delete(roomId);
    }
    if (botTimers.has(roomId) || botJobs.has(roomId)) return;
    const actor = askable(room).find(
      (seat) => seat.bot && projectView(room.game!, seat.id).actions.length,
    );
    if (!actor) return;
    const delay = options.botDelayMs ?? 650;
    const earliestAction = performance.now() + delay;
    const difficulty =
      actor.botMemory?.difficulty ??
      actor.botProfile?.difficulty ??
      DEFAULT_BOT_PROFILE.difficulty;
    const timer = setTimeout(
      () => {
        botTimers.delete(roomId);
        const accepted = serial(roomId, () => {
          const current = store.get(roomId);
          if (
            closing ||
            !current?.game ||
            current.ended ||
            current.game.phase === "finished" ||
            !current.seats.some((s) => !s.bot && online(roomId, s.id))
          )
            return;
          const bot = askable(current).find(
            (seat) =>
              seat.bot && projectView(current.game!, seat.id).actions.length,
          );
          if (!bot) return;
          const job = {
            revision: current.revision,
            controller: new AbortController(),
          };
          botJobs.set(roomId, job);
          // Never hold the room's serial queue while a worker thinks: ending,
          // loading or a simultaneous human choice must remain responsive.
          void botExecutor
            .plan(
              {
                game: current.game,
                playerId: bot.id,
                profile: bot.botProfile ?? DEFAULT_BOT_PROFILE,
                memory: bot.botMemory,
                roomId,
                packs: packsOf(current.fanCards ?? []).flatMap((hash) => {
                  const pack = loadedPack(hash);
                  return pack ? [{ hash, cards: pack.cards }] : [];
                }),
              },
              job.controller.signal,
            )
            .then(async (plan) => {
              const remaining = earliestAction - performance.now();
              if (remaining > 0)
                await waitForTurn(remaining, undefined, {
                  signal: job.controller.signal,
                });
              acceptBotPlan(roomId, bot.id, job, plan);
            })
            .catch((error: unknown) => {
              if (job.controller.signal.aborted || closing) return;
              if (!(error instanceof BotQueueFullError)) {
                console.error(
                  JSON.stringify({
                    event: "bot-worker-failed",
                    room: roomId,
                    revision: job.revision,
                    error: String(error),
                  }),
                );
                // A broken worker must not strand a game; a legal first choice
                // is the bounded fallback, never another synchronous AI search.
                acceptBotPlan(roomId, bot.id, job, null);
              }
            })
            .finally(() => {
              if (botJobs.get(roomId) === job) botJobs.delete(roomId);
              if (!closing) scheduleBot(roomId);
            });
        });
        if (!accepted) scheduleBot(roomId);
      },
      difficulty === "hard" ? 0 : delay,
    );
    timer.unref();
    botTimers.set(roomId, timer);
  }
  /** The planned move or, if the rules refuse it, the first legal one they accept. */
  function botMove(
    game: NonNullable<Room["game"]>,
    playerId: string,
    plan: BotPlan | null,
  ) {
    let refused: unknown;
    const attempt = (action: LegalAction, planned: boolean) => {
      try {
        const next = applyCommand(game, playerId, action.command);
        return { action, planned, game: next, refused };
      } catch (error) {
        refused ??= error;
      }
    };
    const planned = plan?.action && attempt(plan.action, true);
    if (planned) return planned;
    for (const action of projectView(game, playerId).actions) {
      const move = attempt(action, false);
      if (move) return move;
    }
    return { game: null, refused };
  }
  function acceptBotPlan(
    roomId: string,
    playerId: string,
    job: { revision: number; controller: AbortController },
    plan: BotPlan | null,
  ) {
    if (closing) return;
    serial(roomId, () => {
      const current = store.get(roomId);
      if (
        job.controller.signal.aborted ||
        !current?.game ||
        current.ended ||
        current.game.phase === "finished" ||
        current.revision !== job.revision ||
        !current.seats.some((s) => !s.bot && online(roomId, s.id))
      )
        return;
      const bot = current.seats.find((s) => s.id === playerId && s.bot);
      if (!bot) return;
      // Room revisions are monotonic even when a save restores an old game.
      const commandId = `bot-room-${current.revision}-${bot.id}`;
      const before = current.game;
      const move = botMove(before, bot.id, plan);
      if (move.refused || !move.game)
        console.error(
          JSON.stringify({
            event: "bot-move-refused",
            room: roomId,
            revision: current.revision,
            stuck: !move.game,
            error: String(move.refused),
          }),
        );
      if (!move.game) {
        // Asking again at this revision would only get the same answer.
        const stuck = stuckBots.get(roomId);
        if (stuck?.revision === current.revision) stuck.seats.add(bot.id);
        else
          stuckBots.set(roomId, {
            revision: current.revision,
            seats: new Set([bot.id]),
          });
        return;
      }
      const { command } = move.action;
      if (!move.planned) plan = null;
      current.game = move.game;
      // Journal entries the server writes after the command (a bot's persona
      // switch or remarks) are recorded with it, so a review replays them.
      const applied = current.game.log.length;
      if (plan) bot.botMemory = plan.memory;
      if (plan?.switched)
        current.game.log.push({
          seq: current.game.log.length + 1,
          round: current.game.round,
          actor: bot.id,
          text: switchNotice(plan.switched),
        });
      for (const remark of plan?.remarks ?? [])
        current.game.log.push({
          seq: current.game.log.length + 1,
          round: current.game.round,
          actor: bot.id,
          text: `「${remark}」`,
        });
      current.revision++;
      current.updatedAt = new Date().toISOString();
      store.atomic(() => {
        store.save(current, {
          playerId: bot.id,
          id: commandId,
          response: {
            type: "ack",
            requestId: commandId,
            revision: current.revision,
          },
        });
        store.record(
          current.id,
          commandRows(
            before,
            current.game!,
            bot.id,
            command,
            current.game!.log.slice(applied),
          ),
        );
      });
      broadcast(roomId);
    });
  }
  function rate(key: string, limit: number) {
    gate.rate(key, limit);
  }
  function audit(req: IncomingMessage, reason: string, status: number) {
    try {
      gate.rate("audit:" + clientAddress(req), 4);
    } catch {
      return;
    }
    console.warn(
      JSON.stringify({
        event: "security-rejection",
        ip: clientAddress(req),
        path: req.url?.split("?")[0].slice(0, 200),
        reason,
        status,
      }),
    );
  }
  const http = createServer(
    {
      maxHeaderSize: 8192,
      headersTimeout: 10000,
      requestTimeout: 15000,
      keepAliveTimeout: 5000,
      connectionsCheckingInterval: 1000,
    },
    async (req, res) => {
      for (const [key, value] of Object.entries(SECURITY_HEADERS))
        res.setHeader(key, value);
      try {
        if ((req.url?.length ?? 0) > 2048) {
          json(res, 414, { error: "请求地址过长" });
          return;
        }
        if (!originAllowed(req.headers.origin, req.headers.host)) {
          json(res, 403, { error: "请求来源不受信任" });
          return;
        }
        const url = new URL(
          req.url ?? "/",
          `http://${req.headers.host ?? "localhost"}`,
        );
        if (
          desktop &&
          url.pathname.startsWith("/online/") &&
          url.pathname.includes("/api/")
        ) {
          desktop.http(req, res, url);
          return;
        }
        if (url.pathname.startsWith("/api/"))
          rate("api:" + clientAddress(req), gate.limits.apiPerMinute);
        if (url.pathname.startsWith("/api/") && !compatible(req)) {
          json(res, 409, { error: "平台已更新，请返回客户端入口重新校验。" });
          return;
        }
        if (
          req.method === "GET" &&
          url.pathname === "/api/client" &&
          desktop?.local(req)
        ) {
          json(res, 200, desktop.settings);
          return;
        }
        const profile = /^\/api\/platform(?:\/rooms\/([A-Z0-9]{6}))?$/.exec(
          url.pathname,
        );
        if (req.method === "GET" && platform && profile) {
          if (!profile[1]) {
            json(res, 200, { build: platform });
            return;
          }
          const room = store.get(profile[1]);
          if (!room) {
            json(res, 404, { error: "房间不存在，请核对房间码。" });
            return;
          }
          json(res, 200, {
            build: platform,
            room: {
              id: room.id,
              oripathy: !!room.oripathy,
              rulesVersion:
                room.game?.rulesVersion ??
                (room.oripathy ? ORIPATHY_RULES_VERSION : RULES_VERSION),
              fanCards: room.fanCards ?? [],
            },
          });
          return;
        }
        if (url.pathname === "/api/health") {
          json(res, 200, {
            status: "ok",
            rulesVersion: RULES_VERSION,
            rooms: store.count(),
            uptime: Math.floor(process.uptime()),
            ...(desk && nearby(req) ? { aiDesk: true } : {}),
          });
          return;
        }
        if (desk && /^\/api\/ai(\/|$)/.test(url.pathname) && nearby(req)) {
          await desk.handle(req, res, url);
          return;
        }
        if (req.method === "GET" && url.pathname === "/api/lobby") {
          const raw = url.searchParams.get("players");
          const filters = lobbyFilters({
            mode: url.searchParams.get("mode") ?? "base",
            players: raw === null ? null : Number(raw),
          });
          const offset = Number(url.searchParams.get("offset") ?? 0);
          if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000)
            throw new RuleError("分页位置无效");
          const rooms = matching.rooms(filters);
          json(res, 200, {
            rooms: rooms.slice(offset, offset + 20),
            total: rooms.length,
            nextOffset: offset + 20 < rooms.length ? offset + 20 : null,
          });
          return;
        }
        const claimPath = /^\/api\/rooms\/([A-Z0-9]{6})\/claim$/.exec(
          url.pathname,
        );
        if (claimPath && (req.method === "GET" || req.method === "DELETE")) {
          if (req.headers["sec-fetch-site"] === "cross-site")
            throw new SecurityRejection(403, "请求来源不受信任");
          rate("claim-poll:" + clientAddress(req), 120);
          const token = claimToken(req);
          json(
            res,
            200,
            claimReply(
              req.method === "DELETE"
                ? claims.cancel(token, claimPath[1])
                : claims.poll(token, claimPath[1]),
            ),
          );
          return;
        }
        if (
          url.pathname === "/api/matchmaking" &&
          (req.method === "GET" || req.method === "DELETE")
        ) {
          if (req.headers["sec-fetch-site"] === "cross-site")
            throw new SecurityRejection(403, "请求来源不受信任");
          rate("match-poll:" + clientAddress(req), 120);
          const token = matchToken(req);
          json(
            res,
            200,
            req.method === "DELETE"
              ? matching.cancel(token)
              : matching.poll(token),
          );
          return;
        }
        if (
          req.method === "POST" &&
          (/^\/api\/rooms(?:\/[A-Z0-9]{6}\/(?:join|leave|claim))?$/.test(
            url.pathname,
          ) ||
            url.pathname === "/api/matchmaking" ||
            url.pathname === "/api/games" ||
            url.pathname === "/api/feedback" ||
            url.pathname === "/api/packs/check" ||
            url.pathname === "/api/packs")
        ) {
          const most = url.pathname === "/api/packs" ? PACK_BYTES : 16384;
          rate(`http:${clientAddress(req)}`, 60);
          if (
            !/^application\/json(?:\s*;|$)/i.test(
              req.headers["content-type"] ?? "",
            )
          ) {
            json(res, 415, { error: "请使用 JSON 提交请求" });
            return;
          }
          if (req.headers["sec-fetch-site"] === "cross-site") {
            json(res, 403, { error: "请求来源不受信任" });
            return;
          }
          if (Number(req.headers["content-length"] ?? 0) > most) {
            json(res, 413, { error: "请求太大" });
            return;
          }
          const chunks: Buffer[] = [];
          let size = 0;
          for await (const part of req) {
            size += part.length;
            if (size > most) {
              json(res, 413, { error: "请求太大" });
              return;
            }
            chunks.push(Buffer.from(part));
          }
          if (url.pathname === "/api/packs") {
            // Allow one full workshop per minute. The general HTTP limit still applies.
            rate("packs:" + clientAddress(req), 32);
            const { hash } = store.packs.add(
              Buffer.concat(chunks).toString("utf8"),
            );
            json(res, 201, { hash });
            return;
          }
          let input: Record<string, unknown>;
          try {
            input = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            if (!input || Array.isArray(input) || typeof input !== "object")
              throw new Error("Invalid body");
          } catch {
            json(res, 400, { error: "请求需要有效 JSON" });
            return;
          }
          if (url.pathname === "/api/packs/check") {
            const { hashes } = input;
            if (
              !Array.isArray(hashes) ||
              hashes.length > 32 ||
              !hashes.every(
                (h) => typeof h === "string" && /^[0-9a-f]{16}$/.test(h),
              )
            )
              throw new RuleError("请核对卡包编号，一次最多选择 32 个卡包");
            json(res, 200, {
              missing: store.packs.missing([...new Set<string>(hashes)]),
            });
            return;
          }
          if (url.pathname === "/api/feedback") {
            rate("feedback:" + clientAddress(req), 6);
            const { id, kind, message } = input;
            if (typeof id !== "string" || !/^[0-9a-f]{32}$/.test(id))
              throw new RuleError("来信编号无效");
            if (typeof kind !== "string" || !Object.hasOwn(feedbackKinds, kind))
              throw new RuleError("请选择来信类别");
            if (
              typeof message !== "string" ||
              !message.trim() ||
              message.length > feedbackLimit
            )
              throw new RuleError(`请输入 1 至 ${feedbackLimit} 字的来信`);
            const body = message.trim();
            const inserted = store.db
              .prepare(
                "INSERT INTO feedback (id,kind,message) VALUES (?,?,?) ON CONFLICT(id) DO NOTHING",
              )
              .run(id, kind, body).changes;
            if (
              !inserted &&
              !store.db
                .prepare(
                  "SELECT 1 FROM feedback WHERE id=? AND kind=? AND message=?",
                )
                .get(id, kind, body)
            )
              throw new RuleError("来信编号已使用");
            json(res, inserted ? 201 : 200, { id });
            return;
          }
          if (url.pathname === "/api/games") {
            json(res, 200, { games: ownGames(input.seats) });
            return;
          }
          if (/^\/api\/rooms\/[A-Z0-9]{6}\/leave$/.test(url.pathname)) {
            const id = url.pathname.split("/")[3];
            const token = /^Bearer (\S{16,256})$/.exec(
              req.headers.authorization ?? "",
            )?.[1];
            if (!token) throw new SecurityRejection(401, "席位凭证无效");
            const accepted = serial(id, () => {
              try {
                const room = store.get(id);
                const seat = room?.seats.find(
                  (s) => !s.bot && validToken(token, s.tokenHash),
                );
                if (!room || !seat) {
                  json(res, 401, { error: "席位凭证无效" });
                  return;
                }
                if (room.game) {
                  json(res, 409, { error: "对局已开始，席位已锁定" });
                  return;
                }
                matching.removeSeat(room, seat.id);
                for (const [ws, client] of clients)
                  if (client.roomId === id && client.playerId === seat.id) {
                    clients.delete(ws);
                    ws.close(4002, "Seat left");
                  }
                json(res, 200, { left: true });
                broadcast(id);
                matching.pump();
              } catch (error) {
                json(res, 400, {
                  error: error instanceof Error ? error.message : "离座失败",
                });
              }
            });
            if (!accepted)
              json(res, 429, { error: "房间操作较多，请稍后重试" });
            return;
          }
          const name = nickname(input.name);
          const claimed = /^\/api\/rooms\/([A-Z0-9]{6})\/claim$/.exec(
            url.pathname,
          );
          if (claimed) {
            rate("claim:" + clientAddress(req), 12);
            const token = claimToken(req);
            const id = claimed[1];
            const accepted = serial(id, () => {
              try {
                requireMods(store.get(id)?.fanCards, input.installed);
                const reply = claimReply(
                  claims.request(token, id, input.seatId, name),
                );
                json(res, reply.state === "pending" ? 202 : 200, reply);
              } catch (error) {
                json(
                  res,
                  error instanceof SecurityRejection ? error.status : 400,
                  {
                    error:
                      error instanceof Error ? error.message : "认领席位失败",
                  },
                );
              }
            });
            if (!accepted)
              json(res, 429, { error: "房间操作较多，请稍后重试" });
            return;
          }
          if (url.pathname === "/api/matchmaking") {
            rate(
              "match-register:" + clientAddress(req),
              gate.limits.roomsPerMinute,
            );
            json(
              res,
              200,
              matching.register(
                matchToken(req),
                clientAddress(req),
                name,
                lobbyFilters(input),
              ),
            );
            return;
          }
          const { seat, token } = credential(name);
          if (url.pathname === "/api/rooms") {
            rate("create:" + clientAddress(req), gate.limits.roomsPerMinute);
            if (store.count() >= gate.limits.maxRooms)
              throw new SecurityRejection(
                503,
                "房间容量已达上限，请联系管理员",
              );
            let id: string;
            do {
              id = randomBytes(4).toString("hex").slice(0, 6).toUpperCase();
            } while (store.get(id));
            const date = new Date().toISOString();
            if (Array.isArray(input.fanCards)) {
              const wanted = input.fanCards.filter(
                (v) => typeof v === "string",
              );
              if (packsOf(wanted).some((hash) => !store.packs.has(hash)))
                throw new RuleError("卡包还没有传到服务器，请重试");
              store.packs.ready(wanted);
            }
            const fanCards = fanSelection(input.fanCards);
            const mode = fanMode(fanCards, {
              expansion: input.expansion === true || input.oripathy === true,
              oripathy: input.oripathy === true,
              expert: input.oripathy === true && input.expert === true,
            });
            const targetPlayers = playerCount(input.targetPlayers);
            const trouble =
              targetPlayers && seatTrouble(targetPlayers, fanCards);
            if (trouble) throw new RuleError(trouble);
            const chosen = input.scenario ? scenarioOf(input.scenario) : null;
            const rules = chosen && tidyRules(chosen.rules);
            if (rules || chosenScenario(fanCards)) {
              const [short] = tableShortages(
                rules ?? undefined,
                { ...mode, fanCards },
                targetPlayers,
              );
              if (short) throw new RuleError(short);
            }
            const room: Room = {
              id,
              hostId: seat.id,
              ...mode,
              ...(rules ? { scenario: { name: chosen.name, rules } } : {}),
              pendingRulings: mode.oripathy && input.pendingRulings === true,
              fanCards,
              isPublic: input.isPublic === true,
              targetPlayers,
              revision: 0,
              seats: [seat],
              game: null,
              createdAt: date,
              updatedAt: date,
            };
            store.save(room);
            json(res, 201, { room: view(room, seat.id), token });
            return;
          }
          const id = url.pathname.split("/")[3];
          const accepted = serial(id, () => {
            try {
              const room = store.get(id);
              if (!room) {
                json(res, 404, { error: "房间不存在" });
                return;
              }
              requireMods(room.fanCards, input.installed);
              const savedToken = /^Bearer (\S{16,256})$/.exec(
                req.headers.authorization ?? "",
              )?.[1];
              const savedSeat =
                savedToken &&
                room.seats.find(
                  (s) => !s.bot && validToken(savedToken, s.tokenHash),
                );
              if (savedSeat) {
                json(res, 200, {
                  room: view(room, savedSeat.id),
                  token: savedToken,
                });
                return;
              }
              if (room.game) {
                json(res, 409, {
                  error: "对局已开始，席位已锁定",
                  claimable: room.seats
                    .filter((s) => !s.bot && !online(room.id, s.id))
                    .map((s) => ({ id: s.id, name: s.name })),
                });
                return;
              }
              if (room.seats.length >= capacity(room)) {
                json(res, 409, { error: "房间已经满员" });
                return;
              }
              if (room.seats.some((s) => s.name === name)) {
                json(res, 409, { error: "房间内已有同名玩家" });
                return;
              }
              if (input.publicJoin === true) {
                const filters = lobbyFilters(input);
                if (
                  !room.isPublic ||
                  !online(room.id, room.hostId) ||
                  modeFor(room) !== filters.mode ||
                  (filters.players !== null &&
                    ((room.targetPlayers != null &&
                      room.targetPlayers !== filters.players) ||
                      room.seats.length >= filters.players))
                ) {
                  json(res, 409, { error: "房间招募或筛选已改变，请刷新大厅" });
                  return;
                }
                if (room.targetPlayers == null && filters.players !== null) {
                  room.targetPlayers = filters.players;
                  for (const s of room.seats) if (!s.bot) s.ready = false;
                }
              }
              room.seats.push(seat);
              if (!room.seats.some((s) => s.id === room.hostId && !s.bot))
                room.hostId = seat.id;
              room.revision++;
              room.updatedAt = new Date().toISOString();
              store.save(room);
              json(res, 201, { room: view(room, seat.id), token });
              broadcast(id);
            } catch (error) {
              json(res, 400, {
                error: error instanceof Error ? error.message : "加入房间失败",
              });
            }
          });
          if (!accepted) json(res, 429, { error: "房间操作较多，请稍后重试" });
          return;
        }
        if (
          req.method === "GET" &&
          /^\/api\/rooms\/[A-Z0-9]{6}$/.test(url.pathname)
        ) {
          const room = store.get(url.pathname.split("/")[3]);
          if (!room) {
            json(res, 404, { error: "房间不存在" });
            return;
          }
          json(res, 200, view(room));
          return;
        }
        const packPath = /^\/api\/packs\/([0-9a-f]{16})$/.exec(url.pathname);
        const picture = PACK_PICTURE.exec(url.pathname);
        if (req.method === "GET" && (packPath || picture)) {
          const found = packPath
            ? store.packs.body(packPath[1])
            : store.packs.picture(picture![1], picture![2]);
          if (!found) {
            json(res, 404, { error: "卡包不存在" });
            return;
          }
          const body =
            typeof found === "string" ? Buffer.from(found) : found.body;
          // The address is made from the contents, so it never changes.
          res.writeHead(200, {
            "Content-Type":
              typeof found === "string"
                ? "application/json; charset=utf-8"
                : found.type,
            "Content-Length": body.length,
            "Cache-Control": "public, max-age=31536000, immutable",
          });
          res.end(body);
          return;
        }
        if (url.pathname.startsWith("/api/")) {
          json(res, 404, { error: "接口不存在" });
          return;
        }
        if (req.method !== "GET" && req.method !== "HEAD") {
          json(res, 405, { error: "请求方法不支持" });
          return;
        }
        if (
          url.pathname === RESOURCE_PACK_MANIFEST &&
          options.resourcePackCheck === false
        ) {
          json(res, 200, null);
          return;
        }
        let path: string;
        try {
          const pathname = decodeURIComponent(url.pathname);
          if (
            pathname.split("/").some((segment) => segment.startsWith(".")) ||
            (pathname.toLowerCase().startsWith("/resource-packs/") &&
              pathname !== RESOURCE_PACK_MANIFEST)
          ) {
            json(res, 404, { error: "文件不存在" });
            return;
          }
          path = resolve(root, "." + pathname);
        } catch {
          json(res, 400, { error: "文件地址无效" });
          return;
        }
        if (path !== root && !path.startsWith(root + sep)) {
          json(res, 403, { error: "文件地址无效" });
          return;
        }
        if (!existsSync(path) || !statSync(path).isFile()) {
          if (
            !(
              desktop?.local(req) &&
              /^\/(?:client|(?:local|online\/[a-f0-9]{16})(?:\/|\/room\/[a-zA-Z0-9]{6})?)$/.test(
                url.pathname,
              )
            ) &&
            url.pathname !== "/" &&
            !/^\/room\/[A-Z0-9]{6}$/i.test(url.pathname)
          ) {
            json(res, 404, { error: "文件不存在" });
            return;
          }
          path = resolve(root, "index.html");
        }
        if (!existsSync(path)) {
          json(res, 503, { error: "请先运行 pnpm build，或使用 pnpm dev" });
          return;
        }
        const mime: Record<string, string> = {
          ".html": "text/html; charset=utf-8",
          ".js": "text/javascript; charset=utf-8",
          ".css": "text/css; charset=utf-8",
          ".png": "image/png",
          ".webp": "image/webp",
          ".svg": "image/svg+xml",
          ".json": "application/json; charset=utf-8",
          ".ico": "image/x-icon",
          ".woff2": "font/woff2",
          ".mp3": "audio/mpeg",
          ".ogg": "audio/ogg",
          ".wav": "audio/wav",
          ".m4a": "audio/mp4",
        };
        const size = statSync(path).size;
        const type = mime[extname(path)] ?? "application/octet-stream";
        const rangeSupported = type.startsWith("audio/");
        const range =
          rangeSupported && req.method === "GET" && !req.headers["if-range"]
            ? mediaRange(req.headers.range, size)
            : null;
        if (range === "unsatisfiable") {
          res.writeHead(416, {
            ...SECURITY_HEADERS,
            "Accept-Ranges": "bytes",
            "Content-Range": `bytes */${size}`,
            "Content-Length": 0,
          });
          res.end();
          return;
        }
        res.writeHead(range ? 206 : 200, {
          ...SECURITY_HEADERS,
          ...(rangeSupported ? { "Accept-Ranges": "bytes" } : {}),
          ...(range
            ? { "Content-Range": `bytes ${range.start}-${range.end}/${size}` }
            : {}),
          "Content-Length": range ? range.end - range.start + 1 : size,
          "Content-Type": type,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control":
            url.pathname === RESOURCE_PACK_MANIFEST
              ? "no-store"
              : extname(path) === ".html"
                ? "no-cache"
                : "public, max-age=3600",
        });
        if (req.method === "HEAD") res.end();
        else {
          const stream = createReadStream(path, range ?? undefined);
          res.once("close", () => stream.destroy());
          stream.on("error", () => res.destroy()).pipe(res);
        }
      } catch (error) {
        json(
          res,
          error instanceof SecurityRejection
            ? error.status
            : error instanceof RuleError
              ? 400
              : 500,
          {
            error:
              error instanceof RuleError || error instanceof SecurityRejection
                ? error.message
                : "服务处理失败",
          },
        );
        if (error instanceof SecurityRejection)
          audit(req, error.message, error.status);
        else if (!(error instanceof RuleError)) console.error(error);
      }
    },
  );
  const wsServer = new WebSocketServer({
    noServer: true,
    maxPayload: 16384,
    // Views contain repeated board data and history. Compress each private view
    // independently, with bounded zlib concurrency and no shared dictionary.
    perMessageDeflate: {
      serverNoContextTakeover: true,
      clientNoContextTakeover: true,
      concurrencyLimit: 2,
      threshold: 1024,
      zlibDeflateOptions: { level: 3, memLevel: 7 },
    },
  });
  http.maxHeadersCount = 64;
  http.maxConnections = 256;
  http.on("upgrade", (req, socket, head) => {
    try {
      if (desktop && req.url?.startsWith("/online/")) {
        desktop.upgrade(req, socket, head);
        return;
      }
      if (
        !compatible(req) ||
        new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`)
          .pathname !== "/ws" ||
        !originAllowed(req.headers.origin, req.headers.host)
      ) {
        socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
        socket.destroy();
        return;
      }
      rate("connect:" + clientAddress(req), gate.limits.connectionsPerMinute);
      const release = gate.reserve(clientAddress(req));
      socket.once("close", release);
      wsServer.handleUpgrade(req, socket, head, (ws) =>
        wsServer.emit("connection", ws, req),
      );
    } catch (error) {
      if (error instanceof SecurityRejection) {
        audit(req, error.message, error.status);
        socket.write(
          "HTTP/1.1 " +
            error.status +
            " Too Many Requests\r\nConnection: close\r\nRetry-After: 60\r\n\r\n",
        );
      }
      socket.destroy();
    }
  });
  wsServer.on("connection", (ws, req) => {
    let malformed = 0;
    function rejectSocket(code: number, reason: string) {
      ws.close(code, reason);
      const timer = setTimeout(() => ws.terminate(), 2000);
      timer.unref();
      ws.once("close", () => clearTimeout(timer));
    }
    const authTimer = setTimeout(() => {
      if (!clients.has(ws)) rejectSocket(1008, "Authentication required");
    }, 10000);
    authTimer.unref();
    ws.on("pong", () => {
      const c = clients.get(ws);
      if (c) c.alive = true;
    });
    ws.on("message", (raw, binary) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      if (binary) {
        rejectSocket(1003, "Text JSON messages required");
        return;
      }
      try {
        rate("messages:" + clientAddress(req), gate.limits.messagesPerMinute);
      } catch {
        audit(req, "websocket-message-rate", 429);
        rejectSocket(1008, "Too many messages");
        return;
      }
      let message: Record<string, any>;
      try {
        message = JSON.parse(raw.toString());
        if (
          !message ||
          Array.isArray(message) ||
          typeof message.type !== "string"
        )
          throw new Error();
      } catch {
        audit(req, "malformed-websocket-message", 400);
        send(ws, { type: "error", message: "消息格式无效" });
        if (++malformed >= 3) rejectSocket(1008, "Malformed messages");
        return;
      }
      if (message.type === "hello") {
        try {
          if (clients.has(ws)) throw new RuleError("此连接已经验证身份");
          rate(`ws-auth:${clientAddress(req)}`, 120);
          if (
            typeof message.roomId !== "string" ||
            typeof message.token !== "string" ||
            message.token.length > 256
          )
            throw new RuleError("席位凭证无效");
          const room = store.get(message.roomId);
          if (!room) throw new RuleError("房间不存在");
          const seat = room.seats.find(
            (s) => !s.bot && validToken(message.token, s.tokenHash),
          );
          if (!seat) throw new RuleError("席位凭证无效");
          requireMods(room.fanCards, message.installed);
          for (const [other, c] of clients)
            if (
              other !== ws &&
              c.roomId === room.id &&
              c.playerId === seat.id
            ) {
              clients.delete(other);
              other.close(4001, "Seat opened in another tab");
            }
          clients.set(ws, {
            roomId: room.id,
            playerId: seat.id,
            alive: true,
            ...(message.stateSync === STATE_SYNC_VERSION
              ? { state: new StateSender() }
              : {}),
          });
          matching.claim(message.token, room.id, seat.id);
          clearTimeout(authTimer);
          broadcast(room.id);
          const history = chats.get(room.id);
          if (room.game && history?.length)
            send(ws, {
              type: "chat-history",
              lines: history,
              cooldownMs: chatCooldown(history, seat.id, Date.now()),
            });
          // Requests made while this player was away still wait for an answer.
          for (const claim of claims.open(room.id, seat.id))
            send(ws, claimPrompt(claim));
        } catch (error) {
          send(ws, {
            type: "error",
            message: error instanceof Error ? error.message : "身份验证失败",
            fatal: true,
          });
          rejectSocket(1008, "Authentication failed");
        }
        return;
      }
      const client = clients.get(ws);
      if (!client) {
        send(ws, { type: "error", message: "请先验证席位" });
        return;
      }
      if (message.type === "chat") {
        try {
          const lines = chats.get(client.roomId) ?? [];
          const now = Date.now();
          const cooldownMs = chatCooldown(lines, client.playerId, now);
          if (cooldownMs > 0) {
            send(ws, { type: "chat-cooldown", cooldownMs });
            return;
          }
          rate(`chat:${client.playerId}`, 30);
          const text =
            typeof message.text === "string" ? message.text.trim() : "";
          if (
            !text ||
            text.length > CHAT_LIMIT ||
            /[\u0000-\u001f\u007f]/.test(text)
          )
            throw new RuleError(`请输入 1–${CHAT_LIMIT} 个字符的单行消息`);
          const room = store.get(client.roomId);
          if (!room?.game) throw new RuleError("开局后可在棋桌聊天");
          const seat = room.seats.find(
            (s) => s.id === client.playerId && !s.bot,
          );
          if (!seat) throw new RuleError("当前席位已失效");
          greetOnce(room, text);
          const accepted = publishChat(room.id, seat, text, now);
          const remaining = chatCooldown(accepted, seat.id, now);
          if (remaining > 0)
            send(ws, { type: "chat-cooldown", cooldownMs: remaining });
        } catch (error) {
          send(ws, {
            type: "error",
            message: error instanceof Error ? error.message : "发送失败",
          });
        }
        return;
      }
      if (message.type === "seat-claim-decision") {
        const requestId = message.requestId;
        const accepted = serial(client.roomId, () => {
          try {
            rate(`seat:${client.playerId}`, 600);
          } catch (error) {
            send(ws, {
              type: "error",
              message: error instanceof Error ? error.message : "操作过于频繁",
            });
            return;
          }
          if (
            !claims.decide(
              client.roomId,
              client.playerId,
              requestId,
              message.approve === true,
            )
          )
            send(ws, { type: "seat-claim-closed", requestId });
        });
        if (!accepted)
          send(ws, { type: "error", message: "房间操作较多，请稍后重试" });
        return;
      }
      if (message.type === "review") {
        // Read only: rebuild a finished game at one journal entry and send
        // it to this player alone. Nothing is saved and no revision moves.
        const seq = message.seq;
        try {
          rate(`review:${client.playerId}`, 240);
          const room = store.get(client.roomId);
          if (!room?.game) throw new RuleError("对局尚未开始");
          if (room.game.phase !== "finished" && !room.ended)
            throw new RuleError("对局结束后才能复盘");
          const entry = Number.isSafeInteger(seq)
            ? room.game.log[seq - 1]
            : undefined;
          if (
            !entry ||
            (entry.visibility && !entry.visibility.includes(client.playerId))
          )
            throw new RuleError("没有这条日志");
          const state = rebuild(store.history(room.id), room.game, seq);
          send(
            ws,
            state
              ? {
                  type: "review",
                  seq,
                  view: reviewView(state, client.playerId),
                }
              : {
                  type: "review",
                  seq,
                  missing:
                    "这条记录时的棋桌无法重建：本局的操作记录不完整（例如开局早于复盘功能上线），不能用现在的棋桌代替。",
                },
          );
        } catch (error) {
          send(ws, {
            type: "review",
            seq,
            missing: error instanceof Error ? error.message : "复盘暂时不可用",
          });
        }
        return;
      }
      const receivedAt = performance.now();
      const accepted = serial(client.roomId, () => {
        const startedAt = performance.now();
        let saveMs = 0;
        let outcome = "rejected";
        let revision: number | undefined;
        let writes: (() => void) | undefined;
        let history: Omit<HistoryRow, "seq">[] = [];
        try {
          rate(`seat:${client.playerId}`, 600);
          if (
            typeof message.requestId !== "string" ||
            !/^[\w-]{8,80}$/.test(message.requestId)
          )
            throw new RuleError("指令编号无效");
          const room = store.get(client.roomId);
          if (!room) throw new RuleError("房间不存在");
          if (!room.seats.some((s) => s.id === client.playerId))
            throw new RuleError("已离开此席位");
          revision = room.revision;
          const replay = store.replay(
            room.id,
            client.playerId,
            message.requestId,
          );
          if (replay) {
            outcome = "replayed";
            send(ws, replay);
            sendState(ws, room, client);
            return;
          }
          if (store.countCommands(room.id) >= gate.limits.maxRoomCommands)
            throw new SecurityRejection(
              429,
              "对局指令记录已达安全上限，请联系管理员",
            );
          const choiceToken =
            message.type === "command" && room.game
              ? getParallelChoiceToken(room.game, client.playerId)
              : null;
          const sameChoice =
            choiceToken !== null && message.choiceToken === choiceToken;
          // A friend's submission may advance the room while this seat's plan is
          // unchanged. Never reuse a token after this seat changes its own plan,
          // confirms, or enters another phase, even at the latest room revision.
          if (
            (message.choiceToken !== undefined && !sameChoice) ||
            (!TABLE_ACTIONS.includes(message.type) &&
              message.revision !== room.revision &&
              !(
                sameChoice &&
                Number.isSafeInteger(message.revision) &&
                message.revision >= 0 &&
                message.revision < room.revision
              ))
          )
            throw new RuleError("房间状态已更新，请使用最新状态重试");
          if (message.type === "ready") {
            if (room.game) throw new RuleError("对局已经开始");
            if (typeof message.ready !== "boolean")
              throw new RuleError("准备状态无效");
            room.seats.find((s) => s.id === client.playerId)!.ready =
              message.ready;
          } else if (message.type === "lobby-settings") {
            if (client.playerId !== room.hostId)
              throw new RuleError("只有房主可以调整招募");
            if (room.game) throw new RuleError("开局后不能调整招募");
            if (typeof message.isPublic !== "boolean")
              throw new RuleError("招募设置无效");
            const target = playerCount(message.targetPlayers);
            if (
              room.seats.length >
              (target ?? Math.max(...seatsOf(room.fanCards)))
            )
              throw new RuleError("目标人数不能少于已入座人数");
            const trouble = target && seatTrouble(target, room.fanCards);
            if (trouble) throw new RuleError(trouble);
            if ((room.targetPlayers ?? null) !== target)
              for (const seat of room.seats) if (!seat.bot) seat.ready = false;
            room.isPublic = message.isPublic;
            room.targetPlayers = target;
          } else if (
            message.type === "add-bot" ||
            message.type === "remove-bot"
          ) {
            if (client.playerId !== room.hostId)
              throw new RuleError("只有房主可以安排人机席位");
            if (room.game) throw new RuleError("开局后不能变更人机席位");
            if (message.type === "add-bot") {
              if (room.seats.length >= capacity(room))
                throw new RuleError("房间已经满员");
              let number = 1;
              while (room.seats.some((s) => s.name === `人机企业家 ${number}`))
                number++;
              const { seat } = credential(`人机企业家 ${number}`);
              room.seats.push({
                ...seat,
                bot: true,
                ready: true,
                botProfile: botProfile(message, room.expansion),
              });
            } else {
              const seat = room.seats.find(
                (s) => s.id === message.playerId && s.bot,
              );
              if (!seat) throw new RuleError("只能移除人机席位");
              room.seats = room.seats.filter((s) => s.id !== seat.id);
            }
          } else if (message.type === "start") {
            if (client.playerId !== room.hostId)
              throw new RuleError("只有房主可以开始");
            if (room.game) throw new RuleError("对局已经开始");
            if (room.targetPlayers && room.seats.length !== room.targetPlayers)
              throw new RuleError(
                `本桌约定 ${room.targetPlayers} 人，请等候所有席位入座`,
              );
            if (
              room.seats.length < 2 ||
              !room.seats.every(
                (s) => s.ready && (s.bot || online(room.id, s.id)),
              )
            )
              throw new RuleError("需要至少两位玩家，且全部在线并已准备");
            room.game = createGame(room.seats, {
              expansion: room.expansion,
              oripathy: room.oripathy,
              expert: room.expert,
              pendingRulings: room.pendingRulings,
              fanCards: room.fanCards,
              rules: room.scenario?.rules,
              seed: randomBytes(4).readUInt32LE(),
              // Seats follow join order, so the host would always start.
              first: randomInt(room.seats.length),
            });
            history = [snapshotRow("start", room.game)];
          } else if (message.type === "command") {
            if (!room.game) throw new RuleError("对局尚未开始");
            if (room.ended) throw new RuleError("本局已经结束");
            if (
              ![RULES_VERSION, ORIPATHY_RULES_VERSION].includes(
                room.game.rulesVersion,
              )
            )
              throw new RuleError(
                "此存档使用其他规则版本，请使用对应版本的服务继续对局",
              );
            if (!message.command || typeof message.command !== "object")
              throw new RuleError("行动指令无效");
            const before = room.game;
            room.game = applyCommand(
              room.game,
              client.playerId,
              message.command as Command,
            );
            history = commandRows(
              before,
              room.game,
              client.playerId,
              message.command as Command,
            );
          } else if (TABLE_ACTIONS.includes(message.type)) {
            const before = room.game;
            writes = tableAction(room, client.playerId, message, {
              store,
              online,
              now: Date.now,
            });
            // Loading a save starts the game again from that snapshot.
            if (room.game && room.game !== before)
              history = [snapshotRow("load", room.game)];
          } else throw new RuleError("未知房间操作");
          room.revision++;
          revision = room.revision;
          room.updatedAt = new Date().toISOString();
          const response = {
            type: "ack",
            requestId: message.requestId,
            revision: room.revision,
          };
          const saveStarted = performance.now();
          store.atomic(() => {
            writes?.();
            store.record(room.id, history);
            store.save(room, {
              playerId: client.playerId,
              id: message.requestId,
              response,
            });
          });
          saveMs = performance.now() - saveStarted;
          outcome = "applied";
          send(ws, response);
          broadcast(room.id);
        } catch (error) {
          send(ws, {
            type: "error",
            requestId: message.requestId,
            message: error instanceof Error ? error.message : "行动处理失败",
          });
          const room = store.get(client.roomId);
          if (room) sendState(ws, room, client);
          if (error instanceof SecurityRejection)
            audit(req, error.message, error.status);
          else if (!(error instanceof RuleError))
            console.error(
              JSON.stringify({
                event: "command-error",
                room: client.roomId,
                requestId: message.requestId,
                error: String(error),
              }),
            );
        } finally {
          const finishedAt = performance.now();
          if (finishedAt - receivedAt >= 250)
            console.warn(
              JSON.stringify({
                event: "slow-room-command",
                room: client.roomId,
                requestId:
                  typeof message.requestId === "string" &&
                  /^[\w-]{8,80}$/.test(message.requestId)
                    ? message.requestId
                    : undefined,
                revision,
                outcome,
                queueMs: Math.round(startedAt - receivedAt),
                processMs: Math.round(finishedAt - startedAt),
                saveMs: Math.round(saveMs),
              }),
            );
        }
      });
      if (!accepted)
        send(ws, {
          type: "error",
          requestId: message.requestId,
          message: "房间操作较多，请稍后重试",
        });
    });
    ws.on("close", () => {
      clearTimeout(authTimer);
      const client = clients.get(ws);
      clients.delete(ws);
      if (client) broadcast(client.roomId);
    });
    ws.on("error", () => ws.terminate());
  });
  const heartbeat = setInterval(() => {
    for (const [ws, c] of clients) {
      if (!c.alive) {
        ws.terminate();
        continue;
      }
      c.alive = false;
      ws.ping();
    }
  }, 30000);
  heartbeat.unref();
  const matchTimer = setInterval(() => {
    if (closing) return;
    try {
      matching.pump();
    } catch (error) {
      console.error(
        JSON.stringify({
          event: "matchmaking-failed",
          message: error instanceof Error ? error.message : String(error),
        }),
      );
    }
  }, 5000);
  matchTimer.unref();
  let backupTask: Promise<void> | null = null;
  const backupTimer = options.backupDirectory
    ? setInterval(() => {
        if (closing || backupTask) return;
        backupTask = store
          .backup(options.backupDirectory!, {
            automatic: true,
            keep: options.backupRetention ?? 7,
          })
          .then((path) =>
            console.info(JSON.stringify({ event: "backup", path })),
          )
          .catch((error) =>
            console.error(
              JSON.stringify({ event: "backup-error", message: String(error) }),
            ),
          )
          .finally(() => {
            backupTask = null;
          });
      }, options.backupIntervalMs ?? 86400000)
    : null;
  backupTimer?.unref();
  return {
    http,
    store,
    wsServer,
    async close() {
      closing = true;
      for (const timer of greetings) clearTimeout(timer);
      greetings.clear();
      for (const timer of botTimers.values()) clearTimeout(timer);
      botTimers.clear();
      for (const job of botJobs.values()) job.controller.abort();
      botJobs.clear();
      clearInterval(heartbeat);
      clearInterval(matchTimer);
      if (backupTimer) clearInterval(backupTimer);
      for (const ws of wsServer.clients) ws.terminate();
      await new Promise<void>((resolve) => wsServer.close(() => resolve()));
      await new Promise<void>((resolve) => http.close(() => resolve()));
      await Promise.all(queues.values());
      await botExecutor.close();
      await desk?.close();
      await backupTask;
      store.close();
    },
  };
}
