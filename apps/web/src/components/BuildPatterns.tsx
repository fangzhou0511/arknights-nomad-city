import { useState } from "react";
import { assetUrl } from "../resource-media.ts";
import { PATTERN_BY_ID } from "../../../../packages/rules/src/data.ts";
import { patternMatches } from "../../../../packages/rules/src/engine.ts";
import type {
  Player,
  PlayerView,
} from "../../../../packages/rules/src/types.ts";
import type { CardDetail } from "./EnterprisePanel.tsx";

type Built = PlayerView["players"][number]["built"];

/**
 * Which city patterns the player can declare this round, shown inside the
 * build window so checking never leaves it: those the city already forms,
 * and those the chosen facility would complete, with the cells that do it.
 */
export function BuildPatterns({
  game,
  instance,
  cell,
  cells,
  onDetail,
}: {
  game: PlayerView;
  /** The chosen facility, as "cardId@n", or "" before one is chosen. */
  instance: string;
  /** The chosen city cell, or "". */
  cell: string;
  /** Cells the chosen facility may go in. */
  cells: string[];
  /** Opens a pattern's card face: a double click on its row, or its button. */
  onDetail?: (detail: CardDetail) => void;
}) {
  const [open, setOpen] = useState(false);
  const me = game.players.find((p) => p.id === game.me)!;
  const forms = (built: Built, id: string) =>
    patternMatches({ ...me, built } as unknown as Player, id).length > 0;
  const cardId = instance.split("@")[0];
  const rows = game.patterns
    .filter((id) => PATTERN_BY_ID[id])
    .map((id) => {
      const now = forms(me.built, id);
      const after = instance
        ? cells.filter(
            (c) =>
              !now && forms({ ...me.built, [c]: { cardId, used: false } }, id),
          )
        : [];
      return {
        id,
        now,
        after,
        claimed: me.claims.some((c) => c.patternId === id),
      };
    })
    .sort(
      (a, b) =>
        Number(b.now) - Number(a.now) ||
        Number(b.after.length > 0) - Number(a.after.length > 0),
    );
  const ready = rows.filter((r) => r.now || r.after.length).length;
  return (
    <section className="build-patterns">
      <button
        className="build-patterns-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        本回合可组成的城市样式
        <span>{ready ? `${ready} 种` : "暂无"}</span>
        <i aria-hidden="true">{open ? "▴" : "▾"}</i>
      </button>
      {open && (
        <ul aria-label="城市样式核对">
          {rows.map((row) => {
            const pattern = PATTERN_BY_ID[row.id];
            const here = cell !== "" && row.after.includes(cell);
            const face = () =>
              onDetail?.({
                title: pattern.name,
                image: pattern.image,
                text: pattern.description,
              });
            return (
              <li
                key={row.id}
                title={onDetail ? "双击查看牌面" : undefined}
                onDoubleClick={face}
                className={
                  row.now || here
                    ? "is-ready"
                    : row.after.length
                      ? "is-possible"
                      : ""
                }
              >
                <img src={assetUrl(pattern.image)} alt="" />
                <span>
                  <strong>
                    {pattern.name}
                    <small>
                      {pattern.level === 2 ? "Ⅱ级" : "Ⅰ级"} · {pattern.score} 分
                      {row.claimed ? " · 已宣告过" : ""}
                    </small>
                  </strong>
                  <em>
                    {row.now
                      ? "城市现在就能组成，可以宣告"
                      : here
                        ? `建在 ${Number(cell) + 1} 号格即可组成`
                        : row.after.length
                          ? `建在 ${row.after.map((c) => Number(c) + 1).join("、")} 号格可组成`
                          : instance
                            ? "这次建设组不成"
                            : "先选择设施，查看建在哪一格能组成"}
                  </em>
                </span>
                {onDetail && (
                  <button
                    type="button"
                    className="subtle-button build-pattern-face"
                    aria-label={`查看${pattern.name}的牌面`}
                    onClick={face}
                  >
                    牌面 ↗
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
