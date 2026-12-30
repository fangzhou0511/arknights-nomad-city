import { Fragment, useEffect, useRef } from "react";
import type { CSSProperties, ReactNode } from "react";
import {
  OFFICIAL_NUMBERS,
  PLAYER_COLORS,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import {
  pieceAt,
  piecesOf,
} from "../../../../packages/rules/src/fan/pieces.ts";
import { PhonePages } from "./PhonePages.tsx";
import { CityRoads } from "./CityRoads.tsx";
import { roadPath, smoothPath } from "../board-layout.ts";
import type {
  LegalAction,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";
import { EntrepreneurPortrait } from "./EntrepreneurPortrait.tsx";
import { ResourceToken } from "./TablePieces.tsx";

/** What one foreign road costs at this table. */
const priceOf = (game: PlayerView) => game.rules?.toll ?? OFFICIAL_NUMBERS.toll;

const FREE_ROAD = "#c8f5a2";
const BANK_GOLD = "#e9c46a";
const CHOICE_CREAM = "#f4ead0";

/** What a site gives, as its printed token; the name stays for readers. */
function SiteYield({ site }: { site: PlayerView["sites"][string] }) {
  const name = `${site.amount} ${RESOURCE_NAMES[site.resource!]}`;
  return (
    <span className="route-yield" role="img" aria-label={name} title={name}>
      {site.amount}
      <ResourceToken type={site.resource!} />
    </span>
  );
}

function SiteToll({ full, short }: { full: string; short: ReactNode }) {
  return (
    <span className="route-site-toll" title={full}>
      <span className="route-site-toll-full">{full}</span>
      <span aria-hidden="true">{short}</span>
    </span>
  );
}

export function RouteOverlay({
  game,
  target,
  optionId,
  dragging,
  dragTarget,
}: {
  game: PlayerView;
  target: string;
  optionId?: string;
  dragging: boolean;
  dragTarget: string;
}) {
  const d = game.decision;
  const routeMode =
    d &&
    ["harvest", "explore", "city", "toll"].includes(d.kind) &&
    d.playerId === game.me;
  const movePreview =
    !routeMode &&
    !!target &&
    game.cityDestinations?.some((m) => m.target === target);
  if (!routeMode && !dragging && !movePreview) return null;
  const moves =
    (dragging || movePreview) && !routeMode
      ? (game.cityDestinations ?? [])
      : [];
  const options = d?.options ?? [];
  const possible = new Set([
    ...options.flatMap((o) => o.preview?.roads ?? []),
    ...moves.map((m) => m.road),
  ]);
  const focusTarget = dragTarget || target;
  // A stop reached by several roads lights them all until one is chosen.
  const focused = new Set(
    d?.kind === "city"
      ? options
          .filter(
            (o) =>
              o.target === focusTarget &&
              (dragging || !optionId || o.id === optionId),
          )
          .flatMap((o) => o.preview?.roads ?? [])
      : (options.find((o) => o.target === focusTarget)?.preview?.roads ??
        moves.filter((m) => m.target === focusTarget).map((m) => m.road)),
  );
  const selected = new Set(d?.map?.roads ?? []);
  const roadTolls = new Map(
    options.flatMap((o) => o.preview?.tolls ?? []).map((t) => [t.road, t]),
  );
  const payeeColor = (id: string) => {
    const seat = game.players.find((p) => p.id === id)?.seat;
    return seat === undefined ? BANK_GOLD : PLAYER_COLORS[seat];
  };
  return (
    <g
      className={`route-overlay ${dragging ? "dragging-routes" : ""}`}
      pointerEvents="none"
      aria-label="可选航道与路费"
    >
      {game.board.roads
        .filter((r) => possible.has(r.id) || selected.has(r.id))
        .map((road) => {
          const nodes = road.nodes.map((id) =>
            game.board.nodes.find((n) => n.id === id)!,
          );
          const toll = roadTolls.get(road.id);
          const active = focused.has(road.id) || selected.has(road.id);
          const payees = !toll?.amount
            ? []
            : toll.recipients.length
              ? toll.recipients.map(payeeColor)
              : [BANK_GOLD];
          // A toll road wears the colour of whoever is paid: a player's seat
          // colour, gold for the bank, cream when the payer picks; free is green.
          const color = !toll
            ? undefined
            : !toll.amount
              ? FREE_ROAD
              : payees.length === 1
                ? payees[0]
                : CHOICE_CREAM;
          return (
            <g
              key={road.id}
              data-road={road.id}
              className={active ? "route-selected" : "route-possible"}
              style={
                color
                  ? ({ "--route-color": color } as CSSProperties)
                  : undefined
              }
            >
              {nodes.map((n) => {
                const printed = roadPath(game, road.id, n.id);
                const path = printed
                  ? smoothPath(printed)
                  : `M${n.x - 8},${n.y} Q${road.x},${n.y} ${road.x},${road.y}`;
                return (
                  <g key={n.id}>
                    <path d={path} className="route-outline" />
                    <path d={path} className="route-line" />
                  </g>
                );
              })}
              {!dragging && !movePreview && d?.kind !== "city" && (
                <g
                  className={`route-fee ${active ? "active" : ""}`}
                  transform={`translate(${road.x - 15} ${road.y - 22})`}
                >
                  <rect
                    x="-18"
                    y="-10"
                    width={43 + payees.length * 9}
                    height="20"
                    rx="10"
                  />
                  <text textAnchor="middle" y="4" x="3">
                    {toll?.amount === 0
                      ? "免费"
                      : `${toll?.amount ?? priceOf(game)} 券`}
                  </text>
                  {payees.map((c, i) => (
                    <circle
                      key={i}
                      className="route-payee"
                      cx={27 + i * 9}
                      cy="0"
                      r="3.5"
                      fill={c}
                    />
                  ))}
                </g>
              )}
            </g>
          );
        })}
      {(d?.map?.selected ?? []).map((id) => {
        const n = game.board.nodes.find((n) => n.id === id)!;
        return (
          <g
            className="harvest-check"
            key={id}
            transform={`translate(${n.x + 22} ${n.y - 43})`}
          >
            <circle r="12" />
            <text textAnchor="middle" y="5">
              ✓
            </text>
          </g>
        );
      })}
    </g>
  );
}

/** The toll a harvest option adds, read from its "总路费 N" label. */
/** The toll of the plan so far, from its "… · N 金券" label. */
function planTotal(label: string) {
  const n = /· (\d+) 金券$/.exec(label)?.[1];
  return n === undefined ? null : Number(n);
}
function routeCost(label: string) {
  const n = /总路费 (\d+)/.exec(label)?.[1];
  return n === undefined ? null : Number(n);
}

type Toll = { road: string; amount: number; recipients: string[] };

/** The roads of a plan that charge a toll. */
const tollRoads = (tolls: Toll[]) =>
  tolls.filter((t) => t.amount > 0).map((t) => t.road);

/**
 * What each payee of a plan gets in all, players before the bank. A road
 * whose payer may pick between several keeps them together, as 「甲 或 乙」.
 */
function payees(tolls: Toll[]) {
  const sums = new Map<string, { ids: string[]; amount: number }>();
  for (const t of tolls) {
    if (!t.amount) continue;
    const ids = t.recipients.length ? [...t.recipients].sort() : ["bank"];
    const key = ids.join("|");
    const sum = sums.get(key) ?? { ids, amount: 0 };
    sum.amount += t.amount;
    sums.set(key, sum);
  }
  return [...sums.entries()]
    .sort(
      ([a], [b]) =>
        Number(a === "bank") - Number(b === "bank") || a.localeCompare(b),
    )
    .map(([, v]) => v);
}
const payeeKey = (tolls: Toll[]) => JSON.stringify(payees(tolls));

/** 「甲 或 乙」: whoever a toll may go to, players in their seat colours. */
function PayeeNames({ game, ids }: { game: PlayerView; ids: string[] }) {
  return ids.map((id, i) => {
    const p = game.players.find((v) => v.id === id);
    return (
      <Fragment key={id}>
        {i > 0 && " 或 "}
        {p ? (
          <b
            className="named-player"
            style={{ "--seat-color": PLAYER_COLORS[p.seat] } as CSSProperties}
          >
            {p.name}
          </b>
        ) : (
          "银行"
        )}
      </Fragment>
    );
  });
}

/** One line for each payee of a plan: the name, then what they get. */
function Payees({ game, tolls }: { game: PlayerView; tolls: Toll[] }) {
  const list = payees(tolls);
  if (!list.length) return <span className="route-payee">不用付路费</span>;
  return list.map(({ ids, amount }) => (
    <span className="route-payee" key={ids.join("|")}>
      <span>
        <PayeeNames game={game} ids={ids} />
      </span>
      <em>{amount} 金券</em>
    </span>
  ));
}

export function RoutePanel({
  game,
  selected,
  disabled,
  onChoose,
  onSelect,
  onCommit,
  onSend,
  onBack,
  plannedCity,
  cityTarget,
}: {
  game: PlayerView;
  selected: LegalAction | null;
  disabled: boolean;
  onChoose: (id: string) => void;
  onSelect: (a: LegalAction | null) => void;
  onCommit: () => void;
  /** Send one choice at once, e.g. another road to a chosen harvest site. */
  onSend?: (a: LegalAction) => void;
  /** Back to the choice of action, while the rules still allow it. */
  onBack?: () => void;
  plannedCity: { target: string; label: string } | null;
  /** The stop picked on the map; several roads may lead there. */
  cityTarget: string;
}) {
  const d = game.decision;
  // Harvest sites keep one order for the whole harvest, cheapest toll first,
  // so picking or dropping one never moves the buttons.
  const order = useRef<{ key: string; rank: Map<string, number> }>({
    key: "",
    rank: new Map(),
  });
  // Sites reachable for free are picked once at the start; a site the player
  // drops is never picked again.
  const autoPicked = useRef<{
    key: string;
    tried: Set<string>;
    manual?: boolean;
  }>({
    key: "",
    tried: new Set(),
  });
  // Each harvest is its own plan: the round's harvest, and every extra one an
  // ability grants earlier in the round (雷姆必拓 and the like), so the sites
  // tried in one are offered again in the next.
  const mine = d?.kind === "harvest" && d.playerId === game.me;
  const together = game.parallel?.kind === "harvest";
  const alone = useRef({ open: false, count: 0 });
  if (mine && !together && !alone.current.open)
    alone.current = { open: true, count: alone.current.count + 1 };
  if (!(mine && !together)) alone.current.open = false;
  const harvestKey = !mine
    ? ""
    : together
      ? `${game.parallel!.id}:${game.me}`
      : `${game.round}:${alone.current.count}:${game.me}`;
  if (harvestKey && order.current.key !== harvestKey)
    order.current = { key: harvestKey, rank: new Map() };
  if (harvestKey) {
    const total = planTotal(
      game.actions.find((a) => a.command.optionId === "done")?.label ?? "",
    );
    const fresh = (d?.options ?? [])
      .filter((o) => o.target && !order.current.rank.has(o.target))
      .map((o) => ({
        node: o.target!,
        cost: (routeCost(o.label) ?? total ?? 0) - (total ?? 0),
      }))
      .sort((a, b) => a.cost - b.cost || a.node.localeCompare(b.node));
    for (const { node, cost } of fresh)
      order.current.rank.set(node, order.current.rank.size + cost * 1000);
  }
  useEffect(() => {
    if (!harvestKey || disabled) return;
    if (autoPicked.current.key !== harvestKey)
      autoPicked.current = { key: harvestKey, tried: new Set() };
    const total = planTotal(
      game.actions.find((a) => a.command.optionId === "done")?.label ?? "",
    );
    if (total !== 0) return;
    // A plan just cleared must not be filled in again at once.
    if (autoPicked.current.manual) return;
    const free = d?.options.find(
      (o) =>
        o.target &&
        !o.id.startsWith("unselect:") &&
        routeCost(o.label) === 0 &&
        !autoPicked.current.tried.has(o.target),
    );
    if (!free) return;
    autoPicked.current.tried.add(free.target!);
    onChoose(free.target!);
  }, [harvestKey, disabled, game.revision]);
  // The route already settled a toll only one party can take: pay it without
  // asking. Each is tried once, so one that fails to send is asked after all.
  const soleToll =
    d?.kind === "toll" && d.playerId === game.me && game.actions.length === 1
      ? game.actions[0]
      : null;
  const soleKey = soleToll
    ? `${game.round}:${game.revision}:${d!.map?.roads[0] ?? d!.title}`
    : "";
  const paidSole = useRef("");
  useEffect(() => {
    if (!soleToll || disabled || !onSend || paidSole.current === soleKey)
      return;
    paidSole.current = soleKey;
    onSend(soleToll);
  }, [soleKey, disabled]);
  if (soleToll && onSend && (disabled || paidSole.current !== soleKey))
    return null;
  if (
    !plannedCity &&
    (!d ||
      !["harvest", "explore", "city", "toll"].includes(d.kind) ||
      d.playerId !== game.me)
  )
    return null;
  const paths =
    d?.kind === "city" && cityTarget
      ? game.actions.filter((a) => a.target === cityTarget)
      : [];
  const pickRoad = paths.length > 1;
  const harvest = d?.kind === "harvest";
  const reset = harvest
    ? game.actions.find(
        (a) => a.command.type === "choose" && a.command.optionId === "reset",
      )
    : undefined;
  const clearHarvest = () => {
    if (!reset || !onSend || disabled || !harvestKey) return;
    autoPicked.current = { key: harvestKey, tried: new Set(), manual: true };
    onSelect(null);
    onSend(reset);
  };
  const toll = d?.kind === "toll";
  const parallel = game.parallel?.kind === "harvest";
  const chosen = d?.options.find((o) => o.id === selected?.command.optionId);
  const done = game.actions.find((a) => a.command.optionId === "done");
  const snapshot = harvest
    ? d?.options.find((o) => o.id === "done")?.preview
    : chosen?.preview;
  const tolls = snapshot?.tolls ?? [];
  // What a site adds to the plan as it stands: a road already paid for by
  // another chosen site costs nothing more.
  const planNow = planTotal(done?.label ?? "") ?? 0;
  // Other ways to the chosen sites, cheapest first, each with what it saves.
  // One that pays the same people the same as another is no choice at all.
  const planTolls = harvest ? tolls : [];
  const offered = new Set([payeeKey(planTolls)]);
  const alternatives = game.actions
    .filter((a) => a.command.optionId?.startsWith("route:"))
    .map((action) => ({
      action,
      saves: planNow - (routeCost(action.label) ?? planNow),
      tolls:
        d?.options.find((o) => o.id === action.command.optionId)?.preview
          ?.tolls ?? [],
    }))
    .sort((a, b) => b.saves - a.saves)
    .filter((v) => {
      const key = payeeKey(v.tolls);
      return !offered.has(key) && offered.add(key);
    });
  const roadsNow = tollRoads(planTolls);
  /** What a site adds to the toll: in full for readers, short on the button. */
  const siteToll = (o: NonNullable<typeof d>["options"][number]) => {
    const exempt = d?.map?.tollExemptNodes?.includes(o.target!);
    const picked = o.id.startsWith("unselect:");
    const extra = (routeCost(o.label) ?? planNow) - planNow;
    if (exempt) {
      const own = piecesOf(game, game.me).find((slot) =>
        slot.startsWith(`${o.target}:`),
      );
      const what = own ? pieceAt(game, own)!.piece.label : "帮派";
      return {
        full: picked ? `${what}免路费 · 已选` : `${what}免路费`,
        short: own ? "免费" : "帮派免费",
      };
    }
    if (picked) return { full: "已选", short: "已选" };
    if (extra > 0)
      return {
        full: `再付 ${extra} 金券`,
        short: (
          <>
            −{extra}
            <ResourceToken type="cash" />
          </>
        ),
      };
    return { full: planNow > 0 ? "不加路费" : "免路费", short: "免费" };
  };
  const selectedNodes =
    d?.map?.selected ??
    d?.options
      .filter((o) => o.id.startsWith("unselect:"))
      .map((o) => o.target!) ??
    [];
  return (
    <section className="route-panel" aria-label="地图路线与支付">
      <header>
        {onBack && (
          <button className="step-back" disabled={disabled} onClick={onBack}>
            ← 返回
          </button>
        )}
        <small>地图操作</small>
        <h3>
          {plannedCity || d?.kind === "city"
            ? pickRoad
              ? `前往 ${cityTarget}`
              : "移动城市"
            : harvest
              ? "规划采集路线"
              : toll
                ? "路费付给谁"
                : "探索路线"}
        </h3>
      </header>
      <PhonePages label="路线与支付" pageKey={d?.kind}>
        {parallel && !toll && (
          <p className="parallel-route-note">
            全员确认后统一支付与采集。路费预算为现有金券，本阶段路费收入在结算后到账。
          </p>
        )}
        {harvest && (
          <>
            <p>点击高亮资源点加入路线，再次点击撤回。共用航道只付一次。</p>
            {selectedNodes.length > 0 && reset && onSend && (
              <button
                className="harvest-reset"
                disabled={disabled}
                onClick={clearHarvest}
              >
                清空重选
              </button>
            )}
            <div className="route-target-list">
              {d?.options
                .filter((o) => o.target)
                .sort(
                  (a, b) =>
                    (order.current.rank.get(a.target!) ?? 1e9) -
                    (order.current.rank.get(b.target!) ?? 1e9),
                )
                .map((o) => (
                  <button
                    key={o.id}
                    disabled={disabled}
                    className={
                      selectedNodes.includes(o.target!) ? "picked" : ""
                    }
                    onClick={() => onChoose(o.target!)}
                  >
                    {selectedNodes.includes(o.target!) ? "✓ " : "+ "}
                    {o.target}
                    <small>
                      <SiteYield site={game.sites[o.target!]} />
                      <SiteToll {...siteToll(o)} />
                    </small>
                  </button>
                ))}
            </div>
            {alternatives.length > 0 && (
              <div className="route-alternatives">
                <small>
                  {alternatives.some((v) => v.saves > 0)
                    ? "换条航道可以更省"
                    : "换条航道，路费不变"}
                </small>
                <div className="route-current">
                  <span className="route-way">现在付给</span>
                  <Payees game={game} tolls={planTolls} />
                </div>
                {alternatives.map(({ action: a, saves, tolls: next }) => {
                  const roads = tollRoads(next);
                  const left = roadsNow.filter((r) => !roads.includes(r));
                  const taken = roads.filter((r) => !roadsNow.includes(r));
                  return (
                    <button
                      key={a.id}
                      disabled={disabled}
                      className={saves > 0 ? "cheaper" : undefined}
                      onClick={() => onSend?.(a)}
                    >
                      <span className="route-way">
                        <span>
                          {taken.length
                            ? `改走 ${taken.join("、")}`
                            : `不走 ${left.join("、")}`}
                        </span>
                        {saves > 0 && <b>省 {saves} 金券</b>}
                      </span>
                      <Payees game={game} tolls={next} />
                    </button>
                  );
                })}
              </div>
            )}
            <strong className="route-total">{done?.label}</strong>
          </>
        )}
        {plannedCity && <p className="route-total">{plannedCity.label}</p>}
        {pickRoad && (
          <>
            <p>有几条航道能到，选一条经过的。</p>
            <CityRoads
              game={game}
              actions={paths}
              selected={selected}
              disabled={disabled}
              onSelect={onSelect}
            />
          </>
        )}
        {!harvest && !toll && !plannedCity && !pickRoad && (
          <p>
            {selected
              ? selected.label
              : d?.kind === "city"
                ? "拖起你的城市，沿虚线选择停靠点；也可点击高亮位置。"
                : "点击高亮资源点，查看到达路线与费用。"}
          </p>
        )}
        {tolls.length > 0 && !toll && (
          <ul className="toll-breakdown">
            {tolls.map((t) => (
              <li key={t.road}>
                <b>{t.road}</b>
                <span>
                  {t.amount === 0 ? (
                    "免费通行"
                  ) : (
                    <>
                      {t.amount} 金券 →{" "}
                      <PayeeNames
                        game={game}
                        ids={t.recipients.length ? t.recipients : ["bank"]}
                      />
                      {t.recipients.length > 1 && <small>确认后再选</small>}
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
        {toll && (
          <>
            <p>
              <b>{d?.map?.roads[0] ?? d?.title.split(" · ")[0]}</b> 的{" "}
              {priceOf(game)} 金券路费，选一位收款。
              {parallel && "全员确认后统一支付。"}
            </p>
            <div className="toll-recipients">
              {game.actions.map((a) => {
                const p = game.players.find((p) => p.id === a.command.optionId);
                return (
                  <button
                    key={a.id}
                    disabled={disabled}
                    className={selected?.id === a.id ? "picked" : ""}
                    onClick={() => onSelect(a)}
                  >
                    {p && <EntrepreneurPortrait player={p} />}
                    {p ? <PayeeNames game={game} ids={[p.id]} /> : a.label}
                  </button>
                );
              })}
            </div>
          </>
        )}
        <div className="route-controls">
          {(selected || pickRoad) && !toll && (
            <button
              className="secondary-button"
              disabled={disabled}
              onClick={() => onSelect(null)}
            >
              取消预览
            </button>
          )}
          {harvest && selected?.id !== done?.id ? (
            <button
              className="primary-button"
              disabled={disabled || !done}
              onClick={() => done && onSelect(done)}
            >
              核对路费与采集
            </button>
          ) : (
            <button
              className="primary-button"
              disabled={disabled || !selected}
              onClick={onCommit}
            >
              {disabled
                ? parallel
                  ? "保存中…"
                  : "结算中…"
                : plannedCity || d?.kind === "city"
                  ? "确认移动 →"
                  : harvest
                    ? parallel
                      ? "确认采集方案 →"
                      : "确认支付并采集 →"
                    : toll
                      ? parallel
                        ? "确认收款人 →"
                        : `确认支付 ${priceOf(game)} 金券 →`
                      : "确认路费并探索 →"}
            </button>
          )}
        </div>
      </PhonePages>
    </section>
  );
}
