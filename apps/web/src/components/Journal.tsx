import {
  useMemo,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import type {
  GameEvent,
  PlayerView,
  Resource,
  Wallet,
} from "../../../../packages/rules/src/types.ts";
import {
  PLAYER_COLORS,
  RESOURCES,
  RESOURCE_NAMES,
  ROLES,
} from "../../../../packages/rules/src/data.ts";
import { assetUrl } from "../resource-media.ts";
import { Modal } from "./Modal.tsx";

type Change = {
  playerId: string;
  parts: { resource: Resource; delta: number; after: number }[];
};
export type JournalRow = {
  event: GameEvent;
  /** The round, phase and turn this entry opens, when it starts a new one. */
  heading?: string;
  /** The heading opens a new round, not just a new phase or turn. */
  newRound?: boolean;
  /** Resources that changed with this entry, and what each player has left. */
  changes: Change[];
};

/**
 * Harvest planning steps: picking and dropping sites before the plan is
 * confirmed. The confirmed plan and its payments stay in the log.
 */
const PLANNING = [
  /^[A-Z]-\d{2} · .+ · 总路费 \d+/,
  /^撤回 \S+ 的采集选择$/,
  /^清空本次采集选择$/,
];
const isPlanning = (e: GameEvent) =>
  !e.wallets && PLANNING.some((re) => re.test(e.text));
/** The engine's own "round N, turn 1" line: the heading already says it. */
const TURN_START = /^第 \d+ 回合 · 第 \d+ 轮行动$/;
/** A role used for its strategy or tactic, as the engine logs it. */
const ROLE_USE = /^使用 .+ · (策略|计谋|策略后计谋|计谋后策略)$/;
const ROLE_SIDES = /(策略|计谋)/;
/**
 * A role card used: its face and its sides picked out, so it does not drown
 * among the placements and payments it brings.
 */
function RoleUse({ text }: { text: string }) {
  const [, name, mode] = /^使用 (.+) · (.+)$/.exec(text)!;
  const role = ROLES.find((r) => r.name === name);
  return (
    <span className="journal-role">
      {role && <img src={assetUrl(role.image)} alt="" draggable={false} />}
      使用 <b>{name}</b> ·{" "}
      {mode.split(ROLE_SIDES).map((part, i) =>
        i % 2 ? (
          <span
            key={i}
            className="journal-role-side"
            data-side={part === "策略" ? "strategy" : "tactic"}
          >
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </span>
  );
}
/** Role cards taken back to hand before the usual time. */
const RECALL =
  /^(手牌用完，)?回收 \d+ 张角色牌$|^收回 .+，其余 \d+ 张手牌移入弃牌区$/;
/** A role card leaving play: removed from the game, or its lasting effect over. */
const ROLE_EXIT = /^.+ (移出游戏|的持续效果结束(，.+)?)$/;
/** A role card staying on the table with a lasting effect. */
const ROLE_LASTING = /^.+ 的持续效果生效$/;
/** An entry that records a facility actually built, not the action choice. */
const isBuild = (text: string) => /^建设 (?!·)/.test(text);
/** Map slots count from one on the table: 「D-03 · 格 0」 reads 「D-03 · 第 1 格」. */
const readable = (text: string) =>
  text.replace(/ · 格 (\d+)/g, (_, n: string) => ` · 第 ${Number(n) + 1} 格`);

/**
 * What a placement, removal, move or swap of influence did, picked out with
 * its own mark and colour so the four read apart at a glance. The colours
 * (violet, raspberry, ink, olive) stay clear of the players' own colours.
 */
const INFLUENCE_VERBS = {
  放置: { verb: "place", mark: "＋" },
  移除: { verb: "remove", mark: "－" },
  移动: { verb: "move", mark: "→" },
  替换: { verb: "replace", mark: "⇄" },
} as const;
const INFLUENCE_PHRASE =
  /((?:放置|移除|移动|替换)(?:一次|两次|一个|两个|\s*\d+\s*次|\s*\d+\s*个)?(?:自己的|岩蹄安保|安保|帮派)?影响力)/;
type Seat = { name: string; seat: number };
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Player names in the text, in their seat colours. */
function Names({ text, players }: { text: string; players: Seat[] }) {
  const named = players.filter((p) => p.name);
  if (!named.length) return <>{text}</>;
  const pattern = new RegExp(
    `(${[...named]
      .sort((a, b) => b.name.length - a.name.length)
      .map((p) => escape(p.name))
      .join("|")})`,
  );
  return (
    <>
      {text.split(pattern).map((part, i) => {
        const p = i % 2 ? named.find((v) => v.name === part) : undefined;
        return p ? (
          <span
            key={i}
            className="journal-name"
            style={{ "--seat-color": PLAYER_COLORS[p.seat] } as CSSProperties}
          >
            {part}
          </span>
        ) : (
          part
        );
      })}
    </>
  );
}
/** A stretch of text with its influence actions picked out, or not. */
function Phrases({
  text,
  players,
  chips,
}: {
  text: string;
  players: Seat[];
  chips: boolean;
}) {
  if (!chips) return <Names text={text} players={players} />;
  return (
    <>
      {text.split(INFLUENCE_PHRASE).map((part, i) => {
        const kind =
          i % 2
            ? INFLUENCE_VERBS[part.slice(0, 2) as keyof typeof INFLUENCE_VERBS]
            : undefined;
        return kind ? (
          <span key={i} className="influence-verb" data-verb={kind.verb}>
            <i aria-hidden="true">{kind.mark}</i>
            {part}
          </span>
        ) : (
          <Names key={i} text={part} players={players} />
        );
      })}
    </>
  );
}
/**
 * One log entry's text. A choice reads as its question, then what was
 * chosen; only the chosen option is picked out, since the question just
 * lists what could be done.
 */
export function JournalText({
  text,
  answer,
  players = [],
}: {
  text: string;
  answer?: number;
  players?: Seat[];
}) {
  if (!answer || text.slice(answer - 3, answer) !== " → ")
    return <Phrases text={readable(text)} players={players} chips />;
  const question = text.slice(0, answer - 3);
  return (
    <>
      <Phrases text={readable(question)} players={players} chips={false} />
      <span className="journal-chose">
        {/[：？。，]$/.test(question) ? "" : "，"}选了
      </span>{" "}
      <Phrases text={readable(text.slice(answer))} players={players} chips />
    </>
  );
}
const PHASES: Record<string, string> = {
  setup: "开局",
  select: "盖放角色",
  harvest: "采集",
  cleanup: "收尾",
  finished: "终局",
};
function stage(e: GameEvent) {
  if (e.stage) return e.stage;
  if (e.phase === "actions") return `第 ${e.lap ?? 1} 行动轮`;
  return e.phase ? (PHASES[e.phase] ?? "") : "";
}
/**
 * The log in the order things happened, with a heading at each new round,
 * phase and turn, and every change of resources shown with what is left.
 * Balances come from the entries themselves; older saves just lack them.
 */
export function journalRows(game: PlayerView): JournalRow[] {
  const last: Record<string, Wallet> = {};
  let key = "";
  const rows: JournalRow[] = [];
  for (const event of game.log) {
    const changes: Change[] = [];
    for (const [playerId, wallet] of Object.entries(event.wallets ?? {})) {
      const before = last[playerId];
      last[playerId] = wallet;
      if (!before) continue;
      const parts = RESOURCES.flatMap((resource) => {
        const delta = wallet[resource] - before[resource];
        return delta ? [{ resource, delta, after: wallet[resource] }] : [];
      });
      if (parts.length) changes.push({ playerId, parts });
    }
    // The actor's own change first.
    changes.sort(
      (a, b) =>
        Number(b.playerId === event.actor) - Number(a.playerId === event.actor),
    );
    if ((isPlanning(event) || TURN_START.test(event.text)) && !changes.length)
      continue;
    const next = `${event.round}|${stage(event)}`;
    const heading =
      next !== key
        ? `第 ${event.round} 回合${stage(event) ? ` · ${stage(event)}` : ""}`
        : undefined;
    const newRound = !!heading && !key.startsWith(`${event.round}|`);
    key = next;
    rows.push({ event, heading, newRound, changes });
  }
  return rows;
}

function PlayerName({ game, id }: { game: PlayerView; id: string }) {
  const p = game.players.find((v) => v.id === id);
  if (!p) return null;
  return (
    <strong
      className="journal-player"
      style={{ "--seat-color": PLAYER_COLORS[p.seat] } as CSSProperties}
    >
      {p.name}
    </strong>
  );
}
function Changes({ game, row }: { game: PlayerView; row: JournalRow }) {
  if (!row.changes.length) return null;
  return (
    <span className="journal-changes">
      {row.changes.map((c) => (
        <span key={c.playerId} className="journal-change">
          {c.playerId !== row.event.actor && (
            <PlayerName game={game} id={c.playerId} />
          )}
          {c.parts.map((part) => (
            <span
              key={part.resource}
              className={part.delta > 0 ? "is-gain" : "is-loss"}
            >
              {RESOURCE_NAMES[part.resource]} {part.delta > 0 ? "+" : "−"}
              {Math.abs(part.delta)}，{part.delta > 0 ? "现有" : "剩"}{" "}
              {part.after}
            </span>
          ))}
        </span>
      ))}
    </span>
  );
}
export type JournalFilter = "all" | "role" | "build" | "influence" | "recap";
export const JOURNAL_FILTERS: { id: JournalFilter; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "role", label: "角色" },
  { id: "build", label: "建设" },
  { id: "influence", label: "影响力" },
  { id: "recap", label: "对手回顾" },
];
const ROLE_ENTRY = /^(盖放|招募|退役)/;
const BUILD_ENTRY = /^(建设|宣告)/;
function matchesFilter(text: string, filter: JournalFilter): boolean {
  if (filter === "role")
    return [ROLE_USE, RECALL, ROLE_EXIT, ROLE_LASTING, ROLE_ENTRY].some((r) =>
      r.test(text),
    );
  if (filter === "build") return isBuild(text) || BUILD_ENTRY.test(text);
  return filter !== "influence" || text.includes("影响力");
}

function Entry({
  game,
  row,
  onReview,
  reviewing,
}: {
  game: PlayerView;
  row: JournalRow;
  onReview?: (seq: number) => void;
  reviewing?: number | null;
}) {
  const e = row.event;
  const actor = game.players.find((p) => p.id === e.actor)?.name;
  // After the game, each entry opens the table as it stood then.
  const review = onReview
    ? {
        role: "button",
        tabIndex: 0,
        "aria-pressed": reviewing === e.seq,
        "aria-label": `回看第 ${e.round} 回合：${actor ? `${actor} ` : ""}${readable(e.text)}`,
        title: "回看这一条记录时的棋桌",
        onClick: () => onReview(e.seq),
        onKeyDown: (event: KeyboardEvent) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          onReview(e.seq);
        },
      }
    : {};
  return (
    <div
      className={`journal-entry ${ROLE_USE.test(e.text) ? "is-role-use" : ""} ${isBuild(e.text) ? "is-build" : ""} ${onReview ? "is-reviewable" : ""} ${reviewing === e.seq ? "is-reviewing" : ""}`}
      data-seq={e.seq}
      {...review}
    >
      <span className="journal-round">{String(e.round).padStart(2, "0")}</span>
      <p>
        {e.actor && (
          <>
            <PlayerName game={game} id={e.actor} />{" "}
          </>
        )}
        {ROLE_USE.test(e.text) ? (
          <RoleUse text={e.text} />
        ) : (
          <JournalText text={e.text} answer={e.answer} players={game.players} />
        )}
        <Changes game={game} row={row} />
      </p>
    </div>
  );
}

/** How many of the latest entries the journal shows before asking. */
const JOURNAL_LATEST = 200;

/** The whole log, newest at the bottom, with turn headings and balances. */
export function Journal({
  game,
  onSummary,
  onReview,
  reviewing,
  showAll = false,
  filter = "all",
}: {
  game: PlayerView;
  /** Show every entry at once, as a search through the journal needs. */
  showAll?: boolean;
  onSummary?: (round: number) => void;
  /** After the game: open the table as it stood at an entry. */
  onReview?: (seq: number) => void;
  /** The entry being reviewed, if any. */
  reviewing?: number | null;
  /** Only the entries of one kind; the rounds' summaries stay out then. */
  filter?: JournalFilter;
}) {
  const all = useMemo(() => journalRows(game), [game.log]);
  const rows = useMemo(
    () =>
      filter === "all"
        ? all
        : all.filter((r) => matchesFilter(r.event.text, filter)),
    [all, filter],
  );
  const finished = (round: number) =>
    round >= 1 && (round < game.round || game.phase === "finished");
  const [everything, setEverything] = useState(false);
  // The latest entries keep the drawer light; earlier ones are a click away,
  // and an entry under review is always on the page.
  const cut = Math.max(0, rows.length - JOURNAL_LATEST);
  const reviewedAt = rows.findIndex((r) => r.event.seq === reviewing);
  const whole =
    everything ||
    showAll ||
    filter !== "all" ||
    (reviewedAt >= 0 && reviewedAt < cut);
  const shown = whole ? rows : rows.slice(cut);
  return (
    <>
      {!whole && cut > 0 && (
        <button
          className="subtle-button journal-earlier"
          onClick={() => setEverything(true)}
        >
          显示更早的 {cut} 条记录
        </button>
      )}
      {filter !== "all" && !shown.length && (
        <p className="journal-empty">还没有这一类记录。</p>
      )}
      {shown.map((row, i) => {
        const after = shown[i + 1]?.event.round;
        const ends =
          filter === "all" &&
          finished(row.event.round) &&
          (after === undefined ? true : after !== row.event.round);
        return (
          <div key={row.event.seq}>
            {row.heading && (
              <h3
                className={`journal-heading ${row.newRound ? "is-round" : ""}`}
              >
                {row.heading}
              </h3>
            )}
            <Entry
              game={game}
              row={row}
              onReview={onReview}
              reviewing={reviewing}
            />
            {ends && onSummary && (
              <button
                className="journal-summary-link"
                onClick={() => onSummary(row.event.round)}
              >
                第 {row.event.round} 回合小结 ↗
              </button>
            )}
          </div>
        );
      })}
    </>
  );
}

/** What each of the others did since your own last step, in a few lines. */
export function OpponentRecap({ game }: { game: PlayerView }) {
  const rows = journalRows(game);
  // Your own steps at the very end belong to the turn you are taking now.
  let end = rows.length;
  while (end && rows[end - 1].event.actor === game.me) end--;
  let start = end;
  while (start && rows[start - 1].event.actor !== game.me) start--;
  const done = rows.slice(start, end);
  const others = game.players.filter((p) => p.id !== game.me);
  return (
    <div className="opponent-recap">
      {others.map((p) => {
        const own = done.filter((row) => row.event.actor === p.id);
        return (
          <section key={p.id}>
            <h3>
              <PlayerName game={game} id={p.id} />
            </h3>
            {own.length ? (
              <ol>
                {own.map((row) => (
                  <li
                    key={row.event.seq}
                    className={isBuild(row.event.text) ? "is-build" : undefined}
                  >
                    <JournalText
                      text={row.event.text}
                      answer={row.event.answer}
                      players={game.players}
                    />
                    <Changes
                      game={game}
                      row={{
                        ...row,
                        changes: row.changes.filter((c) => c.playerId === p.id),
                      }}
                    />
                  </li>
                ))}
              </ol>
            ) : (
              <p>你上次行动之后还没有动作。</p>
            )}
          </section>
        );
      })}
    </div>
  );
}

/**
 * What everyone did in one round, turn by turn and in order: each player's
 * entries under their turn, builds and other effects that otherwise hide in
 * the city or action windows, and each player's net change for the round.
 */
export function RoundSummary({
  game,
  round,
  onClose,
}: {
  game: PlayerView;
  round: number;
  onClose: () => void;
}) {
  const all = useMemo(() => journalRows(game), [game.log]);
  const rows = all.filter((r) => r.event.round === round);
  // Each player's balance before the round and after it.
  const before: Record<string, Wallet> = {};
  const after: Record<string, Wallet> = {};
  for (const { event } of all) {
    for (const [id, w] of Object.entries(event.wallets ?? {})) {
      if (event.round < round) before[id] = w;
      // Round 1 has no earlier balance: start from its first one.
      else if (event.round === round && !before[id]) before[id] = w;
      if (event.round <= round) after[id] = w;
    }
  }
  // Group into sections (phase / turn), and runs of the same actor in them.
  const sections: {
    title: string;
    turns: { actor: string | null; rows: JournalRow[] }[];
  }[] = [];
  for (const row of rows) {
    const title = stage(row.event) || "其他";
    let section = sections.at(-1);
    if (!section || section.title !== title) {
      section = { title, turns: [] };
      sections.push(section);
    }
    let turn = section.turns.at(-1);
    if (!turn || turn.actor !== row.event.actor) {
      turn = { actor: row.event.actor, rows: [] };
      section.turns.push(turn);
    }
    turn.rows.push(row);
  }
  const builds = rows.filter((r) => isBuild(r.event.text));
  // Role cards that left play this round, and the ones that began to last.
  const roleMoves = rows.filter(
    (r) =>
      r.event.actor &&
      (ROLE_EXIT.test(r.event.text) || ROLE_LASTING.test(r.event.text)),
  );
  // Every role a player has used so far, with its round, and the role cards
  // they took back early: what is left in their hand follows from this.
  const roleRows = all.filter(
    (r) =>
      r.event.round <= round &&
      r.event.actor &&
      (ROLE_USE.test(r.event.text) || RECALL.test(r.event.text)),
  );
  return (
    <Modal
      title={`第 ${round} 回合小结`}
      className="round-summary"
      paged={false}
      onClose={onClose}
    >
      <div className="round-summary-body">
        <table className="round-summary-net">
          <thead>
            <tr>
              <th>玩家</th>
              <th>本回合变化</th>
              <th>回合结束时持有</th>
            </tr>
          </thead>
          <tbody>
            {game.players.map((p) => {
              const end = after[p.id];
              const start = before[p.id];
              const net =
                end && start
                  ? RESOURCES.filter((r) => end[r] !== start[r]).map(
                      (r) =>
                        `${RESOURCE_NAMES[r]} ${end[r] > start[r] ? "+" : "−"}${Math.abs(end[r] - start[r])}`,
                    )
                  : [];
              return (
                <tr key={p.id}>
                  <td>
                    <PlayerName game={game} id={p.id} />
                  </td>
                  <td>{net.length ? net.join("、") : "无变化"}</td>
                  <td>
                    {end
                      ? RESOURCES.map(
                          (r) => `${RESOURCE_NAMES[r]} ${end[r]}`,
                        ).join(" · ")
                      : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {builds.length > 0 && (
          <section className="round-summary-builds">
            <h3>本回合建设</h3>
            <ul>
              {builds.map((row) => (
                <li key={row.event.seq}>
                  {row.event.actor && (
                    <PlayerName game={game} id={row.event.actor} />
                  )}{" "}
                  <JournalText
                    text={row.event.text}
                    answer={row.event.answer}
                    players={game.players}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}
        {roleMoves.length > 0 && (
          <section className="round-summary-role-moves">
            <h3>角色牌离场与持续角色</h3>
            <ul>
              {roleMoves.map((row) => (
                <li
                  key={row.event.seq}
                  className={
                    ROLE_EXIT.test(row.event.text) ? "is-exit" : "is-lasting"
                  }
                >
                  <PlayerName game={game} id={row.event.actor!} />{" "}
                  <JournalText
                    text={row.event.text}
                    answer={row.event.answer}
                    players={game.players}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}
        {roleRows.length > 0 && (
          <section className="round-summary-roles">
            <h3>角色使用（截至本回合）</h3>
            <table className="round-summary-role-table">
              <tbody>
                {game.players.map((p) => {
                  const mine = roleRows.filter((r) => r.event.actor === p.id);
                  if (!mine.length) return null;
                  return (
                    <tr key={p.id}>
                      <td>
                        <PlayerName game={game} id={p.id} />
                      </td>
                      <td>
                        <ul>
                          {mine.map((row) => (
                            <li
                              key={row.event.seq}
                              className={
                                RECALL.test(row.event.text) ? "is-recall" : ""
                              }
                            >
                              第 {row.event.round} 回合 ·{" "}
                              {row.event.text.replace(/^使用 /, "")}
                            </li>
                          ))}
                        </ul>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        )}
        {sections.map((section, i) => (
          <section
            key={`${section.title}-${i}`}
            className="round-summary-stage"
          >
            <h3>{section.title}</h3>
            {section.turns.map((turn, j) => (
              <div key={j} className="round-summary-turn">
                {turn.actor ? (
                  <PlayerName game={game} id={turn.actor} />
                ) : (
                  <strong>系统</strong>
                )}
                <ul>
                  {turn.rows.map((row) => (
                    <li
                      key={row.event.seq}
                      className={isBuild(row.event.text) ? "is-build" : ""}
                    >
                      <JournalText
                        text={row.event.text}
                        answer={row.event.answer}
                        players={game.players}
                      />
                      <Changes game={game} row={row} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        ))}
        {!rows.length && <p>这一回合没有记录。</p>}
      </div>
    </Modal>
  );
}
