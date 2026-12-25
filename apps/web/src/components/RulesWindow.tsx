import { useRef, useState } from "react";
import {
  BAN_KINDS,
  bannable,
  DILEMMA_NAMES,
  DILEMMA_RANGE,
  FUNDS_RANGE,
  officialRules,
  PATTERN_RANGE,
  RATE_RANGE,
  RED_RANGE,
  REGION_RANGE,
  ALL_SEATS,
  ownMaps,
  regionNames,
  RULE_NUMBERS,
  ruleDifferences,
  SCORED,
  tidyRules,
  TIE_BREAKS,
  TIES,
  type BanKind,
  type Scenario,
  type TableMode,
} from "../../../../packages/rules/src/scenario.ts";
import {
  DEFAULT_REGION_POINTS,
  RESOURCE_NAMES,
} from "../../../../packages/rules/src/data.ts";
import type {
  MapDef,
  SeatCount,
  TableRules,
  TieBreak,
} from "../../../../packages/rules/src/types.ts";
import type { PlayerCount } from "../../../../packages/shared/lobby.ts";
import { saveFile } from "../creator/save-file.ts";
import { assetUrl } from "../resource-media.ts";
import {
  forgetScenario,
  keepScenario,
  myScenarios,
  newScenario,
  PRESETS,
} from "../scenarios.ts";
import { Modal } from "./Modal.tsx";
import "../rules-window.css";

type Tab = "numbers" | "scores" | "ban" | "kept";
const SCORE_LABELS = /^终局|区分数$|^区块并列$|^同分时比较$/;
type Seats = SeatCount;
const OFFICIAL = officialRules();
const NEEDS = {
  expansion: "企业扩展",
  oripathy: "感染者扩展",
  expert: "企业家抉择",
} as const;
const SHORT: Record<keyof typeof RULE_NUMBERS, string> = {
  rounds: "短局轮不到后面的抉择，可以把抉择提前。",
  laps: "每人每回合行动几次。",
  tokens: "影响力和标记合计能放几个。",
  supply: "每回合补到这么多张。",
  cityCost: "主要行动移动城市时支付。",
  toll: "采集和探索经过别人的航道时，每条付这么多。",
  harvests: "0 就是整局不采集，2 就是每回合连着采两次。",
};

/** Lets the host change the numbers of the next table and leave cards out. */
export function RulesWindow({
  scenario,
  mode,
  players,
  problems = [],
  title = "改规则",
  own = false,
  maps,
  onChange,
  onClose,
}: {
  scenario: Scenario | null;
  mode: TableMode;
  players: PlayerCount;
  problems?: string[];
  title?: string;
  /** The rules of a scenario being written, which is kept elsewhere. */
  own?: boolean;
  /** Its maps, whose regions may be worth something else. */
  maps?: readonly MapDef[];
  onChange: (scenario: Scenario | null) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>("numbers");
  const [kind, setKind] = useState<BanKind>("role");
  const [kept, setKept] = useState(myScenarios);
  const [name, setName] = useState("");
  const [status, setStatus] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const rules = scenario?.rules ?? {};
  const banned = rules.banned ?? [];
  const changed = ruleDifferences(rules, players);
  const drawn = maps ?? ownMaps(mode.fanCards);
  const shown: Seats[] = players
    ? [players]
    : drawn
      ? ALL_SEATS.filter((n) => drawn.some((m) => m.seats.includes(n)))
      : ALL_SEATS.slice(0, 3);

  function set(next: TableRules) {
    const tidy = tidyRules(next);
    const from = [...PRESETS, ...kept].find((v) => v.name === scenario?.name);
    onChange(
      tidy
        ? {
            ...newScenario(
              tidy,
              // Once changed, it is no longer the one it started from.
              from && JSON.stringify(from.rules) !== JSON.stringify(tidy)
                ? "自定规则"
                : scenario?.name,
            ),
          }
        : null,
    );
  }
  function attempt(work: () => void) {
    try {
      work();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "没有成功");
    }
  }
  const use = (v: Scenario) => {
    onChange(Object.keys(v.rules).length ? v : null);
    setStatus(`已换成「${v.name}」`);
  };
  async function bring(chosen?: File) {
    if (!chosen) return;
    const text = await chosen.text();
    attempt(() => {
      const list = keepScenario(text);
      setKept(list);
      use(list[0]);
    });
  }
  const inGame = (needs: string | null) =>
    needs === null ||
    (needs === "expansion"
      ? !!mode.expansion || !!mode.oripathy
      : needs === "expert"
        ? !!mode.oripathy && !!mode.expert
        : !!mode.oripathy);
  const listed = bannable(kind);
  const regions = regionNames(maps ?? ownMaps(mode.fanCards));

  return (
    <Modal
      title={title}
      className="dossier-window fan-window rules-window"
      paged={false}
      onClose={onClose}
    >
      <div
        className={`fan-tabs ${own ? "" : "four"}`}
        role="group"
        aria-label="改哪一类"
      >
        {(
          [
            [
              "numbers",
              "数值",
              `${changed.filter((v) => v.label !== "禁用" && !SCORE_LABELS.test(v.label)).length} 处改动`,
            ],
            [
              "scores",
              "计分",
              `${changed.filter((v) => SCORE_LABELS.test(v.label)).length} 处改动`,
            ],
            ["ban", "禁用卡", `${banned.length} 张`],
            ["kept", "存档", `${kept.length} 个`],
          ] as const
        )
          .filter(([id]) => !own || id !== "kept")
          .map(([id, label, note]) => (
            <button
              key={id}
              type="button"
              aria-pressed={tab === id}
              onClick={() => setTab(id)}
            >
              {label}
              <small>{note}</small>
            </button>
          ))}
      </div>
      {tab === "numbers" && (
        <div className="rules-list">
          {(Object.keys(RULE_NUMBERS) as (keyof typeof RULE_NUMBERS)[]).map(
            (key) => {
              const { label, unit, low, high } = RULE_NUMBERS[key];
              return (
                <Row
                  key={key}
                  label={label}
                  note={SHORT[key]}
                  official={`${OFFICIAL[key]}${unit}`}
                  changed={rules[key] !== undefined}
                  onReset={() => set({ ...rules, [key]: undefined })}
                >
                  <Stepper
                    label={label}
                    value={rules[key] ?? OFFICIAL[key]}
                    low={low}
                    high={high}
                    onChange={(n) => set({ ...rules, [key]: n })}
                  />
                </Row>
              );
            },
          )}
          <Row
            label="企业家抉择"
            note="四次各在第几回合，0 就是不做。只用于开了企业家抉择的局。"
            official={`${OFFICIAL.dilemmas.join(" / ")} 回合`}
            changed={!!rules.dilemmas}
            onReset={() => set({ ...rules, dilemmas: undefined })}
          >
            {(rules.dilemmas ?? OFFICIAL.dilemmas).map((now, i, all) => {
              // Each comes after the one before; one left out counts for nothing.
              const least = Math.max(DILEMMA_RANGE[0], ...all.slice(0, i)) + 1;
              const later = all.slice(i + 1).filter(Boolean);
              const most = later.length
                ? Math.min(...later) - 1
                : DILEMMA_RANGE[1];
              return (
                <Stepper
                  key={i}
                  label={`${DILEMMA_NAMES[i]}抉择的回合`}
                  tag={DILEMMA_NAMES[i]}
                  value={now}
                  low={0}
                  high={now || least <= most ? most : 0}
                  onChange={(to) => {
                    const next = [...all] as [number, number, number, number];
                    next[i] =
                      to >= least ? Math.min(to, most) : to > now ? least : 0;
                    set({ ...rules, dilemmas: next });
                  }}
                />
              );
            })}
          </Row>
          <Row
            label="城市样式"
            note="一级和二级各放几张，只用于开了企业扩展的局。"
            official={`${OFFICIAL.patterns.join(" / ")} 张`}
            changed={!!rules.patterns}
            onReset={() => set({ ...rules, patterns: undefined })}
          >
            {([0, 1] as const).map((i) => (
              <Stepper
                key={i}
                label={i ? "二级样式" : "一级样式"}
                tag={i ? "二级" : "一级"}
                value={(rules.patterns ?? OFFICIAL.patterns)[i]}
                low={PATTERN_RANGE[i][0]}
                high={PATTERN_RANGE[i][1]}
                onChange={(n) => {
                  const next: [number, number] = [
                    ...(rules.patterns ?? OFFICIAL.patterns),
                  ];
                  next[i] = n;
                  set({ ...rules, patterns: next });
                }}
              />
            ))}
          </Row>
          {shown.map((n) => {
            const now = rules.redZone?.[n] ?? OFFICIAL.redZone[n]!;
            return (
              <Row
                key={`red-${n}`}
                label={`红区开放 · ${n} 人局`}
                note={
                  now > (rules.rounds ?? OFFICIAL.rounds)
                    ? "晚于最后一回合，整局不开放。"
                    : "开了企业扩展时，人人在这一回合提升一次企业。"
                }
                official={`第 ${OFFICIAL.redZone[n]} 回合`}
                changed={rules.redZone?.[n] !== undefined}
                onReset={() =>
                  set({
                    ...rules,
                    redZone: { ...rules.redZone, [n]: OFFICIAL.redZone[n] },
                  })
                }
              >
                <Stepper
                  label={`${n} 人局红区开放回合`}
                  value={now}
                  low={RED_RANGE[0]}
                  high={RED_RANGE[1]}
                  onChange={(v) =>
                    set({ ...rules, redZone: { ...rules.redZone, [n]: v } })
                  }
                />
              </Row>
            );
          })}
          {shown.map((n) => {
            const now = rules.funds?.[n] ?? OFFICIAL.funds[n]!;
            return (
              <Row
                key={`funds-${n}`}
                label={`起始金券 · ${n} 人局`}
                note="按行动顺位，从起始玩家开始。"
                official={OFFICIAL.funds[n]!.join(" / ")}
                changed={!!rules.funds?.[n]}
                onReset={() =>
                  set({
                    ...rules,
                    funds: { ...rules.funds, [n]: OFFICIAL.funds[n] },
                  })
                }
              >
                {now.map((v, i) => (
                  <Stepper
                    key={i}
                    label={`${n} 人局第 ${i + 1} 位起始金券`}
                    tag={`${i + 1} 位`}
                    value={v}
                    low={FUNDS_RANGE[0]}
                    high={FUNDS_RANGE[1]}
                    onChange={(to) =>
                      set({
                        ...rules,
                        funds: {
                          ...rules.funds,
                          [n]: now.map((old, j) => (j === i ? to : old)),
                        },
                      })
                    }
                  />
                ))}
              </Row>
            );
          })}
          <p className="rules-note">牌面上写死的数字不变。</p>
        </div>
      )}
      {tab === "scores" && (
        <div className="rules-list">
          {SCORED.map((r) => {
            const usual = OFFICIAL.rates[r]!;
            const say = (n: number) => (n ? `每 ${n} 个 1 分` : "不计分");
            const now = rules.rates?.[r] ?? usual;
            return (
              <Row
                key={r}
                label={`终局${RESOURCE_NAMES[r]}`}
                note={
                  now
                    ? `剩下的每 ${now} 个换 1 分，零头舍去。`
                    : "剩下的不换分。0 就是不计分。"
                }
                official={say(usual)}
                changed={now !== usual}
                onReset={() =>
                  set({ ...rules, rates: { ...rules.rates, [r]: usual } })
                }
              >
                <Stepper
                  label={`几个${RESOURCE_NAMES[r]}换 1 分`}
                  value={now}
                  low={RATE_RANGE[0]}
                  high={RATE_RANGE[1]}
                  onChange={(n) =>
                    set({ ...rules, rates: { ...rules.rates, [r]: n } })
                  }
                />
              </Row>
            );
          })}
          {regions.map((r) => {
            const usual = OFFICIAL.regionPoints[r] ?? DEFAULT_REGION_POINTS;
            const now = rules.regionPoints?.[r] ?? usual;
            const put = (n: number) =>
              set({
                ...rules,
                regionPoints: { ...rules.regionPoints, [r]: n },
              });
            return (
              <Row
                key={r}
                label={`${r} 区分数`}
                note="终局时影响力最多的玩家得到。"
                official={`${usual} 分`}
                changed={now !== usual}
                onReset={() => put(usual)}
              >
                <Stepper
                  label={`${r} 区分数`}
                  value={now}
                  low={REGION_RANGE[0]}
                  high={REGION_RANGE[1]}
                  onChange={put}
                />
              </Row>
            );
          })}
          <Row
            label="区块并列"
            note="几名玩家的影响力一样多时。"
            official={TIES[OFFICIAL.ties]}
            changed={!!rules.ties}
            onReset={() => set({ ...rules, ties: undefined })}
          >
            <select
              aria-label="区块并列"
              value={rules.ties ?? OFFICIAL.ties}
              onChange={(e) =>
                set({ ...rules, ties: e.target.value as TableRules["ties"] })
              }
            >
              {Object.entries(TIES).map(([id, text]) => (
                <option key={id} value={id}>
                  {text}
                </option>
              ))}
            </select>
          </Row>
          <Row
            label="同分时比较"
            note="总分一样时按点选的先后比，都一样就并列获胜。"
            official={OFFICIAL.tieBreak.map((v) => TIE_BREAKS[v]).join("、")}
            changed={!!rules.tieBreak}
            onReset={() => set({ ...rules, tieBreak: undefined })}
          >
            <div className="rules-order">
              {(Object.keys(TIE_BREAKS) as TieBreak[]).map((id) => {
                const list = rules.tieBreak ?? OFFICIAL.tieBreak;
                const at = list.indexOf(id);
                return (
                  <button
                    type="button"
                    key={id}
                    aria-pressed={at >= 0}
                    onClick={() =>
                      set({
                        ...rules,
                        tieBreak:
                          at >= 0
                            ? list.filter((v) => v !== id)
                            : [...list, id],
                      })
                    }
                  >
                    {at >= 0 && <b>{at + 1}</b>}
                    {TIE_BREAKS[id]}
                  </button>
                );
              })}
            </div>
          </Row>
        </div>
      )}
      {tab === "ban" && (
        <>
          <div className="fan-toolbar">
            <div className="rules-kinds" role="group" aria-label="卡的种类">
              {BAN_KINDS.map((v) => {
                const n = bannable(v.id).filter((c) =>
                  banned.includes(c.id),
                ).length;
                return (
                  <button
                    key={v.id}
                    type="button"
                    aria-pressed={v.id === kind}
                    onClick={() => setKind(v.id)}
                  >
                    {v.name}
                    {n > 0 && ` ${n}`}
                  </button>
                );
              })}
            </div>
            <div>
              <button
                type="button"
                disabled={!listed.some((c) => banned.includes(c.id))}
                onClick={() =>
                  set({
                    ...rules,
                    banned: banned.filter(
                      (id) => !listed.some((c) => c.id === id),
                    ),
                  })
                }
              >
                全部放回
              </button>
            </div>
          </div>
          <div className={`rules-cards k-${kind}`} key={kind}>
            {listed.map((card) => {
              const off = banned.includes(card.id);
              return (
                <button
                  key={card.id}
                  type="button"
                  aria-pressed={off}
                  aria-label={`${off ? "放回" : "禁用"}${card.name}`}
                  onClick={() =>
                    set({
                      ...rules,
                      banned: off
                        ? banned.filter((id) => id !== card.id)
                        : [...banned, card.id],
                    })
                  }
                >
                  <span>
                    <img src={assetUrl(card.image)} alt="" loading="lazy" />
                    {off && <b>禁用</b>}
                  </span>
                  <strong>{card.name}</strong>
                  {!inGame(card.needs) && (
                    <small>未开{NEEDS[card.needs!]}</small>
                  )}
                </button>
              );
            })}
          </div>
        </>
      )}
      {tab === "kept" && (
        <div className="rules-list rules-kept">
          <div className="rules-save">
            <input
              aria-label="剧本名字"
              placeholder="给现在的规则起个名字"
              maxLength={32}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
            <button
              type="button"
              disabled={!scenario || !name.trim()}
              onClick={() =>
                attempt(() => {
                  const list = keepScenario({
                    ...newScenario(rules),
                    name: name.trim(),
                  });
                  setKept(list);
                  onChange(list[0]);
                  setName("");
                  setStatus(`已存下「${list[0].name}」`);
                })
              }
            >
              存下来
            </button>
            <button type="button" onClick={() => file.current?.click()}>
              导入文件
            </button>
            <input
              hidden
              ref={file}
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                void bring(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>
          <Kept
            name="官方规则"
            text="不改任何规则"
            using={!scenario}
            onUse={() => {
              onChange(null);
              setStatus("已换回官方规则");
            }}
          />
          {[...PRESETS, ...kept].map((v, i) => (
            <Kept
              key={`${i < PRESETS.length}-${v.name}`}
              name={v.name}
              text={ruleDifferences(v.rules, players)
                .map((d) => `${d.label} ${d.to}`)
                .join("；")}
              using={
                scenario?.name === v.name &&
                JSON.stringify(scenario.rules) === JSON.stringify(v.rules)
              }
              onUse={() => use(v)}
              onExport={() =>
                saveFile(`${v.name}.json`, JSON.stringify(v, null, 2))
              }
              onDelete={
                i < PRESETS.length
                  ? undefined
                  : () => attempt(() => setKept(forgetScenario(v.name)))
              }
            />
          ))}
        </div>
      )}
      <div className="fan-footer">
        <p aria-live="polite">
          {problems.length ? (
            <strong className="rules-short">{problems[0]}</strong>
          ) : (
            <strong>
              {changed.length
                ? changed.map((v) => `${v.label} ${v.to}`).join("；")
                : "和官方规则一样"}
            </strong>
          )}
          {status && <small role="status">{status}</small>}
        </p>
        <div>
          <button
            type="button"
            className="secondary-button"
            disabled={!scenario}
            onClick={() => onChange(null)}
          >
            全部改回
          </button>
          <button type="button" className="primary-button" onClick={onClose}>
            选好了
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Row({
  label,
  note,
  official,
  changed,
  onReset,
  children,
}: {
  label: string;
  note: string;
  official: string;
  changed: boolean;
  onReset: () => void;
  children: React.ReactNode;
}) {
  return (
    <section className={changed ? "changed" : ""} aria-label={label}>
      <div>
        <strong>{label}</strong>
        <small>{note}</small>
      </div>
      <div className="rules-steppers">{children}</div>
      <button
        type="button"
        className="rules-reset"
        disabled={!changed}
        onClick={onReset}
        aria-label={`${label}改回官方`}
      >
        官方 {official}
      </button>
    </section>
  );
}
function Stepper({
  label,
  tag,
  value,
  low,
  high,
  onChange,
}: {
  label: string;
  tag?: string;
  value: number;
  low: number;
  high: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="rules-stepper" role="group" aria-label={label}>
      {tag && <span>{tag}</span>}
      <button
        type="button"
        aria-label={`${label}减 1`}
        disabled={value <= low}
        onClick={() => onChange(value - 1)}
      >
        −
      </button>
      <output>{value}</output>
      <button
        type="button"
        aria-label={`${label}加 1`}
        disabled={value >= high}
        onClick={() => onChange(value + 1)}
      >
        ＋
      </button>
    </div>
  );
}
function Kept({
  name,
  text,
  using,
  onUse,
  onExport,
  onDelete,
}: {
  name: string;
  text: string;
  using: boolean;
  onUse: () => void;
  onExport?: () => void;
  onDelete?: () => void;
}) {
  return (
    <section className={using ? "changed" : ""} aria-label={name}>
      <div>
        <strong>{name}</strong>
        <small>{text}</small>
      </div>
      <div className="rules-actions">
        {onDelete && (
          <button type="button" onClick={onDelete} aria-label={`删除${name}`}>
            删除
          </button>
        )}
        {onExport && (
          <button type="button" onClick={onExport} aria-label={`导出${name}`}>
            导出
          </button>
        )}
        <button
          type="button"
          disabled={using}
          onClick={onUse}
          aria-label={`使用${name}`}
        >
          {using ? "使用中" : "使用"}
        </button>
      </div>
    </section>
  );
}
