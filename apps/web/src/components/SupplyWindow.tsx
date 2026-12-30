import { assetUrl } from "../resource-media.ts";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  FACILITY_BY_ID,
  PATTERN_BY_ID,
  PLAYER_COLORS,
  RESOURCE_NAMES,
  ROLE_BY_ID,
  facilityText,
} from "../../../../packages/rules/src/data.ts";
import type {
  LegalAction,
  PlayerView,
  Resource,
} from "../../../../packages/rules/src/types.ts";
import type { CardDetail } from "./ActionComposer.tsx";
import { patternOutlook } from "./pattern-outlook.ts";
import { PatternScoreBadge, ResourceToken, ScoreHex } from "./TablePieces.tsx";
import { useHoverTip } from "./HoverTip.tsx";
import { HubsLeft, buildsHub, facilityDetail } from "./HubsLeft.tsx";
import { OwnWallet } from "./ResourceStock.tsx";
import { uniqueConflict } from "../../../../packages/rules/src/unique.ts";
import {
  fanDeclaredText,
  fanPatternNotes,
  type PatternNote,
} from "../../../../packages/rules/src/fan/index.ts";

export function SupplyWindow({
  game,
  disabled,
  onDetail,
  onAction,
}: {
  game: PlayerView;
  disabled: boolean;
  onDetail: (d: CardDetail) => void;
  onAction: (a: LegalAction, instance?: string) => void;
}) {
  const build = game.actions.find(
    (a) => a.command.type === "main" && a.command.action === "build",
  );
  const me = game.players.find((p) => p.id === game.me);
  const blueprint = me?.oripathy?.blueprint ?? [];
  // Facilities a lasting role, such as 可露希尔, took out of the supply and
  // holds for you: only you can build them, so they are offered here too.
  const held = (me?.persistent ?? []).flatMap((effect) =>
    effect.stash.map((instance) => ({ instance, roleId: effect.roleId })),
  );
  const [peek, setPeek] = useState(false);
  const section = useRef<HTMLElement>(null);
  // The window's title bar stays pinned while the cards scroll; the header
  // sticks just under it, so it needs the bar's height. Phone pages scroll
  // below the bar already, so there the header sticks at the top.
  useLayoutEffect(() => {
    if (section.current?.closest(".phone-page-viewport")) return;
    const heading = section.current
      ?.closest("dialog")
      ?.querySelector<HTMLElement>(".modal-heading");
    if (!heading) return;
    const measure = () =>
      section.current?.style.setProperty(
        "--modal-heading-height",
        `${heading.offsetHeight}px`,
      );
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(heading);
    return () => resize.disconnect();
  }, []);
  return (
    <section className="supply-workshop" ref={section}>
      <header className="supply-intro">
        <div>
          <small>公共设施供应</small>
          <h3>为城市挑选下一座设施</h3>
        </div>
        {me && (
          <button
            className={`supply-city-toggle${peek ? " is-open" : ""}`}
            aria-expanded={peek}
            onClick={() => setPeek(!peek)}
          >
            <span aria-hidden="true">▦</span>
            {peek ? "收起城市" : "我的城市"}
          </button>
        )}
        {/* What you hold, beside the prices, and still there scrolled down. */}
        {me && <OwnWallet wallet={me.wallet} game={game} />}
        <span>牌堆 {game.deckCounts.facility} 张</span>
        {me && peek && <CityPeek built={me.built} />}
      </header>
      <p>
        查看费用与能力，选定设施后依次安排城市格和付款。建设完成后展示补入的新牌。
      </p>
      <div className="supply-cards">
        {[...game.market, ...blueprint, ...held.map((v) => v.instance)].map(
          (instance, i) => {
            const holder = held.find((v) => v.instance === instance);
            const card = FACILITY_BY_ID[instance.split("@")[0]];
            const blocked = me && uniqueConflict(me.built, card.id);
            return (
              <article
                className={`supply-card ${card.color} ${blocked ? "unique-blocked" : ""}`}
                key={instance}
                style={{ animationDelay: `${i * 65}ms` }}
              >
                <button
                  className="supply-card-art"
                  onClick={() =>
                    onDetail({
                      title: card.name,
                      image: card.image,
                      text: facilityDetail(game, card.id),
                    })
                  }
                  aria-label={`查看${card.name}的牌面`}
                >
                  <img src={assetUrl(card.image)} alt={card.name} />
                </button>
                <strong>
                  {card.name}
                  <small> +{card.points} 分</small>
                </strong>
                {blocked && (
                  <small className="unique-blocked-tag">
                    唯一 · 你已建{FACILITY_BY_ID[blocked].name}，无法建设
                  </small>
                )}
                {blueprint.includes(instance) && (
                  <small>自己的图纸，普通建设不能直接建</small>
                )}
                {holder && (
                  <span className="supply-held-tag">
                    {ROLE_BY_ID[holder.roleId]?.name ?? "角色"}暂存 · 只有你能建
                  </span>
                )}
                {buildsHub(card.id) && <HubsLeft game={game} />}
                {!!game.oripathy?.marketUnder[instance]?.length && (
                  <div className="supply-stack">
                    <small>
                      供应叠层 <span>只能建设最上层</span>
                    </small>
                    {game.oripathy.marketUnder[instance].map((under, index) => {
                      const c = FACILITY_BY_ID[under.split("@")[0]];
                      return (
                        <button
                          key={under}
                          onClick={() =>
                            onDetail({
                              title: `下层 ${index + 1} · ${c.name}`,
                              image: c.image,
                              text: facilityDetail(game, c.id),
                            })
                          }
                        >
                          <img src={assetUrl(c.image)} alt="" />
                          <span>
                            <small>下层 {index + 1}</small>
                            <b>{c.name}</b>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
                <div className="supply-cost">
                  {Object.entries(card.cost).map(([r, n]) => (
                    <span key={r}>
                      <ResourceToken type={r as Resource} />
                      {n}
                    </span>
                  ))}
                  <small>或 {card.cashCost} 金券</small>
                </div>
                <button
                  className="secondary-button"
                  disabled={disabled || !build || !!blocked}
                  onClick={() => build && onAction(build, instance)}
                >
                  {blocked ? "已建同名唯一设施" : "筹建这座设施 →"}
                </button>
              </article>
            );
          },
        )}
      </div>
      <header className="supply-intro">
        <div>
          <small>公共城市样式</small>
          <h3>用设施组合宣告城市成就</h3>
        </div>
      </header>
      <div className="supply-patterns">
        {game.patterns.map((id) => {
          const card = PATTERN_BY_ID[id];
          const declare = game.actions.find(
            (a) => a.command.type === "declare" && a.command.patternId === id,
          );
          return (
            <article key={id} className={declare ? "can-declare" : ""}>
              <button
                onClick={() =>
                  onDetail({
                    title: card.name,
                    image: card.image,
                    text: card.description,
                  })
                }
              >
                <img src={assetUrl(card.image)} alt={card.name} />
              </button>
              <div>
                <strong>{card.name}</strong>
                <span>
                  {fanPatternNotes(game.players, id).map(
                    ({ playerId, note }) => (
                      <PatternLabel key={playerId} note={note} />
                    ),
                  )}
                  等级 {card.level} · {card.score} 分
                </span>
                <PatternDeclarers game={game} patternId={id} />
                <button
                  className="secondary-button"
                  disabled={disabled}
                  onClick={() =>
                    declare
                      ? onAction(declare)
                      : onDetail({
                          title: card.name,
                          image: card.image,
                          text: card.description,
                        })
                  }
                >
                  {declare ? "预览宣告 →" : "查看组合条件"}
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function PatternLabel({ note }: { note: PatternNote }) {
  const { show, hide, tip } = useHoverTip("facility-tip");
  const explain = (target: HTMLElement) =>
    show(
      target,
      <>
        <header>
          <b>{note.label}</b>
          <span>{note.source}</span>
        </header>
        {note.lines.map((line, i) => (
          <p key={i}>{line}</p>
        ))}
      </>,
    );
  return (
    <>
      <span
        className="pattern-note-label"
        tabIndex={0}
        aria-description={note.lines.join("")}
        onMouseEnter={(event) => explain(event.currentTarget)}
        onMouseLeave={hide}
        onFocus={(event) => explain(event.currentTarget)}
        onBlur={hide}
        onKeyDown={(event) => {
          if (event.key === "Escape") hide();
        }}
      >
        {note.label}
      </span>{" "}
      · {tip}
    </>
  );
}

/**
 * Who has declared a city pattern, and how many times: some patterns, such
 * as 军工化区域, grow with every declaration of their own.
 */
function PatternDeclarers({
  game,
  patternId,
}: {
  game: PlayerView;
  patternId: string;
}) {
  const effect = PATTERN_BY_ID[patternId]?.effect;
  const declared = game.players
    .map((p) => ({
      p,
      times: p.claims.filter((c) => c.patternId === patternId).length,
    }))
    .filter((v) => v.times > 0);
  if (!declared.length)
    return <span className="pattern-declarers is-empty">尚无人宣告</span>;
  return (
    <ul className="pattern-declarers" aria-label="已宣告的玩家">
      {declared.map(({ p, times }) => (
        <li
          key={p.id}
          style={{ "--seat-color": PLAYER_COLORS[p.seat] } as CSSProperties}
        >
          <b>{p.id === game.me ? "你" : p.name}</b>
          <span>
            宣告 {times} 次
            {effect === "military" &&
              ` · 执行放 ${Math.min(3, times)} 个影响力`}
            {effect === "outpost" && ` · 执行移动 ${times} 次`}
            {fanDeclaredText(patternId, times) &&
              ` · ${fanDeclaredText(patternId, times)}`}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function PatternPicker({
  game,
  selected,
  disabled,
  onSelect,
  onDetail,
}: {
  game: PlayerView;
  selected: LegalAction | null;
  disabled: boolean;
  onSelect: (a: LegalAction | null) => void;
  onDetail: (d: CardDetail) => void;
}) {
  const option = game.decision?.options.find(
    (o) => o.id === selected?.command.optionId,
  );
  const patternId = game.decision?.options.find((o) => o.preview?.patternId)
    ?.preview?.patternId;
  const card = patternId ? PATTERN_BY_ID[patternId] : undefined;
  const cells = option?.preview?.cells ?? [];
  const me = game.players.find((p) => p.id === game.me)!;
  const outlook = useMemo(
    () => patternOutlook(game, patternId),
    [game, patternId],
  );
  const [sortByKeep, setSortByKeep] = useState(false);
  const rows = game.actions.map((action, index) => ({
    action,
    index,
    impact: outlook?.get(action.id),
  }));
  const sortable = new Set(rows.map((row) => row.impact?.keep.length)).size > 1;
  if (sortable && sortByKeep)
    rows.sort(
      (a, b) =>
        b.impact!.keep.length - a.impact!.keep.length || a.index - b.index,
    );
  return (
    <div className="pattern-picker" data-comparing={outlook ? "" : undefined}>
      {card && (
        <aside>
          <button
            onClick={() =>
              onDetail({
                title: card.name,
                image: card.image,
                text: card.description,
              })
            }
          >
            <img src={assetUrl(card.image)} alt={card.name} />
          </button>
          <h3>
            {card.name} · +{card.score} 分
          </h3>
          <p>{card.description}</p>
        </aside>
      )}
      <div>
        {outlook ? (
          <div className="pattern-outlook-heading">
            <div>
              <strong>其他样式 · 只看剩余设施</strong>
              {me.availableMarkers <= 1 && (
                <small>标记将用完，补回后才能再宣告</small>
              )}
            </div>
            {sortable && (
              <button
                type="button"
                className="pattern-outlook-sort"
                aria-pressed={sortByKeep}
                onClick={() => setSortByKeep(!sortByKeep)}
              >
                {sortByKeep ? "✓ " : ""}保留多的在前
              </button>
            )}
          </div>
        ) : (
          <h3>选择使用的设施组合</h3>
        )}
        <p>高亮的设施将在确认后用于本次宣告，已经用过的设施不能再次参与。</p>
        <div
          className="pattern-city-grid"
          aria-label="宣告使用的城市格"
          data-picked={cells.length ? "" : undefined}
        >
          {Array.from({ length: 12 }, (_, i) => {
            const built = me.built[i];
            return (
              <div
                key={i}
                className={`${cells.includes(String(i)) ? "matched" : ""} ${built?.used ? "used" : ""}`}
                data-cell={i}
              >
                {built && (
                  <img
                    src={assetUrl(FACILITY_BY_ID[built.cardId].image)}
                    alt={FACILITY_BY_ID[built.cardId].name}
                  />
                )}
                <small>
                  {i + 1}
                  {built?.used
                    ? " · 已使用"
                    : cells.includes(String(i))
                      ? " · 本次宣告"
                      : ""}
                </small>
              </div>
            );
          })}
        </div>
        <div className="pattern-combinations">
          {rows.map(({ action: a, index, impact }) => (
            <button
              key={a.id}
              data-combination={a.id}
              disabled={disabled}
              className={`action-button ${selected?.id === a.id ? "picked" : ""}`}
              aria-pressed={selected?.id === a.id}
              onClick={() => onSelect(a)}
            >
              {impact ? (
                <>
                  <b>
                    组合 {index + 1} · {a.label}
                  </b>
                  {impact.keep.length > 0 && (
                    <span className="pattern-keep">
                      保留　{impact.keep.join("、")}
                    </span>
                  )}
                  {impact.lose.length > 0 && (
                    <span className="pattern-lose">
                      失去　{impact.lose.join("、")}
                    </span>
                  )}
                </>
              ) : (
                <>
                  <b>组合 {index + 1}</b>
                  {a.label}
                </>
              )}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export type TableReceipt = {
  title: string;
  image: string;
  name: string;
  cells: string[];
  changes: { type: Resource; value: number }[];
  incoming: string[];
  /** A declared pattern: its score shows as the card's own badge. */
  pattern?: boolean;
};
/** `quiet`: the table is being reviewed, not played; moving through it is not news. */
export function useTableReceipt(game?: PlayerView | null, quiet = false) {
  const previous = useRef<PlayerView | null>(null);
  const wasQuiet = useRef(quiet);
  const [receipt, setReceipt] = useState<TableReceipt | null>(null);
  useEffect(() => {
    const before = previous.current;
    previous.current = game ?? null;
    // Entering or leaving a review jumps between moments: no receipt either way.
    const skip = quiet || wasQuiet.current;
    wasQuiet.current = quiet;
    if (
      skip ||
      !before ||
      !game ||
      before.me !== game.me ||
      before.revision === game.revision
    )
      return;
    const old = before.players.find((p) => p.id === game.me)!;
    const me = game.players.find((p) => p.id === game.me)!;
    const cells = Object.keys(me.built).filter(
      (c) => !old.built[c] || old.built[c].cardId !== me.built[c].cardId,
    );
    const claim =
      me.claims.length > old.claims.length ? me.claims.at(-1) : undefined;
    const incoming = game.market.filter((id) => !before.market.includes(id));
    const actor =
      before.decision?.playerId ?? before.players[before.active]?.id;
    const supplyChanged = actor === game.me && incoming.length > 0;
    if (!cells.length && !claim && !supplyChanged) return;
    const card = claim
      ? PATTERN_BY_ID[claim.patternId]
      : FACILITY_BY_ID[
          cells.length ? me.built[cells[0]].cardId : incoming[0].split("@")[0]
        ];
    setReceipt({
      title: claim
        ? "城市样式宣告成功"
        : cells.length
          ? "设施已落位"
          : "设施供应已更新",
      image: card.image,
      name: card.name,
      cells: claim
        ? Object.keys(me.built).filter(
            (c) => me.built[c].used && !old.built[c]?.used,
          )
        : cells,
      changes: (Object.keys(me.wallet) as Resource[])
        .filter((r) => me.wallet[r] !== old.wallet[r])
        .map((type) => ({ type, value: me.wallet[type] - old.wallet[type] })),
      incoming,
      pattern: !!claim,
    });
  }, [game?.revision, game?.me, quiet]);
  return { receipt, closeReceipt: () => setReceipt(null) };
}
export function ReceiptContents({
  receipt,
  onClose,
}: {
  receipt: TableReceipt;
  onClose: () => void;
}) {
  return (
    <div className="table-receipt">
      <img
        className="receipt-main-card"
        src={assetUrl(receipt.image)}
        alt={receipt.name}
      />
      <div>
        <small>本次行动结果</small>
        <h3>{receipt.name}</h3>
        {receipt.cells.length > 0 ? (
          <p>城市格 {receipt.cells.map((c) => Number(c) + 1).join("、")}</p>
        ) : (
          <p>查看新补入的设施，再继续安排下一步。</p>
        )}
        <div className="receipt-changes">
          {receipt.changes.map((c) => (
            <span key={c.type}>
              {receipt.pattern && c.type === "score" ? (
                <PatternScoreBadge image={receipt.image} />
              ) : c.type === "score" ? (
                <ScoreHex value={Math.abs(c.value)} label="分数" />
              ) : (
                <ResourceToken type={c.type} />
              )}
              <b>
                {c.value > 0 ? "+" : ""}
                {c.value}
              </b>
              {RESOURCE_NAMES[c.type]}
            </span>
          ))}
        </div>
        {receipt.incoming.length > 0 && (
          <section>
            <h4>供应区补入 {receipt.incoming.length} 张设施</h4>
            <div className="receipt-refill">
              {receipt.incoming.map((id) => (
                <img
                  key={id}
                  src={assetUrl(FACILITY_BY_ID[id.split("@")[0]].image)}
                  alt={FACILITY_BY_ID[id.split("@")[0]].name}
                />
              ))}
            </div>
          </section>
        )}
        <button className="primary-button" onClick={onClose}>
          继续拓荒 →
        </button>
      </div>
    </div>
  );
}

const PEEK_COLORS = [
  ["red", "红"],
  ["blue", "蓝"],
  ["yellow", "黄"],
  ["wild", "彩"],
] as const;

/** A facility in your city: its points, what it does, and whether it is spent. */
function facilityNote(id: string, used: boolean) {
  const card = FACILITY_BY_ID[id];
  return (
    <>
      <header>
        <b>{card.name}</b>
        <span>+{card.points} 分</span>
      </header>
      {facilityText(id)
        .split("\n")
        .map((line) => {
          const [, tag, text] = /^(入场|唯一)：(.+)$/.exec(line) ?? [];
          return (
            <p key={line}>
              {tag && <em>{tag}</em>}
              {text ?? line}
            </p>
          );
        })}
      {used && <footer>已用于宣告样式，不能再参与新的宣告</footer>}
    </>
  );
}

/** A look at your own city while choosing what to build: nothing to click. */
function CityPeek({
  built,
}: {
  built: PlayerView["players"][number]["built"];
}) {
  const { show, hide, tip } = useHoverTip("facility-tip");
  const counts: Record<string, number> = {};
  for (const b of Object.values(built)) {
    const color = FACILITY_BY_ID[b.cardId].color;
    counts[color] = (counts[color] ?? 0) + 1;
  }
  const empty = 12 - Object.keys(built).length;
  const declared = Object.values(built).filter((b) => b.used).length;
  return (
    <div className="supply-city-peek" aria-label="你的城市布局（仅供查看）">
      {tip}
      <div className="supply-city-grid">
        {Array.from({ length: 12 }, (_, index) => {
          const b = built[index];
          const card = b ? FACILITY_BY_ID[b.cardId] : null;
          return card ? (
            <div
              key={index}
              className={`supply-city-cell facility-${card.color}${b.used ? " is-used" : ""}`}
              onMouseEnter={(e) =>
                show(e.currentTarget, facilityNote(b.cardId, b.used))
              }
              onMouseLeave={hide}
              aria-label={b.used ? `${card.name}，已用于宣告` : card.name}
            >
              <img src={assetUrl(card.image)} alt="" draggable={false} />
              {b.used && <em className="supply-declared">已宣告</em>}
              <span>{card.name}</span>
            </div>
          ) : (
            <div key={index} className="supply-city-cell is-empty">
              <span>{index + 1}</span>
            </div>
          );
        })}
      </div>
      <div className="supply-city-summary">
        <strong>
          空格 <b>{empty}</b> / 12
        </strong>
        <div>
          {PEEK_COLORS.filter(([c]) => counts[c]).map(([c, name]) => (
            <span key={c} className={`facility-${c}`}>
              {name} {counts[c]}
            </span>
          ))}
        </div>
        {declared > 0 && (
          <p className="supply-declared-hint">
            <em>已宣告</em> {declared}{" "}
            座：已经用于宣告过样式，不能再参与新的样式宣告。
          </p>
        )}
        <small>3 列 × 4 行 · 只是看看，建设时再选格位。虚线是空格。</small>
      </div>
    </div>
  );
}
