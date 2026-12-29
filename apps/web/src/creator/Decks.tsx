import { useState } from "react";
import type {
  DeckDef,
  DeckCardDef,
} from "../../../../packages/rules/src/mods/decks.ts";
import { ask } from "../components/Ask.tsx";
import { useEditing, Row, Text, Stepper, Picture } from "./fields.tsx";
import "./decks.css";

function freeId(items: { id: string }[], base: string) {
  const used = new Set(items.map((v) => v.id));
  for (let n = 1; ; n++) if (!used.has(base + n)) return base + n;
}
const size = (d: DeckDef) => d.cards.reduce((n, c) => n + c.copies, 0);
const hooks = [
  ["draw", "抽到时", "抽牌后手中该堆的张数"],
  ["use", "使用时", "这张牌已使用的次数"],
  ["discard", "弃置时", "归还后原牌堆的弃牌张数"],
] as const;
function DeckEditor({ deck, index }: { deck: DeckDef; index: number }) {
  const { def, set, say, base, goTo } = useEditing();
  const [current, pick] = useState(deck.cards[0]?.id ?? "");
  const path = "decks." + index;
  const modify = (patch: Partial<DeckDef>) => set(path, { ...deck, ...patch });
  const selected = deck.cards.findIndex((c) => c.id === current);
  const i = selected < 0 ? 0 : selected;
  const card = deck.cards[i];
  const cardPath = path + ".cards." + i;
  const edit = (patch: Partial<DeckCardDef>) =>
    set(cardPath, { ...card, ...patch });
  const create = (from?: DeckCardDef) => {
    const id = freeId(deck.cards, "c");
    const next: DeckCardDef = {
      ...from,
      id,
      name: from ? from.name.slice(0, 20) + " 副本" : "新牌 " + id,
      copies: 1,
    };
    modify({ cards: [...deck.cards, next] });
    pick(id);
  };
  const move = (offset: number) => {
    const arr = [...deck.cards];
    arr.splice(i, 1);
    arr.splice(i + offset, 0, card);
    modify({ cards: arr });
    pick(card.id);
  };
  const remove = async (all: boolean) => {
    if (
      !(await ask({
        title: all ? "删除整个牌堆？" : "删除「" + card.name + "」？",
        text: "调用它的积木会保留。请在检查卡包中核对失效的引用。",
        yes: "删除",
      }))
    )
      return;
    if (all) {
      const next = def.decks!.filter((_, j) => j !== index);
      set("decks", next.length ? next : undefined);
    } else {
      const next = deck.cards.filter((_, j) => j !== i);
      modify({ cards: next });
      pick(next[Math.min(i, next.length - 1)]?.id ?? "");
    }
  };
  const parts = Object.keys(def.parts ?? {});
  const connect = (kind: (typeof hooks)[number][0], label: string) => {
    const known = card[kind];
    if (known && parts.includes(known)) return goTo?.(base + ".parts." + known);
    const title = (deck.id + "_" + card.id + "_" + label).slice(0, 20);
    let name = title;
    for (let n = 2; parts.includes(name); n++) name = title + "_" + n;
    const decks = def.decks!.map((d, j) =>
      j === index
        ? {
            ...deck,
            cards: deck.cards.map((c, k) =>
              i === k ? { ...c, [kind]: name } : c,
            ),
          }
        : d,
    );
    set("", { ...def, decks, parts: { ...def.parts, [name]: [] } });
    say("已创建「" + name + "」，点编辑段落添加积木");
  };
  return (
    <details className="mk-pile-row">
      <summary>
        {deck.name || "未命名牌堆"} · {deck.id} · 共 {size(deck)} 张
      </summary>
      <div className="mk-action">
        <Row label="牌堆名" path={path + ".name"}>
          <Text
            label="牌堆名"
            max={24}
            value={deck.name}
            onChange={(name) => modify({ name })}
          />
        </Row>
        <Row label="归属">
          <select
            aria-label="牌堆归属"
            value={deck.scope}
            onChange={(e) =>
              modify({ scope: e.target.value as DeckDef["scope"] })
            }
          >
            <option value="table">全桌共用</option>
            <option value="player">每人一副</option>
          </select>
        </Row>
        <Row label="抽取">
          <select
            aria-label="抽牌方式"
            value={deck.order}
            onChange={(e) =>
              modify({ order: e.target.value as DeckDef["order"] })
            }
          >
            <option value="top">按列表顺序</option>
            <option value="random">等概率随机</option>
            <option value="weighted">逐张按权重</option>
          </select>
        </Row>
        <Row label="持牌可见范围">
          <select
            aria-label="持牌可见范围"
            value={deck.see}
            onChange={(e) => modify({ see: e.target.value as DeckDef["see"] })}
          >
            <option value="all">全桌公开</option>
            <option value="self">仅持牌人</option>
            <option value="hidden">完全暗牌</option>
          </select>
        </Row>
        <label className="wide">
          <input
            type="checkbox"
            checked={!!deck.recycle}
            onChange={(e) => modify({ recycle: e.target.checked })}
          />{" "}
          抽空后下次抽牌自动洗回弃牌
        </label>
        <small>
          个人牌交给别人后，仍回到原牌堆。
          {deck.see === "hidden"
            ? "完全暗牌只显示数量，展示后全桌可见。检索时需指定牌编号。"
            : ""}
          抽牌与弃置触发的公开效果可能透露牌面。
        </small>
        <div className="mk-goto">
          <button
            type="button"
            disabled={size(deck) >= 60}
            onClick={() => create()}
          >
            ＋ 添加牌
          </button>
          <button
            type="button"
            disabled={!card || size(deck) >= 60}
            onClick={() => create(card)}
          >
            复制当前牌
          </button>
          <button type="button" onClick={() => void remove(true)}>
            删除牌堆
          </button>
        </div>
        {card && (
          <>
            <div className="mk-goto">
              <select
                value={card.id}
                aria-label="编辑哪张牌"
                onChange={(e) => pick(e.target.value)}
              >
                {deck.cards.map((c, j) => (
                  <option key={c.id} value={c.id}>
                    {j + 1}. {c.name} · {c.id} × {c.copies}
                  </option>
                ))}
              </select>
              <button type="button" disabled={i === 0} onClick={() => move(-1)}>
                上移
              </button>
              <button
                type="button"
                disabled={i === deck.cards.length - 1}
                onClick={() => move(1)}
              >
                下移
              </button>
              <button type="button" onClick={() => void remove(false)}>
                删牌
              </button>
            </div>
            <Row label="牌名" path={cardPath + ".name"}>
              <Text
                label="牌名"
                max={24}
                value={card.name}
                onChange={(name) => edit({ name })}
              />
            </Row>
            <Row label="份数">
              <Stepper
                label="牌的份数"
                value={card.copies}
                min={1}
                max={Math.max(1, 60 - size(deck) + card.copies)}
                onChange={(copies) => edit({ copies })}
              />
            </Row>
            {deck.order === "weighted" && (
              <Row label="每张权重">
                <Stepper
                  label="牌的权重"
                  min={1}
                  value={card.weight ?? 1}
                  onChange={(weight) => edit({ weight })}
                />
              </Row>
            )}
            <Row label="选牌配图" path={cardPath + ".image"}>
              <Picture
                shape="square"
                size={[280, 390]}
                optional
                label="自定义牌"
                name={card.id}
                value={card.image}
                onChange={(image) => edit({ image })}
              />
            </Row>
            <Row label="牌面说明" wide>
              <Text
                long
                label="牌面说明"
                max={140}
                value={card.text}
                onChange={(text) => edit({ text: text || undefined })}
              />
            </Row>
            <Row label="用完后">
              <select
                aria-label="用完后"
                value={card.after ?? "discard"}
                onChange={(e) =>
                  edit({ after: e.target.value as DeckCardDef["after"] })
                }
              >
                <option value="discard">进弃牌堆</option>
                <option value="remove">移出游戏</option>
                <option value="bottom">还到牌堆底</option>
                <option value="keep">保留并可反复使用</option>
              </select>
            </Row>
            {card.after !== "keep" && (
              <Row label="可用次数">
                <Stepper
                  label="可用次数"
                  value={card.uses ?? 1}
                  min={1}
                  max={99}
                  onChange={(uses) => edit({ uses })}
                />
              </Row>
            )}
            {hooks.map(([k, label, parameter]) => (
              <Row
                key={k}
                label={label}
                path={cardPath + "." + k}
                wide
                hint={"在段落里用 param 读取" + parameter}
              >
                <div className="mk-goto">
                  <select
                    aria-label={label + "执行段落"}
                    value={card[k] ?? ""}
                    onChange={(e) => edit({ [k]: e.target.value || undefined })}
                  >
                    <option value="">无附加效果</option>
                    {parts.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <button type="button" onClick={() => connect(k, label)}>
                    {card[k] && parts.includes(card[k]!)
                      ? "编辑段落"
                      : "创建段落"}
                  </button>
                </div>
              </Row>
            ))}
            <small>
              持牌数用 deckCount('{deck.id}')，看得见的指定牌用 deckHeld('
              {deck.id}', '{card.id}
              ')。用牌消耗次数后执行段落，用尽且进入弃牌堆时接着执行弃置段落。
            </small>
          </>
        )}
      </div>
    </details>
  );
}

export function Decks() {
  const { def, set } = useEditing();
  const decks = def.decks ?? [];
  const add = () => {
    const id = freeId(decks, "deck");
    const value: DeckDef = {
      id,
      name: "新牌堆 " + id,
      scope: "table",
      see: "self",
      order: "top",
      cards: [{ id: "c1", name: "第一张牌", copies: 1 }],
    };
    set("decks", [...decks, value]);
  };
  return (
    <details className="wide mk-piles">
      <summary>自定义牌堆 · {decks.length} / 8</summary>
      <small>
        每堆最多 60
        张。在本卡技能里添加「记录」类的抽牌、检索、使用、展示、转交、交换、弃牌和洗牌积木。自动触发可以用时机和条件搭配「使用持有的牌」。
      </small>
      {decks.map((d, i) => (
        <DeckEditor key={d.id} index={i} deck={d} />
      ))}
      <button type="button" onClick={add} disabled={decks.length >= 8}>
        ＋ 添加自定义牌堆
      </button>
    </details>
  );
}
