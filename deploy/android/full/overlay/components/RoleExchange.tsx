import { ROLE_BY_ID } from "../../../../packages/rules/src/data.ts";
import type {
  LegalAction,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";
import "./role-exchange.css";

// The host checks the actual effects. Other recall questions can return one
// or several roles without discarding anything (e.g. 温米 and 菲亚梅塔).
export function roleExchange(game: PlayerView) {
  const d = game.decision as
    | (NonNullable<PlayerView["decision"]> & {
        recruitRole?: string;
        rhodesRecall?: boolean;
      })
    | null;
  if (!d || d.playerId !== game.me || !game.actions.length) return null;
  const recruit =
    d.kind === "operative-retire" && d.recruitRole
      ? ROLE_BY_ID[d.recruitRole]
      : undefined;
  if (!recruit && !(d.kind === "rhodes-recall" && d.rhodesRecall)) return null;
  const me = game.players.find((p) => p.id === game.me)!;
  function zone(id: string) {
    return me.hand.includes(id) ? "手牌" : "弃牌";
  }
  // Leave unknown options and overlapping IDs in the ordinary list.
  for (const a of game.actions) {
    const id = a.command.optionId;
    if (
      a.command.type !== "choose" ||
      !id ||
      !ROLE_BY_ID[id] ||
      me.hand.includes(id) === me.discard.includes(id) ||
      (!recruit && !me.discard.includes(id))
    )
      return null;
  }
  return { recruit, hand: me.hand, discard: me.discard, zone };
}
type Exchange = NonNullable<ReturnType<typeof roleExchange>>;

export function ExchangeHeading({ exchange }: { exchange: Exchange }) {
  const { recruit, hand, discard } = exchange;
  return (
    <div className="exchange-heading">
      {recruit ? (
        <>
          <b>招募 {recruit.name}</b>
          <span>
            手牌 {hand.length} 张　弃牌 {discard.length} 张
          </span>
        </>
      ) : hand.length ? (
        <>
          <b>将弃置 {hand.length} 张手牌</b>
          <span>{hand.map((id) => ROLE_BY_ID[id]?.name ?? id).join("、")}</span>
        </>
      ) : (
        <b>当前没有手牌需要弃置</b>
      )}
    </div>
  );
}

export function ExchangeSummary({
  exchange,
  selected,
}: {
  exchange: Exchange;
  selected: LegalAction | null;
}) {
  const { recruit, hand, zone } = exchange;
  const id = selected?.command.optionId;
  if (!id) return <>点上半张看大图，点名字选中</>;
  if (!recruit)
    return (
      <>
        只留 {ROLE_BY_ID[id].name}
        <small>获得 10 金券</small>
      </>
    );
  const origin = zone(id);
  const after = hand.length + (origin === "手牌" ? 0 : 1);
  return (
    <>
      退役{origin} · {ROLE_BY_ID[id].name}
      <small>
        招募后手牌 {hand.length} → {after} 张
      </small>
    </>
  );
}
