import { useMemo, useState } from "react";
import type { CardPack } from "../../../../packages/rules/src/mods/pack.ts";
import { dependencies } from "./dependencies.ts";
import { placeWords } from "./model.ts";
import "./dependencies.css";

export function DependencyReport({
  pack,
  onGo,
  initialCard = -1,
}: {
  pack: CardPack;
  onGo: (path: string) => void;
  initialCard?: number;
}) {
  const [card, pick] = useState(initialCard);
  const [search, find] = useState("");
  const [limit, more] = useState(30);
  const [view, show] = useState("全部");
  const result = useMemo(() => {
    try {
      return dependencies(pack);
    } catch {
      return undefined;
    }
  }, [pack]);
  if (!result) return <p>暂时无法整理依赖，请核对上面的格式问题。</p>;
  const { groups, notes } = result;
  const warnings = notes.filter((n) => n.warning);
  const suggestions = notes.filter((n) => !n.warning);
  const places = (path: string) => {
    try {
      return placeWords(pack, path) || path;
    } catch {
      return path;
    }
  };
  const matching = groups.filter((group) => {
    if (card >= 0 && !group.links.some((r) => r.card === card)) return false;
    if (view !== "全部" && group.kind !== view) return false;
    const term = search.trim().toLowerCase();
    return (
      !term ||
      group.label.toLowerCase().includes(term) ||
      group.links.some(
        (r) =>
          r.use.includes(term) ||
          pack.cards[r.card]?.name?.toLowerCase().includes(term),
      )
    );
  });
  const list = (title: string, items: typeof notes) =>
    !!items.length && (
      <details>
        <summary>
          {title} · {items.length}
        </summary>
        <div className="mk-dep-list">
          {items.map(({ path, why }) => (
            <button
              key={path + "-" + why}
              type="button"
              onClick={() => onGo(path)}
            >
              <b>{places(path)}</b>
              <span>{why}</span>
            </button>
          ))}
        </div>
      </details>
    );
  return (
    <section className="mk-deps">
      <h4>依赖与提醒</h4>
      <small>
        警告和建议不阻止导出。停用积木不计入引用，动态值请在试玩中核对。
      </small>
      {list("警告", warnings)}
      {list("整理建议", suggestions)}
      <details open={initialCard >= 0}>
        <summary>查依赖和使用位置 · {groups.length}</summary>
        <div className="mk-dep-filters">
          <select
            aria-label="按卡查依赖"
            value={card}
            onChange={(e) => {
              pick(Number(e.target.value));
              more(30);
            }}
          >
            <option value={-1}>整个卡包</option>
            {pack.cards.map((c, i) => (
              <option value={i} key={i}>
                {c?.name || "未命名卡 " + (i + 1)}
              </option>
            ))}
          </select>
          <select
            aria-label="按类型查依赖"
            value={view}
            onChange={(e) => {
              show(e.target.value);
              more(30);
            }}
          >
            {Object.entries({
              全部: "全部类型",
              zones: "变量和记录",
              parts: "段落",
              formulas: "式子",
              pieces: "特殊影响力",
              statuses: "状态",
              decks: "牌堆",
              events: "事件",
              goods: "自定资源",
              resources: "常规资源",
              cards: "关联卡",
              images: "图片",
              sounds: "音效",
            }).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
          <input
            aria-label="搜依赖"
            type="search"
            value={search}
            onChange={(e) => {
              find(e.target.value);
              more(30);
            }}
            placeholder="名称、编号、卡名或读写方式"
          />
        </div>
        <small>
          找到 {matching.length}{" "}
          项。展开查看全包的使用位置，点一行回到对应卡或积木。
        </small>
        {matching.slice(0, limit).map((group) => (
          <details key={group.id} className="mk-dep-entry">
            <summary>
              {group.label} · {group.links.length} 处
              {group.links[0].card >= 0 && (
                <small>　{pack.cards[group.links[0].card]?.name}</small>
              )}
            </summary>
            <div className="mk-dep-list">
              {group.links.map(({ path, use }, i) => (
                <button
                  key={i}
                  type="button"
                  title={path}
                  onClick={() => onGo(path)}
                >
                  <b>
                    {use}　{places(path)}
                  </b>
                  <small>{path}</small>
                </button>
              ))}
            </div>
          </details>
        ))}
        {matching.length > limit && (
          <button type="button" onClick={() => more(limit + 30)}>
            再显示 30 项
          </button>
        )}
      </details>
    </section>
  );
}
