import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  PATTERN_BY_ID,
  type Pattern,
} from "../../../packages/rules/src/data.ts";
import { patternMatches } from "../../../packages/rules/src/engine.ts";
import type { Player, PlayerView } from "../../../packages/rules/src/types.ts";
import { usePadWidth } from "./PadTable.tsx";

type City = PlayerView["players"][number];
type Example = { cells: string[]; gap?: string; color?: string };
const shades: Record<string, string> = {
  red: "红",
  blue: "蓝",
  yellow: "黄",
  wild: "彩",
};
function colorName(colors: string) {
  return colors
    .split("|")
    .map((c) => shades[c] ?? c)
    .join("或");
}

// Ask the same matcher as the build preview. A single temporary wild card
// tests the geometry of one empty space. Never add it to a live board.
// Each returned tuple follows the original shape order, including rotations.
function layouts(city: City, pattern: Pattern): Example[] {
  const now = patternMatches(city as unknown as Player, pattern.id);
  if (now.length) return now.map((cells) => ({ cells }));
  const options: Example[] = [];
  for (let i = 0; i < 12; i++) {
    const gap = String(i);
    if (city.built[gap]) continue;
    const built = { ...city.built, [gap]: { cardId: "core", used: false } };
    for (const cells of patternMatches(
      { ...city, built } as unknown as Player,
      pattern.id,
    )) {
      const offset = cells.indexOf(gap);
      if (offset !== -1)
        options.push({ cells, gap, color: pattern.shape[offset][2] });
    }
  }
  return options;
}

function Shape({ pattern }: { pattern: Pattern }) {
  const top = Math.min(...pattern.shape.map((s) => s[0]));
  const left = Math.min(...pattern.shape.map((s) => s[1]));
  return (
    <span className="ipad-shape" aria-hidden="true">
      {pattern.shape.map(([row, col, color], i) => (
        <i
          key={i}
          data-color={color}
          style={{ gridArea: row - top + 1 + " / " + (col - left + 1) }}
        />
      ))}
    </span>
  );
}

function Requirements({ pattern }: { pattern: Pattern }) {
  return (
    <div className="ipad-plan-match">
      <div>
        <strong>组合要求 · {pattern.shape.length} 座未宣告设施</strong>
        <span>
          {pattern.shape
            .map(([, , color]) => colorName(color) + "色")
            .join(" ＋ ")}
        </span>
      </div>
      <Shape pattern={pattern} />
    </div>
  );
}

// Keep the original zoomable image and rules text. This heading belongs to
// the city inspector only, including its already-declared patterns.
export function PadPatternCaption({
  image,
  title,
}: {
  image?: string;
  title: string;
}) {
  const pattern = Object.values(PATTERN_BY_ID).find(
    (p) => p.image === image && p.name === title,
  );
  if (!pattern) return null;
  return (
    <div className="ipad-pattern-caption">
      <header>
        城市样式 · 等级 {pattern.level}
        <b>{pattern.score} 分</b>
      </header>
      <Requirements pattern={pattern} />
      <small>图形可以旋转，彩色设施可代替其他颜色。</small>
      <h3>样式效果</h3>
    </div>
  );
}

// PhonePages mounts a different viewport on rotation. Keep the selection
// just above the dialog, scoped to this opening and to this player.
type Choice = { id: string; index: number } | null;
const PlanSession = createContext<[Choice, (next: Choice) => void] | null>(
  null,
);
export function PadCitySession({
  playerId,
  children,
}: {
  playerId: string;
  children: ReactNode;
}) {
  const [choice, setChoice] = useState<Choice>(null);
  useLayoutEffect(() => setChoice(null), [playerId]);
  return (
    <PlanSession.Provider value={[choice, setChoice]}>
      {children}
    </PlanSession.Provider>
  );
}
export function cellNumbers(cells: readonly (string | number)[]) {
  return (
    "第 " +
    cells
      .map(Number)
      .sort((a, b) => a - b)
      .map((n) => n + 1)
      .join("、") +
    " 格"
  );
}

type Detail = { title: string; image: string; text: string };

export function usePadCity(
  game: PlayerView,
  player: City,
  clearClaim: () => void,
  detail: (d: Detail) => void,
) {
  const wide = usePadWidth();
  const session = useContext(PlanSession);
  if (!session) throw Error("城市面板缺少当前玩家");
  const [choice, setChoice] = session;
  const close = () => setChoice(null);
  const enabled = wide && game.patterns.length > 0;
  const active = enabled && choice !== null;
  const plans = useMemo(
    () =>
      active
        ? [...new Set(game.patterns)]
            .map((id) => PATTERN_BY_ID[id])
            .filter(Boolean)
            .map((pattern) => {
              const groups = layouts(player, pattern);
              const status = groups[0]
                ? groups[0].gap === undefined
                  ? 2
                  : 1
                : 0;
              return { pattern, groups, status };
            })
            .sort((a, b) => b.status - a.status)
        : [],
    [active, player, game.patterns],
  );
  const plan = plans.find((row) => row.pattern.id === choice?.id) ?? plans[0];
  const index =
    plan && choice?.id === plan.pattern.id && choice.index < plan.groups.length
      ? choice.index
      : 0;
  const example = plan?.groups[index];
  const change = (by: number) =>
    setChoice({
      id: plan.pattern.id,
      index: (index + by + plan.groups.length) % plan.groups.length,
    });
  const current =
    player.id === game.me &&
    game.phase !== "finished" &&
    game.actions.some(
      ({ command }) =>
        command.type === "declare" && command.patternId === plan?.pattern.id,
    );
  const header = enabled && (
    <div className="ipad-city-switch" role="group" aria-label="城市查看方式">
      <button
        type="button"
        aria-pressed={!active}
        onClick={() => {
          clearClaim();
          close();
        }}
      >
        设施详情
      </button>
      <button
        type="button"
        aria-pressed={active}
        onClick={() => {
          clearClaim();
          if (!active) setChoice({ id: "", index: 0 });
        }}
      >
        样式组合
      </button>
    </div>
  );
  const panel = plan && (
    <div className="ipad-city-plans">
      <div className="ipad-plan-choices">
        {plans.map(({ pattern: p, groups, status }) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={plan.pattern.id === p.id}
            onClick={() => setChoice({ id: p.id, index: 0 })}
          >
            <Shape pattern={p} />
            <strong>{p.name}</strong>
            <b>{p.score} 分</b>
            <small data-status={status}>
              {status === 2
                ? "已拼成 · " + groups.length + " 组"
                : status === 1
                  ? "差一格"
                  : "未拼成"}
            </small>
          </button>
        ))}
      </div>
      <section className="ipad-plan-info" aria-live="polite">
        <header>
          <h3>{plan.pattern.name}</h3>
          {current && <strong>当前可宣告</strong>}
          <button
            type="button"
            onClick={() =>
              detail({
                title: plan.pattern.name,
                image: plan.pattern.image,
                text: plan.pattern.description,
              })
            }
          >
            查看牌面 ↗
          </button>
        </header>
        <p>{plan.pattern.description}</p>
        {example ? (
          <div className="ipad-plan-match">
            <div>
              <strong>{cellNumbers(example.cells)}</strong>
              <span>
                {example.gap !== undefined
                  ? "示例 · 第 " +
                    (Number(example.gap) + 1) +
                    " 格补" +
                    colorName(example.color!) +
                    "色设施"
                  : "金框标出这组设施"}
              </span>
            </div>
            {plan.groups.length > 1 && (
              <div className="ipad-plan-nav">
                <button
                  type="button"
                  aria-label="上一组"
                  onClick={() => change(-1)}
                >
                  ‹
                </button>
                <span>
                  {index + 1} / {plan.groups.length}
                </span>
                <button
                  type="button"
                  aria-label="下一组"
                  onClick={() => change(1)}
                >
                  ›
                </button>
              </div>
            )}
          </div>
        ) : (
          <Requirements pattern={plan.pattern} />
        )}
        <small>
          样式可旋转，彩色可代替其他颜色，已宣告的设施不再参与。
          {example?.gap !== undefined && "费用与唯一性以建设时为准。"}
        </small>
      </section>
    </div>
  );
  return {
    enabled,
    active: !!panel,
    header,
    panel,
    close,
    mark: (n: number) =>
      example?.cells.includes(String(n))
        ? example.gap === String(n)
          ? "gap"
          : "match"
        : undefined,
  };
}
