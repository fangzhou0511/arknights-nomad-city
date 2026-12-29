import { useState } from "react";
import {
  RESOURCE_NAMES,
  RESOURCES,
} from "../../../../packages/rules/src/data.ts";
import {
  campaignChoices,
  campaignId,
  campaignRoles,
  campaignStatuses,
  checkCampaign,
  conditions,
  type CampaignDef,
  type Chapter,
  type Exit,
} from "../../../../packages/rules/src/mods/campaign.ts";
import { ask } from "../components/Ask.tsx";
import { Row, Text, useEditing } from "./fields.tsx";

export function CampaignEditor() {
  const { pack, change } = useEditing();
  const c = pack.campaign;
  const [key, setKey] = useState("");
  const scenarios = pack.cards.filter((d) => d.scenario);
  const write = (next?: CampaignDef) =>
    change({ ...pack, campaign: next }, "编辑战役", "已更新本包战役");
  const seats = (scenario: string) => {
    const maps = scenarios.find((v) => v.id === scenario)?.scenario?.maps;
    return maps?.length
      ? [...new Set(maps.flatMap((m) => m.seats))]
      : [2, 3, 4];
  };
  const create = (id: string, scenario: string): Chapter => ({
    id,
    title: id,
    scenario,
    seats: seats(scenario)[0] ?? 2,
    retry: true,
    exits: [{ label: "抵达终点", when: "win", ending: "战役胜利" }],
  });
  if (!c)
    return (
      <section className="mk-setup-body">
        <h3>创建本地战役</h3>
        <p>
          每章绑定本包的一张剧本卡，按人数使用对应地图。第一个章节为起点。后续更新请保留战役和章节编号。
        </p>
        <Text
          label="战役编号"
          value={key}
          onChange={setKey}
          max={32}
          placeholder="例如 北境远征"
        />
        <button
          type="button"
          disabled={!campaignId(key) || !scenarios.length}
          onClick={() => {
            write({
              id: key,
              name: key,
              chapters: [create("序章", scenarios[0].id)],
            });
            setKey("");
          }}
        >
          创建战役
        </button>
        {!scenarios.length ? (
          <small>请先在本包创建剧本卡。</small>
        ) : (
          <small>编号限 1～32 个文字、数字、短横线或下划线。</small>
        )}
      </section>
    );
  const patch = (v: Partial<CampaignDef>) => write({ ...c, ...v });
  const warnings: string[] = [];
  checkCampaign(pack, (path, msg) => warnings.push(path + " · " + msg));
  function options(
    key: "roles" | "statuses" | "resources" | "choices",
    title: string,
    values: string[],
  ) {
    const selected: string[] = c![key] ?? [];
    return (
      <details className="mk-action">
        <summary>
          {title} · {selected.length}
        </summary>
        {!values.length && <small>当前卡包中暂无可选项。</small>}
        {[...new Set([...values, ...selected])].map((v) => (
          <label key={v} style={{ display: "inline-flex", gap: 4, margin: 6 }}>
            <input
              type="checkbox"
              checked={selected.includes(v)}
              onChange={(e) =>
                patch({
                  [key]: e.target.checked
                    ? [...selected, v]
                    : selected.filter((x) => x !== v),
                })
              }
            />
            {key === "resources"
              ? RESOURCE_NAMES[v as keyof typeof RESOURCE_NAMES]
              : v}
            {values.includes(v) ? "" : "（缺失）"}
          </label>
        ))}
      </details>
    );
  }
  return (
    <section className="mk-setup-body">
      <Row label={"战役 · " + c.id}>
        <Text
          label="战役名"
          value={c.name}
          onChange={(name) => patch({ name })}
          max={40}
        />
      </Row>
      <small>
        首章默认解锁。多个分支同时满足时由玩家选一条。无符合条件的分支时战役停在本章。重试从首次解锁时的快照开始。所有章节一并启用本包非剧本卡。
      </small>
      <details className="mk-action">
        <summary>跨章继承白名单</summary>
        <small>
          仅继承首席玩家的所选内容。资源叠加到新局，角色牌从新局干员牌堆取出。玩家状态与公开整局变量须在前后两章剧本中同名，状态按新模板刷新持续时间。
        </small>
        {options("resources", "资源", Array.from(RESOURCES))}
        {options("roles", "独立干员牌", [...campaignRoles(pack)])}
        {options("statuses", "玩家状态", [...campaignStatuses(pack)])}
        {options("choices", "非共享选择变量", [...campaignChoices(pack)])}
      </details>
      {c.chapters.map((d, i) => {
        const card = scenarios.find((v) => v.id === d.scenario);
        const update = (v: Partial<Chapter>) =>
          patch({
            chapters: c.chapters.map((t, j) => (i === j ? { ...d, ...v } : t)),
          });
        return (
          <details className="mk-action" key={d.id}>
            <summary>
              {i + 1} · {d.title} · {card?.name ?? "剧本缺失"} ·{" "}
              {d.exits.length} 条分支
            </summary>
            <Row label={d.id}>
              <Text
                label="标题"
                value={d.title}
                max={40}
                onChange={(title) => update({ title })}
              />
            </Row>
            <Row label="剧本与地图">
              <select
                value={d.scenario}
                aria-label="剧本"
                onChange={(e) =>
                  update({
                    scenario: e.target.value,
                    seats: seats(e.target.value)[0] ?? 2,
                  })
                }
              >
                {!card && <option value={d.scenario}>剧本缺失</option>}
                {scenarios.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
              <select
                value={d.seats}
                aria-label="人数与地图"
                onChange={(e) => update({ seats: Number(e.target.value) })}
              >
                {seats(d.scenario).map((n) => (
                  <option value={n} key={n}>
                    {n} 人 ·{" "}
                    {card?.scenario?.maps?.find((m) => m.seats.includes(n))
                      ?.name ?? "默认地图"}
                  </option>
                ))}
              </select>
            </Row>
            <label>
              <input
                type="checkbox"
                checked={d.retry}
                onChange={(e) => update({ retry: e.target.checked })}
              />{" "}
              允许重试本章
            </label>
            {d.exits.map((e, j) => {
              const edit = (v: Partial<Exit>) =>
                update({
                  exits: d.exits.map((x, k) => (j === k ? { ...e, ...v } : x)),
                });
              const ids =
                e.when === "entity"
                  ? (card?.entities?.map((t) => t.id) ?? [])
                  : e.when === "choice"
                    ? [...campaignChoices(pack, d.scenario)]
                    : (card?.scenario?.quests
                        ?.filter((q) => !q.hidden)
                        .map((q) => q.id) ?? []);
              return (
                <details key={j} className="mk-action">
                  <summary>
                    {e.label} · {conditions[e.when]} → {e.to ?? "结局"}
                  </summary>
                  <Row label="选项">
                    <Text
                      label="分支名"
                      max={40}
                      value={e.label}
                      onChange={(label) => edit({ label })}
                    />
                  </Row>
                  <Row label="结算条件">
                    <select
                      aria-label="条件"
                      value={e.when}
                      onChange={(a) =>
                        edit({
                          when: a.target.value as Exit["when"],
                          key: undefined,
                          value: undefined,
                        })
                      }
                    >
                      {Object.entries(conditions).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                    {["quest", "failed", "choice", "entity"].includes(
                      e.when,
                    ) && (
                      <select
                        aria-label="条件对象"
                        value={e.key ?? ""}
                        onChange={(a) => edit({ key: a.target.value })}
                      >
                        <option value="">请选择对象</option>
                        {ids.map((id) => (
                          <option key={id}>{id}</option>
                        ))}
                      </select>
                    )}
                    {e.when === "choice" && (
                      <Text
                        label="选择值"
                        value={e.value}
                        placeholder="整数或 true、false"
                        onChange={(value) => edit({ value })}
                      />
                    )}
                  </Row>
                  <Row label="去向">
                    <select
                      aria-label="去向"
                      value={e.to ?? ""}
                      onChange={(a) =>
                        edit({
                          to: a.target.value || undefined,
                          ending: a.target.value ? undefined : "战役结局",
                        })
                      }
                    >
                      <option value="">战役结局</option>
                      {c.chapters
                        .filter((t) => t.id !== d.id)
                        .map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.title} · {t.id}
                          </option>
                        ))}
                    </select>
                    {!e.to && (
                      <Text
                        label="结局"
                        value={e.ending}
                        max={160}
                        onChange={(ending) => edit({ ending })}
                      />
                    )}
                  </Row>
                  <button
                    type="button"
                    disabled={d.exits.length === 1}
                    onClick={() =>
                      update({ exits: d.exits.filter((_, k) => j !== k) })
                    }
                  >
                    移除分支
                  </button>
                </details>
              );
            })}
            <button
              type="button"
              disabled={d.exits.length >= 12}
              onClick={() =>
                update({
                  exits: [
                    ...d.exits,
                    { label: "新路线", when: "win", ending: "结局" },
                  ],
                })
              }
            >
              添加分支
            </button>
            <button
              type="button"
              disabled={c.chapters.length === 1}
              onClick={async () => {
                if (
                  await ask({
                    title: "删除「" + d.title + "」？",
                    text: "请同时调整其他章节的去向，首章删除后入口将改变。",
                    yes: "删除",
                  })
                )
                  patch({ chapters: c.chapters.filter((_, j) => i !== j) });
              }}
            >
              删除章节
            </button>
          </details>
        );
      })}
      <div className="mk-goto">
        <Text
          value={key}
          label="新章节编号"
          placeholder="稳定且唯一的章节编号"
          max={32}
          onChange={setKey}
        />
        <button
          type="button"
          disabled={
            !campaignId(key) ||
            c.chapters.some((d) => d.id === key) ||
            !scenarios.length ||
            c.chapters.length >= 32
          }
          onClick={() => {
            patch({ chapters: [...c.chapters, create(key, scenarios[0].id)] });
            setKey("");
          }}
        >
          添加章节
        </button>
      </div>
      {warnings.map((v, i) => (
        <p className="mk-bad" key={i}>
          {v}
        </p>
      ))}
      <button
        type="button"
        onClick={async () => {
          if (
            await ask({
              title: "移除战役配置？",
              text: "保留所有剧本和已安装版本的本地档案。",
              yes: "移除",
            })
          )
            write();
        }}
      >
        移除战役
      </button>
    </section>
  );
}
