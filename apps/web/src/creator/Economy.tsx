import { useState } from "react";
import {
  RESOURCE_NAMES,
  RESOURCES,
} from "../../../../packages/rules/src/data.ts";
import type {
  Currency,
  Basket,
  Economy,
} from "../../../../packages/rules/src/mods/economy.ts";
import { useEditing, Stepper, Text, Row } from "./fields.tsx";
import { goodsIn } from "./model.ts";
import { ask } from "../components/Ask.tsx";
import "./economy.css";

function omit(
  row: Record<string, number> | undefined,
  key: string,
  value: number,
) {
  const next = { ...row };
  if (value) next[key] = value;
  else delete next[key];
  return next;
}
function mentioned(data: unknown, id: string, basket = false): boolean {
  if (!data || typeof data !== "object") return false;
  if (
    "do" in data &&
    "name" in data &&
    data.do === "payBasket" &&
    data.name === id &&
    basket
  )
    return true;
  return Object.entries(data).some(
    ([k, v]) =>
      (!basket &&
        ((v === id && ["coin", "good", "target"].includes(k)) ||
          (typeof v === "string" &&
            v
              .replaceAll('"', "'")
              .replace(/\s/g, "")
              .includes("goods('" + id + "'")))) ||
      mentioned(v, id, basket),
  );
}

export function EconomyEditor() {
  const { def, pack, set, say } = useEditing();
  const goods = def.economy?.goods ?? [];
  const baskets = def.economy?.baskets ?? [];
  const [raw, edit] = useState("");
  const [fee, label] = useState("");
  const id = raw.trim(),
    name = fee.trim();
  const valid =
    /^[a-z][a-z0-9-]{0,31}$/.test(id) &&
    id !== "constructor" &&
    !Object.hasOwn(RESOURCE_NAMES, id) &&
    !goodsIn(pack).some((v) => v.id === id);
  const available =
    !!name && !/[{}]/.test(name) && !baskets.some((b) => b.name === name);
  const save = (g: Currency[], b: Basket[]) => {
    const e: Economy = { goods: g, ...(b.length ? { baskets: b } : {}) };
    set("economy", g.length || b.length ? e : undefined);
  };
  const unit = (at: number, patch: Partial<Currency>) =>
    save(
      goods.map((g, i) => (i === at ? { ...g, ...patch } : g)),
      baskets,
    );
  const price = (at: number, choices: Basket["choices"]) =>
    save(
      goods,
      baskets.map((b, i) => (i === at ? { ...b, choices } : b)),
    );
  const drop = async (g: Currency) => {
    if (
      goods.some((c) => c.convert?.to === g.id) ||
      baskets.some((b) => b.choices.some((c) => c[g.id])) ||
      mentioned(pack.cards, g.id)
    )
      return say("还有兑换、组合费用、积木或式子在用这个编号，请先解除引用。");
    if (
      await ask({
        title: "删除经济资源「" + g.name + "」？",
        text: "关联的建造费用也会移除。",
        yes: "删除",
      })
    )
      save(
        goods.filter((v) => v !== g),
        baskets,
      );
  };
  const costs: [string, string][] = [
    ...RESOURCES.filter((r) => r !== "score").map((r): [string, string] => [
      r,
      RESOURCE_NAMES[r],
    ]),
    ...goods.map((g): [string, string] => [g.id, g.name || g.id]),
  ];
  return (
    <details className="wide mk-eco">
      <summary>
        经济资源与组合费用 · {goods.length} 种资源 / {baskets.length} 组费用
      </summary>
      <small>
        启用这张卡后本包其他卡也能使用这些资源。资源编号在整个卡包内唯一，定义后固定。不同卡包同局使用时也要避免编号重复。
      </small>
      {goods.map((g, i) => {
        const path = "economy.goods." + i;
        const convert = g.convert;
        const others = goods.filter((v) => v.id !== g.id);
        return (
          <details key={g.id}>
            <summary>
              <i aria-hidden style={{ background: g.color ?? "#c98f4a" }}>
                {g.icon || g.name.slice(0, 1)}
              </i>
              {g.name || "未命名"} · {g.id} · 初始 {g.start}
            </summary>
            <div className="mk-eco-grid">
              <Row path={path + ".name"} label="资源名">
                <Text
                  label="经济资源名"
                  value={g.name}
                  max={12}
                  onChange={(name) => unit(i, { name })}
                />
              </Row>
              <Row label="图标和颜色" path={path + ".icon"}>
                <div className="mk-eco-line">
                  <Text
                    label="经济资源图标"
                    max={8}
                    value={g.icon}
                    onChange={(s) =>
                      unit(i, {
                        icon:
                          Array.from(s.trim()).slice(0, 2).join("") ||
                          undefined,
                      })
                    }
                  />
                  <input
                    type="color"
                    aria-label="经济资源颜色"
                    value={g.color ?? "#c98f4a"}
                    onChange={(e) => unit(i, { color: e.target.value })}
                  />
                </div>
              </Row>
              {(
                [
                  ["min", "下限（负数可透支）", -9999, 0, 0],
                  ["max", "初始上限", 1, 9999, 99],
                  ["start", "开局余额", g.min, g.max, 0],
                  ["growth", "每回合增减", -9999, 9999, 0],
                  ["yield", "产量百分比", 0, 1000, 100],
                  ["credit", "最高借款", 0, 9999, 0],
                  ["interest", "每回合利率（%）", 0, 100, 0],
                  ["rate", "终局每几份换 1 分", 0, 9999, 0],
                ] as const
              ).map(([key, title, min, max, initial]) => (
                <Row key={key} label={title} path={path + "." + key}>
                  <Stepper
                    label={title}
                    min={min}
                    max={max}
                    value={g[key] ?? initial}
                    onChange={(v) => unit(i, { [key]: v })}
                  />
                </Row>
              ))}
            </div>
            <small>
              从第二回合开始结算。产量影响正增长和直接获得，向下取整。利息向上取整并计入欠款，0
              额度禁止借款。换分基数为 0
              时不计分，计分时先扣欠款再向下取整。组合费用与建造可透支至下限。
            </small>
            <Row
              path={path + ".convert"}
              label="回合开始自动兑换"
              hint="增长后按整份兑换，目标容量不足就留下余额。新换到的资源下一回合才能再自动兑换。"
            >
              <div className="mk-eco-line">
                <select
                  aria-label="自动兑换目标"
                  value={convert?.to ?? ""}
                  onChange={(e) =>
                    unit(i, {
                      convert: e.target.value
                        ? {
                            take: convert?.take ?? 2,
                            give: convert?.give ?? 1,
                            to: e.target.value,
                          }
                        : undefined,
                    })
                  }
                >
                  <option value="">关闭</option>
                  {others.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
                {convert && (
                  <>
                    每
                    <Stepper
                      label="兑换消耗"
                      min={1}
                      max={9999}
                      value={convert.take}
                      onChange={(take) =>
                        unit(i, { convert: { ...convert, take } })
                      }
                    />
                    {g.name} 换
                    <Stepper
                      label="兑换产出"
                      min={1}
                      max={9999}
                      value={convert.give}
                      onChange={(give) =>
                        unit(i, { convert: { ...convert, give } })
                      }
                    />
                    {others.find((v) => v.id === convert.to)?.name ??
                      "缺少目标"}
                  </>
                )}
              </div>
            </Row>
            {!!def.facilities?.length && (
              <Row
                path={path + ".construction"}
                label="本卡设施额外建造费用"
                hint="资源和金券两种建造方式都要额外支付，免费建造免除。"
              >
                {def.facilities.map((f) => (
                  <div className="mk-eco-line" key={f.id}>
                    {f.name}
                    <Stepper
                      label={f.name + "额外费用"}
                      max={9999}
                      value={g.construction?.[f.id] ?? 0}
                      onChange={(n) =>
                        unit(i, { construction: omit(g.construction, f.id, n) })
                      }
                    />
                    {g.name}
                  </div>
                ))}
                {Object.keys(g.construction ?? {})
                  .filter((k) => !def.facilities!.some((f) => f.id === k))
                  .map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() =>
                        unit(i, { construction: omit(g.construction, k, 0) })
                      }
                    >
                      清除已移除设施 {k} 的费用
                    </button>
                  ))}
              </Row>
            )}
            <button
              type="button"
              className="mk-del"
              onClick={() => void drop(g)}
            >
              删除资源
            </button>
          </details>
        );
      })}
      <div className="mk-eco-line">
        <Text
          label="新经济资源编号"
          value={raw}
          max={32}
          placeholder="例如 tech"
          onChange={edit}
        />
        <button
          type="button"
          disabled={!valid || goods.length >= 8}
          onClick={() => {
            save(
              [
                ...goods,
                { id, name: id.slice(0, 12), min: 0, max: 99, start: 0 },
              ],
              baskets,
            );
            edit("");
          }}
        >
          ＋ 经济资源
        </button>
      </div>
      {raw && !valid && (
        <small className="mk-bad">
          用小写字母开头，可加数字、短横线。不要和其他资源重名。
        </small>
      )}
      <small>
        本卡的「支付组合费用」积木会让玩家从付得起的方案中选一种。用真实库存支付，不能用标记代替。没有可付的方案时停止后续积木。
      </small>
      {baskets.map((b, i) => (
        <details key={b.name}>
          <summary>
            {b.name} · {b.choices.length} 种付法
          </summary>
          {b.choices.map((choice, j) => {
            const patch = (c: Record<string, number>) =>
              price(
                i,
                b.choices.map((v, k) => (k === j ? c : v)),
              );
            return (
              <Row
                key={j}
                label={"方案 " + (j + 1)}
                path={"economy.baskets." + i + ".choices." + j}
              >
                {Object.entries(choice).map(([id, n]) => (
                  <div key={id} className="mk-eco-line">
                    {costs.find(([v]) => v === id)?.[1] ?? id}
                    <Stepper
                      label={"费用 " + id}
                      value={n}
                      min={1}
                      max={9999}
                      onChange={(v) => patch(omit(choice, id, v))}
                    />
                    <button
                      type="button"
                      onClick={() => patch(omit(choice, id, 0))}
                    >
                      移除
                    </button>
                  </div>
                ))}
                <div className="mk-eco-line">
                  <select
                    aria-label="增加支付资源"
                    value=""
                    onChange={(e) => patch({ ...choice, [e.target.value]: 1 })}
                  >
                    <option value="" disabled>
                      ＋ 费用
                    </option>
                    {costs
                      .filter(([id]) => !Object.hasOwn(choice, id))
                      .map(([id, name]) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                  </select>
                  {b.choices.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        price(
                          i,
                          b.choices.filter((_, k) => k !== j),
                        )
                      }
                    >
                      删除方案
                    </button>
                  )}
                </div>
              </Row>
            );
          })}
          <div className="mk-eco-line">
            <button
              type="button"
              disabled={b.choices.length >= 6}
              onClick={() => price(i, [...b.choices, { cash: 1 }])}
            >
              ＋ 另一种付法
            </button>
            <button
              type="button"
              className="mk-del"
              onClick={async () => {
                if (mentioned(def, b.name, true))
                  return say("还有积木在使用这组费用");
                if (
                  await ask({ title: "删除「" + b.name + "」？", yes: "删除" })
                )
                  save(
                    goods,
                    baskets.filter((v) => v !== b),
                  );
              }}
            >
              删除整组
            </button>
          </div>
        </details>
      ))}
      <div className="mk-eco-line">
        <Text
          label="新组合费用名"
          placeholder="例如 科研经费"
          max={24}
          value={fee}
          onChange={label}
        />
        <button
          type="button"
          disabled={!available || baskets.length >= 12}
          onClick={() => {
            save(goods, [...baskets, { name, choices: [{ cash: 1 }] }]);
            label("");
          }}
        >
          ＋ 组合费用
        </button>
      </div>
    </details>
  );
}
