import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  OFFICIAL_NUMBERS,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import {
  resourceScoring,
  type ResourceRate,
} from "../../../../packages/rules/src/engine.ts";
import type {
  PlayerView,
  TableRules,
} from "../../../../packages/rules/src/types.ts";
import { ResourceToken } from "./TablePieces.tsx";

type ViewPlayer = PlayerView["players"][number];

const rule = (resource: ResourceRate["resource"], per: number | null) =>
  per === null
    ? `${RESOURCE_NAMES[resource]}不计分`
    : per === 1
      ? `${RESOURCE_NAMES[resource]}每个计 1 分`
      : `${RESOURCE_NAMES[resource]}每 ${per} 个计 1 分`;
const ruleText = (
  rates: { resource: ResourceRate["resource"]; per: number | null }[],
) => rates.map((r) => rule(r.resource, r.per)).join("，");

/**
 * The end-game exchange of resources for points, shown while the pointer is
 * on the player's resource tray (or it has focus): the rule first, then each
 * resource's points now and how many more make the next one.
 */
export function ResourceScoreTip({
  player,
  players,
  rules,
  children,
}: {
  player: ViewPlayer;
  players: number;
  rules?: TableRules;
  children: ReactNode;
}) {
  const anchor = useRef<HTMLElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(
    null,
  );
  useLayoutEffect(() => {
    if (!open || !anchor.current || !tip.current) return setPlace(null);
    const a = anchor.current.getBoundingClientRect();
    const t = tip.current.getBoundingClientRect();
    // Beside the tray, towards the map when there is room for it.
    const left =
      a.left - t.width - 12 >= 8
        ? a.left - t.width - 12
        : Math.min(a.right + 12, window.innerWidth - t.width - 8);
    const top = Math.max(8, Math.min(a.top, window.innerHeight - t.height - 8));
    setPlace({ left, top });
  }, [open]);
  const rates = resourceScoring(player, players, rules);
  const usual = { ...OFFICIAL_NUMBERS.rates, ...rules?.rates };
  const base = rates.map((r) => ({
    resource: r.resource,
    per: usual[r.resource] || null,
  }));
  const own = rates.some((r, i) => r.per !== base[i].per);
  const stacks =
    rates.find((r) => r.resource === "iron")!.have - player.wallet.iron;
  const total = rates.reduce((n, r) => n + r.points, 0);
  return (
    <section
      ref={anchor}
      className="resource-tray"
      aria-label="我的资源配件盘"
      aria-describedby={open ? "resource-score-tip" : undefined}
      tabIndex={0}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {children}
      {open &&
        createPortal(
          <div
            ref={tip}
            id="resource-score-tip"
            role="tooltip"
            className="resource-score-tip"
            style={
              place
                ? { left: place.left, top: place.top }
                : { left: -9999, top: 0 }
            }
          >
            <strong>终局资源换分</strong>
            <p>{ruleText(base)}。</p>
            {own && (
              <p className="is-own">你的企业家规则：{ruleText(rates)}。</p>
            )}
            {stacks > 0 && (
              <p className="is-own">设施叠层 {stacks} 个按异铁计入。</p>
            )}
            <table>
              <thead>
                <tr>
                  <th>资源</th>
                  <th>现有</th>
                  <th>现得</th>
                  <th>下一分</th>
                </tr>
              </thead>
              <tbody>
                {rates
                  .filter((r) => r.per !== null || r.resource !== "cash")
                  .map((r) => (
                    <tr key={r.resource} data-resource={r.resource}>
                      <th>
                        <ResourceToken type={r.resource} />
                        {RESOURCE_NAMES[r.resource]}
                      </th>
                      <td>{r.have}</td>
                      <td>{r.per === null ? "—" : `${r.points} 分`}</td>
                      <td>
                        {r.per === null
                          ? "不计分"
                          : r.per === 1
                            ? "每个 1 分"
                            : `还差 ${r.toNext} 个`}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
            <p className="resource-score-total">
              资源合计 <b>{total}</b> 分
            </p>
          </div>,
          document.body,
        )}
    </section>
  );
}
