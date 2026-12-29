import { Fragment } from "react";
import {
  BASIC,
  PLAYER_COLORS,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import type {
  LegalAction,
  PlayerView,
  Resource,
} from "../../../../packages/rules/src/types.ts";
import { ResourceToken } from "./TablePieces.tsx";
import "./skill-resources.css";

type Seat = PlayerView["players"][number];
type Sale = {
  price?: number;
  all: boolean;
  resource?: "rock" | "ore" | "iron";
};

/** Only match complete sets of standard choices. A mod adding a different
 * answer must keep the normal list, including any option to pass. */
export function resourceChoice(game: PlayerView) {
  const d = game.decision as
    | (NonNullable<PlayerView["decision"]> & {
        source?: { sale?: Sale };
      })
    | null;
  if (!d || d.playerId !== game.me || !game.actions.length) return null;
  const { kind } = d;
  if (
    kind !== "forced-take" &&
    kind !== "forced-loss" &&
    kind !== "forced-sale" &&
    kind !== "target-player"
  )
    return null;
  const resources: Resource[] =
    kind === "forced-loss" ? [...BASIC, "prime"] : BASIC;
  const opponents = kind === "forced-take" || kind === "forced-loss";
  const players = opponents
    ? game.players.filter((p) => p.id !== game.me)
    : game.players;
  const ids =
    kind === "forced-sale"
      ? resources
      : kind === "target-player"
        ? players.map((p) => p.id)
        : players.flatMap((p) => resources.map((r) => p.id + ":" + r));
  const actions = new Map(game.actions.map((a) => [a.command.optionId, a]));
  if (
    ids.length !== game.actions.length ||
    ids.some((id) => actions.get(id)?.command.type !== "choose")
  )
    return null;
  // The server carries the chosen resource across the two sale questions.
  // A reconnect to an older host can still show everyone's public stock.
  const sale = d.source?.sale;
  if (kind === "target-player" && !sale && d.title !== "选择出售资源的玩家")
    return null;
  return {
    kind,
    resources,
    players,
    me: game.me,
    sale: sale && typeof sale.all === "boolean" ? sale : undefined,
    price: sale && Number.isFinite(sale.price) ? sale.price : undefined,
    action: (id: string) => actions.get(id)!,
  };
}
type Choice = NonNullable<ReturnType<typeof resourceChoice>>;
type Selection = { choice: Choice; selected: LegalAction | null };

function SeatName({ player, me }: { player: Seat; me: string }) {
  return (
    <span
      className="skill-seat"
      style={{ borderColor: PLAYER_COLORS[player.seat] }}
    >
      <b>
        {player.id === me ? "你 · " : ""}
        {player.name}
      </b>
    </span>
  );
}
function Material({ type }: { type: Resource }) {
  return (
    <span className="skill-material">
      <ResourceToken type={type} />
      {RESOURCE_NAMES[type]}
    </span>
  );
}

/** Picking a cell, a whole column or a player always picks one original action. */
export function SkillResources({
  choice,
  selected,
  disabled,
  onSelect,
}: Selection & { disabled: boolean; onSelect: (a: LegalAction) => void }) {
  const { kind, resources, players, me, sale, price } = choice;
  const pick = (id: string) => {
    const a = choice.action(id);
    const picked = selected?.id === a.id;
    return {
      type: "button" as const,
      className: picked ? "picked" : "",
      disabled,
      "data-option": id,
      "aria-pressed": picked,
      onClick: () => onSelect(a),
    };
  };
  if (kind === "target-player") {
    const r = sale?.resource;
    const empty = r && players.every((p) => p.wallet[r] === 0);
    return (
      <section
        className="skill-sellers"
        data-rate={r ? "" : undefined}
        aria-label="选择出售资源的玩家"
      >
        {sale && r && (
          <div className="skill-rate">
            <Material type={r} />
            {empty
              ? "所有玩家都没有这种资源"
              : price != null
                ? `每个换 ${price} 金券`
                : ""}
            {empty ? " · 仍需选一位玩家" : " 选一位玩家全部出售"}
          </div>
        )}
        {players.map((p) => (
          <button key={p.id} {...pick(p.id)}>
            <SeatName player={p} me={me} />
            {r ? (
              <span>
                卖 {p.wallet[r]}{" "}
                {price != null && <small>＋{p.wallet[r] * price} 金券</small>}
              </span>
            ) : (
              resources.map((type) => (
                <span
                  key={type}
                  aria-label={RESOURCE_NAMES[type] + p.wallet[type]}
                >
                  <ResourceToken type={type} />
                  {p.wallet[type]}
                </span>
              ))
            )}
          </button>
        ))}
      </section>
    );
  }
  if (kind === "forced-sale")
    return (
      <section
        className="skill-sale"
        data-rows={players.length}
        aria-label="选择出售的资源种类"
      >
        <div>
          <b>
            {sale ? (sale.all ? "全员出售" : "下一步选玩家") : "玩家持有量"}
          </b>
          {players.map((p) => (
            <SeatName key={p.id} player={p} me={me} />
          ))}
        </div>
        {resources.map((r) => (
          <button key={r} {...pick(r)} aria-label={"选择" + RESOURCE_NAMES[r]}>
            <Material type={r} />
            {players.map((p) => (
              <span key={p.id}>
                <b>{p.wallet[r]}</b>
                {price != null && <small>＋{p.wallet[r] * price} 金券</small>}
              </span>
            ))}
          </button>
        ))}
      </section>
    );
  const take = kind === "forced-take";
  return (
    <section
      className="skill-stock"
      data-rows={players.length}
      data-columns={resources.length}
      aria-label="对手持有量"
    >
      <b>对手持有量</b>
      {resources.map((r) => (
        <Material key={r} type={r} />
      ))}
      {players.map((p) => (
        <Fragment key={p.id}>
          <SeatName player={p} me={me} />
          {resources.map((r) => {
            const held = p.wallet[r];
            const value = (take ? "可取 " : "移除 ") + Math.min(4, held);
            return (
              <button
                key={r}
                {...pick(p.id + ":" + r)}
                aria-label={
                  p.name +
                  " · " +
                  RESOURCE_NAMES[r] +
                  " " +
                  held +
                  " · " +
                  value
                }
              >
                <b>{held}</b>
                <small>{value}</small>
              </button>
            );
          })}
        </Fragment>
      ))}
    </section>
  );
}

export function SkillResourceSummary({ choice, selected }: Selection) {
  const { kind, resources, players, sale, price } = choice;
  const id = selected?.command.optionId;
  if (kind === "forced-sale") {
    const r = resources.find((type) => type === id);
    const rate = price != null && <small>每个换 {price} 金券</small>;
    if (!r) return <>点一列选择要出售的资源{rate}</>;
    if (players.every((p) => p.wallet[r] === 0))
      return (
        <>
          所有玩家都没有{RESOURCE_NAMES[r]}
          <small>
            本次出售 0 个{sale && !sale.all ? " · 下一步选择玩家" : ""}
          </small>
        </>
      );
    return (
      <>
        {RESOURCE_NAMES[r]} ·{" "}
        {sale ? (sale.all ? "所有玩家全部出售" : "下一步选择玩家") : "强制出售"}
        {rate}
      </>
    );
  }
  if (kind === "target-player") {
    const p = players.find((p) => p.id === id);
    if (!p) return <>点选一位玩家</>;
    const r = sale?.resource;
    return sale && r ? (
      <>
        {p.name} 出售 {p.wallet[r]} {RESOURCE_NAMES[r]}
        {price != null && <small>获得 {p.wallet[r] * price} 金券</small>}
      </>
    ) : (
      p.name
    );
  }
  const take = kind === "forced-take";
  const note = take && <small>双方各得 1 分</small>;
  for (const p of players) {
    const r = resources.find((type) => p.id + ":" + type === id);
    if (r)
      return (
        <>
          从{p.name}
          {take ? "取" : "移除"} {Math.min(4, p.wallet[r])} {RESOURCE_NAMES[r]}
          {note}
        </>
      );
  }
  return <>点选对手的资源{note}</>;
}
